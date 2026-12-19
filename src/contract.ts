import { z } from 'zod'
import type { Element, Screen } from './schema.js'

const threshold = z.int().min(1).max(255).optional()
const base = {
  limit: z.number().min(0).max(100),
  region: z
    .tuple([
      z.number().nonnegative(),
      z.number().nonnegative(),
      z.number().min(1),
      z.number().min(1),
    ])
    .optional(),
}
export const check = z.discriminatedUnion('kind', [
  z.strictObject({ ...base, kind: z.literal('pixels') }),
  z.strictObject({
    ...base,
    kind: z.literal('contour'),
    threshold,
    tolerancePx: z.int().min(0).max(8).optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal('font-weight'),
    threshold,
    ink: z.enum(['light', 'dark']).optional(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal('highlight'),
    threshold: z.int().min(1).max(254).optional(),
  }),
])

export function contract(screen: Screen, boxes: Map<string, Element['box']>) {
  const checks = []
  for (const element of screen.elements) {
    const [x, y, w, h] = boxes.get(element.id)!
    const peers = element.avoidOverlapWith ?? []
    if (new Set(peers).size !== peers.length) throw Error('Duplicate overlap target: ' + element.id)
    for (const id of peers) {
      const peer = boxes.get(id)
      if (!peer || id === element.id) throw Error('Invalid overlap target: ' + id)
      const [a, b, c, d] = peer
      if (
        Math.min(x + w, a + c) - Math.max(x, a) > 1e-6 &&
        Math.min(y + h, b + d) - Math.max(y, b) > 1e-6
      )
        throw Error('Reserved space overlap: ' + element.id + ' and ' + id)
    }
    if (
      element.text === undefined &&
      (element.fontWeight !== undefined ||
        element.letterSpacing !== undefined ||
        element.font !== undefined)
    )
      throw Error('Typography requires text: ' + element.id)
    for (const [index, { region, ...rule }] of (element.checks ?? []).entries()) {
      const [left, top, width, height] = region ?? [0, 0, w, h]
      if (left + width > w + 1e-6 || top + height > h + 1e-6)
        throw Error('Check outside element: ' + element.id)
      if (rule.kind !== 'pixels' && (width < 2 || height < 2))
        throw Error('Detail region too small: ' + element.id)
      checks.push({
        name: element.id + '-' + (index + 1),
        box: [x + left, y + top, width, height],
        ...rule,
      })
    }
  }
  if (checks.length > 256) throw Error('At most 256 region checks')
  return {
    exactSize: true,
    ...(checks.length ? { rules: { size: screen.designSize, checks } } : {}),
  }
}

export function typography(el: Element) {
  const values: Record<string, string> = {}
  if (el.font) values.fontFamily = 'uiFont_' + el.font
  if (el.fontWeight !== undefined) values.fontWeight = String(el.fontWeight)
  if (el.letterSpacing !== undefined)
    values.letterSpacing = el.letterSpacing === 0 ? 'normal' : el.letterSpacing + 'px'
  if (el.fontSize !== undefined && el.text !== undefined) values.fontSize = el.fontSize + 'px'
  if (el.text !== undefined && el.stroke)
    values.webkitTextStrokeWidth = (el.strokeWidth ?? 1) + 'px'
  return Object.keys(values).length ? values : undefined
}
