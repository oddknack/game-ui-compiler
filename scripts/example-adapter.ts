// Example binding for a dedicated local stage. Never copy previews or references.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'

const file = process.argv[2]
const { phase, bundle, prior } = JSON.parse(await readFile(file, 'utf8'))
const stage = join(dirname(file), 'stage')
const source = join(bundle, 'planet')
if (phase === 'restore') {
  await mkdir(stage)
  for (const entry of ['delivery', 'runtime.js', 'agent.json'])
    await cp(join(source, entry), join(stage, entry), { recursive: true })
  await writeFile(join(stage, 'fix.css'), '')
  await writeFile(
    join(stage, 'index.html'),
    `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
 <style>body{margin:0;overflow:hidden;background:#090919}</style>
 <link rel="stylesheet" href="/host.css"><link rel="stylesheet" href="/fix.css">
 <script type="module">
 import {createStage} from './runtime.js'
 const data = await (await fetch('./agent.json')).json()
 const files = await (await fetch('./delivery/files.json')).json()
 const ui=createStage(data,id=>'./delivery/'+files[id])
 document.body.append(ui.stage)
 const resize=()=>ui.fit(innerWidth,innerHeight)
 resize()
 addEventListener('resize',resize)
 </script><body>`,
  )
} else if (phase === 'repair') {
  // A host rule can override the absolute position of a layer. Restore only
  // reported nodes at their design coordinates. Leave unknown defects blocked.
  const { items } = JSON.parse(await readFile(prior, 'utf8'))
  const { layers } = JSON.parse(await readFile(join(stage, 'agent.json'), 'utf8'))
  const fixes = new Set<string>()
  for (const item of items)
    for (const issue of item.failures) {
      if (!issue.startsWith('layout:')) continue
      for (const layer of layers)
        if (issue === 'layout:' + layer.id) {
          fixes.add(
            `[data-screen="planet"] [data-layer="${layer.id}"]{left:${layer.x}px!important;top:${layer.y}px!important}`,
          )
        }
    }
  if (!fixes.size) throw Error('No known geometry fix')
  await writeFile(join(stage, 'fix.css'), [...fixes].join('\n'))
} else throw Error('Unknown phase')
