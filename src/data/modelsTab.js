import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { MODELS_POLL_MS, toModelsView } from '../core/modelsTab.js'

export const MODELS_KEY = [PLUGIN_ID, 'models']

/**
 * `GET /models`: the models of the factory's router, their status and countdowns (agent half, read-only, cached 5 s there). Read only while the
 * tab is shown (`enabled`), every 15 s; a failed read keeps the last good one (React Query keeps `data`).
 */
export function useModelsView(ctx, { enabled }) {
  return useQuery({
    queryKey: MODELS_KEY,
    queryFn: async () => {
      const body = toModelsView(await ctx.rest('/models', { timeoutMs: 10_000 }))
      if (!body.ok) throw new Error(`models read failed (${body.reason ?? 'unknown'})`)
      return body
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: MODELS_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: 4_000,
    retry: 1,
    retryDelay: 3_000
  })
}
