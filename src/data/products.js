import { useQuery } from '@hermes/plugin-sdk'

import { PLUGIN_ID } from '../constants.js'
import { productsPollMs, toProducts } from '../core/products.js'

export const PRODUCTS_KEY = [PLUGIN_ID, 'products']

/**
 * `GET /products` (the factory's `showcase list`). Read only while the page is shown and the window visible: every 2 s while something is being
 * prepared, built or tested (or `waiting`: a button was just pressed), every 10 s while something is only open, else every 30 s. A failed read
 * keeps the last good one.
 */
export function useProducts(ctx, { enabled, waiting }) {
  return useQuery({
    queryKey: PRODUCTS_KEY,
    queryFn: async () => {
      const body = toProducts(await ctx.rest('/products', { timeoutMs: 30_000 }))
      if (!body.ok) throw Object.assign(new Error(`products read failed (${body.reason})`), { reason: body.reason })
      return body
    },
    enabled: Boolean(enabled) && typeof ctx?.rest === 'function',
    refetchInterval: query => productsPollMs(query.state.data, waiting),
    refetchIntervalInBackground: false,
    refetchOnReconnect: false,
    staleTime: 1_000,
    retry: 1,
    retryDelay: 5_000
  })
}

/** One action on one product (`POST /products`). Never throws: -> `{ ok: true }` or `{ ok: false, reason, message }`. */
export async function sendProductAction(ctx, action, product) {
  if (typeof ctx?.rest !== 'function') return { ok: false, reason: 'unreachable', message: null }
  try {
    const res = await ctx.rest('/products', { method: 'POST', body: { action, product }, timeoutMs: 58_000 })
    return res?.ok === true ? { ok: true }
      : { ok: false, reason: typeof res?.reason === 'string' ? res.reason.slice(0, 40) : 'failed', message: typeof res?.message === 'string' ? res.message.slice(0, 300) : null }
  } catch {
    return { ok: false, reason: 'unreachable', message: null }
  }
}

/** A web address in the system browser. -> false when the app would not open it (the page then shows the address). */
export async function openOutside(ctx, url) {
  try {
    if (typeof ctx?.os?.openExternal === 'function') return (await ctx.os.openExternal(url)) !== false
    return typeof window !== 'undefined' && window.open(url, '_blank', 'noopener,noreferrer') !== undefined
  } catch {
    return false
  }
}
