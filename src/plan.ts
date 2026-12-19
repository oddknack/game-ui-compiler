import { handoff } from './handoff.js'
import { realpathSync } from 'node:fs'
import { mkdir, writeFile, copyFile, realpath } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import type { Plan } from './schema.js'
export const json = (path: string, data: unknown) =>
  writeFile(path, JSON.stringify(data, null, 2) + '\n')
export async function local(folder: string, file: string) {
  const path = await realpath(join(folder, file))
  if (dirname(path) !== (await realpath(folder))) throw Error('Asset escapes input folder')
  return path
}
export async function plan({ screen: s, layout, options }: Plan, input: string, out: string) {
  await mkdir(join(out, 'jobs'), { recursive: true })
  await mkdir(join(out, 'refs'), { recursive: true })
  const jobs = s.assets
    .filter((a) => a.prompt)
    .map((a) => {
      const slots = layout.elements
        .filter((_, i) => s.elements[i].asset === a.id)
        .map((e) => e.id + ' [' + e.box.join(',') + ']')
      return {
        kind: 'image',
        id: a.id,
        status: 'todo',
        size: a.size!.join('x'),
        transparent: a.transparent ?? false,
        refs: a.refs?.map((f) => 'refs/' + f) ?? [],
        prompt: [
          s.style,
          a.prompt,
          'Layout context only: canvas ' +
            s.designSize.join('x') +
            '; slots [x,y,width,height]: ' +
            slots.join('; ') +
            '. Render only the isolated asset, without layout guides or other controls.',
        ]
          .filter(Boolean)
          .join('\n'),
      }
    })
  for (const f of new Set(s.assets.flatMap((a) => a.refs ?? [])))
    await copyFile(await local(input, f), join(out, 'refs', f))
  await json(join(out, 'jobs/images.json'), { jobs })
  await json(join(out, 'agent.json'), handoff({ screen: s, layout, options }))
  await json(join(out, 'layout.json'), layout)
  await json(join(out, 'qa.json'), options)
  await json(join(out, 'assets.json'), s.assets)
  const [w, h] = s.designSize
  const svg = layout.elements
    .map(({ id, box: [x, y, width, height] }, i) => {
      const r = s.elements[i].circle ? width / 2 : 0
      return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${r}" stroke="#68efd2" fill="#68efd2" fill-opacity=".05"/><text x="${x + 2}" y="${y + Math.min(16, height)}" fill="white" font-size="${Math.min(14, width / id.length)}">${id}</text>`
    })
    .join('')
  await writeFile(
    join(out, 'wireframe.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="#121a32"/>${svg}</svg>`,
  )
  return jobs
}
export function generate(
  out: string,
  input: string,
  ids: string[],
  provider: string,
  env: string | undefined,
  submit: boolean,
  model?: string,
) {
  if (!ids.length) throw Error('No generated assets')
  const args = [
    realpathSync(provider),
    '--jobs',
    join(out, 'jobs/images.json'),
    '--folder',
    input,
    '--ids',
    ids.join(','),
    '--use-refs',
    '--max-images',
    String(ids.length),
    '--concurrency',
    '1',
  ]
  if (!submit) args.push('--dry-run')
  if (env) args.push('--env-file', resolve(env))
  if (model) args.push('--model', model)
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error('Provider failed; retain receipts and inspect before retry')
}
