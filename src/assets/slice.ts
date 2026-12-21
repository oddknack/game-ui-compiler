import { mkdir, readFile, realpath } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { json } from '../shared/files.js'
import { schema } from '../core/schema.js'

export const slices = z.strictObject({
  version: z.literal(1),
  sheets: z
    .array(
      z.strictObject({
        file: z.string().regex(/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(png|webp)$/),
        columns: z.int().min(1).max(200),
        ids: z.array(schema.shape.id).min(1).max(200),
        alpha: z.int().min(1).max(255).default(8),
        maxWidth: z.int().min(1).max(8192).optional(),
      }),
    )
    .min(1)
    .max(200),
})

// Find a transparent separator near each nominal boundary. A cut through
// painted pixels is a failed sheet, never a silently truncated sprite.
function gutters(ink: Uint8Array, count: number, file: string) {
  const step = ink.length / count
  const cuts = [0]
  for (let i = 1; i < count; i++) {
    const center = Math.round(i * step)
    let cut
    for (let d = 0; d <= step * 0.35 && cut === undefined; d++) {
      cut = [center - d, center + d].find((v) => v > cuts.at(-1)! && ink[v] === 0)
    }
    if (cut === undefined) throw Error('Missing transparent gutter ' + i + ' in ' + file)
    cuts.push(cut)
  }
  return [...cuts, ink.length]
}

export async function slice(file: string, out: string) {
  const manifest = slices.parse(JSON.parse(await readFile(file, 'utf8')))
  const root = await realpath(dirname(file))
  const names = manifest.sheets.flatMap((s) => s.ids.map((id) => id.toLowerCase()))
  if (names.length > 200 || new Set(names).size !== names.length)
    throw Error('Expected at most 200 unique sprite names')
  await mkdir(dirname(out), { recursive: true })
  await mkdir(out)
  const frames = []
  let total = 0
  for (const sheet of manifest.sheets) {
    const { columns, ids, alpha } = sheet
    const rows = ids.length / columns
    if (!Number.isInteger(rows)) throw Error('Incomplete grid ' + sheet.file)
    const path = await realpath(join(root, sheet.file))
    if (relative(root, path).split(sep).includes('..')) throw Error('Sheet escapes project')
    const {
      data,
      info: { width, height },
    } = await sharp(path, { limitInputPixels: 32_000_000 })
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    total += width * height
    if (total > 128_000_000) throw Error('Sheet budget exceeded')
    const ys = new Uint8Array(height)
    const xs = new Uint8Array(width)
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] >= alpha) ys[y] = xs[x] = 1
      }
    const horizontal = gutters(xs, columns, sheet.file)
    const vertical = gutters(ys, rows, sheet.file)
    for (const [i, id] of ids.entries()) {
      const col = i % columns,
        row = Math.floor(i / columns)
      let left = width,
        top = height,
        right = -1,
        bottom = -1
      for (let y = vertical[row]; y < vertical[row + 1]; y++)
        for (let x = horizontal[col]; x < horizontal[col + 1]; x++) {
          if (data[(y * width + x) * 4 + 3] < alpha) continue
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
      if (right < 0) throw Error('Empty sprite ' + id)
      const crop = { left, top, width: right - left + 1, height: bottom - top + 1 }
      const image = sharp(data, { raw: { width, height, channels: 4 } }).extract(crop)
      if (sheet.maxWidth) image.resize({ width: sheet.maxWidth, withoutEnlargement: true })
      const result = await image.png().toFile(join(out, id + '.png'))
      frames.push({
        id,
        source: sheet.file,
        box: [left, top, crop.width, crop.height],
        size: [result.width, result.height],
      })
    }
  }
  await json(join(out, 'slices.json'), { version: 1, frames })
}
