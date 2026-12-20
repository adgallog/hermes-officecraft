import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { WORK_POLL_MS, toWork } from '../core/work.js'

export const WORK_KEY = [PLUGIN_ID, 'work']

/**
 * `GET /work`: what each factory agent is doing now (agent half, read-only, cached 5 s there). Read only while the page is shown (`enabled`), every 5 s
 * and never in a hidden window; a failed read keeps the last good one (React Query keeps `data`).
 */
export function useWork(ctx, { enabled }) {
  return useQuery({
    queryKey: WORK_KEY,
    queryFn: async () => {
      const body = toWork(await ctx.rest('/work', { timeoutMs: 10_000 }))
      if (!body.ok) throw new Error(`work read failed (${body.reason ?? 'unknown'})`)
      return body
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: WORK_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: 3_000,
    retry: 1,
    retryDelay: 3_000
  })
}
