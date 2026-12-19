import { isDeepStrictEqual } from 'node:util'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, relative, sep } from 'node:path'
import { z } from 'zod'
import { batch, project } from './batch.js'
import { generate, json } from './plan.js'

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,78}$/)
const frame = z.strictObject({
  epochMs: z
    .int()
    .min(60000)
    .max(8640000000000000 - 120000),
  seed: z.int().min(0).max(0xffffffff),
  advanceMs: z.int().min(0).max(30000),
  stepMs: z.int().min(0).max(30000).optional(),
})
const route = z.strictObject({
  url: z.url().refine((s) => {
    const u = new URL(s)
    return (
      ['http:', 'https:'].includes(u.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
      !u.username &&
      !u.password
    )
  }, 'Local previews only'),
  ready: z.string().min(1),
  boot: z.string().min(1).optional(),
  clicks: z.array(z.string().min(1)).max(20).default([]),
})
const dim = z.int().min(1).max(4096)
function designAdvance(s: {
  frame: z.infer<typeof frame>
  design: z.infer<typeof route>
  game: z.infer<typeof route>
}) {
  return s.frame.advanceMs + (s.frame.stepMs ?? 0) * (s.game.clicks.length - s.design.clicks.length)
}
const pair = z
  .strictObject({
    id,
    viewport: z.tuple([dim, dim]),
    design: route,
    game: route,
    frame,
    storage: z.record(z.string(), z.string()).optional(),
    waitMs: z.int().min(0).max(30000).default(300),
    timeoutMs: z.int().min(1000).max(120000).default(15000),
    selectors: z.array(z.string().min(1)).max(200).optional(),
  })
  .superRefine((s, ctx) => {
    const designMs = designAdvance(s)
    if (designMs < 0 || designMs > 30000)
      ctx.addIssue({ code: 'custom', message: 'Design time must be between 0 and 30000 ms' })
    if (new URL(s.design.url).origin === new URL(s.game.url).origin)
      ctx.addIssue({ code: 'custom', message: 'Separate design and game origins required' })
  })
export const workflow = z
  .strictObject({
    version: z.literal(1),
    project: z
      .string()
      .regex(/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.json$/)
      .optional(),
    pairs: z.array(pair).min(1).max(100).optional(),
    maxFixes: z.int().min(0).max(3).default(2),
    changedPct: z.number().min(0).max(1).default(1),
  })
  .superRefine((v, ctx) => {
    if (!v.pairs && !v.project)
      ctx.addIssue({ code: 'custom', message: 'Specify project or pairs' })
    const names = (v.pairs ?? []).map((s) => s.id.toLowerCase())
    if (new Set(names).size !== names.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate pair' })
  })
export interface Settings {
  qa: string
  adapter?: string
  provider?: string
  env?: string
  model?: string
  submit?: boolean
  id?: string
}
type Config = z.infer<typeof workflow>
const read = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'))
const digest = async (file: string) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
const item = z.object({
  id,
  status: z.enum(['pass', 'fail', 'error']),
  frame: frame.extend({ boot: z.string().optional() }).optional(),
  coverage: z.string().optional(),
  failures: z.array(z.string()),
  changedPct: z.number().finite().nonnegative().optional(),
  mean: z.number().finite().nonnegative().optional(),
  peak: z.number().finite().nonnegative().optional(),
  auditStatus: z.string().optional(),
  runtimeErrors: z.number().optional(),
  error: z.string().optional(),
})
export function checkEvidence(raw: unknown, ids: string[], limit: number, reference = false) {
  const result = z.object({ items: z.array(item) }).parse(raw)
  if (result.items.length !== ids.length) throw Error('Incomplete suite')
  for (const [i, r] of result.items.entries()) {
    if (r.id !== ids[i] || r.status === 'error' || r.runtimeErrors !== 0)
      throw Error('Invalid capture: ' + r.id + ' ' + (r.error ?? ''))
    if (reference) {
      if (r.status !== 'pass' || r.auditStatus !== 'pass')
        throw Error('Design audit failed: ' + r.id)
      continue
    }
    if (
      r.coverage !== 'frame' ||
      r.changedPct === undefined ||
      r.mean === undefined ||
      r.peak === undefined
    )
      throw Error('Missing full-frame evidence: ' + r.id)
    if (
      r.status === 'pass' &&
      (r.auditStatus !== 'pass' || r.failures.length || r.changedPct > limit || r.mean > 1)
    )
      throw Error('Inconsistent evidence: ' + r.id)
  }
  return result.items
}

function verifyFrames(items: z.infer<typeof item>[], screens: { id: string }[]) {
  for (const [i, screen] of screens.entries()) {
    if ('frame' in screen && !isDeepStrictEqual(screen.frame, items[i].frame))
      throw Error('Missing or inconsistent QA frame receipt: ' + screen.id)
  }
}
function run(script: string, args: string[], allowDiff = false) {
  const result = spawnSync(process.execPath, [resolve(script), ...args], {
    stdio: 'inherit',
    timeout: 900000,
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !(allowDiff && result.status === 1))
    throw Error('Command failed: ' + script)
  return result.status
}
async function prepare(file: string, out: string, settings: Settings) {
  const spec = project.parse(await read(file))
  const urls = spec.screens.flatMap((s) => (s.target ? [s.target.url] : []))
  for (const url of urls) route.shape.url.parse(url)
  const planned = join(out, 'plan')
  await batch(file, planned, true)
  const queue = z
    .object({ screens: z.array(z.object({ id, jobs: z.array(id) })) })
    .parse(await read(join(planned, 'generation.json')))
  const missing = []
  for (const [i, row] of queue.screens.entries()) {
    const input = join(dirname(await realpath(join(dirname(file), spec.screens[i].file))), 'assets')
    for (const asset of row.jobs) {
      const dest = join(input, asset + '.png')
      const exists = async (path: string) => {
        try {
          await lstat(path)
          return true
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
          return false
        }
      }
      if (await exists(dest)) continue
      if (await exists(dest + '.task.json')) throw Error('Resolve outstanding receipt: ' + dest)
      missing.push({
        id: row.id + '.' + asset,
        asset,
        input,
        source: join(planned, row.id, 'source'),
      })
    }
  }
  const authorized = settings.id?.split(',') ?? []
  if (
    settings.submit &&
    (!settings.provider ||
      !missing.length ||
      missing.length !== authorized.length ||
      missing.some((x) => !authorized.includes(x.id)))
  )
    throw Error('Submit requires a provider and the exact list of missing screen.asset IDs')
  if (missing.length && !settings.provider)
    throw Error('Missing art: ' + missing.map((m) => m.id).join(','))
  for (const task of missing) {
    await mkdir(task.input, { recursive: true })
    const dir = await realpath(task.input)
    if (relative(dirname(file), dir).split(sep).includes('..')) throw Error('Assets escape project')
    generate(
      task.source,
      dir,
      [task.asset],
      settings.provider!,
      settings.env,
      false,
      settings.model,
    )
  }
  if (missing.length && !settings.submit)
    throw Error('Dry run complete. Missing art blocks delivery.')
  for (const task of missing)
    generate(
      task.source,
      task.input,
      [task.asset],
      settings.provider!,
      settings.env,
      true,
      settings.model,
    )
  const bundle = join(out, 'bundle')
  await batch(file, bundle)
  return bundle
}

async function freezePairs(config: Config, out: string, qa: string) {
  const pairs = config.pairs!
  const manifest = join(out, 'design.json')
  const base = (s: z.infer<typeof pair>, which: 'design' | 'game') => {
    const { boot, ...target } = s[which]
    return {
      id: s.id,
      viewport: s.viewport,
      storage: s.storage,
      waitMs: s.waitMs,
      timeoutMs: s.timeoutMs,
      ...target,
      frame: {
        ...s.frame,
        ...(boot ? { boot } : {}),
        advanceMs: which === 'design' ? designAdvance(s) : s.frame.advanceMs,
      },
    }
  }
  const design = pairs.map((s) => base(s, 'design'))
  await json(manifest, { screens: design })
  const folder = join(out, 'reference')
  run(qa, ['suite', manifest, folder])
  const evidence = checkEvidence(
    await read(join(folder, 'summary.json')),
    pairs.map((s) => s.id),
    1,
    true,
  )
  verifyFrames(evidence, design)
  return Promise.all(
    pairs.map(async (s) => {
      const reference = join(folder, s.id, 'render.png')
      return {
        ...base(s, 'game'),
        selectors: s.selectors,
        reference,
        referenceSha256: await digest(reference),
      }
    }),
  )
}

const compiled = z.object({
  screens: z
    .array(
      z
        .object({
          id,
          reference: z.string(),
          referenceSha256: z.string(),
          layout: z.string(),
          limits: z.object({ mean: z.number(), changedPct: z.number().optional() }),
        })
        .passthrough(),
    )
    .min(1),
})
export async function cycle(file: string, out: string, settings: Settings) {
  const config = workflow.parse(await read(file))
  if (!settings.qa) throw Error('Supply --qa PATH')
  await realpath(settings.qa)
  if (settings.adapter) await realpath(settings.adapter)
  if (!config.project && settings.submit) throw Error('No generation project')
  await mkdir(dirname(out), { recursive: true })
  await mkdir(out)
  const dir = await realpath(dirname(file))
  const projectFile = config.project ? await realpath(join(dir, config.project)) : undefined
  if (projectFile && relative(dir, projectFile).split(sep).includes('..'))
    throw Error('Project escapes workflow')
  if (
    projectFile &&
    !config.pairs &&
    project.parse(await read(projectFile)).screens.some((s) => !s.target)
  )
    throw Error('Every static screen requires a target')
  const bundle = projectFile ? await prepare(projectFile, out, settings) : undefined
  const screens = []
  if (bundle) {
    const targets = project.parse(await read(projectFile!)).screens.filter((s) => s.target)
    if (targets.length) {
      const result = compiled.parse(await read(join(bundle, 'game-suite.json')))
      for (const s of result.screens)
        screens.push({ ...s, reference: join(bundle, s.reference), layout: join(bundle, s.layout) })
    }
  }
  if (config.pairs) screens.push(...(await freezePairs(config, out, settings.qa)))
  const ids = screens.map((s) => s.id)
  if (
    !ids.length ||
    ids.length > 100 ||
    new Set(ids.map((k) => k.toLowerCase())).size !== ids.length
  )
    throw Error('Expected 1-100 unique targets')
  const manifest = join(out, 'suite.json')
  await json(manifest, {
    screens: screens.map((s) => ({
      ...s,
      exactSize: true,
      limits: {
        mean: Math.min(1, 'limits' in s ? s.limits.mean : 1),
        changedPct: Math.min(config.changedPct, 'limits' in s ? (s.limits.changedPct ?? 1) : 1),
      },
    })),
  })
  const files = [
    manifest,
    file,
    ...(projectFile ? [projectFile] : []),
    ...screens.flatMap((s) => [s.reference, ...('layout' in s ? [s.layout] : [])]),
  ]
  if (bundle) {
    const { screens: entries } = z
      .object({ screens: z.array(z.object({ id })) })
      .parse(await read(join(bundle, 'bundle.json')))
    for (const entry of entries) {
      for (const rel of ['agent.json', 'runtime.js', 'atlas/atlas.json'])
        files.push(join(bundle, entry.id, rel))
    }
  }
  const hashes = await Promise.all(files.map(digest))
  await json(
    join(out, 'frozen.json'),
    files.map((path, i) => ({ path, sha256: hashes[i] })),
  )
  const assertFrozen = async () => {
    for (const [i, f] of files.entries())
      if ((await digest(f)) !== hashes[i]) throw Error('Frozen input changed: ' + f)
  }
  const history = []
  const seen = new Set<string>()
  for (let n = 0; ; n++) {
    const round = join(out, 'round-' + n)
    if (settings.adapter) {
      const request = join(out, 'request-' + n + '.json')
      await json(request, {
        phase: n ? 'repair' : 'restore',
        bundle,
        attempt: n,
        prior: n ? join(out, 'round-' + (n - 1), 'summary.json') : null,
        ids,
      })
      run(settings.adapter, [request])
    }
    await assertFrozen()
    const code = run(settings.qa, ['suite', manifest, round], true)
    await assertFrozen()
    const items = checkEvidence(await read(join(round, 'summary.json')), ids, config.changedPct)
    verifyFrames(items, screens)
    const failed = items.filter((r) => r.status !== 'pass')
    if (!failed.length && code !== 0) throw Error('Suite exited unsuccessfully')
    const signature = JSON.stringify(failed.map((r) => [r.id, r.changedPct, r.mean, r.failures]))
    const state = !failed.length
      ? 'pass'
      : !settings.adapter
        ? 'awaiting-adapter'
        : seen.has(signature)
          ? 'stalled'
          : n >= config.maxFixes
            ? 'limit'
            : 'repair'
    seen.add(signature)
    history.push({
      round: n,
      state,
      passed: ids.length - failed.length,
      failed: failed.map((r) => r.id),
      worst: Math.max(...items.map((r) => r.changedPct!)),
    })
    await writeFile(
      join(out, 'cycle.json'),
      JSON.stringify({ state, total: ids.length, history }, null, 2) + '\n',
    )
    if (state === 'pass') return
    if (state !== 'repair') throw Error('Cycle blocked: ' + state)
  }
}
