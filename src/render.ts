import { handoff } from './handoff.js'
import { inspector } from './review.js'
import { writeFile, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { chromium } from 'playwright'
import { json, local } from './plan.js'
import type { Plan } from './schema.js'

export async function inspect(input: string, { screen: s }: Plan) {
  const urls = new Map<string, string>()
  const report = []
  for (const a of s.assets) {
    const path = await local(input, a.file)
    const img = sharp(path, { limitInputPixels: 32_000_000 })
    const { format, width, height } = await img.metadata()
    if (!['png', 'jpeg', 'webp'].includes(format)) throw Error('Unsupported raster ' + a.id)
    if (a.size && (width !== a.size[0] || height !== a.size[1]))
      throw Error('Unexpected dimensions ' + a.id + ' ' + width + 'x' + height)
    const { data } = await img
      .clone()
      .ensureAlpha()
      .extractChannel('alpha')
      .raw()
      .toBuffer({ resolveWithObject: true })
    let x0 = width,
      y0 = height,
      x1 = -1,
      y1 = -1,
      transparent = false
    for (let i = 0; i < data.length; i++) {
      if (data[i] < 8) {
        transparent = true
        continue
      }
      const x = i % width,
        y = Math.floor(i / width)
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
    if (x1 < 0 || (a.transparent && !transparent)) throw Error('Invalid alpha ' + a.id)
    for (const e of s.elements.filter((e) => e.asset === a.id)) {
      if (e.slice && (e.slice[0] + e.slice[2] >= height || e.slice[1] + e.slice[3] >= width))
        throw Error('Source slice exceeds ' + a.id)
    }
    report.push({
      id: a.id,
      width,
      height,
      transparent,
      visibleBox: [x0, y0, x1 - x0 + 1, y1 - y0 + 1],
    })
    const bytes = await readFile(path)
    urls.set(a.id, 'data:image/' + format + ';base64,' + bytes.toString('base64'))
  }
  const faces = []
  for (const face of s.fonts ?? []) {
    const path = await local(input, face.file)
    if ((await stat(path)).size > 16 * 1024 * 1024) throw Error('Font exceeds 16 MiB: ' + face.id)
    const bytes = await readFile(path)
    if (bytes.subarray(0, 4).toString('latin1') !== 'wOF2')
      throw Error('Expected WOFF2 font: ' + face.id)
    faces.push(
      `@font-face{font-family:uiFont_${face.id};font-weight:${face.weight};src:url(data:font/woff2;base64,${bytes.toString('base64')}) format("woff2")}`,
    )
  }
  return { report, urls, faces: faces.join('\n') }
}

function html({ screen: s, layout }: Plan, urls: Map<string, string>, faces: string) {
  const [w, h] = s.designSize
  const items = s.elements
    .map((e, i) => {
      const [x, y, width, height] = layout.elements[i].box
      const tag = e.role === 'button' ? 'button' : 'div'
      const style = [
        `left:${x}px;top:${y}px;width:${width}px;height:${height}px;z-index:${e.z ?? 0}`,
        `border-radius:${e.circle ? '50%' : (e.radius ?? 0) + 'px'};background-color:${e.fill ?? 'transparent'};color:${e.color ?? '#fff'};font-size:${e.fontSize ?? 24}px`,
      ]
      if (e.font) style.push('font-family:uiFont_' + e.font, 'font-synthesis:none')
      if (e.fontWeight !== undefined) style.push('font-weight:' + e.fontWeight)
      if (e.letterSpacing !== undefined) style.push('letter-spacing:' + e.letterSpacing + 'px')
      if (e.asset) {
        const url = 'url(' + urls.get(e.asset) + ')'
        if (e.slice)
          style.push(
            'border-image:' +
              url +
              ' ' +
              e.slice.join(' ') +
              ' fill / ' +
              e.slice.map((n) => n + 'px').join(' ') +
              ' stretch',
          )
        else style.push('background-image:' + url + ';background-size:' + (e.fit ?? 'contain'))
      }
      if (e.stroke)
        style.push(
          e.text
            ? `-webkit-text-stroke:${e.strokeWidth ?? 1}px ${e.stroke};paint-order:stroke fill`
            : `box-shadow:inset 0 0 0 ${e.strokeWidth ?? 1}px ${e.stroke}`,
        )
      if (e.shadow) style.push('filter:drop-shadow(0 4px 3px ' + e.shadow + ')')
      const text = e.text?.replaceAll('&', '&amp;').replaceAll('<', '&lt;') ?? ''
      return `<${tag} id="ui-${e.id}" data-action="${e.action ?? ''}" ${tag === 'button' && !text ? 'aria-label="' + e.id + '"' : ''} style="${style.join(';')}">${text}</${tag}>`
    })
    .join('\n')
  return `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${s.id}</title>
<style>${faces}*{box-sizing:border-box}body{margin:0;overflow:hidden;background:#090919}
main{position:absolute;left:50%;top:50%;width:${w}px;height:${h}px;background:${s.background};transform-origin:center;overflow:hidden}
main>*{position:absolute;display:grid;place-items:center;white-space:nowrap;font:900 24px/1 system-ui,"PingFang SC",sans-serif;background-position:center;background-repeat:no-repeat;pointer-events:none;border:0;margin:0;padding:0}
button{pointer-events:auto;cursor:pointer;touch-action:manipulation}
button:active{transform:scale(.96)}
</style><main>${items}</main>
<script>
const stage=document.querySelector('main')
function resize(){stage.style.transform='translate(-50%,-50%) scale('+Math.min(innerWidth/${w},innerHeight/${h})+')'}
resize();addEventListener('resize',resize)
stage.addEventListener('click',event=>{
 const id=event.target.dataset.action
 if(id)stage.dispatchEvent(new CustomEvent('ui-action',{bubbles:true,detail:{id}}))
})
</script></html>`
}

export async function build(p: Plan, input: string, out: string) {
  const { urls, report, faces } = await inspect(input, p)
  await json(join(out, 'inspection.json'), report)
  const data = handoff(p, report)
  await json(join(out, 'agent.json'), data)
  await writeFile(
    join(out, 'inspect.html'),
    inspector(
      data,
      resolve(input) === resolve(out, 'assets') ? undefined : Object.fromEntries(urls),
    ),
  )
  const file = join(out, 'preview.html')
  await writeFile(file, html(p, urls, faces))
  const [width, height] = p.screen.designSize
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height } })
    await page.goto(pathToFileURL(file).href)
    await page.evaluate(async () => {
      await Promise.all([...document.fonts].map((face) => face.load()))
      await document.fonts.ready
    })
    await page.evaluate(async () => {
      const urls = new Set(
        Array.from(document.querySelectorAll('main>*'), (el) => {
          const css = getComputedStyle(el)
          return [css.backgroundImage, css.borderImageSource]
        })
          .flat()
          .filter((url) => url.startsWith('url(')),
      )
      await Promise.all(
        Array.from(urls, async (url) => {
          const image = new Image()
          image.src = url.slice(5, -2)
          await image.decode()
        }),
      )
    })
    const results = await page.evaluate(
      (elements) =>
        elements.map((e) => {
          const el = document.querySelector<HTMLElement>(e.selector)!
          const r = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          const typography = {
            fontFamily: style.fontFamily,
            fontWeight: style.fontWeight,
            fontSize: style.fontSize,
            lineHeight: style.lineHeight,
            letterSpacing: style.letterSpacing,
            webkitTextStrokeWidth: style.webkitTextStrokeWidth,
          }
          const actual = [r.x, r.y, r.width, r.height]
          const overflow =
            el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1
          const blocked =
            e.role === 'button' &&
            document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== el
          return {
            id: e.id,
            selector: e.selector,
            typography,
            overflowPx: [
              Math.max(0, el.scrollWidth - el.clientWidth),
              Math.max(0, el.scrollHeight - el.clientHeight),
            ],
            overflowX: el.scrollWidth > el.clientWidth + 1,
            overflowY: el.scrollHeight > el.clientHeight + 1,
            visible:
              r.width > 0 &&
              r.height > 0 &&
              style.visibility !== 'hidden' &&
              Number(style.opacity) > 0,
            actual,
            overflow,
            blocked,
            pass: !overflow && !blocked && actual.every((n, i) => Math.abs(n - e.box[i]) <= 1),
          }
        }),
      p.layout.elements,
    )
    await json(join(out, 'audit.json'), results)
    // Geometry evidence only. The browser QA tool runs its own interaction audit.
    await json(join(out, 'dom.json'), {
      url: 'preview.html',
      viewport: [width, height],
      dpr: 1,
      elements: Object.fromEntries(
        results.map(
          ({ selector, actual, visible, overflowX, overflowY, overflowPx, typography }) => [
            selector,
            { selector, box: actual, visible, overflowX, overflowY, overflowPx, typography },
          ],
        ),
      ),
    })
    await page.screenshot({ path: join(out, 'preview.png') })
    const failures = results.filter((r) => !r.pass)
    if (failures.length)
      throw Error('Preview audit failed: ' + failures.map((r) => r.id).join(', '))
  } finally {
    await browser.close()
  }
}
