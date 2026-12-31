/**
 * The « Productos » page, pure: the answer of `GET /products` made safe, what a card says and offers, when to ask again, and which address may be
 * framed. No SDK, no DOM. The addresses are checked here AGAIN (the agent half already does): nothing else is ever opened or framed.
 */
import { healthFailure } from './health.js'

export const PRODUCTS_FAST_MS = 2_000      // only while something changes state: preparing, building, testing, or a button just pressed (each read runs the CLI)
export const PRODUCTS_OPEN_MS = 10_000     // something is only open: it changes rarely
export const PRODUCTS_SLOW_MS = 30_000
export const STEPS = Object.freeze(['copy', 'install', 'build', 'start'])
/** The screens the viewer pretends to be; `null` = the whole stage. */
export const DEVICES = Object.freeze({ pc: null, tablet: Object.freeze({ w: 768, h: 1024 }), phone: Object.freeze({ w: 390, h: 844 }) })
export const BEZEL = 10

const LOCAL_URL = /^http:\/\/127\.0\.0\.1:471\d\d\/$/
const GITHUB_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/?$/
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/
const WHY = ['no_code', 'cancelled', 'no_web', 'video']

/** A factory server's address (loopback, ports 47100 to 47199), else `null`. */
export const localUrl = v => (typeof v === 'string' && !/\s/.test(v) && LOCAL_URL.test(v) ? v : null)
export const githubUrl = v => (typeof v === 'string' && !/\s/.test(v) && GITHUB_URL.test(v) ? v : null)

/**
 * The address the viewer may put in its iframe: a factory server whose origin is NOT the app's own. That difference is what makes
 * `allow-scripts` + `allow-same-origin` safe (the product keeps its own storage and cannot reach the app); same origin, no frame.
 */
export function frameUrl(url, appOrigin) {
  const ok = localUrl(url)
  return ok && new URL(ok).origin !== appOrigin ? ok : null
}

export const productsOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('products')

const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')
const one = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback)
const when = v => { const ms = typeof v === 'string' && v ? Date.parse(v) : NaN; return Number.isFinite(ms) ? ms : null }
const num = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

function toProduct(raw) {
  const p = obj(raw)
  if (typeof p.slug !== 'string' || !SLUG.test(p.slug)) return null
  const copy = obj(p.copy), run = obj(p.run), desktop = obj(p.desktop), test = obj(p.test)
  return {
    slug: p.slug,
    name: str(p.name, 80) || p.slug,
    kind: str(p.kind, 20),
    platforms: (Array.isArray(p.platforms) ? p.platforms : []).filter(x => typeof x === 'string').slice(0, 8),
    status: str(p.status, 20),
    commit: str(p.commit, 40),
    versionMs: when(p.commitDate),
    repoUrl: githubUrl(p.repoUrl),
    canOpen: p.canOpen === true,
    canDesktop: p.canDesktop === true,
    canTest: p.canTest === true,
    whyNot: one(p.whyNot, WHY, null),
    copy: { exists: copy.exists === true, outdated: copy.outdated === true, locked: copy.locked === true, sizeMb: num(copy.sizeMb) },
    run: { state: one(run.state, ['stopped', 'preparing', 'running', 'failed'], 'stopped'), step: one(run.step, STEPS, null), url: localUrl(run.url), error: str(run.error, 300) || null },
    desktop: { state: one(desktop.state, ['stopped', 'building', 'running', 'failed'], 'stopped'), error: str(desktop.error, 300) || null },
    test: {
      state: one(test.state, ['never', 'running', 'passed', 'failed', 'error'], 'never'),
      commit: str(test.commit, 40),
      atMs: when(test.finishedAt) ?? when(test.since),
      problems: (Array.isArray(test.problems) ? test.problems : []).slice(0, 30).map(x => ({ check: str(obj(x).check, 40), message: str(obj(x).message, 400) })).filter(x => x.check || x.message)
    }
  }
}

