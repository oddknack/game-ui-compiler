import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { json } from '../src/shared/files.js'

const [qa, dir] = process.argv.slice(2)
if (!qa || !dir) throw Error('Specify the QA CLI and a fresh output directory')
const base = resolve(dir)
await mkdir(base)
await copyFile('examples/art.json', join(base, 'screen.json'))
const out = join(base, 'run')
const server = createServer(async (req, res) => {
  try {
    const path = req.url === '/' ? '/index.html' : (req.url ?? '')
    const mime: Record<string, string> = {
      '/index.html': 'text/html',
      '/runtime.js': 'text/javascript',
      '/agent.json': 'application/json',
      '/delivery/files.json': 'application/json',
      '/delivery/moon.png': 'image/png',
      '/host.css': 'text/css',
      '/fix.css': 'text/css',
    }
    if (!Object.hasOwn(mime, path)) return void res.writeHead(404).end()
    // Supply a legacy skin that moves the orb. The adapter has no access to this rule.
    const content =
      path === '/host.css'
        ? '[data-layer="orb"]{left:18px!important}'
        : await readFile(join(out, 'stage', path))
    res.writeHead(200, { 'Content-Type': mime[path], 'Cache-Control': 'no-store' }).end(content)
  } catch {
    res.writeHead(500).end()
  }
})
await new Promise<void>((done, reject) => server.on('error', reject).listen(0, '127.0.0.1', done))
try {
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('No local endpoint')
  const target = {
    url: 'http://127.0.0.1:' + addr.port,
    ready: '[data-screen="planet"]',
    viewports: [
      [360, 640],
      [390, 845],
    ],
  }
  await json(join(base, 'project.json'), { version: 1, screens: [{ file: 'screen.json', target }] })
  const workflow = join(base, 'workflow.json')
  await json(workflow, { version: 1, project: 'project.json', maxFixes: 1 })
  await new Promise<void>((done, reject) => {
    const child = spawn(
      process.execPath,
      [
        '.build/src/cli.js',
        'cycle',
        workflow,
        out,
        '--qa',
        qa,
        '--adapter',
        join(import.meta.dirname, 'example-adapter.ts'),
        '--provider',
        join(import.meta.dirname, 'example-provider.ts'),
        '--submit',
        '--id',
        'planet.moon',
      ],
      { stdio: 'inherit' },
    )
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? done() : reject(Error('Cycle exited ' + code))))
  })
  const r = JSON.parse(await readFile(join(out, 'cycle.json'), 'utf8'))
  if (r.history.length !== 2 || r.history[0].failed.length !== 2 || r.state !== 'pass')
    throw Error('Expected detection followed by repair')
} finally {
  server.close()
}
