/**
 * The « En curso » page, as pure data: what `GET /work` says about what each agent of the software factory is doing right now
 * (hermes_officecraft/work_view.py), cleaned again here (the page never trusts a text it did not write), ordered and measured.
 * No SDK, no DOM, no clock of its own: every function takes the time it needs.
 *
 * The page exists only when the agent half announces the read (`/health` `reads` has `work`: a factory was found).
 */
import { healthFailure } from './health.js'
import { toMsIso } from './modelsTab.js'
import { count, oneLine } from './util.js'

/** Read again at this pace while the page is visible. */
export const WORK_POLL_MS = 5_000
/** Under this much time left the bar turns amber. */
export const WARN_LEFT_MS = 20 * 60_000

export const workOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('work')

/**
 * What the page says, from what it knows: `loading`, `wrong_profile` (the active profile is not the one with the backend: the notice and the way back),
 * `unreachable`, `restart` (the backend is there but has not loaded this page's route yet: Hermes must restart its server), `nofactory`, `error`, `ready`.
 * `health` = the health query's data, `workError` = the error of `/work`, `data` = the last good `/work`.
 */
export function workStatus({ health, workError = null, data = null }) {
  if (!health) return 'loading'
  if (health.reason === 'wrong_profile') return 'wrong_profile'
  if (!health.present) return 'unreachable'
  // an older backend (no `work` read) that does know the factory is one that was not restarted since the update
  if (!workOn(health)) return health.reads?.includes('factory') ? 'restart' : 'nofactory'
  if (data) return data.configured ? 'ready' : 'nofactory'
  if (workError) return healthFailure(workError).reason === 'wrong_profile' ? 'restart' : 'error'   // a 404 of a route /health says exists
  return 'loading'
}

const name = (v, n = 80) => oneLine(v).slice(0, n) || null
const KINDS = ['tool', 'message', 'thinking']

const toCard = c => (c && typeof c === 'object' && name(c.task_id, 40)
  ? {
      board: name(c.board, 64),
      taskId: name(c.task_id, 40),
      title: name(c.title, 200) || name(c.task_id, 40),
      stage: name(c.stage, 40),
      slice: c.slice && count(c.slice.index) && count(c.slice.count) ? { index: c.slice.index, count: c.slice.count, title: name(c.slice.title, 60) } : null,
      startedMs: toMsIso(c.started_at),
      maxRuntimeS: count(c.max_runtime_s) || null,
      model: name(c.model, 160),
      modelLabel: name(c.model_label, 60)
    }
  : null)

const toTree = w => (w && typeof w === 'object'
  ? {
      path: name(w.path, 400),
      branch: name(w.branch, 80),
      changed: (Array.isArray(w.changed) ? w.changed : []).filter(f => f && name(f.path, 160)).slice(0, 50)
        .map(f => ({ path: name(f.path, 160), status: ['A', 'M', 'D', 'R', 'C', 'U', '?'].includes(f.status) ? f.status : 'M' })),
      changedTotal: count(w.changed_total),
      commits: (Array.isArray(w.commits) ? w.commits : []).filter(c => c && name(c.message, 120)).slice(0, 8)
        .map(c => ({ sha: name(c.sha, 12), message: name(c.message, 120), atMs: toMsIso(c.at) })),
      lastWriteMs: toMsIso(w.last_write_at)
    }
  : null)

const toStep = s => ({ atMs: toMsIso(s?.at), kind: KINDS.includes(s?.kind) ? s.kind : 'tool', tool: name(s?.tool, 40), summary: name(s?.summary, 160) || '' })

const toAgent = a => ({
  name: name(a?.name, 64),
  animal: name(a?.animal, 40),
  role: name(a?.role, 24),
  working: a?.working === true && toCard(a.card) != null,
  card: toCard(a?.card),
  worktree: toTree(a?.worktree),
  activity: (Array.isArray(a?.activity) ? a.activity : []).filter(s => s && typeof s === 'object').slice(0, 20).map(toStep),
  lastDone: a?.last_done && name(a.last_done.title, 160) ? { title: name(a.last_done.title, 160), finishedMs: toMsIso(a.last_done.finished_at) } : null
})

/** Working agents first, then by name. */
export const orderAgents = agents => [...agents].sort((x, y) => Number(y.working) - Number(x.working) || x.name.localeCompare(y.name))

/** `GET /work` -> `{ ok, configured, agents }`; « no factory » and « failed » are answers too. */
export function toWork(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, configured: false, reason: 'unreadable' }
  if (raw.configured === false) return { ok: true, configured: false, stale: false, atMs: null, agents: [] }
  if (raw.ok !== true) return { ok: false, configured: raw.configured === true, reason: oneLine(raw.reason).slice(0, 40) || 'unknown' }
  return {
    ok: true,
    configured: true,
    stale: raw.stale === true,
    atMs: toMsIso(raw.generated_at) ?? null,
    agents: orderAgents((Array.isArray(raw.agents) ? raw.agents : []).filter(a => a && typeof a === 'object').map(toAgent).filter(a => a.name))
  }
}

/** The tab on show: the one chosen if it still exists, else the first working agent, else the first one; `null` with no agents. */
export function pickTab(agents, chosen) {
  if (!agents.length) return null
  if (chosen && agents.some(a => a.name === chosen)) return chosen
  return (agents.find(a => a.working) ?? agents[0]).name
}

/** Time used against the card's limit: `{ usedMs, leftMs, frac (0..1), warn, over }`; `null` when the card has no start or no limit. */
export function timeUsed(card, nowMs) {
  if (!card || !Number.isFinite(card.startedMs) || !card.maxRuntimeS) return null
  const total = card.maxRuntimeS * 1000
  const usedMs = Math.max(0, nowMs - card.startedMs)
  const leftMs = total - usedMs
  return { usedMs, leftMs: Math.max(0, leftMs), frac: Math.min(1, usedMs / total), over: leftMs <= 0, warn: leftMs < WARN_LEFT_MS }
}

/** The icon of a step: what kind of thing it did. */
export function stepKind(step) {
  if (step.kind === 'message') return 'message'
  if (step.kind === 'thinking') return 'thinking'
  const t = (step.tool || '').toLowerCase()
  if (/write|patch|edit|create|save|replace/.test(t)) return 'write'
  if (/terminal|shell|bash|exec|command|run/.test(t)) return 'terminal'
  if (/search|grep|find|glob|query/.test(t)) return 'search'
  if (/read|view|cat|open|list|ls|get/.test(t)) return 'read'
  return 'tool'
}

/** The latest step worth a big line: the newest one that says something, else the newest. */
export const nowStep = activity => activity.find(s => s.summary) ?? activity[0] ?? null
