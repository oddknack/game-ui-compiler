import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const version = 'v' + JSON.parse(await readFile('package.json', 'utf8')).version
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== version)
  throw Error('Version mismatch')
await mkdir('artifacts', { recursive: true })
const file = 'game-ui-compiler-' + version + '.tar.gz'
const path = 'artifacts/' + file
execFileSync('git', [
  'archive',
  '--format=tar.gz',
  '--prefix=game-ui-compiler/',
  '-o',
  path,
  'HEAD',
])
const entries = execFileSync('tar', ['tzf', path], { encoding: 'utf8' }).split('\n')
for (const name of ['LICENSE', 'src/cli.ts', 'pnpm-lock.yaml', 'README.md', 'README.zh-CN.md'])
  if (!entries.includes('game-ui-compiler/' + name)) throw Error('Missing ' + name)
await writeFile(
  'artifacts/SHA256SUMS',
  createHash('sha256')
    .update(await readFile(path))
    .digest('hex') +
    '  ' +
    file +
    '\n',
)
