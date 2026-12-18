import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { DESIGNS_POLL_MS, toDesignFile, toDesigns } from '../core/designs.js'

export const DESIGNS_KEY = [PLUGIN_ID, 'designs']

/**
 * `GET /designs`: the design files of the factory's products and their design gate (agent half, read-only, file lists cached a few seconds there).
 * Read only while the tab is shown (`enabled`); a failed read keeps the last good one (React Query keeps `data`).
 */
export function useDesigns(ctx, { enabled }) {
  return useQuery({
    queryKey: DESIGNS_KEY,
    queryFn: async () => {
      const body = toDesigns(await ctx.rest('/designs', { timeoutMs: 15_000 }))
      if (!body.ok) throw new Error(`designs read failed (${body.reason ?? 'unknown'})`)
      return body
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: DESIGNS_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: DESIGNS_POLL_MS / 2,
    retry: 1,
    retryDelay: 5_000
  })
}

/**
 * `GET /designs/{slug}/file?path=`: ONE file of a product's design. A file is read once and kept (a mockup does not change while it is looked at;
 * the list's mtime is in the key, so a rewritten file is read again). `enabled` lets a card ask only when it is on screen.
 */
export function useDesignFile(ctx, slug, file, enabled) {
  return useQuery({
    queryKey: [...DESIGNS_KEY, 'file', slug, file?.path ?? '', file?.mtimeMs ?? 0],
    queryFn: async () => {
      const body = toDesignFile(await ctx.rest(`/designs/${encodeURIComponent(slug)}/file?path=${encodeURIComponent(file.path)}`, { timeoutMs: 15_000 }))
      if (!body) throw new Error('design file unreadable')
      return body
    },
    enabled: Boolean(enabled && slug && file?.path) && typeof ctx?.rest === 'function',
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: 1,
    retryDelay: 3_000,
    refetchOnWindowFocus: false
  })
}
