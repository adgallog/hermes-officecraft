/**
 * How often the page asks `/health` again (the agent half's presence). Pure: no SDK, no DOM.
 * A present half is asked once (it does not go away without a reload). An absent or unreachable one is asked
 * again every 30 s while the page is mounted and visible: a transient network error, or the agent half installed /
 * the gateway restarted meanwhile, must not keep the office read-only until the next reload.
 * 30 s is well under the « ≤ 1 request / 5 s per source » rule.
 */
export const HEALTH_RETRY_MS = 30_000

/** data: what the health query holds (`{ present, ... }`) or undefined. -> ms to the next ask, or false (never). */
export const healthPollMs = data => (data?.present ? false : data?.reason === 'wrong_profile' ? WRONG_PROFILE_RETRY_MS : HEALTH_RETRY_MS)

/**
 * A backend cached as present whose /live now fails like a wrong profile (the user switched profile meanwhile): ask /health again,
 * at most once per 5 s. Other failures (502, timeout) do not trigger it. Pure.
 */
export function shouldRecheckHealth(healthData, liveError, lastCheckMs, nowMs) {
  if (!healthData?.present || !liveError) return false
  if (healthFailure(liveError).reason !== 'wrong_profile') return false
  return !(nowMs - (lastCheckMs || 0) < WRONG_PROFILE_RETRY_MS)
}

/** The profile the Officecraft backend is installed in (the app sends every call to its ACTIVE profile): its id and its name. */
export const HOME_PROFILE = 'jaguar'
export const HOME_PROFILE_LABEL = 'Jaguar'

/**
 * The way back to that profile. A fresh chat on it (`host.newChat`, the app's own per-profile « + ») makes it the active one: `switched`.
 * An app without it, or that refuses: its agents list is opened (`opened`, the owner picks there), else `refused`. Never throws.
 */
export async function goHome(host, ctx) {
  try {
    if (typeof host?.newChat === 'function') {
      await host.newChat(HOME_PROFILE)
      return 'switched'
    }
  } catch { /* the list is the way left */ }
  try {
    if (typeof ctx?.runAction !== 'function') return 'refused'
    const out = await ctx.runAction('nav.profiles')   // `runAction` never throws and may answer now or later
    return out?.ok !== false ? 'opened' : 'refused'
  } catch {
    return 'refused'
  }
}

/** While the active profile has no backend, /health is a cheap 404: asked every 5 s so the page recovers once the user switches. */
export const WRONG_PROFILE_RETRY_MS = 5_000

const NOT_FOUND = /\b404\b|plugin not found|not enabled in this profile/i

const textOf = v => (typeof v === 'string' ? v : v == null ? '' : (() => { try { return JSON.stringify(v) } catch { return '' } })())

/**
 * Why a /health read failed. Defensive: the bridge error may carry `status`, a message `<status>: <text>`, or a `body`.
 * -> { present: false, reason: 'wrong_profile' | 'unreachable' }. Pure.
 */
export function healthFailure(err) {
  const status = Number(err?.status ?? err?.statusCode ?? err?.response?.status)
  const wrong = status === 404 || NOT_FOUND.test(`${textOf(err?.message)} ${textOf(err?.body)} ${textOf(err?.statusText)}`)
  return { present: false, reason: wrong ? 'wrong_profile' : 'unreachable' }
}
