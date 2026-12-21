/**
 * The « Aprendizaje » page, as pure data: what `GET /learning` says about how each factory agent learns (hermes_officecraft/learning_view.py),
 * cleaned again here (the page never trusts a text it did not write), grouped per agent, and the owner's commands (`POST /learning/command`)
 * with the optimistic « pendiente » bookkeeping. No SDK, no DOM, no clock of its own: every function takes the time it needs.
 *
 * The page exists only when the agent half announces the read (`/health` `reads` has `learning`: a factory was found).
 */
import { healthFailure } from './health.js'
import { toMsIso } from './modelsTab.js'
import { count, num, oneLine } from './util.js'

/** Read again at this pace while the page is visible. */
export const LEARNING_POLL_MS = 10_000
export const TEXT_MAX = 300
/** The tab of the lessons that apply to every agent. */
export const ALL_TAB = '*'
export const OPS = ['approve', 'reject', 'retire', 'reactivate', 'edit', 'add', 'pin', 'unpin', 'delete']
export const ORIGINS = ['auto', 'retro', 'owner', 'agent']
export const STATUSES = ['proposed', 'active', 'retired', 'rejected']
/** A sent command is shown as waiting at least this long even when the factory's folder does not list it (yet). */
export const SENT_GRACE_MS = 4_000
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/
const AGENT_RE = /^(\*|[a-z0-9][a-z0-9_.-]{0,63})$/
const STAGES_DEFAULT = ['plan', 'requirements', 'architecture', 'design', 'copy', 'frontend', 'backend', 'review', 'qa', 'security', 'release', 'marketing']

export const learningOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('learning')

/**
 * What the page says: `loading`, `wrong_profile`, `unreachable`, `restart` (the backend is there but has not loaded this route: Hermes must restart
 * its server), `nofactory`, `nodata` (the factory has no lessons or scorecard yet), `error`, `ready`.
 */
export function learningStatus({ health, error = null, data = null }) {
  if (!health) return 'loading'
  if (health.reason === 'wrong_profile') return 'wrong_profile'
  if (!health.present) return 'unreachable'
  if (!learningOn(health)) return health.reads?.includes('factory') ? 'restart' : 'nofactory'
  if (data) return !data.configured ? 'nofactory' : data.hasData ? 'ready' : 'nodata'
  if (error) return healthFailure(error).reason === 'wrong_profile' ? 'restart' : 'error'
  return 'loading'
}

const text = (v, max = TEXT_MAX) => oneLine(v).slice(0, max)
const nz = v => count(v) ?? 0

const toLesson = l => {
  if (!l || typeof l !== 'object' || typeof l.id !== 'string' || !ID_RE.test(l.id)) return null
  if (typeof l.agent !== 'string' || !AGENT_RE.test(l.agent) || !STATUSES.includes(l.status)) return null
  const body = text(l.text)
  if (!body) return null
  return {
    id: l.id,
    agent: l.agent,
    stage: typeof l.stage === 'string' && l.stage ? text(l.stage, 32) : null,
    text: body,
    origin: ORIGINS.includes(l.origin) ? l.origin : 'auto',
    sourceKind: text(l.source_kind, 40) || null,
    sourceRef: text(l.source_ref, 120) || null,
    status: l.status,
    pinned: l.pinned === true || l.pinned === 1,
    createdMs: toMsIso(l.created_at) ?? null,
    updatedMs: toMsIso(l.updated_at) ?? null,
    applied: nz(l.applied),
    recurrences: nz(l.recurrences)
  }
}

const TREND_KEYS = ['done', 'timeouts', 'scope_strikes', 'fix_loops']
const toCard = c => {
  const trend = {}
  for (const k of TREND_KEYS) {
    const p = c?.trend?.[k]
    if (Array.isArray(p) && p.length >= 2 && num(p[0]) !== null && num(p[1]) !== null) trend[k] = [p[0], p[1]]
  }
  return {
    done: nz(c.done), runs: nz(c.runs), timeouts: nz(c.timeouts), crashes: nz(c.crashes), scopeStrikes: nz(c.scope_strikes), fixLoops: nz(c.fix_loops),
    givenUp: nz(c.given_up), avgMinutes: nz(c.avg_minutes), lessonsActive: nz(c.lessons_active), lessonsProposed: nz(c.lessons_proposed),
    recurrencesTotal: nz(c.recurrences_total), trend
  }
}

