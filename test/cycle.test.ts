import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkEvidence } from '../src/pipeline/evidence.js'
import { cycle } from '../src/pipeline/cycle.js'
import { workflow } from '../src/pipeline/workflow.js'
import { json } from '../src/shared/files.js'

const pair = {
  id: 'map',
  viewport: [320, 480],
  design: { url: 'http://localhost:4100', ready: 'main' },
  game: { url: 'http://localhost:4200', ready: 'main', clicks: ['button'] },
  frame: { epochMs: 1800000000000, seed: 1, advanceMs: 300, stepMs: 50 },
}
const row = {
  id: 'map',
  status: 'pass',
  coverage: 'frame',
  failures: [],
  auditStatus: 'pass',
  runtimeErrors: 0,
  changedPct: 0,
  mean: 0,
  peak: 0,
}
test('frame workflows require independent local inputs, valid timing and bounded budgets', () => {
  const config = { version: 1, pairs: [pair] }
  assert.equal(workflow.parse(config).changedPct, 1)
  for (const bad of [
    { pairs: [] },
    { pairs: [pair, pair] },
    { maxFixes: 4 },
    { changedPct: 1.01 },
    { project: '../project.json' },
    { adapter: 'untrusted' },
  ]) {
    assert.throws(() => workflow.parse({ ...config, ...bad }))
  }
  for (const bad of [
    { design: pair.game },
    { game: { ...pair.game, url: 'https://example.org' } },
    { frame: { ...pair.frame, advanceMs: 30000 } },
    { ignore: [[0, 0, 2, 2]] },
  ]) {
    assert.throws(() => workflow.parse({ ...config, pairs: [{ ...pair, ...bad }] }))
  }
})
test('partial coverage, missing captures and implausible green reports block acceptance', () => {
  assert.equal(checkEvidence({ items: [row] }, ['map'], 1).length, 1)
  assert.throws(() => checkEvidence({ items: [] }, ['map'], 1))
  for (const v of [
    { id: 'wrong' },
    { runtimeErrors: 1 },
    { coverage: 'partial' },
    { mean: 2 },
    { auditStatus: 'fail' },
    { changedPct: 1.1 },
    { peak: undefined },
    { status: 'error' },
  ]) {
    assert.throws(() => checkEvidence({ items: [{ ...row, ...v }] }, ['map'], 1))
  }
})
test('the runner verifies frozen inputs and receipts, stops stalled repairs and preserves earlier evidence', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cycle-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'workflow.json'),
    qa = join(dir, 'qa.mjs'),
    adapter = join(dir, 'adapter.mjs')
  await json(file, { version: 1, pairs: [pair] })
  const runner = `import fs from 'node:fs'
 const [,,cmd,file,out]=process.argv
 const screen=JSON.parse(fs.readFileSync(file)).screens[0]
 if(cmd!=='suite'||screen.frame.advanceMs!==(screen.reference?300:350))throw Error('Unmatched frame')
 const row={...${JSON.stringify(row)},frame:screen.frame}
 fs.mkdirSync(out+'/map',{recursive:true})
 if(!screen.reference)fs.writeFileSync(out+'/map/render.png','fixed')
 else {row.status='fail';row.changedPct=2;process.exitCode=1}
 fs.writeFileSync(out+'/summary.json',JSON.stringify({items:[row]}))`
  await writeFile(qa, runner)
  await writeFile(adapter, '')
  const run = (key: string) => cycle(file, join(dir, key), { qa, adapter })
  await assert.rejects(run('repeat'), /stalled/)
  const history = JSON.parse(await readFile(join(dir, 'repeat/cycle.json'), 'utf8')).history
  assert.deepEqual(
    history.map((v: { state: string }) => v.state),
    ['repair', 'stalled'],
  )
  await assert.rejects(run('repeat'), /EEXIST/)
  await json(file, { version: 1, pairs: [pair], maxFixes: 0 })
  await assert.rejects(run('limit'), /limit/)
  await assert.rejects(cycle(file, join(dir, 'no-fix'), { qa }), /awaiting-adapter/)
  await writeFile(
    adapter,
    `import fs from 'node:fs';import path from 'node:path'
 fs.writeFileSync(path.join(path.dirname(process.argv[2]),'reference/map/render.png'),'changed')`,
  )
  await assert.rejects(run('tamper'), /Frozen input changed/)
  await writeFile(qa, runner.replace('frame:screen.frame', 'frame:undefined'))
  await assert.rejects(run('old'), /frame receipt/)
})
test('generation checks approved IDs before calling a provider', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'approval-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'workflow.json')
  await json(file, { version: 1, project: 'project.json', pairs: [pair] })
  await json(join(dir, 'project.json'), { version: 1, screens: [{ file: 'art.json' }] })
  await writeFile(join(dir, 'art.json'), await readFile('examples/art.json'))
  const options = {
    qa: process.execPath,
    provider: join(dir, 'missing'),
    submit: true,
    id: 'planet.sun',
  }
  await assert.rejects(cycle(file, join(dir, 'out'), options), /exact list/)
})
