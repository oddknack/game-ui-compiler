import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, relative, sep } from 'node:path'
import { z } from 'zod'
import { batch, project } from './batch.js'
import { generate } from '../compiler/plan.js'
import { json } from '../shared/files.js'

import { pair, id, route, designAdvance, workflow } from './workflow.js'
import { verifyFrames, checkEvidence } from './evidence.js'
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
