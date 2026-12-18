import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { packNames } from '../scene/spritePacks.js'
import { syncPacks } from './spriteLoad.js'

/** The packs are looked for every 30 s: a folder the artist is working in is picked up within that, and a poll is a listing, not the pictures. */
export const SPRITES_POLL_MS = 30_000

/** `GET /sprites`, polled; the packs that changed are read and handed to the scene (src/scene/spritePacks.js), which repaints. */
export function useSprites(ctx, enabled) {
  return useQuery({
    queryKey: [PLUGIN_ID, 'sprites'],
    queryFn: async () => {
      const list = await ctx.rest('/sprites', { timeoutMs: 8_000 })
      await syncPacks((path, opts) => ctx.rest(path, opts), list)
      return { packs: packNames().length }
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: SPRITES_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: SPRITES_POLL_MS,
    retry: false
  })
}
