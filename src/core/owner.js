/**
 * The owner's panel of the software factory, as pure data: what `GET /panel/decisions|digest|ideas` say (hermes_officecraft/factory_panel.py,
 * the only place that knows the factory's own contract), cleaned again here, and which rows of the decisions tab it replaces. Every text is
 * drawn as plain text (some were written by agents). No SDK, no DOM, no clock of its own.
 */
import { multiline } from './office.js'
import { count, num, oneLine, str } from './util.js'

/** The reads are asked again at this pace while the decisions tab is shown; the digest faster while a pause or a resume is running. */
export const DECISIONS_POLL_MS = 20_000
export const DIGEST_POLL_MS = 30_000
export const JOB_POLL_MS = 5_000
export const IDEAS_POLL_MS = 60_000
/** The longest idea the agent half takes. */
export const IDEA_MAX = 4000

/** The panel is offered only when a factory is configured: `/health` announces the read. */
export const ownerOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('panel')

/** The option ids of the factory's contract -> the key of their own words; any other option keeps the factory's label. */
export const OPTION_KEYS = Object.freeze({
  approve: 'approve', reject: 'reject', cancel: 'cancel', retry: 'retry', accept: 'accept', answer: 'answer',
  'APROBAR CALIDAD': 'quality', 'PEDIR MODO LOCAL': 'local', 'OTRO INTENTO': 'round'
})
const REASONS = new Set(['missing', 'version', 'timeout', 'failed', 'bad_output'])

const line = (v, n = 300) => oneLine(v).slice(0, n)
const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/
const slug = v => (typeof v === 'string' && SLUG.test(v) ? v : null)
const ms = v => (num(v) == null ? null : Math.round(num(v) * 1000))
const REF = /^(?:products|state)(?:\/[^/\\:*?"<>|\u0000-\u001f]+)+$/
const refs = v => (Array.isArray(v) ? v : []).filter(p => typeof p === 'string' && p.length <= 400 && REF.test(p) && !p.split('/').some(s => s === '.' || s === '..'))

/** The common head of a read: not configured, or unavailable with its reason, are answers the page words. */
function head(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, configured: true, reason: 'failed' }
  if (raw.configured === false) return { ok: true, configured: false }
  if (raw.ok !== true) return { ok: false, configured: true, reason: REASONS.has(raw.reason) ? raw.reason : 'failed' }
  return null
}
const base = raw => ({ ok: true, configured: true, running: typeof raw.running === 'boolean' ? raw.running : null, partial: list(raw.partial).length > 0 || (Array.isArray(raw.partial) && raw.partial.length > 0) })

const toShots = v => ({ phone: refs(v?.phone), tablet: refs(v?.tablet), pc: refs(v?.pc) })
export const shotCount = shots => shots.phone.length + shots.tablet.length + shots.pc.length
export const DEVICES = Object.freeze(['phone', 'tablet', 'pc'])

const toDecision = d => {
  const board = slug(d.board)
  const card = typeof d.card === 'string' && /^t_[0-9a-f]{8}$/.test(d.card) ? d.card : null
  if (!board || !card || (d.type !== 'gate' && d.type !== 'block')) return null
  const files = d.files && typeof d.files === 'object' ? d.files : {}
  return {
    id: `${board}/${card}`, board, card, type: d.type, gate: oneLine(d.gate) || null, product: slug(d.product), productName: line(d.productName, 80) || board,
    paused: d.paused === true, rev: typeof d.rev === 'string' && /^[0-9a-f]{16}$/.test(d.rev) ? d.rev : null,
    alerts: (Array.isArray(d.alerts) ? d.alerts : []).filter(a => typeof a === 'string' && /^t_[0-9a-f]{8}$/.test(a)), sinceMs: ms(d.since), title: line(d.title, 200) || card, question: line(d.question, 400),
    detail: multiline(d.detail, 1500), byAgent: d.detailAuthor !== 'factory', warning: line(d.warning, 500) || null,
    options: list(d.options).map(o => ({ id: str(o.id), label: line(o.label, 60), effect: line(o.effect, 400), needsText: o.needsText === true })).filter(o => o.id),
    shots: { design: toShots(files.designShots), app: toShots(files.appShots) },
    gallery: files.gallery === true,
    features: list(files.features).map(f => ({ name: line(f.name, 120), must: f.must === true, description: line(f.description, 400) })).filter(f => f.name),
    documents: (Array.isArray(files.documents) ? files.documents : []).map(n => line(n, 80)).filter(Boolean)
  }
}

export function toDecisions(raw) {
  const early = head(raw)
  if (early) return early
  return { ...base(raw), decisions: list(raw.decisions).map(toDecision).filter(Boolean) }
}

const rows = v => list(v).map(r => ({ card: str(r.card) || null, atMs: ms(r.at), text: line(r.text) })).filter(r => r.text)
export const DIGEST_GROUPS = Object.freeze(['finished', 'running', 'waiting', 'stopped'])

const toJobs = v => list(v).filter(j => slug(j.slug) && ['pause_product', 'resume_product', 'cancel_product'].includes(j.verb))
  .map(j => ({ slug: j.slug, name: line(j.name, 80) || j.slug, verb: j.verb, running: j.state === 'running', startedMs: ms(j.startedAt), reason: line(j.reason, 40) || null }))

export function toDigest(raw) {
  const early = head(raw)
  if (early) return early.ok ? early : { ...early, jobs: toJobs(raw?.jobs) }
  const groups = { finished: [], running: [], waiting: [], stopped: [] }
  for (const p of list(raw.products)) {
    const name = line(p.name, 80) || slug(p.slug) || '?'
    for (const [from, to] of [['finished', 'finished'], ['recovered', 'finished'], ['running', 'running'], ['waiting', 'waiting'], ['stopped', 'stopped']]) {
      for (const r of rows(p[from])) groups[to].push({ ...r, project: name, slug: slug(p.slug) })
    }
  }
  return {
    ...base(raw),
    hours: count(raw.hours) || 24,
    groups,
    projects: list(raw.projects).filter(p => slug(p.slug)).map(p => ({ slug: p.slug, name: line(p.name, 80) || p.slug, paused: p.paused === true, pausedSinceMs: ms(p.pausedSince), pauseReason: line(p.pauseReason) })),
    jobs: toJobs(raw.jobs)
  }
}

export function toIdeas(raw) {
  const early = head(raw)
  if (early) return early
  const ideas = list(raw.ideas).filter(i => slug(i.id) && ['pending', 'started', 'discarded'].includes(i.status))
    .map(i => ({ id: i.id, title: line(i.title, 160) || i.id, text: multiline(i.text, IDEA_MAX), status: i.status, createdMs: ms(i.createdAt) }))
  return { ...base(raw), ideas: ideas.sort((a, b) => (b.createdMs ?? 0) - (a.createdMs ?? 0)) }
}

export const toImage = raw => (raw?.ok === true && typeof raw.dataUrl === 'string' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.dataUrl) ? { dataUrl: raw.dataUrl } : null)

