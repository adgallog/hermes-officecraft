/**
 * What the office page DECIDES, as pure functions: no SDK, no DOM, no clock of its own, no React. The
 * components (OfficePage.jsx, PanelPage.jsx, ...) only wire these to hooks and elements; tests/js/page.test.mjs checks them
 * by value under node (a mutated condition fails a test, which a regex on the component's source never guaranteed).
 *
 * The banner. ONE discreet `role="status"` line says two things: the last reading of /live is old because the read keeps
 * failing (`errorUpdatedAt > dataUpdatedAt`), and which sources the agent half could not read (`partial`).
 */
import { gameShown } from './game.js'
import { toPartial } from './history.js'
import { NARROW_AT } from './tabs.js'
import { escapeCloses } from '../ui/dialogKeys.js'

/** At or below 700 px of pane (the pane the plugin gets, not the window) the page drops to its narrow layout (a short header, the replay's facts in a drawer). */
export const DRAWER_BELOW = NARROW_AT + 1

/** Sober mode: the game layer computes and shows nothing unless it is on AND /history answered AND the office is complete. */
export const soberOf = (gameOn, history, office) => !gameShown(gameOn, history ?? null, office)

/**
 * What the page body is: `loading` (first read pending), `unreachable` (no reading at all: a failure AFTER a good read keeps the
 * office), `empty` (nobody to draw), `office`. roster = { isLoading, isError, hasData, deskCount }.
 */
export function bodyOf({ isLoading, isError, hasData, deskCount }) {
  if (isLoading && !hasData) return 'loading'
  if (isError && !(deskCount > 0)) return 'unreachable'
  if (!(deskCount > 0)) return 'empty'
  return 'office'
}

/**
 * Escape closes the replay's drawer (the facts of the past, over the office of a narrow pane), only while it is open, by the dialogs' rule (ui/dialogKeys.js `escapeCloses`): an Escape that ends an
 * input-method composition, comes with a modifier, or was already handled by a field (`defaultPrevented`) is not a close. `e` = the key event.
 */
export const drawerKeyCloses = ({ narrow, drawerOpen }, e) =>
  escapeCloses(e) && !e.defaultPrevented && Boolean(narrow) && Boolean(drawerOpen)

/* ---------- staleness of /live ---------- */

/** When /live is failing: the time of the last good reading (ms), else null (fine, or never read: nothing to call stale). */
export function staleOf(query) {
  const data = Number(query?.dataUpdatedAt) || 0
  const error = Number(query?.errorUpdatedAt) || 0
  return data > 0 && error > data ? data : null
}

/* ---------- partial ---------- */

/** `partial` of /live and /history merged: one entry per source (first reason kept), sorted by source. Absent field -> []. */
export function partialSources(live, history) {
  const by = new Map()
  for (const p of [...(toPartial(live?.partial) ?? []), ...(toPartial(history?.partial) ?? [])]) if (!by.has(p.source)) by.set(p.source, p)
  return [...by.values()].sort((a, b) => a.source.localeCompare(b.source, 'en'))
}

const SOURCE_KINDS = new Set(['kanban', 'profiles', 'sessions', 'gateway', 'ops', 'cron'])

/** Sources as the page says them: [{ kind, name }] (`kanban:<slug>`, `sessions:<profile>`, `cron:<profile>` carry a name), at most `max`, the rest counted. */
export function partialView(partial, max = 4) {
  const labels = (partial || []).map(p => {
    const [kind, ...rest] = String(p.source).split(':')
    return SOURCE_KINDS.has(kind) ? { kind, name: rest.join(':') } : { kind: 'unknown', name: '' }
  })
  return { labels: labels.slice(0, max), more: Math.max(0, labels.length - max) }
}

/** The banner of the page: null when there is nothing to say, else { staleMs, partial } (staleMs null when only partial). */
export function bannerOf({ live, history, streaks = null }) {
  const staleMs = staleOf(live)
  // with the streaks of the reads (usePartialStreaks) a transient failure is not said until it repeats; without them, everything is said
  const said = (body, key) => (streaks ? { ...body, partial: confirmedPartial(toPartial(body?.partial) ?? [], streaks[key]) } : body)
  const partial = partialView(partialSources(said(live?.data, 'live'), said(history, 'history')))
  if (staleMs == null && !partial.labels.length) return null
  return { staleMs, partial }
}

/* ---------- the page ---------- */

/**
 * Everything the page decides from what the hooks returned.
 *   width   layout (0 = not measured yet)
 *   roster { isLoading, isError, hasData }, deskCount
 *   gameOn, history (the /history reading or null), office (buildOffice)
 *   live { data, dataUpdatedAt, errorUpdatedAt }
 */
export function pageModel({ width, roster, deskCount, gameOn, history, office, live, streaks = null }) {
  const narrow = width > 0 && width < DRAWER_BELOW
  const sober = soberOf(gameOn, history, office)
  return {
    narrow,
    body: bodyOf({ ...roster, deskCount }),
    sober,
    showGameBar: !sober && deskCount > 0,
    banner: bannerOf({ live, history, streaks })
  }
}

/* ---------- a partial reading is said once it lasts ---------- */

/**
 * A bot's `state.db` that misses its 0.3 s slot while a worker is writing (or the 0.45 s budget of the
 * whole session phase) is flagged `sessions:<bot>` / `locked` for that ONE read, and is left alone for the next 30 s. That is a blip, not
 * a missing source: the banner « Partial data · 1 source » would flash and be gone at the next read.
 * So a transient reason (`locked`, `unreadable`) is shown only after `PARTIAL_CONFIRM_READS` reads of that route in a row name the same
 * source; a structural one (`schema`: Hermes changed a table; `missing`: no such file) is shown at once.
 */
export const PARTIAL_CONFIRM_READS = 2
const TRANSIENT = new Set(['locked', 'unreadable'])

/** Consecutive reads naming each source: `streaks` (Map source -> n) of the previous reads, `partial` of the new one -> the new Map. */
export function nextStreaks(streaks, partial) {
  const next = new Map()
  for (const p of partial || []) next.set(p.source, (streaks?.get(p.source) ?? 0) + 1)
  return next
}

/** The entries of `partial` worth saying now (see above). */
export function confirmedPartial(partial, streaks, min = PARTIAL_CONFIRM_READS) {
  return (partial || []).filter(p => !TRANSIENT.has(p.reason) || (streaks?.get(p.source) ?? 0) >= min)
}
