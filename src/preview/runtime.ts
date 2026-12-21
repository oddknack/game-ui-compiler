// Standalone browser module. Only pass compiler-validated layouts and trusted asset URLs.
import type { handoff } from '../export/handoff.js'
type Data = ReturnType<typeof handoff>
type Layer = Data['layers'][number]

export function layerStyle(e: Layer, url?: string) {
  const style = [
    'box-sizing:border-box;position:absolute;display:grid;place-items:center;white-space:nowrap;font:900 24px/1 system-ui,"PingFang SC",sans-serif;font-style:normal;text-shadow:none;letter-spacing:normal;text-transform:none;text-indent:0;-webkit-text-stroke:0;word-spacing:normal;text-align:center;background-position:center;background-repeat:no-repeat;border:0;margin:0;padding:0',
    e.role === 'button'
      ? 'pointer-events:auto;cursor:pointer;touch-action:manipulation'
      : 'pointer-events:none',
    `left:${e.x}px;top:${e.y}px;width:${e.width}px;height:${e.height}px;z-index:${e.z}`,
    `border-radius:${e.circle ? '50%' : (e.radius ?? 0) + 'px'};background-color:${e.fill ?? 'transparent'};color:${e.color ?? '#fff'};font-size:${e.fontSize ?? 24}px`,
  ]
  if (e.font) style.push('font-family:uiFont_' + e.font, 'font-synthesis:none')
  if (e.fontWeight !== undefined) style.push('font-weight:' + e.fontWeight)
  if (e.letterSpacing) style.push('letter-spacing:' + e.letterSpacing + 'px')
  if (e.asset) {
    if (!url) throw Error('Missing asset ' + e.asset)
    const image = 'url(' + JSON.stringify(url) + ')'
    if (e.slice)
      style.push(
        'border-image:' +
          image +
          ' ' +
          e.slice.join(' ') +
          ' fill / ' +
          e.slice.map((n) => n * (e.sliceScale ?? 1) + 'px').join(' ') +
          ' stretch',
      )
    else style.push('background-image:' + image + ';background-size:' + (e.fit ?? 'contain'))
  }
  if (e.stroke)
    style.push(
      e.text !== undefined
        ? `-webkit-text-stroke:${e.strokeWidth ?? 1}px ${e.stroke};paint-order:stroke fill`
        : `box-shadow:inset 0 0 0 ${e.strokeWidth ?? 1}px ${e.stroke}`,
    )
  if (e.shadow) style.push('filter:drop-shadow(0 4px 3px ' + e.shadow + ')')
  return style.join(';')
}

export function createStage(
  data: Data,
  asset: (id: string) => string,
  bind?: (node: HTMLElement, layer: Layer) => void,
) {
  const stage = document.createElement('div')
  const [w, h] = data.designSize
  stage.dataset.screen = data.id
  stage.style.cssText = `position:absolute;left:50%;top:50%;width:${w}px;height:${h}px;background:${data.background};transform-origin:center;overflow:hidden;box-sizing:border-box;margin:0;padding:0;border:0`
  const layers = new Map<string, HTMLElement>()
  for (const layer of data.layers) {
    const el = document.createElement(layer.role === 'button' ? 'button' : 'div')
    el.id = 'ui-' + layer.id
    el.dataset.layer = layer.id
    el.style.cssText = layerStyle(layer, layer.asset ? asset(layer.asset) : undefined)
    if (layer.text !== undefined) el.textContent = layer.text
    if (el instanceof HTMLButtonElement) {
      el.type = 'button'
      if (!layer.text) el.setAttribute('aria-label', layer.id)
      if (layer.action) el.dataset.action = layer.action
    }
    bind?.(el, layer)
    layers.set(layer.id, el)
    stage.append(el)
  }
  function fit(width: number, height: number) {
    stage.style.transform = 'translate(-50%,-50%) scale(' + Math.min(width / w, height / h) + ')'
  }
  return { stage, layers, fit }
}