/** The rows of the decisions tab that a panel decision replaces (same board and card): never the same question twice. */
export function withoutCovered(rowsOfTab, decisions) {
  if (!decisions?.length) return rowsOfTab
  const covered = new Set(decisions.flatMap(d => [d.id, ...d.alerts.map(a => `factory/${a}`)]))
  return rowsOfTab.filter(r => {
    const c = r.card ?? r.factory
    return !c || !covered.has(`${c.board}/${c.id}`)
  })
}

/** Gates are not blocked cards, so the badge of the tab adds them (a paused product is not insisted on). */
export const gateCount = data => (data?.decisions ?? []).filter(d => d.type === 'gate' && !d.paused).length

/** A gate is approved and rejected by the orders the tab already has; every other option is `decide`. */
export const verbOf = (decision, option) => (decision.type === 'gate' && option.id === 'approve' ? 'approve_gate'
  : decision.type === 'gate' && option.id === 'reject' ? 'reject_gate' : 'decide')

/** The order of an option: `{ verb, fields }` for `orders.requestOwner`. `words` = `{ label, effect }` in the page's language. */
export function optionOrder(decision, option, words) {
  const verb = verbOf(decision, option)
  const fields = {
    board: decision.board, task: decision.card, panel: true, rev: decision.rev, code: decision.productName, label: words.label, effect: words.effect,
    // what the confirmation asks: the decision's own title for « approve », else the option and the project
    heading: verb === 'approve_gate' ? decision.title : `${words.label}: ${decision.productName}`,
    ...(decision.warning ? { warning: decision.warning } : {}), ...(option.id === 'cancel' ? { strong: true } : {})
  }
  return { verb, fields: verb === 'decide' ? { ...fields, option: option.id, needsText: option.needsText } : fields }
}

/** The order belongs to this decision (its draft, confirmation and outcome are drawn in its card). */
export const ordersDecision = (order, d) => Boolean(order) && order.board === d.board && order.task === d.card

/**
 * What the panel knows about one gate, for the tabs that answer it outside its decision card. `query` = the decisions read (null: the
 * agent half serves no panel). `legacy` = no factory CLI, or another contract: the order goes as before. `ready` = its `decision` is
 * read. `loading` / `unreadable` / `unlisted` = it is not: nothing is approved or rejected.
 */
export function gateRead(query, board, card) {
  if (!query) return { state: 'legacy' }
  const data = query.data
  if (!data) return { state: query.isError ? 'unreadable' : 'loading' }
  if (!data.configured) return { state: 'legacy' }
  if (!data.ok) return { state: data.reason === 'missing' || data.reason === 'version' ? 'legacy' : 'unreadable' }
  const decision = data.decisions.find(d => d.board === board && d.card === card)
  return decision?.rev ? { state: 'ready', decision } : { state: 'unlisted' }
}

/** The gate's card and the orders it may offer, given `gateRead`. */
export function gateOrder(item, read, writes) {
  if (read.state === 'legacy') return { item, writes }
  if (read.state !== 'ready') return { item, writes: writes.filter(v => v !== 'approve_gate' && v !== 'reject_gate') }
  const { rev, warning } = read.decision
  return { item: { ...item, rev, ...(warning ? { warning } : {}) }, writes }
}

/**
 * Where each background job is drawn, once: a cancel on the first decision shown of its product (`onDecision`), else in its project's
 * row, else in a row of its own (`orphans`).
 */
export function placeJobs(jobs, shown, projects) {
  const onDecision = new Map()
  const slugsOnDecision = new Set()
  for (const job of jobs) {
    const first = job.verb === 'cancel_product' ? shown.find(d => d.product === job.slug) : null
    if (first) {
      onDecision.set(first.id, job)
      slugsOnDecision.add(job.slug)
    }
  }
  const rows = new Set(projects.map(p => p.slug))
  return { onDecision, slugsOnDecision, orphans: jobs.filter(j => !slugsOnDecision.has(j.slug) && !rows.has(j.slug)) }
}

/** The decisions of the project filter. */
export const shownDecisions = (data, project) => (data?.ok && data.configured ? data.decisions.filter(d => !project || d.board === project || d.product === project) : [])