/** `GET /products` -> `{ ok, configured, reason, products }`; « no factory » and « cannot be asked » are answers too. */
export function toProducts(body) {
  const b = obj(body)
  if (b.configured === false) return { ok: true, configured: false, reason: null, products: [] }
  if (b.ok !== true || !Array.isArray(b.products)) return { ok: false, configured: true, reason: str(b.reason, 40) || 'failed', products: [] }
  return { ok: true, configured: true, reason: null, products: b.products.map(toProduct).filter(Boolean) }
}

/** What the page says: `loading`, `wrong_profile`, `unreachable`, `restart`, `nofactory`, `unavailable` (with `error.reason`), `ready`. */
export function productsStatus({ health, error = null, data = null }) {
  if (!health) return 'loading'
  if (health.reason === 'wrong_profile') return 'wrong_profile'
  if (!health.present) return 'unreachable'
  if (!productsOn(health)) return health.reads?.includes('factory') ? 'restart' : 'nofactory'
  if (data) return data.configured ? 'ready' : 'nofactory'
  if (error) return !error.reason && healthFailure(error).reason === 'wrong_profile' ? 'restart' : 'unavailable'
  return 'loading'
}

/** Something of this product is in progress or open: it cannot be freed, and the page asks more often. */
export const isActive = p => p.run.state === 'preparing' || p.run.state === 'running' || p.desktop.state === 'building' || p.desktop.state === 'running' || p.test.state === 'running'

const inTransition = p => p.run.state === 'preparing' || p.desktop.state === 'building' || p.test.state === 'running'

export function productsPollMs(data, waiting = false) {
  if (waiting || data?.products?.some(inTransition)) return PRODUCTS_FAST_MS
  return data?.products?.some(isActive) ? PRODUCTS_OPEN_MS : PRODUCTS_SLOW_MS
}

/** The open product is an older version than the one the factory has now. */
export const versionOutdated = p => p.run.state === 'running' && p.copy.outdated

/** A test or the program uses the copy (or the factory says so): it cannot be renewed, so « Update » would open the old version again. */
export const updateBlocked = p => p.copy.locked || p.test.state === 'running' || p.desktop.state === 'building' || p.desktop.state === 'running'

/** The factory runs one test at a time in all: another product's test is in course. */
export const testElsewhere = (products, p) => products.some(x => x.slug !== p.slug && x.test.state === 'running')

/** `today` / `yesterday` / `date` (local calendar days), or `null` without a time. */
export function dayOf(ms, nowMs) {
  if (ms == null) return null
  const day = t => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000 }
  const diff = day(nowMs) - day(ms)
  return diff <= 0 ? 'today' : diff === 1 ? 'yesterday' : 'date'
}

/** What the card says about the last test: `never`, `running`, `passed`, `failed` (with its problems), `error`; `old` = of an earlier version. */
export function testView(p) {
  const { state, commit, atMs, problems } = p.test
  return { state, atMs, problems, old: state !== 'never' && state !== 'running' && Boolean(commit && p.commit) && commit !== p.commit }
}

/** The buttons of a card, in order. Nothing that cannot work is offered. */
export function cardActions(p) {
  const out = []
  const run = p.run.state, desk = p.desktop.state
  if (p.canOpen) {
    out.push(run === 'preparing' ? 'preparing' : 'open')
    if (run !== 'preparing') out.push('browser')
  }
  if (run === 'running' || run === 'preparing') out.push('close')
  if (p.test.state === 'running') out.push('test-stop')
  else if (p.canTest) out.push('test')
  if (desk === 'running' || desk === 'building') out.push('desktop-stop')
  else if (p.canDesktop) out.push('desktop')
  if (p.repoUrl) out.push('github')
  return out
}

/** How much a device frame shrinks to fit its stage (never enlarged); 1 while the stage has no size yet. */
export function deviceScale(device, availW, availH) {
  const d = DEVICES[device]
  if (!d || !(availW > 0) || !(availH > 0)) return 1
  return Math.min(1, availW / (d.w + BEZEL * 2), availH / (d.h + BEZEL * 2))
}
