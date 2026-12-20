/**
 * The « Modelos » tab, as pure data: what `GET /models` says about the models of the software factory's router (hermes_officecraft/models_view.py),
 * cleaned again here (the page never trusts a text it did not write), counted, grouped, filtered and highlighted; the countdown of each model
 * until it gets its quota back. No SDK, no DOM, no clock of its own: every function takes the time it needs.
 *
 * The tab exists only when the agent half announces the read (`/health` `reads` has `models`: a factory was found).
 */
import { toMs } from './time.js'
import { count, num, oneLine } from './util.js'

/** The tab reads again at this pace while it is shown. */
export const MODELS_POLL_MS = 15_000
/** Above this share of an agent's work done by the local model the page warns (the cloud models are the good ones). */
export const OLLAMA_WARN = 0.2

export const modelsOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('models')

export const STATUSES = Object.freeze(['available', 'local', 'busy', 'cooling', 'exhausted', 'degraded', 'no_key', 'disabled', 'down'])
/** The four big numbers, and what goes in each: `off` (no key) is never counted as a fault, only noted. */
export const BUCKETS = Object.freeze(['available', 'busy', 'exhausted', 'down'])
const BUCKET = { available: 'available', local: 'available', busy: 'busy', cooling: 'busy', exhausted: 'exhausted', degraded: 'down', disabled: 'down', down: 'down', no_key: 'off' }
const TONE = { available: 'ok', local: 'ok', busy: 'warn', cooling: 'warn', exhausted: 'bad', degraded: 'deg', disabled: 'off', down: 'off', no_key: 'off' }
export const bucketOf = status => BUCKET[status] ?? 'off'
/** `ok` green, `warn` amber, `bad` red, `deg` purple, `off` grey. */
export const toneOf = status => TONE[status] ?? 'off'
/** A model that needs attention: busy, out of quota or down (not one that simply has no key). */
export const isProblem = status => { const b = bucketOf(status); return b === 'busy' || b === 'exhausted' || b === 'down' }

const PROVIDER_LABEL = { openrouter: 'OpenRouter', nvidia: 'NVIDIA', gemini: 'Gemini', groq: 'Groq', ollama: 'Local' }
export const providerLabel = id => PROVIDER_LABEL[id] ?? (oneLine(id).slice(0, 24) || '?')

const name = (v, n = 80) => oneLine(v).slice(0, n) || null
const status = v => (STATUSES.includes(v) ? v : 'down')
const PROV_STATUSES = ['available', 'cooling', 'exhausted', 'no_key', 'disabled', 'down']

const toProvider = p => ({
  id: name(p?.id, 24),
  local: p?.local === true,
  rpm: count(p?.limits?.rpm),
  rpd: count(p?.limits?.rpd),
  usedToday: count(p?.used_today) ?? 0,
  resetsAtMs: toMsIso(p?.resets_at),
  status: PROV_STATUSES.includes(p?.status) ? p.status : 'down',
  untilMs: toMsIso(p?.until)
})
export const toMsIso = v => {
  if (typeof v !== 'string') return toMs(v)
  const t = Date.parse(v)
  return Number.isFinite(t) ? t : null
}
const toModel = m => {
  const st = status(m?.status)
  return {
    id: name(m?.id, 160),
    provider: name(m?.provider, 24),
    label: name(m?.label, 60) || name(m?.id, 60),
    free: m?.free === true,
    roles: (Array.isArray(m?.roles) ? m.roles : []).map(r => name(r, 24)).filter(Boolean),
    status: st,
    tone: toneOf(st),
    reason: name(m?.reason, 160) || '',
    untilMs: toMsIso(m?.until),
    todayOk: count(m?.today_ok) ?? 0,
    todayFail: count(m?.today_fail) ?? 0,
    lastOkMs: toMsIso(m?.last_ok_at),
    lastOutcome: name(m?.last_outcome, 24),
    lastError: name(m?.last_error, 120),
    context: count(m?.context),
    tools: typeof m?.tools === 'boolean' ? m.tools : null,
    vision: typeof m?.vision === 'boolean' ? m.vision : null
  }
}
const toAgent = a => ({
  name: name(a?.name, 64),
  animal: name(a?.animal, 40),
  role: name(a?.role, 24),
  currentModel: name(a?.current_model, 160),
  lastOkMs: toMsIso(a?.last_ok_at),
  window: (Array.isArray(a?.window) ? a.window : []).filter(w => w && typeof w === 'object' && name(w.model, 160))
    .map(w => ({ model: name(w.model, 160), ok: count(w.ok) ?? 0, fail: count(w.fail) ?? 0 })),
  ollamaShare: Math.min(1, Math.max(0, num(a?.ollama_share) ?? 0))
})

