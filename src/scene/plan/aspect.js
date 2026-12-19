/* The aspect buckets of the plan office: the page keeps the office in the nearest one, so that resizing a window does not re-lay the rooms at every pixel. */
import { ASPECTS, DEFAULT_ASPECT } from './constants.js'

const HYSTERESIS = 0.05

/** The nearest bucket (in log space) of a width / height ratio. `prev` (a bucket) is kept unless the new one is closer by more than HYSTERESIS. A ratio that is not a number gives `prev` or the default. */
export function aspectBucket(ratio, prev = null) {
  if (!Number.isFinite(ratio) || ratio <= 0) return prev ?? DEFAULT_ASPECT
  const d = a => Math.abs(Math.log(ratio / a))
  let best = ASPECTS[0]
  for (const a of ASPECTS) if (d(a) < d(best)) best = a
  if (prev != null && ASPECTS.includes(prev) && d(prev) - d(best) <= HYSTERESIS) return prev
  return best
}
