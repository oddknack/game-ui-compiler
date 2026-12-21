import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { parse, type Screen } from '../core/schema.js'
import { json, local } from '../shared/files.js'

// Assemble one panel at 2x before compositing it into the screen. This keeps
// browser rounding at fractional scales from opening seams between patches.
export async function bake(file: string, out: string) {
  const { screen } = parse(JSON.parse(await readFile(file, 'utf8')))
  const input = join(dirname(file), 'assets')
  const assets = join(out, 'assets')
  const sources = new Map(screen.assets.map((a) => [a.id, a]))
  const compiled = new Map<string, Screen['assets'][number]>()
  const panels = new Map<string, string>()
  let pixels = 0
  await mkdir(dirname(out), { recursive: true })
  await mkdir(out)
  await mkdir(assets)
  for (const e of screen.elements) {
    if (!e.slice || !e.asset) continue
    const src = sources.get(e.asset)!
    const [, , w, h] = e.box
    const scale = e.sliceScale ?? 1
    const width = 2 * w,
      height = 2 * h
    const key = JSON.stringify([e.asset, w, h, e.slice, scale])
    let id = panels.get(key)
    if (!id) {
      id = 'panel' + panels.size
      if (
        screen.assets.some((a) => a.id.toLowerCase() === id || a.file.toLowerCase() === id + '.png')
      )
        throw Error('Reserved panel name ' + id)
      pixels += width * height
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width > 8192 ||
        height > 8192 ||
        width * height > 32_000_000 ||
        pixels > 128_000_000
      )
        throw Error('Invalid baked panel size ' + e.id)
      const image = sharp(await local(input, src.file), { limitInputPixels: 32_000_000 })
      const meta = await image.metadata()
      const [t, r, b, l] = e.slice
      const edge = (n: number) => Math.round(n * scale * 2)
      const x = [0, l, meta.width - r, meta.width],
        y = [0, t, meta.height - b, meta.height]
      const u = [0, edge(l), width - edge(r), width],
        v = [0, edge(t), height - edge(b), height]
      const tiles = []
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < 3; i++) {
          const crop = { left: x[i], top: y[j], width: x[i + 1] - x[i], height: y[j + 1] - y[j] }
          const tw = u[i + 1] - u[i],
            th = v[j + 1] - v[j]
          if (Math.min(tw, th, crop.width, crop.height) < 1) throw Error('Empty slice ' + e.id)
          const input = await image
            .clone()
            .extract(crop)
            .resize(tw, th, { fit: 'fill' })
            .png()
            .toBuffer()
          tiles.push({ input, left: u[i], top: v[j] })
        }
      const name = id + '.png'
      await sharp({ create: { width, height, channels: 4, background: '#00000000' } })
        .composite(tiles)
        .png()
        .toFile(join(assets, name))
      compiled.set(id, { id, file: name, size: [width, height] })
      panels.set(key, id)
    }
    e.asset = id
    delete e.slice
    delete e.sliceScale
  }
  for (const a of screen.assets) {
    if (!screen.elements.some((e) => e.asset === a.id)) continue
    compiled.set(a.id, a)
    await copyFile(await local(input, a.file), join(assets, a.file))
  }
  for (const f of screen.fonts ?? [])
    await copyFile(await local(input, f.file), join(assets, f.file))
  screen.assets = [...compiled.values()]
  await json(join(out, 'screen.json'), parse(screen).screen)
}
