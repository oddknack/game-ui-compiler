#!/usr/bin/env bun
import { cycle } from './pipeline/cycle.js'
import { workflow } from './pipeline/workflow.js'
import { bake } from './assets/bake.js'
import { slice, slices } from './assets/slice.js'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { schema, parse } from './core/schema.js'
import { generate, plan } from './compiler/plan.js'
import { batch, project, restore } from './pipeline/batch.js'
import { atlasSchema } from './assets/atlas.js'
import { build, inspect } from './compiler/render.js'
async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      qa: { type: 'string' },
      adapter: { type: 'string' },
      provider: { type: 'string' },
      env: { type: 'string' },
      submit: { type: 'boolean' },
      'plan-only': { type: 'boolean' },
      model: { type: 'string' },
      id: { type: 'string' },
      help: { type: 'boolean' },
    },
  })
  const [command, file, dir] = positionals
  if (values.help) {
    console.log(
      'game-ui-compiler schema [project|atlas|slices|workflow] | cycle WORKFLOW OUTPUT --qa PATH [--adapter PATH] | bake SCREEN OUTPUT | slice MANIFEST OUTPUT | batch PROJECT OUTPUT [--plan-only] | unpack ATLAS OUTPUT | plan|build|generate SCREEN OUTPUT [--provider PATH --env PATH --model NAME --id ID --submit]',
    )
    return
  }
  if (values['plan-only'] && command !== 'batch') throw Error('--plan-only requires batch')
  if (command === 'cycle' && file && dir && positionals.length === 3) {
    if (!values.qa) throw Error('Supply --qa PATH')
    return cycle(resolve(file), resolve(dir), { ...values, qa: values.qa })
  }
  if (values.submit && command !== 'generate') throw Error('--submit requires generate')
  if ((command === 'batch' || command === 'unpack') && file && dir && positionals.length === 3) {
    if (command === 'batch') await batch(resolve(file), resolve(dir), values['plan-only'])
    else await restore(resolve(file), resolve(dir))
    return
  }
  if (command === 'bake' && file && dir && positionals.length === 3)
    return bake(resolve(file), resolve(dir))
  if (command === 'slice' && file && dir && positionals.length === 3)
    return slice(resolve(file), resolve(dir))
  if (command === 'schema') {
    if (
      dir ||
      (file && file !== 'project' && file !== 'atlas' && file !== 'slices' && file !== 'workflow')
    )
      throw Error('Use schema [project|atlas|slices|workflow]')
    console.log(
      JSON.stringify(
        z.toJSONSchema(
          file === 'workflow'
            ? workflow
            : file === 'project'
              ? project
              : file === 'atlas'
                ? atlasSchema
                : file === 'slices'
                  ? slices
                  : schema,
        ),
        null,
        2,
      ),
    )
    return
  }
  if (
    !file ||
    !dir ||
    positionals.length !== 3 ||
    !['build', 'plan', 'generate'].includes(command ?? '')
  )
    throw Error('Use --help for usage')
  const p = parse(JSON.parse(await readFile(file, 'utf8')))
  const input = resolve(dirname(file), 'assets'),
    out = resolve(dir)
  const jobs = await plan(p, input, out)
  if (command === 'build') await build(p, input, out)
  if (command === 'generate') {
    if (!values.provider) throw Error('Missing --provider')
    const ids = jobs.filter((j) => !values.id || values.id === j.id).map((j) => j.id)
    if (values.submit && (!values.id || ids.length !== 1))
      throw Error('Submit one explicit --id at a time')
    generate(out, input, ids, values.provider, values.env, !!values.submit, values.model)
    if (values.submit)
      await inspect(input, {
        ...p,
        screen: { ...p.screen, assets: p.screen.assets.filter((a) => ids.includes(a.id)) },
      })
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
