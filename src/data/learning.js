import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { LEARNING_POLL_MS, toLearning } from '../core/learning.js'

export const LEARNING_KEY = [PLUGIN_ID, 'learning']

/**
 * `GET /learning`: the factory's lessons, scorecard and waiting commands (agent half, read-only). Read only while the page is shown (`enabled`),
 * every 10 s and never in a hidden window; a failed read keeps the last good one (React Query keeps `data`).
 */
export function useLearning(ctx, { enabled }) {
  return useQuery({
    queryKey: LEARNING_KEY,
    queryFn: async () => {
      const body = toLearning(await ctx.rest('/learning', { timeoutMs: 10_000 }))
      if (!body.ok) throw new Error(`learning read failed (${body.reason ?? 'unknown'})`)
      return body
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: LEARNING_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: 3_000,
    retry: 1,
    retryDelay: 3_000
  })
}

/**
 * One command of the owner (`POST /learning/command`). Never throws: -> `{ ok: true, file }` or `{ ok: false, reason }` (`rate_limited`,
 * `queue_full`, `text`, `agent`, `write_failed`, `failed`...). The caller asks for the read again after it.
 */
export async function sendCommand(ctx, body) {
  if (typeof ctx?.rest !== 'function' || !body) return { ok: false, reason: 'unreachable' }
  try {
    const res = await ctx.rest('/learning/command', { method: 'POST', body, timeoutMs: 8_000 })
    return res?.ok === true && typeof res.file === 'string' ? { ok: true, file: res.file } : { ok: false, reason: 'failed' }
  } catch (error) {
    const reason = error?.body?.reason ?? error?.body?.detail?.reason
    return { ok: false, reason: typeof reason === 'string' ? reason.slice(0, 40) : 'failed' }
  }
}