/** `GET /models` -> `{ ok, configured, ... }`; `configured: false` and `ok: false` are answers too (the page says which). */
export function toModelsView(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, configured: false, reason: 'unreadable' }
  if (raw.configured === false) return { ok: true, configured: false, stale: false, atMs: null, routerUp: false, providers: [], models: [], agents: [], windowHours: 24 }
  if (raw.ok !== true) return { ok: false, configured: raw.configured === true, reason: oneLine(raw.reason).slice(0, 40) || 'unknown' }
  const list = (v, map) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object').map(map) : [])
  return {
    ok: true,
    configured: true,
    stale: raw.stale === true,
    atMs: toMsIso(raw.generated_at) ?? toMs(raw.at),
    routerUp: raw.router?.up === true,
    providers: list(raw.providers, toProvider).filter(p => p.id),
    models: list(raw.models, toModel).filter(m => m.id),
    agents: list(raw.agents, toAgent).filter(a => a.name),
    windowHours: count(raw.window_hours) ?? 24
  }
}

/** The four big numbers (+ `off`: no key). */
export function summarize(models) {
  const out = { available: 0, busy: 0, exhausted: 0, down: 0, off: 0 }
  for (const m of models) out[bucketOf(m.status)] += 1
  return out
}

/** Groups of the cards: the providers' order, a provider with no model left out; models of a provider the list does not know go last. */
export function groupByProvider(models, providers) {
  const order = providers.map(p => p.id)
  for (const m of models) if (!order.includes(m.provider)) order.push(m.provider)
  const byId = new Map(providers.map(p => [p.id, p]))
  return order.map(id => ({ id, label: providerLabel(id), provider: byId.get(id) ?? null, models: models.filter(m => m.provider === id) })).filter(g => g.models.length)
}

/** The roles that exist, sorted, for the filter. */
export function rolesOf(models, agents) {
  const set = new Set()
  for (const m of models) for (const r of m.roles) set.add(r)
  for (const a of agents) if (a.role) set.add(a.role)
  return [...set].sort()
}

/** `{ role: 'all'|<role>, bucket: 'all'|<bucket>, problems: bool }`. */
export const NO_FILTER = Object.freeze({ role: 'all', bucket: 'all', problems: false })
export const filtering = f => f.role !== 'all' || f.bucket !== 'all' || f.problems

export function filterModels(models, f) {
  return models.filter(m => (f.role === 'all' || m.roles.includes(f.role)) && (f.bucket === 'all' || bucketOf(m.status) === f.bucket) && (!f.problems || isProblem(m.status)))
}

/**
 * The agents on show: those of the role; with a status filter or « only problems », those whose current model passes it
 * (« only problems » also keeps an agent that had failures in the window).
 */
export function visibleAgents(agents, modelsById, f) {
  return agents.filter(a => {
    if (f.role !== 'all' && a.role !== f.role) return false
    if (f.bucket === 'all' && !f.problems) return true
    const cur = a.currentModel ? modelsById.get(a.currentModel) : null
    if (f.bucket !== 'all' && !(cur && bucketOf(cur.status) === f.bucket)) return false
    if (f.problems && !(cur && isProblem(cur.status)) && !a.window.some(w => w.fail > 0)) return false
    return true
  })
}

/** Agents that did work in the window first (most work first), then by name. */
export function sortAgents(agents) {
  const work = a => a.window.reduce((n, w) => n + w.ok, 0)
  return [...agents].sort((x, y) => work(y) - work(x) || x.name.localeCompare(y.name))
}

/**
 * What a click highlights: `{ kind: 'model'|'agent', id }` -> the models and agents that go with it; no selection = nothing is dimmed (`on: false`).
 * An agent « used » a model when it had a success with it in the window, or it is its current one.
 */
export function highlight(sel, agents) {
  if (!sel) return { on: false, models: new Set(), agents: new Set() }
  const used = a => new Set([...(a.currentModel ? [a.currentModel] : []), ...a.window.filter(w => w.ok > 0).map(w => w.model)])
  if (sel.kind === 'model') return { on: true, models: new Set([sel.id]), agents: new Set(agents.filter(a => used(a).has(sel.id)).map(a => a.name)) }
  const a = agents.find(x => x.name === sel.id)
  return { on: true, models: a ? used(a) : new Set(), agents: new Set([sel.id]) }
}

