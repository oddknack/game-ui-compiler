import { z } from 'zod'
export const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,78}$/)
export const frame = z.strictObject({
  epochMs: z
    .int()
    .min(60000)
    .max(8640000000000000 - 120000),
  seed: z.int().min(0).max(0xffffffff),
  advanceMs: z.int().min(0).max(30000),
  stepMs: z.int().min(0).max(30000).optional(),
})
export const route = z.strictObject({
  url: z.url().refine((s) => {
    const u = new URL(s)
    return (
      ['http:', 'https:'].includes(u.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) &&
      !u.username &&
      !u.password
    )
  }, 'Local previews only'),
  ready: z.string().min(1),
  boot: z.string().min(1).optional(),
  clicks: z.array(z.string().min(1)).max(20).default([]),
})
const dim = z.int().min(1).max(4096)
export function designAdvance(s: {
  frame: z.infer<typeof frame>
  design: z.infer<typeof route>
  game: z.infer<typeof route>
}) {
  return s.frame.advanceMs + (s.frame.stepMs ?? 0) * (s.game.clicks.length - s.design.clicks.length)
}
export const pair = z
  .strictObject({
    id,
    viewport: z.tuple([dim, dim]),
    design: route,
    game: route,
    frame,
    storage: z.record(z.string(), z.string()).optional(),
    waitMs: z.int().min(0).max(30000).default(300),
    timeoutMs: z.int().min(1000).max(120000).default(15000),
    selectors: z.array(z.string().min(1)).max(200).optional(),
  })
  .superRefine((s, ctx) => {
    const designMs = designAdvance(s)
    if (designMs < 0 || designMs > 30000)
      ctx.addIssue({ code: 'custom', message: 'Design time must be between 0 and 30000 ms' })
    if (new URL(s.design.url).origin === new URL(s.game.url).origin)
      ctx.addIssue({ code: 'custom', message: 'Separate design and game origins required' })
  })
export const workflow = z
  .strictObject({
    version: z.literal(1),
    project: z
      .string()
      .regex(/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.json$/)
      .optional(),
    pairs: z.array(pair).min(1).max(100).optional(),
    maxFixes: z.int().min(0).max(3).default(2),
    changedPct: z.number().min(0).max(1).default(1),
  })
  .superRefine((v, ctx) => {
    if (!v.pairs && !v.project)
      ctx.addIssue({ code: 'custom', message: 'Specify project or pairs' })
    const names = (v.pairs ?? []).map((s) => s.id.toLowerCase())
    if (new Set(names).size !== names.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate pair' })
  })
