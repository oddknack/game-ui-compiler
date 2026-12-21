import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { json } from '../shared/files.js'
import type { Screen } from '../core/schema.js'

// Only use this on PNGs emitted by unpack(), never on arbitrary source paths.
// In Chromium, a lossless WebP can still round premultiplied colors differently
// from a PNG. Keep every partially transparent source in its reference codec.
export async function deliver(screen: Screen, dir: string) {
  const dest = join(dir, 'delivery')
  await mkdir(dest)
  const files: Record<string, string> = Object.create(null)
  for (const asset of screen.assets) {
    const path = join(dir, 'assets', asset.id + '.png')
    const image = sharp(path, { limitInputPixels: 32_000_000 })
    const { isOpaque } = await image.stats()
    const name = asset.id + (isOpaque ? '.webp' : '.png')
    if (isOpaque) await image.webp({ lossless: true }).toFile(join(dest, name))
    else await copyFile(path, join(dest, name))
    files[asset.id] = name
  }
  await json(join(dest, 'files.json'), files)
}