/** The share of an agent's successes served by a local model (0..1); `isLocal(modelId)`. */
export function localShare(window, isLocal) {
  let total = 0
  let local = 0
  for (const w of window) { total += w.ok; if (isLocal(w.model)) local += w.ok }
  return total ? local / total : 0
}
export const shareLevel = share => (share > OLLAMA_WARN ? 'warn' : 'ok')
export const percent = share => Math.round(share * 100)

/** The stacked bar of an agent: one segment per model by its successes, then one for the failures; widths in % of everything tried (they add up to 100). */
export function barSegments(window) {
  const ok = window.filter(w => w.ok > 0)
  const fail = window.reduce((n, w) => n + w.fail, 0)
  const total = ok.reduce((n, w) => n + w.ok, 0) + fail
  if (!total) return []
  const out = ok.map(w => ({ kind: 'ok', model: w.model, n: w.ok, pct: (w.ok / total) * 100 }))
  if (fail) out.push({ kind: 'fail', model: null, n: fail, pct: (fail / total) * 100 })
  return out
}

// ---------------------------------------------------------------- the countdown

/** Milliseconds left until `untilMs`, never below 0; `null` when there is no end. */
export const remainingMs = (untilMs, nowMs) => (Number.isFinite(untilMs) ? Math.max(0, untilMs - nowMs) : null)

/**
 * « 45 s », « 4 min 37 s », « 6 h 12 min », « 1 d 3 h ». The seconds drop out once an hour is left; a minute is never shown as « 0 min 59 s ».
 * `u` = the unit words of the language (the same in es and en; `d` is « j » in French).
 */
export function remainingText(ms, u = { d: 'd', h: 'h', min: 'min', s: 's' }) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const s = Math.ceil(ms / 1000)
  if (s < 60) return `${s} ${u.s}`
  if (s < 3600) return `${Math.floor(s / 60)} ${u.min} ${s % 60 ? `${String(s % 60)} ${u.s}` : ''}`.trim()
  const min = Math.floor(s / 60)
  if (min < 1440) return `${Math.floor(min / 60)} ${u.h}${min % 60 ? ` ${min % 60} ${u.min}` : ''}`
  const h = Math.floor(min / 60)
  return `${Math.floor(h / 24)} ${u.d}${h % 24 ? ` ${h % 24} ${u.h}` : ''}`
}

/** The same, rounded to the minute: what a screen reader gets (it changes once a minute, not every second). */
export function coarseText(ms, u) {
  if (!Number.isFinite(ms) || ms <= 0) return ''
  return remainingText(ms < 60_000 ? ms : Math.ceil(ms / 60_000) * 60_000, u)
}

/** « 19:00 », prefixed by today's or tomorrow's word when it is not today (local time of the page); a farther day gets its date. */
export function clockText(untilMs, nowMs, words = { today: 'hoy', tomorrow: 'mañana' }) {
  if (!Number.isFinite(untilMs)) return ''
  const at = new Date(untilMs)
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((day(at) - day(new Date(nowMs))) / 86_400_000)
  const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  if (diff <= 0) return `${words.today} ${hm}`
  if (diff === 1) return `${words.tomorrow} ${hm}`
  return `${String(at.getDate()).padStart(2, '0')}/${String(at.getMonth() + 1).padStart(2, '0')} ${hm}`
}

/** How long each kind of wait lasts at most, for the ring: a busy pool seconds, a cooldown minutes, a degraded provider 30 min, a quota the day. */
const SPAN_MS = { busy: 60_000, cooling: 600_000, degraded: 1_800_000 }
export function ringFraction(statusName, untilMs, nowMs) {
  const left = remainingMs(untilMs, nowMs)
  if (left == null) return 0
  return Math.min(1, left / (SPAN_MS[statusName] ?? 86_400_000))
}

/** `id@until` of every model (or provider) whose countdown has run out since `seen`: the page reads again for each one, once. */
export function expiredKeys(items, nowMs, seen = new Set()) {
  const out = []
  for (const it of items) {
    if (Number.isFinite(it.untilMs) && it.untilMs <= nowMs) {
      const key = `${it.id}@${it.untilMs}`
      if (!seen.has(key)) out.push(key)
    }
  }
  return out
}

/** The free tier note: providers that have a daily limit, with how much is used and when the day starts again. */
export function quotaNotes(providers) {
  return providers.filter(p => p.rpd && !p.local).map(p => ({ id: p.id, label: providerLabel(p.id), used: p.usedToday, limit: p.rpd, resetsAtMs: p.resetsAtMs, full: p.usedToday >= p.rpd }))
}