const toCommand = c => {
  if (!c || typeof c !== 'object' || !OPS.includes(c.op) || typeof c.file !== 'string' || !c.file) return null
  return {
    file: text(c.file, 80),
    op: c.op,
    id: typeof c.id === 'string' && ID_RE.test(c.id) ? c.id : null,
    agent: typeof c.agent === 'string' && AGENT_RE.test(c.agent) ? c.agent : null,
    text: text(c.text) || null,
    error: text(c.error, 300) || null
  }
}

/** `GET /learning` -> the view; « no factory » and « failed » are answers too. */
export function toLearning(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, configured: false, reason: 'unreadable' }
  if (raw.configured === false) return { ok: true, configured: false, hasData: false, roster: [], lessons: [], scorecard: {}, pending: [], failed: [], stages: STAGES_DEFAULT }
  if (raw.ok !== true) return { ok: false, configured: raw.configured === true, reason: oneLine(raw.reason).slice(0, 40) || 'unknown' }
  const list = v => (Array.isArray(v) ? v : [])
  const scorecard = {}
  for (const [id, c] of Object.entries(raw.scorecard?.agents && typeof raw.scorecard.agents === 'object' ? raw.scorecard.agents : {})) {
    if (AGENT_RE.test(id) && c && typeof c === 'object') scorecard[id] = toCard(c)
  }
  const stages = list(raw.stages).filter(s => typeof s === 'string' && /^[a-z]{2,32}$/.test(s))
  return {
    ok: true,
    configured: true,
    hasData: raw.has_data === true,
    atMs: toMsIso(raw.generated_at) ?? null,
    roster: list(raw.roster).filter(a => a && typeof a.id === 'string' && AGENT_RE.test(a.id) && a.id !== ALL_TAB)
      .map(a => ({ name: a.id, animal: text(a.animal, 40) || null, title: text(a.title, 60) || null })),
    stages: stages.length ? stages : STAGES_DEFAULT,
    lessons: list(raw.lessons).map(toLesson).filter(Boolean),
    scorecard,
    pending: list(raw.pending).map(toCommand).filter(Boolean),
    failed: list(raw.failed).map(toCommand).filter(Boolean)
  }
}

/** The tab names of the page: « the whole factory » first, then the agents. */
export const tabNames = view => [ALL_TAB, ...view.roster.map(a => a.name)]

/** The tab on show: the one chosen if it still exists, else the whole-factory one. */
export const pickTab = (names, chosen) => (chosen && names.includes(chosen) ? chosen : names[0] ?? ALL_TAB)

/** The proposed lessons of an agent (or `ALL_TAB`): the number on its tab. */
export const proposedCount = (view, agent) => view.lessons.filter(l => l.agent === agent && l.status === 'proposed').length
export const proposedTotal = view => view.lessons.filter(l => l.status === 'proposed').length

/** The lessons of one tab, in the page's four groups (newest change first, as the agent half sends them). */
export function groupLessons(view, agent) {
  const mine = view.lessons.filter(l => l.agent === agent)
  const byNew = (a, b) => (b.updatedMs ?? b.createdMs ?? 0) - (a.updatedMs ?? a.createdMs ?? 0)
  return {
    owner: mine.filter(l => l.status === 'active' && l.pinned).sort(byNew),
    proposed: mine.filter(l => l.status === 'proposed').sort(byNew),
    active: mine.filter(l => l.status === 'active' && !l.pinned).sort(byNew),
    history: mine.filter(l => l.status === 'retired' || l.status === 'rejected').sort(byNew)
  }
}

/** For these figures a LOWER number is the better one. */
const LOWER_IS_BETTER = new Set(['timeouts', 'scope_strikes', 'fix_loops'])

/** `[current, previous]` week -> `{ dir: 'up'|'down'|'flat', tone: 'good'|'bad'|'flat', delta }`; `null` without a pair. */
export function trendOf(key, pair) {
  if (!Array.isArray(pair) || pair.length < 2) return null
  const [cur, prev] = pair
  const delta = cur - prev
  if (!delta) return { dir: 'flat', tone: 'flat', delta: 0 }
  const better = LOWER_IS_BETTER.has(key) ? delta < 0 : delta > 0
  return { dir: delta > 0 ? 'up' : 'down', tone: better ? 'good' : 'bad', delta }
}

