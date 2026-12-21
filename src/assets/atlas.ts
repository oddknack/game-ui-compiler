import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { json, local } from '../shared/files.js'
import { parse, schema, type Plan } from '../core/schema.js'

const dim = z.int().min(1).max(8192)
const frame = z.strictObject({
  id: z.string(),
  box: z.tuple([z.int().nonnegative(), z.int().nonnegative(), dim, dim]),
  rgbaSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
})
export const atlasSchema = z.strictObject({
  version: z.literal(1),
  screen: schema,
  sheets: z
    .array(
      z.strictObject({
        file: z.string().regex(/^[A-Za-z0-9_-]+\.png$/),
        size: z.tuple([dim, dim]),
        frames: z.array(frame).min(1).max(200),
      }),
    )
    .max(200),
})
type Atlas = z.infer<typeof atlasSchema>
type Sheet = Atlas['sheets'][number]
type Frame = z.infer<typeof frame>
const digest = (raw: Buffer) => createHash('sha256').update(raw).digest('hex')
const pixels = 32_000_000

function validate(atlas: Atlas) {
  const p = parse(atlas.screen)
  const remaining = new Map(p.screen.assets.map((a) => [a.id, a]))
  const files = new Set<string>()
  let total = 0
  for (const sheet of atlas.sheets) {
    const [w, h] = sheet.size
    total += w * h
    if (w * h > pixels || total > 128_000_000) throw Error('Atlas exceeds pixel budget')
    if (files.has(sheet.file.toLowerCase())) throw Error('Duplicate sheet: ' + sheet.file)
    files.add(sheet.file.toLowerCase())
    for (const [i, f] of sheet.frames.entries()) {
      const a = remaining.get(f.id)
      if (!a) throw Error('Unknown or duplicate frame: ' + f.id)
      const [x, y, width, height] = f.box
      if (
        a.file !== a.id + '.png' ||
        a.prompt ||
        a.refs ||
        a.size?.[0] !== width ||
        a.size[1] !== height
      )
        throw Error('Frame must match runtime PNG declaration: ' + f.id)
      if (x + width > w || y + height > h) throw Error('Frame outside sheet: ' + f.id)
      for (const prev of sheet.frames.slice(0, i)) {
        const [l, t, r, b] = prev.box
        if (x < l + r && l < x + width && y < t + b && t < y + height)
          throw Error('Overlapping frames: ' + prev.id + ' and ' + f.id)
      }
      remaining.delete(f.id)
    }
  }
  if (remaining.size) throw Error('Missing frames: ' + [...remaining.keys()].join(', '))
  return p
}

// Copy straight RGBA bytes. Compositing onto an empty sheet can round colors
// in semitransparent pixels and break a lossless round trip.
function blit(
  src: Buffer,
  sw: number,
  sx: number,
  sy: number,
  dst: Buffer,
  dw: number,
  dx: number,
  dy: number,
  w: number,
  h: number,
) {
  for (let row = 0; row < h; row++) {
    const from = ((sy + row) * sw + sx) * 4
    src.copy(dst, ((dy + row) * dw + dx) * 4, from, from + w * 4)
  }
}
function raster(raw: Buffer, width: number, height: number) {
  return sharp(raw, { raw: { width, height, channels: 4 } }).png()
}
async function readRaster(path: string, width: number, height: number, pngOnly = false) {
  const image = sharp(path, { limitInputPixels: pixels })
  const meta = await image.metadata()
  if (
    (pngOnly && meta.format !== 'png') ||
    meta.width !== width ||
    meta.height !== height ||
    (meta.pages ?? 1) > 1 ||
    (meta.orientation ?? 1) !== 1
  )
    throw Error('Expected a single oriented raster matching declared dimensions: ' + path)
  return image.toColourspace('srgb').ensureAlpha().raw().toBuffer()
}

export async function pack(p: Plan, input: string, out: string, edge = 4096) {
  const sizes = await Promise.all(
    p.screen.assets.map(async (a) => {
      const file = await local(input, a.file)
      const { width, height, format } = await sharp(file, { limitInputPixels: pixels }).metadata()
      if (
        !['png', 'jpeg', 'webp'].includes(format) ||
        (a.size && (a.size[0] !== width || a.size[1] !== height))
      )
        throw Error('Invalid source: ' + a.id)
      return { id: a.id, file, width, height, transparent: a.transparent }
    }),
  )
  const screen = {
    ...p.screen,
    assets: sizes.map((a) => ({
      id: a.id,
      file: a.id + '.png',
      size: [a.width, a.height] as [number, number],
      transparent: a.transparent,
    })),
  }
  const sheets: Sheet[] = []
  const sorted = [...sizes].sort((a, b) => b.height - a.height || b.width - a.width)
  let sheet: Sheet | undefined,
    x = 0,
    y = 0,
    row = 0
  for (const a of sorted) {
    const { width: w, height: h } = a
    if (x + w > edge) {
      x = 0
      y += row + 2
      row = 0
    }
    if (!sheet || y + h > edge || w > edge || sheet.size[0] > edge) {
      x = 0
      y = 0
      row = 0
      sheet = { file: 'sheet-' + (sheets.length + 1) + '.png', size: [0, 0], frames: [] }
      sheets.push(sheet)
    }
    sheet.frames.push({ id: a.id, box: [x, y, w, h] })
    sheet.size = [Math.max(sheet.size[0], x + w), Math.max(sheet.size[1], y + h)]
    row = Math.max(row, h)
    x += w + 2
  }
  const atlas = atlasSchema.parse({ version: 1, screen, sheets })
  validate(atlas)
  await mkdir(out, { recursive: true })
  for (const sheet of atlas.sheets) {
    const [w, h] = sheet.size
    const raw = Buffer.alloc(w * h * 4)
    for (const f of sheet.frames) {
      const a = sizes.find((a) => a.id === f.id)!
      const bytes = await readRaster(a.file, a.width, a.height)
      f.rgbaSha256 = digest(bytes)
      blit(bytes, a.width, 0, 0, raw, w, f.box[0], f.box[1], a.width, a.height)
    }
    await raster(raw, w, h).toFile(join(out, sheet.file))
  }
  for (const font of p.screen.fonts ?? [])
    await copyFile(await local(input, font.file), join(out, font.file))
  await json(join(out, 'atlas.json'), atlas)
  return atlas
}

export async function unpack(file: string, out: string) {
  const atlas = atlasSchema.parse(JSON.parse(await readFile(file, 'utf8')))
  const p = validate(atlas)
  const assets = join(out, 'assets')
  await mkdir(assets, { recursive: true })
  const checks: Frame[] = []
  for (const sheet of atlas.sheets) {
    const [w, h] = sheet.size
    const source = await readRaster(await local(dirname(file), sheet.file), w, h, true)
    for (const f of sheet.frames) {
      const [x, y, width, height] = f.box
      const bytes = Buffer.alloc(width * height * 4)
      blit(source, w, x, y, bytes, width, 0, 0, width, height)
      const hash = digest(bytes)
      if (f.rgbaSha256 && hash !== f.rgbaSha256) throw Error('Changed sprite pixels: ' + f.id)
      await writeFile(join(assets, f.id + '.png'), await raster(bytes, width, height).toBuffer(), {
        flag: 'wx',
      })
      checks.push({ ...f, rgbaSha256: hash })
    }
  }
  for (const f of p.screen.fonts ?? [])
    await copyFile(await local(dirname(file), f.file), join(assets, f.file))
  await json(join(out, 'screen.json'), p.screen)
  await json(join(out, 'slices.json'), checks)
  return p
}
