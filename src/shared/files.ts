import { writeFile, realpath } from 'node:fs/promises'
import { join, dirname } from 'node:path'
export const json = (path: string, data: unknown) =>
  writeFile(path, JSON.stringify(data, null, 2) + '\n')
export async function local(folder: string, file: string) {
  const path = await realpath(join(folder, file))
  if (dirname(path) !== (await realpath(folder))) throw Error('Asset escapes input folder')
  return path
}