/** The tiles of an agent's scorecard (`null` when the factory gave none for it): the numbers, each with its trend. */
export function tilesOf(view, agent, lessons = null) {
  const c = view.scorecard[agent]
  const mine = lessons ?? view.lessons.filter(l => l.agent === agent)
  const activeNow = mine.filter(l => l.status === 'active').length
  const recur = mine.reduce((n, l) => n + (l.status === 'active' ? l.recurrences : 0), 0)
  if (!c) {
    return agent === ALL_TAB || !mine.length ? null : { tiles: [], lessonsActive: activeNow, recurrences: recur }
  }
  const tile = (key, value, trendKey) => ({ key, value, trend: trendKey ? trendOf(trendKey, c.trend[trendKey]) : null, now: trendKey ? c.trend[trendKey]?.[0] ?? null : null, before: trendKey ? c.trend[trendKey]?.[1] ?? null : null })
  return {
    tiles: [tile('done', c.done, 'done'), tile('timeouts', c.timeouts, 'timeouts'), tile('scopeStrikes', c.scopeStrikes, 'scope_strikes'),
      tile('fixLoops', c.fixLoops, 'fix_loops'), tile('avgMinutes', c.avgMinutes, null)],
    lessonsActive: c.lessonsActive || activeNow,
    recurrences: c.recurrencesTotal || recur
  }
}

/** The text of a command as the factory takes it: one line, 1..300 characters. -> the text or `null`. */
export function cleanText(raw) {
  const t = oneLine(raw)
  return t && [...t].length <= TEXT_MAX ? t : null
}

/** The body of `POST /learning/command`, or `null` when what was asked cannot be a command. */
export function commandBody(op, { id, agent, stage, text: raw } = {}) {
  if (!OPS.includes(op)) return null
  if (op === 'add') {
    const t = cleanText(raw)
    if (!t || !agent || !AGENT_RE.test(agent)) return null
    return { op, agent, ...(stage ? { stage } : {}), text: t }
  }
  if (!id || !ID_RE.test(id)) return null
  if (op === 'edit') {
    const t = cleanText(raw)
    return t ? { op, id, ...(stage ? { stage } : {}), text: t } : null
  }
  return { op, id }
}

/**
 * The commands that wait, for the page to mark « pendiente »: those the factory's folder lists, plus those this page sent a moment ago that the folder
 * does not list yet (the read may be older than the send). A sent command that the factory has taken (done or failed) leaves the list; the
 * lessons of the next read say what it did. `sent` = `[{ file, op, id, agent, text, atMs }]`.
 * -> `{ sent (what to keep), waiting: [command], ids: Map<lessonId, op[]>, adds: [command], failed: [command] }`.
 */
export function pendingView(sent, view, nowMs, dismissed = []) {
  const listed = new Set(view.pending.map(c => c.file))
  const failedFiles = new Set(view.failed.map(c => c.file))
  const keep = sent.filter(s => !failedFiles.has(s.file) && (listed.has(s.file) || nowMs - s.atMs < SENT_GRACE_MS))
  const extra = keep.filter(s => !listed.has(s.file)).map(s => ({ file: s.file, op: s.op, id: s.id ?? null, agent: s.agent ?? null, text: s.text ?? null, error: null }))
  const waiting = [...view.pending, ...extra]
  const ids = new Map()
  for (const c of waiting) if (c.id) ids.set(c.id, [...(ids.get(c.id) ?? []), c.op])
  return { sent: keep, waiting, ids, adds: waiting.filter(c => c.op === 'add'), failed: view.failed.filter(c => !dismissed.includes(c.file)) }
}

/** The failed commands that belong to a tab: its agent's, and for the whole-factory tab those of `*` or of no agent. */
export const failedFor = (failed, view, agent) => failed.filter(c => {
  const a = c.agent ?? view.lessons.find(l => l.id === c.id)?.agent ?? ALL_TAB
  return a === agent
})
