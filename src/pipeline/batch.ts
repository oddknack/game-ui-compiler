import { deliver } from '../export/delivery.js'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { z } from 'zod'
import { pack, unpack } from '../assets/atlas.js'
import { json } from '../shared/files.js'
import { plan } from '../compiler/plan.js'
import { build } from '../compiler/render.js'
import { parse, schema } from '../core/schema.js'
import { freeze, target } from '../export/targets.js'
import { gallery } from '../preview/review.js'

export const project = z.strictObject({
  version: z.literal(1),
  screens: z
    .array(
      z.strictObject({
        file: z.string().regex(/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.json$/),
        id: schema.shape.id.optional(),
        target: target.optional(),
        text: z.record(schema.shape.id, z.string().max(500)).optional(),
      }),
    )
    .min(1)
    .max(100),
})

async function fresh(out: string) {
  await mkdir(dirname(out), { recursive: true })
  try {
    await mkdir(out)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST')
      throw Error('Choose a new output directory: ' + out)
    throw e
  }
}

async function reconstruct(file: string, out: string) {
  const p = await unpack(file, out)
  const assets = join(out, 'assets')
  await plan(p, assets, out)
  await build(p, assets, out)
  return {
    id: p.screen.id,
    designSize: p.screen.designSize,
    layers: p.screen.elements.length,
    assets: p.screen.assets.length,
    actions: p.screen.elements.filter((e) => e.action).map((e) => e.action!),
  }
}

export async function restore(file: string, out: string) {
  await fresh(out)
  return reconstruct(file, out)
}

export async function batch(file: string, out: string, planning = false) {
  const base = await realpath(dirname(file))
  const manifest = project.parse(JSON.parse(await readFile(file, 'utf8')))
  const ids = new Set<string>()
  const entries = []
  for (const entry of manifest.screens) {
    const source = await realpath(resolve(base, entry.file))
    if (relative(base, source).split(sep).includes('..')) throw Error('Source escapes project')
    const screen = schema.parse(JSON.parse(await readFile(source, 'utf8')))
    if (entry.id) screen.id = entry.id
    if (ids.has(screen.id.toLowerCase())) throw Error('Duplicate screen: ' + screen.id)
    ids.add(screen.id.toLowerCase())
    for (const [id, value] of Object.entries(entry.text ?? {})) {
      const el = screen.elements.find((e) => e.id === id)
      if (el?.text === undefined) throw Error('Unknown text slot: ' + id)
      el.text = value
    }
    entries.push({ target: entry.target, p: parse(screen), input: join(dirname(source), 'assets') })
  }
  await fresh(out)
  const results = []
  const queue = []
  const tests = []
  const games = []
  const targets = new Map<string, { request: string; owner: string }>()
  for (const { p, input, target } of entries) {
    const { id, designSize } = p.screen
    const dir = join(out, id)
    const jobs = await plan(p, input, join(dir, 'source'))
    const requests = jobs.map((job) => {
      const target = join(input, job.id + '.png')
      const request = JSON.stringify(job)
      const existing = targets.get(target)
      if (existing && existing.request !== request)
        throw Error('Conflicting generation requests for ' + job.id)
      const owner = existing?.owner ?? id
      targets.set(target, { request, owner })
      return { asset: job.id, owner }
    })
    queue.push({
      id,
      designSize,
      jobs: requests.filter((r) => r.owner === id).map((r) => r.asset),
      reuse: requests.filter((r) => r.owner !== id),
      contract: id + '/source/agent.json',
      wireframe: id + '/source/wireframe.svg',
      requests: id + '/source/jobs/images.json',
    })
    if (planning) continue
    const atlas = await pack(p, input, join(dir, 'atlas'))
    const result = await reconstruct(join(dir, 'atlas', 'atlas.json'), dir)
    if (target) {
      await deliver(p.screen, dir)
      if (games.length + target.viewports.length > 100) throw Error('Too many game targets')
      games.push(...(await freeze(p, dir, target)))
    }
    results.push({ ...result, sheets: atlas.sheets.map((s) => s.file) })
    tests.push({
      id,
      url: '/' + id + '/preview.html',
      ready: 'main',
      viewport: designSize,
      reference: id + '/preview.png',
      layout: id + '/layout.json',
      rules: p.options.rules,
    })
  }
  await json(join(out, 'generation.json'), { version: 1, screens: queue })
  if (!planning) {
    await json(join(out, 'bundle.json'), { version: 1, screens: results })
    if (games.length) await json(join(out, 'game-suite.json'), { screens: games })
    await json(join(out, 'suite.json'), { baseUrl: 'http://127.0.0.1:4173', screens: tests })
    await writeFile(join(out, 'index.html'), gallery(results))
  }
}
