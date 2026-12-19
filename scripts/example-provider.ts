// Offline integration fixture. The provider only accepts the example moon job.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const args = process.argv.slice(2)
function arg(flag: string) {
  const i = args.indexOf(flag)
  if (i < 0 || !args[i + 1]) throw Error('Missing ' + flag)
  return args[i + 1]
}
const { jobs } = JSON.parse(await readFile(arg('--jobs'), 'utf8'))
if (
  arg('--ids') !== 'moon' ||
  jobs.length !== 1 ||
  jobs[0].id !== 'moon' ||
  jobs[0].size !== '1024x1024'
)
  throw Error('Unexpected example job')
if (!args.includes('--dry-run')) {
  const svg =
    '<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg"><circle cx="512" cy="512" r="480" fill="#58d9bf"/><circle cx="380" cy="360" r="90" fill="#b2fff2"/></svg>'
  await writeFile(
    join(arg('--folder'), 'moon.png'),
    await sharp(Buffer.from(svg)).png().toBuffer(),
    { flag: 'wx' },
  )
}
