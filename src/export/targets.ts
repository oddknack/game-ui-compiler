import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { z } from 'zod'
import type { Plan } from '../core/schema.js'
import { json } from '../shared/files.js'

const dim = z.int().min(1).max(4096)
export const target = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  ready: z.string().min(1),
  viewports: z
    .array(z.tuple([dim, dim]))
    .min(1)
    .max(24),
  waitMs: z.int().nonnegative().max(30000).optional(),
  storage: z.record(z.string().min(1), z.string()).optional(),
  timeoutMs: z.int().min(1).max(120000).optional(),
  clicks: z.array(z.string().min(1)).max(20).optional(),
  changedPct: z.number().min(0).max(100).optional(),
  mean: z.number().min(0).max(100).default(1),
})

// The reference is rendered from the local design only. The game URL is data
// for an independent QA process and is never opened by the compiler.
export async function freeze(p: Plan, dir: string, spec: z.infer<typeof target>) {
  const cases = []
  const ids = new Set<string>()
  const [dw, dh] = p.screen.designSize
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.goto(pathToFileURL(join(dir, 'preview.html')).href)
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    for (const viewport of spec.viewports) {
      const [width, height] = viewport
      const stem = 'ref-' + viewport.join('x')
      const id = p.screen.id + '-' + viewport.join('x')
      if (ids.has(id)) throw Error('Duplicate viewport ' + id)
      ids.add(id)
      await page.setViewportSize({ width, height })
      await page.evaluate(
        () =>
          new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          ),
      )
      const png = await page.screenshot({ path: join(dir, stem + '.png') })
      const scale = Math.min(width / dw, height / dh)
      const project = ([x, y, w, h]: number[]) => [
        Math.max(0, (width - dw * scale) / 2 + x * scale),
        Math.max(0, (height - dh * scale) / 2 + y * scale),
        w * scale,
        h * scale,
      ]
      const layout = {
        ...p.layout,
        designSize: viewport,
        elements: p.layout.elements.map((el) => ({
          ...el,
          selector: '[data-layer="' + el.id + '"]',
          box: project(el.box),
        })),
      }
      await json(join(dir, stem + '.layout.json'), layout)
      const checks = p.options.rules?.checks.map((c) => ({ ...c, box: project(c.box) }))
      cases.push({
        id,
        viewport,
        url: spec.url,
        ready: spec.ready,
        waitMs: spec.waitMs,
        clicks: spec.clicks,
        storage: spec.storage,
        timeoutMs: spec.timeoutMs,
        limits: { mean: spec.mean, changedPct: spec.changedPct },
        exactSize: true,
        reference: p.screen.id + '/' + stem + '.png',
        referenceSha256: createHash('sha256').update(png).digest('hex'),
        layout: p.screen.id + '/' + stem + '.layout.json',
        rules: checks ? { size: viewport, checks } : undefined,
      })
    }
  } finally {
    await browser.close()
  }
  return cases
}
