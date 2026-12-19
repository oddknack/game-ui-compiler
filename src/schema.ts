import { check, contract, typography } from './contract.js'
import { z } from 'zod'
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/)
const dim = z.int().min(1).max(8192)
const color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/)
const file = z.string().regex(/^[a-zA-Z0-9_-]+\.(png|webp|jpg|jpeg)$/)
const asset = z.strictObject({
  id,
  file,
  prompt: z.string().trim().min(1).optional(),
  size: z.tuple([dim, dim]).optional(),
  transparent: z.boolean().optional(),
  refs: z.array(file).max(8).optional(),
})
const node = z.strictObject({
  id,
  parent: id.optional(),
  role: z.enum([
    'button',
    'text',
    'title',
    'panel',
    'icon',
    'stage',
    'badge',
    'card',
    'row',
    'header',
  ]),
  box: z.tuple([
    z.number().nonnegative(),
    z.number().nonnegative(),
    z.number().min(1),
    z.number().min(1),
  ]),
  z: z.int().min(0).max(999).optional(),
  asset: id.optional(),
  fit: z.enum(['contain', 'cover']).optional(),
  sliceScale: z.number().positive().max(16).optional(),
  slice: z.tuple([dim, dim, dim, dim]).optional(),
  circle: z.boolean().optional(),
  radius: z.number().nonnegative().optional(),
  fill: color.optional(),
  text: z.string().max(500).optional(),
  color: color.optional(),
  fontSize: dim.optional(),
  font: id.optional(),
  fontWeight: z.int().min(1).max(1000).optional(),
  letterSpacing: z.number().min(-20).max(200).optional(),
  checks: z.array(check).max(32).optional(),
  avoidOverlapWith: z.array(id).min(1).max(199).optional(),
  stroke: color.optional(),
  strokeWidth: z.number().min(0).max(40).optional(),
  shadow: color.optional(),
  action: id.optional(),
})
export const schema = z.strictObject({
  version: z.literal(1),
  id,
  designSize: z.tuple([dim, dim]),
  background: color,
  style: z.string().max(3000).optional(),
  fonts: z
    .array(
      z.strictObject({
        id,
        file: z.string().regex(/^[a-zA-Z0-9_-]+\.woff2$/),
        weight: z.int().min(1).max(1000),
      }),
    )
    .max(12)
    .optional(),
  assets: z.array(asset).max(200),
  elements: z.array(node).min(1).max(200),
})
export type Screen = z.infer<typeof schema>
export type Element = Screen['elements'][number]
export function parse(raw: unknown) {
  const s = schema.parse(raw)
  const files = new Set<string>(),
    assets = new Set<string>()
  for (const a of s.assets) {
    if (assets.has(a.id) || files.has(a.file.toLowerCase())) throw Error('Duplicate asset ' + a.id)
    if (
      a.prompt &&
      a.size &&
      (a.size.some((n) => n < 64 || n > 3840 || n % 16 !== 0) ||
        Math.max(...a.size) > 3 * Math.min(...a.size))
    )
      throw Error('Unsupported generation size: ' + a.id)
    if (a.prompt && (!a.size || a.file !== a.id + '.png'))
      throw Error('Generated assets require size and <id>.png: ' + a.id)
    files.add(a.file.toLowerCase())
    assets.add(a.id)
  }
  const fonts = new Map<string, number>()
  for (const f of s.fonts ?? []) {
    if (fonts.has(f.id) || files.has(f.file.toLowerCase())) throw Error('Duplicate font: ' + f.id)
    files.add(f.file.toLowerCase())
    fonts.set(f.id, f.weight)
  }
  const boxes = new Map<string, Element['box']>()
  for (const e of s.elements) {
    if (e.font) {
      const weight = fonts.get(e.font)
      if (!weight || (e.fontWeight !== undefined && e.fontWeight !== weight))
        throw Error('Missing font or wrong face weight: ' + e.id)
      e.fontWeight = weight
    }
    const parent = e.parent ? boxes.get(e.parent) : [0, 0, ...s.designSize]
    if (!parent || boxes.has(e.id)) throw Error('Duplicate id or missing earlier parent: ' + e.id)
    const [x, y, w, h] = e.box
    if (x + w > parent[2] + 1e-6 || y + h > parent[3] + 1e-6) throw Error('Outside parent: ' + e.id)
    if (e.circle && w !== h) throw Error('Non-square circle: ' + e.id)
    if (e.asset && !assets.has(e.asset)) throw Error('Unknown asset: ' + e.id)
    if (e.sliceScale !== undefined && !e.slice) throw Error('Missing source slice: ' + e.id)
    const scale = e.sliceScale ?? 1
    if (
      e.slice &&
      (!e.asset ||
        e.fit ||
        (e.slice[1] + e.slice[3]) * scale >= w ||
        (e.slice[0] + e.slice[2]) * scale >= h)
    )
      throw Error('Invalid slice: ' + e.id)
    if (e.action && e.role !== 'button') throw Error('Action requires button: ' + e.id)
    boxes.set(e.id, [parent[0] + x, parent[1] + y, w, h])
  }
  return {
    screen: s,
    options: contract(s, boxes),
    layout: {
      id: s.id,
      designSize: s.designSize,
      tolerancePx: 1,
      elements: s.elements.map((e) => {
        const expected = typography(e)
        return {
          id: e.id,
          ...(e.avoidOverlapWith ? { avoidOverlapWith: e.avoidOverlapWith } : {}),
          ...(e.text !== undefined ? { noOverflow: 'both' as const } : {}),
          ...(expected ? { typography: expected } : {}),
          role: e.role,
          selector: '#ui-' + e.id,
          box: boxes.get(e.id)!,
        }
      }),
    },
  }
}
export type Plan = ReturnType<typeof parse>
