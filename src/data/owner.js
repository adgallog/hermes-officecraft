import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { DECISIONS_POLL_MS, DIGEST_POLL_MS, IDEAS_POLL_MS, JOB_POLL_MS, toDecisions, toDigest, toIdeas, toImage } from '../core/owner.js'

export const OWNER_KEY = [PLUGIN_ID, 'owner']
/** The factory's CLI is slow the first time it is asked: more than the agent half's own limit. */
const READ_TIMEOUT_MS = 70_000

function useRead(ctx, name, parse, enabled, interval) {
  return useQuery({
    queryKey: [...OWNER_KEY, name],
    queryFn: async () => parse(await ctx.rest(`/panel/${name}`, { timeoutMs: READ_TIMEOUT_MS })),
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: interval,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: JOB_POLL_MS,
    retry: 1,
    retryDelay: 5_000
  })
}

export const useOwnerDecisions = (ctx, { enabled }) => useRead(ctx, 'decisions', toDecisions, enabled, DECISIONS_POLL_MS)
export const useOwnerDigest = (ctx, { enabled }) => useRead(ctx, 'digest', toDigest, enabled, query => (query.state.data?.jobs?.some(j => j.running) ? JOB_POLL_MS : DIGEST_POLL_MS))
export const useOwnerIdeas = (ctx, { enabled }) => useRead(ctx, 'ideas', toIdeas, enabled, IDEAS_POLL_MS)

/** ONE picture (`GET /panel/image`): read when it comes on screen, then kept (a screenshot of a run is never rewritten). */
export function useOwnerImage(ctx, ref, enabled) {
  return useQuery({
    queryKey: [...OWNER_KEY, 'image', ref ?? ''],
    queryFn: async () => {
      const body = toImage(await ctx.rest(`/panel/image?path=${encodeURIComponent(ref)}`, { timeoutMs: 15_000 }))
      if (!body) throw new Error('picture unreadable')
      return body
    },
    enabled: Boolean(enabled && ref) && typeof ctx?.rest === 'function',
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: 1,
    retryDelay: 3_000,
    refetchOnWindowFocus: false
  })
}
