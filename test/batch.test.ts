import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { batch, restore } from '../src/pipeline/batch.js'
import { pack, unpack } from '../src/assets/atlas.js'
import { parse } from '../src/core/schema.js'
import { json } from '../src/shared/files.js'
import { handoff } from '../src/export/handoff.js'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'

const screen = {
  version: 1,
  id: 'launch',
  designSize: [320, 480],
  background: '#121722',
  assets: [
    { id: 'coin', file: 'coin.png', transparent: true },
    { id: 'pin', file: 'pin.png', transparent: true },
  ],
  elements: [
    { id: 'base', role: 'panel', box: [10, 10, 300, 460], fill: '#202522' },
    { id: 'coinArt', role: 'icon', asset: 'coin', parent: 'base', box: [50, 10, 100, 100], z: 2 },
    { id: 'pinArt', role: 'icon', asset: 'pin', box: [10, 120, 100, 100] },
    {
      id: 'play',
      role: 'button',
      parent: 'base',
      box: [10, 300, 280, 70],
      action: 'play',
      text: 'Go',
    },
  ],
}
async function setup(t: { after: (fn: () => Promise<void>) => void }) {
  const dir = await mkdtemp(join(tmpdir(), 'ui-batch-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const assets = join(dir, 'assets')
  await mkdir(assets)
  for (const [i, name] of ['coin', 'pin'].entries()) {
    const width = 10 + i,
      data = Buffer.alloc(width * 10 * 4)
    data.set([255, 33, 49, 127, 25, 54, 99, 255], 0)
    await sharp(data, { raw: { width, height: 10, channels: 4 } })
      .png()
      .toFile(join(assets, name + '.png'))
  }
  await json(join(dir, 'screen.json'), screen)
  return { dir, assets }
}
test('lossless sheets restore independent PNGs and detect altered pixels or invalid frames', async (t) => {
  const { dir, assets } = await setup(t),
    folder = join(dir, 'atlas')
  const atlas = await pack(parse(screen), assets, folder, 16)
  assert.equal(atlas.sheets.length, 2)
  const file = join(folder, 'atlas.json'),
    out = join(dir, 'recovered')
  await unpack(file, out)
  const raw = (f: string) => sharp(f).raw().toBuffer()
  for (const a of screen.assets)
    assert.deepEqual(await raw(join(out, 'assets', a.file)), await raw(join(assets, a.file)))
  const invalid = structuredClone(atlas)
  invalid.sheets[0].frames[0].box[0] = 1
  await json(file, invalid)
  await assert.rejects(unpack(file, join(dir, 'bad')), /outside/)
  invalid.sheets[0].frames[0].box[0] = 0
  invalid.sheets[0].frames[0].rgbaSha256 = '0'.repeat(64)
  await json(file, invalid)
  await assert.rejects(unpack(file, join(dir, 'changed')), /Changed sprite pixels/)
  const combined = await pack(parse(screen), assets, join(dir, 'shared'))
  combined.sheets[0].frames[1].box[0] = 1
  await json(file, combined)
  await assert.rejects(unpack(file, join(dir, 'overlap')), /Overlapping/)
  combined.sheets[0].frames.pop()
  await json(file, combined)
  await assert.rejects(unpack(file, join(dir, 'incomplete')), /Missing frames/)
})
test('two states rebuild without originals, report absolute geometry, export layer metadata and preserve actions', async (t) => {
  const { dir } = await setup(t),
    out = join(dir, 'output'),
    manifest = join(dir, 'project.json')
  await json(manifest, {
    version: 1,
    screens: [
      { file: 'screen.json' },
      { file: 'screen.json', id: 'again', text: { play: 'Replay' } },
    ],
  })
  await batch(manifest, out)
  await assert.rejects(batch(manifest, out), /new output directory/)
  const data = handoff(parse(screen), [
    { id: 'coin', width: 80, height: 40, visibleBox: [10, 10, 40, 20] },
  ])
  assert.deepEqual(data.layers.at(-1)?.drawBox, [60, 45, 100, 50])
  assert.deepEqual(data.layers.at(-1)?.alphaBox, [72.5, 57.5, 50, 25])
  assert.deepEqual(data.layers.at(-1)?.box, [60, 20, 100, 100])
  assert.deepEqual(data.layers.find((x) => x.id === 'play')?.hitBox, [20, 310, 280, 70])
  const replay = join(dir, 'replay')
  await rm(join(dir, 'assets'), { recursive: true })
  await restore(join(out, 'again', 'atlas', 'atlas.json'), replay)
  assert.deepEqual(
    await readFile(join(replay, 'preview.png')),
    await readFile(join(out, 'again', 'preview.png')),
  )
  const bundle = JSON.parse(await readFile(join(out, 'bundle.json'), 'utf8'))
  assert.equal(bundle.screens.length, 2)
  const agent: ReturnType<typeof handoff> = JSON.parse(
    await readFile(join(replay, 'agent.json'), 'utf8'),
  )
  const icon = agent.layers.find((layer) => layer.id === 'coinArt')
  assert.equal(icon?.x, 60)
  assert.equal(agent.assets.find((asset) => asset.id === icon?.asset)?.file, 'coin.png')
  for (const file of [
    join(out, 'index.html'),
    join(out, 'again', 'inspect.html'),
    join(replay, 'inspect.html'),
  ]) {
    await assert.rejects(readFile(file), { code: 'ENOENT' })
  }
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 375, height: 667 } })
    await page.goto(pathToFileURL(join(replay, 'preview.html')).href)
    await page.evaluate(() =>
      document.addEventListener('ui-action', (e) => {
        document.title = (e as CustomEvent).detail.id
      }),
    )
    await page.getByText('Replay').click()
    assert.equal(await page.title(), 'play')
  } finally {
    await browser.close()
  }
})
test('plan before art, reject accidental aliases and unsafe project paths', async (t) => {
  const { dir } = await setup(t),
    manifest = join(dir, 'project.json'),
    out = join(dir, 'plans')
  for (const entry of [
    { file: '../screen.json' },
    { file: 'screen.json', id: 'LAUNCH' },
    { file: 'screen.json', text: { base: 'no' } },
  ]) {
    await json(manifest, { version: 1, screens: [{ file: 'screen.json' }, entry] })
    await assert.rejects(batch(manifest, out, true))
  }
  await writeFile(
    join(dir, 'screen.json'),
    JSON.stringify({
      ...screen,
      assets: screen.assets.map((a) => ({ ...a, size: [512, 512], prompt: 'One icon' })),
    }),
  )
  await rm(join(dir, 'assets'), { recursive: true })
  await json(manifest, {
    version: 1,
    screens: [
      { file: 'screen.json' },
      { file: 'screen.json', id: 'second', text: { play: 'Again' } },
    ],
  })
  await batch(manifest, out, true)
  const jobs = JSON.parse(await readFile(join(out, 'launch/source/jobs/images.json'), 'utf8'))
  const queue = JSON.parse(await readFile(join(out, 'generation.json'), 'utf8'))
  assert.deepEqual(queue.screens[0].jobs, ['coin', 'pin'])
  assert.deepEqual(queue.screens[1].jobs, [])
  assert.deepEqual(queue.screens[1].reuse[0], { asset: 'coin', owner: 'launch' })
  assert.equal(jobs.jobs.length, 2)
  assert.match(jobs.jobs[0].prompt, /coinArt \[60,20,100,100\]/)
})
