import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { id, frame } from './workflow.js'
const item = z.object({
  id,
  status: z.enum(['pass', 'fail', 'error']),
  frame: frame.extend({ boot: z.string().optional() }).optional(),
  coverage: z.string().optional(),
  failures: z.array(z.string()),
  changedPct: z.number().finite().nonnegative().optional(),
  mean: z.number().finite().nonnegative().optional(),
  peak: z.number().finite().nonnegative().optional(),
  auditStatus: z.string().optional(),
  runtimeErrors: z.number().optional(),
  error: z.string().optional(),
})
export function checkEvidence(raw: unknown, ids: string[], limit: number, reference = false) {
  const result = z.object({ items: z.array(item) }).parse(raw)
  if (result.items.length !== ids.length) throw Error('Incomplete suite')
  for (const [i, r] of result.items.entries()) {
    if (r.id !== ids[i] || r.status === 'error' || r.runtimeErrors !== 0)
      throw Error('Invalid capture: ' + r.id + ' ' + (r.error ?? ''))
    if (reference) {
      if (r.status !== 'pass' || r.auditStatus !== 'pass')
        throw Error('Design audit failed: ' + r.id)
      continue
    }
    if (
      r.coverage !== 'frame' ||
      r.changedPct === undefined ||
      r.mean === undefined ||
      r.peak === undefined
    )
      throw Error('Missing full-frame evidence: ' + r.id)
    if (
      r.status === 'pass' &&
      (r.auditStatus !== 'pass' || r.failures.length || r.changedPct > limit || r.mean > 1)
    )
      throw Error('Inconsistent evidence: ' + r.id)
  }
  return result.items
}

export function verifyFrames(items: z.infer<typeof item>[], screens: { id: string }[]) {
  for (const [i, screen] of screens.entries()) {
    if ('frame' in screen && !isDeepStrictEqual(screen.frame, items[i].frame))
      throw Error('Missing or inconsistent QA frame receipt: ' + screen.id)
  }
}
