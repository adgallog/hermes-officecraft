/**
 * The « Fábrica » tab, as pure data: what `GET /factory` says about the software factory (hermes_officecraft/factory_view.py), cleaned
 * again here (the page never trusts a text it did not write), sorted and counted. No SDK, no DOM, no clock of its own.
 *
 * The tab exists only when the agent half announces the read (`/health` `reads` has `factory`: a factory was found); without it nothing here runs.
 * Every figure is the factory's own (`factory scorecard`); a missing one is `null`, never 0.
 */
import { toMs } from './time.js'
import { count, num, oneLine } from './util.js'

/** `/factory` is read at most once a minute (the agent half caches it for the same time). */
export const FACTORY_POLL_MS = 60_000
/** The factory flags an agent from this many strikes (factory/board/scorecard.py `FLAG_STRIKES`). */
export const FLAG_STRIKES = 2

/** The tab is offered only when a factory is configured: `/health` announces the read. */
export const factoryOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('factory')

const FAIL_KINDS = new Set(['crash', 'timeout', 'protocol', 'gave_up', 'blocked', 'alert'])
const UNDONE_KINDS = new Set(['gave_up', 'blocked_long', 'rejected_gate'])
const name = v => oneLine(v).slice(0, 80) || null
const text = v => oneLine(v).slice(0, 200)

const toAgent = a => {
  const strikes = {}
  if (a?.strikes && typeof a.strikes === 'object') for (const [k, v] of Object.entries(a.strikes)) if (count(v) != null) strikes[oneLine(k).slice(0, 24)] = v
  return {
    agent: name(a?.agent),
    cards: count(a?.cards) ?? 0,
    done: count(a?.done) ?? 0,
    runs: count(a?.runs) ?? 0,
    retries: count(a?.retries) ?? 0,
    crashes: count(a?.crashes_timeouts) ?? 0,
    protocol: count(a?.protocol_violations) ?? 0,
    blocks: count(a?.blocks) ?? 0,
    givenUp: count(a?.given_up) ?? 0,
    medianS: num(a?.median_seconds),
    totalS: num(a?.total_seconds),
    strikes,
    strikeTotal: count(a?.strike_total) ?? Object.values(strikes).reduce((n, v) => n + v, 0)
  }
}
const one = (o, extra = {}) => ({ kind: name(o?.kind), product: name(o?.product), board: name(o?.board), task: name(o?.task), title: text(o?.title), agent: name(o?.agent), atMs: toMs(o?.at), ...extra })

/**
 * `GET /factory` -> `{ ok, configured, ... }`. `configured: false` (no factory found) and `ok: false` (read failed, with its `reason`) are
 * answers too: the page says which, it never draws an empty table as if the factory had no agents.
 */
export function toFactory(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, configured: false, reason: 'unreadable' }
  if (raw.configured === false) return { ok: true, configured: false }
  if (raw.ok !== true) return { ok: false, configured: raw.configured === true, reason: oneLine(raw.reason).slice(0, 40) || 'unknown' }
  const list = (v, map) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object').map(map) : [])
  return {
    ok: true,
    configured: true,
    stale: raw.stale === true,
    atMs: toMs(raw.at),
    product: name(raw.product),
    products: list(raw.products, p => ({ slug: name(p.slug), name: name(p.name) || name(p.slug), board: name(p.board), status: name(p.status) })).filter(p => p.slug),
    agents: list(raw.scorecard?.agents, toAgent).filter(a => a.agent),
    wins: list(raw.wins, w => one(w, { runs: count(w.runs) ?? 0 })),
    failures: list(raw.failures, f => one(f)).filter(f => FAIL_KINDS.has(f.kind)),
    repeats: list(raw.repeats, r => ({ kind: name(r.kind), agent: name(r.agent), label: r.label ? text(r.label) : null, count: count(r.count) ?? 0, lastMs: toMs(r.last), products: Array.isArray(r.products) ? r.products.map(name).filter(Boolean) : [] })),
    undone: list(raw.undone, u => one(u)).filter(u => UNDONE_KINDS.has(u.kind)),
    alerts: list(raw.alerts, a => ({ atMs: toMs(a.ts), product: name(a.product), message: text(a.message), seen: a.seen === true })),
    gates: { waiting: count(raw.gates?.waiting) ?? 0, rejected: count(raw.gates?.rejected) ?? 0 }
  }
}

/* ---------- the table of agents ---------- */

/** The columns of the table, in order: key, the figure it sorts by, and whether the biggest is the first click (a count) or the name is. */
export const COLUMNS = Object.freeze([
  { key: 'agent', get: a => a.agent, text: true },
  { key: 'done', get: a => a.done },
  { key: 'runs', get: a => a.runs },
  { key: 'retries', get: a => a.retries },
  { key: 'fails', get: a => failsOf(a) },
  { key: 'blocks', get: a => a.blocks },
  { key: 'givenUp', get: a => a.givenUp },
  { key: 'strikes', get: a => a.strikeTotal },
  { key: 'median', get: a => a.medianS }
])

/** Crashes, timeouts and protocol violations: what the factory counts as the agent failing (its scorecard keeps them apart). */
export const failsOf = a => a.crashes + a.protocol

/** The flags of an agent, as codes (the page translates them): the factory's own two rules (`scorecard.build_scorecard`). */
export function flagsOf(a) {
  const out = []
  if (a.strikeTotal >= FLAG_STRIKES) out.push('strikes')
  if (a.givenUp) out.push('givenUp')
  return out
}

/** Agents sorted by a column; a missing figure (`null`) always last; ties by name. `dir` = 'asc' | 'desc'. */
export function sortAgents(agents, key = 'agent', dir = 'asc') {
  const col = COLUMNS.find(c => c.key === key) ?? COLUMNS[0]
  const sign = dir === 'desc' ? -1 : 1
  return [...agents].sort((x, y) => {
    const a = col.get(x)
    const b = col.get(y)
    if (a == null || b == null) return (a == null) - (b == null) || x.agent.localeCompare(y.agent, 'en')
    const d = col.text ? String(a).localeCompare(String(b), 'en') : a - b
    return d * sign || x.agent.localeCompare(y.agent, 'en')
  })
}

/** The direction a first click on a column sorts in: names A to Z, figures biggest first. */
export const firstDir = key => (COLUMNS.find(c => c.key === key)?.text ? 'asc' : 'desc')

/** « 1 min 06 s », « 42 s », « 1 h 02 », null -> null: a duration of the scorecard. */
export function span(seconds) {
  const s = num(seconds)
  if (s == null) return null
  const n = Math.round(s)
  if (n < 60) return `${n} s`
  const m = Math.floor(n / 60)
  if (m < 60) return `${m} min ${String(n % 60).padStart(2, '0')} s`
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`
}

/** Only an agent that exists in the office can be selected there (a factory agent that is not a Hermes profile has no desk). */
export const canPick = (agent, office) => Boolean(agent) && (office?.agents || []).some(a => a.name === agent)
