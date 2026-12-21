import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { slice } from '../src/assets/slice.js'
import { bake } from '../src/assets/bake.js'
import { json } from '../src/shared/files.js'
import { batch } from '../src/pipeline/batch.js'
import { parse } from '../src/core/schema.js'
import { createHash } from 'node:crypto'

async function temp(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = await mkdtemp(join(tmpdir(), 'ui-pipeline-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('extract a shifted alpha grid, preserve colors and fail on missing gutters or duplicates', async (t) => {
  const dir = await temp(t),
    file = join(dir, 'slices.json')
  const image = Buffer.alloc(40 * 20 * 4)
  for (let y = 2; y < 18; y++)
    for (let x = 2; x < 38; x++) {
      if (x === 24) continue
      image.set([200, 100, 50, 155], (40 * y + x) * 4)
    }
  await sharp(image, { raw: { width: 40, height: 20, channels: 4 } })
    .png()
    .toFile(join(dir, 'items.png'))
  const sheet = { file: 'items.png', columns: 2, ids: ['one', 'two'] }
  await json(file, { version: 1, sheets: [sheet] })
  const out = join(dir, 'cut')
  await slice(file, out)
  const data = JSON.parse(await readFile(join(out, 'slices.json'), 'utf8'))
  assert.deepEqual(
    data.frames.map((f: { box: number[] }) => f.box),
    [
      [2, 2, 22, 16],
      [25, 2, 13, 16],
    ],
  )
  const raw = await sharp(join(out, 'one.png')).raw().toBuffer()
  assert.deepEqual([...raw.subarray(0, 4)], [200, 100, 50, 155])
  await assert.rejects(slice(file, out), /EEXIST/)
  await json(file, { version: 1, sheets: [sheet, sheet] })
  await assert.rejects(slice(file, join(dir, 'duplicates')), /unique/)
  await json(file, { version: 1, sheets: [{ ...sheet, columns: 1 }] })
  await assert.rejects(slice(file, join(dir, 'wrong')), /gutter/)
})

test('bake opaque nine-slice panels without holes, deduplicate sizes and preserve runtime behavior', async (t) => {
  const dir = await temp(t),
    input = join(dir, 'screen.json'),
    dest = join(dir, 'product')
  await mkdir(join(dir, 'assets'))
  await sharp({ create: { width: 60, height: 60, channels: 4, background: '#441155' } })
    .png()
    .toFile(join(dir, 'assets', 'panel.png'))
  const panel = {
    role: 'panel',
    asset: 'base',
    box: [0, 0, 80, 30],
    slice: [20, 20, 20, 20],
    sliceScale: 0.5,
  }
  const screen = {
    version: 1,
    id: 'menu',
    designSize: [320, 480],
    background: '#112233',
    assets: [{ id: 'base', file: 'panel.png' }],
    elements: [
      { ...panel, id: 'A' },
      { ...panel, id: 'B', box: [80, 0, 80, 30] },
      { id: 'play', role: 'button', action: 'open', text: 'Go', box: [20, 50, 200, 90] },
    ],
  }
  assert.throws(
    () => parse({ ...screen, elements: [{ ...panel, id: 'bad', slice: undefined }] }),
    /Missing source/,
  )
  await json(input, screen)
  await bake(input, dest)
  const baked = parse(JSON.parse(await readFile(join(dest, 'screen.json'), 'utf8')))
  assert.equal(baked.screen.assets.length, 1)
  assert.deepEqual(baked.screen.assets[0].size, [160, 60])
  const alpha = await sharp(join(dest, 'assets', 'panel0.png'))
    .extractChannel('alpha')
    .raw()
    .toBuffer()
  assert.ok(alpha.every((n) => n === 255))
  const manifest = join(dir, 'devices.json'),
    folder = join(dir, 'result')
  await json(manifest, {
    version: 1,
    screens: [
      {
        file: 'product/screen.json',
        target: {
          url: 'http://localhost:4173/example',
          ready: '#game',
          changedPct: 1,
          clicks: ['#menu'],
          storage: { progress: '11' },
          timeoutMs: 12000,
          viewports: [[400, 480]],
        },
      },
    ],
  })
  await batch(manifest, folder)
  const [entry] = JSON.parse(await readFile(join(folder, 'game-suite.json'), 'utf8')).screens
  const files = JSON.parse(await readFile(join(folder, 'menu', 'delivery', 'files.json'), 'utf8'))
  assert.equal(files.panel0, 'panel0.webp')
  assert.equal(entry.limits.changedPct, 1)
  assert.deepEqual(entry.clicks, ['#menu'])
  assert.deepEqual(entry.storage, { progress: '11' })
  assert.equal(entry.timeoutMs, 12000)
  const expected = await readFile(join(folder, entry.reference))
  assert.equal(entry.referenceSha256, createHash('sha256').update(expected).digest('hex'))
  const layout = JSON.parse(await readFile(join(folder, entry.layout), 'utf8'))
  assert.deepEqual(layout.elements[0].box, [40, 0, 80, 30])
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 400, height: 480 } })
  const data = JSON.parse(await readFile(join(folder, 'menu', 'agent.json'), 'utf8'))
  await page.goto(pathToFileURL(join(folder, 'menu', 'preview.html')).href)
  await page.addScriptTag({
    type: 'module',
    content:
      (await readFile(join(folder, 'menu', 'runtime.js'), 'utf8')) +
      '\nglobalThis.mount=createStage',
  })
  await page.waitForFunction(() => 'mount' in globalThis)
  await page.evaluate((data) => {
    const mount = (
      globalThis as unknown as { mount: typeof import('../src/preview/runtime.js').createStage }
    ).mount
    const ui = mount(
      data,
      (id) => 'assets/' + id + '.png',
      (el, l) => {
        if (l.action)
          el.onclick = () => {
            el.textContent = 'OK'
          }
      },
    )
    document.body.replaceChildren(ui.stage)
    ui.fit(innerWidth, innerHeight)
  }, data)
  const pixels = async (b: Buffer) => sharp(b).raw().toBuffer()
  await page.waitForFunction(() => document.querySelector('[data-layer="play"]'))
  await page.evaluate(async () => {
    const image = new Image()
    image.src = 'assets/panel0.png'
    await image.decode()
  })
  assert.deepEqual(await pixels(await page.screenshot()), await pixels(expected))
  await page.click('[data-layer="play"]')
  assert.equal(await page.textContent('[data-layer="play"]'), 'OK')
})

test('delivery preserves transparent PNG bytes and lossless opaque colors', async (t) => {
  const { deliver } = await import('../src/export/delivery.js')
  const dir = await temp(t)
  await mkdir(join(dir, 'assets'))
  const assets = []
  for (const [id, alpha] of [
    ['glass', 0.97],
    ['paper', 1],
  ] as const) {
    const file = id + '.png'
    await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 80, g: 44, b: 18, alpha } },
    })
      .png()
      .toFile(join(dir, 'assets', file))
    assets.push({ id, file })
  }
  const { screen } = parse({
    version: 1,
    id: 'demo',
    designSize: [80, 80],
    assets,
    background: '#100011',
    elements: [{ id: 'a', role: 'icon', asset: 'glass', box: [0, 0, 8, 8] }],
  })
  await deliver(screen, dir)
  assert.deepEqual(
    await readFile(join(dir, 'assets', 'glass.png')),
    await readFile(join(dir, 'delivery', 'glass.png')),
  )
  const raw = (name: string) => sharp(join(dir, name)).ensureAlpha().raw().toBuffer()
  assert.deepEqual(await raw('assets/paper.png'), await raw('delivery/paper.webp'))
})
