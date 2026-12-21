import type { Element, Plan } from '../core/schema.js'

type Sprite = { id: string; width: number; height: number; visibleBox: number[] }

function placement(sprite: Sprite, box: number[], fit: Element['fit']) {
  const [x, y, w, h] = box
  const scale = (fit === 'cover' ? Math.max : Math.min)(w / sprite.width, h / sprite.height)
  const width = sprite.width * scale,
    height = sprite.height * scale
  const left = x + (w - width) / 2,
    top = y + (h - height) / 2
  const [u, v, r, b] = sprite.visibleBox
  return {
    drawBox: [left, top, width, height],
    alphaBox: [left + u * scale, top + v * scale, r * scale, b * scale],
  }
}

// Keep both authoring coordinates and resolved design coordinates. Consumers
// should use one or the other, never add parent offsets a second time.
export function handoff({ screen, layout }: Plan, inspection: Sprite[] = []) {
  const sprites = new Map(inspection.map((s) => [s.id, s]))
  const layers = screen.elements
    .map((e, index) => {
      const { box, selector } = layout.elements[index]
      const [x, y, width, height] = box
      const sprite = e.asset ? sprites.get(e.asset) : undefined
      return {
        ...e,
        ...(sprite && !e.slice ? placement(sprite, box, e.fit) : {}),
        selector,
        order: index,
        z: e.z ?? 0,
        localBox: e.box,
        box,
        x,
        y,
        width,
        height,
        center: [x + width / 2, y + height / 2],
        ...(e.asset && !e.slice ? { fit: e.fit ?? 'contain' } : {}),
        ...(e.role === 'button' ? { hitBox: box } : {}),
        ...(e.text !== undefined
          ? {
              fontSize: e.fontSize ?? 24,
              fontWeight: e.fontWeight ?? 900,
              letterSpacing: e.letterSpacing ?? 0,
              color: e.color ?? '#ffffff',
            }
          : {}),
      }
    })
    .sort((a, b) => a.z - b.z || a.order - b.order)
  return {
    version: 1,
    id: screen.id,
    designSize: screen.designSize,
    background: screen.background,
    coordinates: {
      origin: 'top-left',
      unit: 'design pixel',
      box: 'absolute x, y, width, height',
      localBox: 'relative to parent',
      drawBox: 'centered source before clipping',
      alphaBox: 'bounds of alpha >= 8 before clipping',
      hitBox: 'rectangular button bounds before any corner rounding',
      scale: 'uniform contain',
      anchor: 'center stage',
      order: 'back to front',
    },
    fonts: screen.fonts ?? [],
    assets: screen.assets.map((a) => ({
      ...a,
      ...(sprites.has(a.id) ? { source: sprites.get(a.id) } : {}),
      usedBy: layers.filter((e) => e.asset === a.id).map((e) => e.id),
    })),
    layers,
  }
}
