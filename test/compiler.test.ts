import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { parse } from '../src/core/schema.js'
import { build, inspect } from '../src/compiler/render.js'
import { plan, generate } from '../src/compiler/plan.js'
const base = { version: 1, id: 'test', background: '#000000', designSize: [120, 120], assets: [] }
const node = { id: 'tile', role: 'icon', box: [10, 10, 100, 100] }
const folder = () => mkdtemp(join(tmpdir(), 'ui-test-'))
test('flatten nested coordinates and reject ambiguous geometry', () => {
  const child = { ...node, parent: 'tile', id: 'child', box: [1, 2, 30, 40] }
  const p = parse({ ...base, elements: [node, child] })
  assert.deepEqual(p.layout.elements[1].box, [11, 12, 30, 40])
  for (const elements of [
    [child],
    [node, node],
    [node, { ...child, circle: true }],
    [{ ...node, box: [100, 0, 90, 90] }],
    [{ ...node, asset: 'missing' }],
    [{ ...node, id: '</style>' }],
  ])
    assert.throws(() => parse({ ...base, elements }))
})
test('block paths and incompatible generator requests', () => {
  for (const a of [
    { file: '../a.png' },
    { file: 'a.png', size: [52, 38], prompt: 'draw' },
    { file: 'b.png', size: [256, 256], prompt: 'draw' },
  ])
    assert.throws(() => parse({ ...base, elements: [node], assets: [{ id: 'a', ...a }] }))
})
test('job contract, references and dry-run default via provider', async (t) => {
  const root = await folder()
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'ref.png'), 'test')
  const p = parse({
    ...base,
    elements: [{ ...node, asset: 'tile' }],
    assets: [
      { id: 'tile', file: 'tile.png', size: [128, 128], refs: ['ref.png'], prompt: 'A tile' },
    ],
  })
  const [job] = await plan(p, root, root)
  assert.match(job.prompt, /tile \[10,10,100,100\]/)
  assert.deepEqual(job.refs, ['refs/ref.png'])
  const provider = join(root, 'provider.mjs')
  await writeFile(provider, "if(!process.argv.includes('--dry-run'))process.exit(1)")
  generate(root, root, ['tile'], provider, undefined, false)
})
test('render real RGBA pixels, escape text and reject blank art', async (t) => {
  const root = await folder()
  t.after(() => rm(root, { recursive: true, force: true }))
  const p = parse({
    ...base,
    elements: [
      { ...node, asset: 'a', slice: [4, 4, 4, 4] },
      { id: 'txt', box: [0, 0, 120, 10], text: '<script>', role: 'text', fontSize: 6 },
    ],
    assets: [{ id: 'a', file: 'a.png' }],
  })
  const save = (alpha: number) =>
    sharp({
      create: { width: 32, height: 32, channels: 4, background: { r: 255, g: 0, b: 0, alpha } },
    })
      .png()
      .toFile(join(root, 'a.png'))
  await save(0)
  await assert.rejects(inspect(root, p), /alpha/)
  await save(1)
  await build(p, root, root)
  assert.match(await readFile(join(root, 'preview.html'), 'utf8'), /\&lt;script>/)
  const pixel = await sharp(join(root, 'preview.png'))
    .extract({ top: 60, left: 60, width: 1, height: 1 })
    .removeAlpha()
    .raw()
    .toBuffer()
  assert.deepEqual([...pixel], [255, 0, 0])
})
test('blocked buttons and text overflow fail verification', async (t) => {
  const root = await folder()
  t.after(() => rm(root, { recursive: true, force: true }))
  const button = { ...node, role: 'button' }
  await assert.rejects(
    build(
      parse({ ...base, elements: [button, { ...button, id: 'above', text: 'long'.repeat(20) }] }),
      root,
      root,
    ),
    /tile, above/,
  )
})

test('exports local regions in absolute reference space and reserves later controls', async (t) => {
  const root = await folder()
  t.after(() => rm(root, { recursive: true, force: true }))
  const label = {
    id: 'txt',
    parent: 'tile',
    role: 'text',
    text: 'Launch',
    box: [2, 4, 90, 20],
    fontSize: 15,
    fontWeight: 700,
    letterSpacing: 1,
    avoidOverlapWith: ['btn'],
    checks: [{ kind: 'font-weight', limit: 12, region: [2, 1, 60, 17] }],
  }
  const button = { id: 'btn', role: 'button', box: [5, 34, 90, 44] }
  const p = parse({ ...base, elements: [node, label, button] })
  await plan(p, root, root)
  await build(p, root, root)
  const load = async (f: string) => JSON.parse(await readFile(join(root, f + '.json'), 'utf8'))
  const options = await load('qa')
  assert.equal(options.exactSize, true)
  assert.deepEqual(options.rules.checks[0].box, [14, 15, 60, 17])
  const expected = (await load('layout')).elements[1]
  assert.equal(expected.noOverflow, 'both')
  assert.deepEqual(expected.avoidOverlapWith, ['btn'])
  const actual = (await load('dom')).elements[expected.selector]
  for (const [key, value] of Object.entries(expected.typography))
    assert.equal(actual.typography[key], value)
  assert.ok(actual.overflowPx.every((n: number) => n <= 1))
  assert.equal(actual.typography.fontWeight, '700')
  assert.equal(actual.typography.letterSpacing, '1px')
  assert.deepEqual(actual.box, [12, 14, 90, 20])
  assert.throws(
    () => parse({ ...base, elements: [node, label, { ...button, box: [5, 33, 90, 44] }] }),
    /overlap/,
  )
  for (const change of [
    { avoidOverlapWith: ['unknown'] },
    { avoidOverlapWith: ['txt'] },
    { avoidOverlapWith: ['btn', 'btn'] },
    { fontWeight: 0 },
    { checks: [{ kind: 'highlight', limit: 12, threshold: 255 }] },
    { checks: [{ kind: 'contour', limit: 8, region: [10, 4, 81, 10] }] },
  ])
    assert.throws(() => parse({ ...base, elements: [node, { ...label, ...change }, button] }))
})
test('font declarations require a valid face, local file and matching weight', async (t) => {
  const root = await folder()
  t.after(() => rm(root, { recursive: true, force: true }))
  const face = { id: 'display', file: 'display.woff2', weight: 700 }
  const text = { ...node, text: 'OK', font: face.id }
  const input = { ...base, elements: [text], fonts: [face] }
  assert.throws(() => parse({ ...input, fonts: [] }), /Missing font/)
  assert.throws(() => parse({ ...input, elements: [{ ...text, fontWeight: 500 }] }), /weight/)
  assert.throws(() => parse({ ...input, fonts: [{ ...face, file: '../escape.woff2' }] }))
  assert.throws(() => parse({ ...input, fonts: [face, face] }), /Duplicate font/)
  const p = parse(input)
  assert.equal(p.screen.elements[0].fontWeight, 700)
  await writeFile(join(root, face.file), 'wrong format')
  await assert.rejects(inspect(root, p), /WOFF2/)
  await writeFile(join(root, face.file), 'wOF2corrupt')
  await assert.rejects(build(p, root, root), /font|NetworkError|DOMException/i)
})
