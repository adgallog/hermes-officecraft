import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { FACTORY_POLL_MS, toFactory } from '../core/factory.js'

export const FACTORY_KEY = [PLUGIN_ID, 'factory']

/**
 * `GET /factory`: the software factory's scorecard and outcomes (agent half, read-only, cached a minute there). Read only while the tab
 * is shown (`enabled`), once a minute at most; a failed read keeps the last good one (React Query keeps `data`). `product` = a board of the factory.
 */
export function useFactory(ctx, { enabled, product = null }) {
  return useQuery({
    queryKey: [...FACTORY_KEY, product || ''],
    queryFn: async () => {
      const body = toFactory(await ctx.rest(product ? `/factory?product=${encodeURIComponent(product)}` : '/factory', { timeoutMs: 15_000 }))
      if (!body.ok) throw new Error(`factory read failed (${body.reason ?? 'unknown'})`)
      return body
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: FACTORY_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: FACTORY_POLL_MS / 2,
    retry: 1,
    retryDelay: 5_000
  })
}
