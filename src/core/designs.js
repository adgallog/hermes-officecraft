/**
 * The « Diseños » tab, as pure data: what `GET /designs` says about the design files of the software factory's products
 * (hermes_officecraft/designs.py), cleaned again here (the page never trusts a text it did not write), grouped and filtered; the frame a mockup
 * is drawn in; the tokens file read as swatches; a Markdown file read as blocks. No SDK, no DOM, no clock of its own.
 *
 * The tab exists only when the agent half announces the read (`/health` `reads` has `designs`: a factory was found).
 * Everything in a design file was written by a bot: a mockup is drawn only inside an `<iframe sandbox="">` (no `allow-scripts`, no `allow-same-origin`),
 * an SVG only through `<img>`, a Markdown file as text elements. Nothing here ever builds markup from a file.
 */
import { multiline } from './office.js'
import { toMs } from './time.js'
import { count, oneLine, str } from './util.js'

/** The list is read again at this pace while the tab is shown (the agent half caches the file lists a few seconds; the gate is read each time). */
export const DESIGNS_POLL_MS = 15_000
/** Served files are at most this big (designs.py `MAX_FILE`). */
export const FILE_MAX = 2 * 1024 * 1024

/** The tab is offered only when a factory is configured: `/health` announces the read. */
export const designsOn = health => Boolean(health?.present) && Array.isArray(health.reads) && health.reads.includes('designs')

export const GROUPS = Object.freeze(['mockups', 'gallery', 'wireframes', 'assets', 'docs'])
export const PLATFORMS = Object.freeze(['mobile', 'desktop'])
export const FILTERS = Object.freeze(['mobile', 'desktop', 'all'])
/** The viewport each platform is designed for (CSS px): the factory's design stage produces mockups of exactly these sizes. */
export const VIEWPORT = Object.freeze({ mobile: Object.freeze({ w: 390, h: 844 }), desktop: Object.freeze({ w: 1280, h: 800 }) })
export const ZOOMS = Object.freeze([50, 75, 100])
/** Width, in CSS px, a preview card shows its frame at (the frame is scaled down to it). */
export const CARD_WIDTH = Object.freeze({ mobile: 176, desktop: 300 })

const name = v => oneLine(v).slice(0, 80) || null
// a path the agent half served: only the two folders it serves, nothing that could climb out or name a drive
const PATH_OK = /^(?:design|docs\/design)(?:\/[^/\\:*?"<>|\u0000-\u001f]+)+$/
const pathOf = v => {
  const p = str(v)
  return p.length <= 300 && PATH_OK.test(p) && !p.split('/').some(s => s === '.' || s === '..') ? p : null
}

const toFile = f => {
  const path = pathOf(f?.path)
  if (!path) return null
  const platform = PLATFORMS.includes(f.platform) ? f.platform : null
  return { path, name: name(f.name) || path.split('/').pop(), size: count(f.size) ?? 0, mtimeMs: toMs(f.mtime), screen: f.screen ? name(f.screen) : null, platform }
}

const toGate = g => {
  if (!g || typeof g !== 'object' || !name(g.id) || !name(g.board)) return null
  const status = name(g.status) || 'unknown'
  return {
    id: str(g.id).slice(0, 40),
    board: str(g.board).slice(0, 64),
    name: 'design',
    status,
    ready: g.ready === true && status === 'ready',
    wait: status === 'todo',
    rejected: status === 'blocked',
    body: g.ready === true ? multiline(g.body) : '',
    cut: g.cut === true,
    comments: g.ready === true && Array.isArray(g.comments) ? g.comments.slice(-3).map(c => ({ author: oneLine(c?.author).slice(0, 60) || '?', body: multiline(c?.body, 600), atMs: toMs(c?.at) })).filter(c => c.body) : []
  }
}

/** `GET /designs` -> `{ ok, configured, ... }`. `configured: false` (no factory) and `ok: false` (read failed, with its `reason`) are answers too. */
export function toDesigns(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, configured: false, reason: 'unreadable' }
  if (raw.configured === false) return { ok: true, configured: false }
  if (raw.ok !== true) return { ok: false, configured: raw.configured === true, reason: oneLine(raw.reason).slice(0, 40) || 'unknown' }
  const products = (Array.isArray(raw.products) ? raw.products : []).filter(p => p && typeof p === 'object' && name(p.slug)).map(p => {
    const files = {}
    for (const g of GROUPS) files[g] = (Array.isArray(p.files?.[g]) ? p.files[g] : []).map(toFile).filter(Boolean)
    return {
      slug: str(p.slug).slice(0, 64),
      name: name(p.name) || str(p.slug).slice(0, 64),
      board: name(p.board),
      status: name(p.status),
      platforms: PLATFORMS.filter(x => Array.isArray(p.platforms) && p.platforms.includes(x)),
      gate: toGate(p.gate),
      files,
      total: GROUPS.reduce((n, g) => n + files[g].length, 0),
      truncated: p.truncated === true
    }
  })
  return { ok: true, configured: true, atMs: toMs(raw.at), products }
}

/** One served file (`GET /designs/{slug}/file`): `{ kind: 'text', text }` or `{ kind: 'image', dataUrl }`; anything else is null. */
export function toDesignFile(raw) {
  if (!raw || typeof raw !== 'object' || raw.ok !== true) return null
  if (raw.kind === 'text' && typeof raw.text === 'string') return { kind: 'text', text: raw.text.slice(0, FILE_MAX), ext: str(raw.ext), size: count(raw.size) ?? 0 }
  if (raw.kind === 'image' && IMAGE_URL.test(str(raw.dataUrl))) return { kind: 'image', dataUrl: raw.dataUrl, ext: str(raw.ext), size: count(raw.size) ?? 0 }
  return null
}
/** A picture is shown only from a `data:` URL of an image type the agent half serves (`<img>` only: an SVG is never put in the DOM). */
export const IMAGE_URL = /^data:image\/(?:svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

/** The design gates waiting for the owner, read from the office (`/live`, polled anyway): the tab's badge needs no read of its own. */
export const designGateCount = office => (office?.boards ?? []).reduce((n, b) => n + (b.gates ?? []).filter(t => t.gate?.name === 'design').length, 0)

/* ---------- which product, which files ---------- */

/** The product to open first: the one whose design gate waits for the owner, else the first with mockups, else the first. */
export function defaultProduct(products) {
  return products.find(p => p.gate?.ready) ?? products.find(p => p.files.mockups.length) ?? products[0] ?? null
}

/** Mockups for a platform filter (`mobile` | `desktop` | `all`). A mockup without a platform in its name shows only under `all`. */
export const filterMockups = (mockups, filter) => (filter === 'mobile' || filter === 'desktop' ? mockups.filter(m => m.platform === filter) : [...mockups])

/** The switch's counts: `{ mobile, desktop, all }`. */
export const platformCounts = mockups => ({ mobile: mockups.filter(m => m.platform === 'mobile').length, desktop: mockups.filter(m => m.platform === 'desktop').length, all: mockups.length })

/** The filter to start with: both platforms -> all; a product that designs one platform only -> that one. */
export function startFilter(product) {
  const counts = platformCounts(product?.files.mockups ?? [])
  return counts.mobile && !counts.desktop ? 'mobile' : counts.desktop && !counts.mobile ? 'desktop' : 'all'
}

/** The viewer's neighbour, wrapping round: `dir` = 1 (next) or -1 (previous). */
export const neighbour = (length, index, dir) => (length > 0 ? (index + dir + length) % length : 0)

/* ---------- the frame a mockup is drawn in ---------- */

export const viewportOf = platform => VIEWPORT[platform] ?? VIEWPORT.desktop
/** The scale that fits a frame of that platform in `boxWidth` CSS px (4 decimals: the same number gives the same style). */
export const scaleFor = (platform, boxWidth) => Math.round((boxWidth / viewportOf(platform).w) * 10000) / 10000

/**
 * What stops a mockup from reaching anything: no script (the frame is `sandbox=""`: no `allow-scripts`, no `allow-same-origin`, no forms, no popups), and,
 * inside the document, a Content-Security-Policy that allows inline styles and `data:` pictures and fonts only (no network, no frame, no form, no base).
 * A `<meta http-equiv="refresh">` and a `<base>` are removed (a refresh would navigate the frame to a page of the web).
 */
export const PREVIEW_CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'"
const META = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`
const REFRESH = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi
const BASE = /<base\b[^>]*>/gi

/**
 * The `srcdoc` of a mockup: OUR doctype and policy first, then the author's markup (its own doctype removed). Nothing of the author's comes before the
 * policy, so a comment, an attribute or an element that closes the head early cannot hide it; a later `<html>` only merges attributes and a later `<head>` is ignored.
 */
export function previewDoc(html) {
  const text = str(html).replace(REFRESH, '').replace(BASE, '').replace(/^\uFEFF?\s*<!doctype[^>]*>/i, '')
  return `<!doctype html>${META}${text}`
}

/**
 * The props of the `<iframe>` of a mockup. `sandbox` is ALWAYS the empty string, whatever the arguments are; `pointerEvents: none` keeps a
 * click on a link of the mockup from navigating the frame (the card, or the viewer's scroll area, gets the click instead).
 */
export function frameProps(html, platform, scale, title) {
  const vp = viewportOf(platform)
  return {
    sandbox: '',
    csp: PREVIEW_CSP,   // the frame's own policy (Chromium enforces it on a srcdoc frame, whatever the document says)
    srcDoc: previewDoc(html),
    title: str(title).slice(0, 120),
    referrerPolicy: 'no-referrer',
    tabIndex: -1,
    width: vp.w,
    height: vp.h,
    style: { width: `${vp.w}px`, height: `${vp.h}px`, transform: `scale(${scale})`, transformOrigin: '0 0', border: 0, pointerEvents: 'none' }
  }
}

/* ---------- the design gate ---------- */

/** `none` (no design gate yet) | `ready` (waits for the owner) | `running` (the design stage is still working) | `approved` | `rejected` | `unknown`. */
export function gatePhase(gate) {
  if (!gate) return 'none'
  if (gate.ready) return 'ready'
  if (gate.wait) return 'running'
  if (gate.rejected) return 'rejected'
  return gate.status === 'done' ? 'approved' : 'unknown'
}

/**
 * What the gate panel offers: the orders (`approve_gate`, `reject_gate`) ONLY while the gate is `ready` and the agent half offers them
 * (`writes`); in any other phase the panel says where the gate is and offers nothing.
 */
export function gatePanel(gate, writes = []) {
  const phase = gatePhase(gate)
  return { phase, actions: phase === 'ready' ? ['approve_gate', 'reject_gate'].filter(v => writes.includes(v)) : [] }
}

/** The card as the orders machine and the gate row of the Decisions tab know it (`orders.request(verb, item)`). */
export const gateItem = gate => ({ board: gate.board, id: gate.id, kind: 'gate', code: `${gate.name} gate`, name: gate.name, title: `${gate.name} gate`, body: gate.body, cut: gate.cut, comments: gate.comments })

/** Feedback the owner often writes: one tap puts it in the reason box (the reason is still the owner's to edit; the cap is the order's). */
export const QUICK_FEEDBACK = Object.freeze(['desktop'])
/** The rejection that cancels the whole project (read by the factory, never by this page). */
export const CANCEL_PHRASE = 'CANCELAR PROYECTO'

/** The reason box text after a quick insert: appended on its own line, never twice, never past the cap (`max`). */
export function addFeedback(text, line, max) {
  const cur = str(text)
  if (cur.includes(line)) return cur
  const next = cur.trim() ? `${cur.replace(/\s+$/, '')}\n${line}` : line
  return [...next].length <= max ? next : cur
}

/* ---------- tokens.css / tokens.json as swatches ---------- */

const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const FUNC = /^(?:rgb|hsl)a?\([0-9a-z\s.,%/+-]{1,80}\)$/i
/** A colour value that may be drawn: a hex or an rgb / hsl function with plain characters only (nothing that could carry `url(`, `;` or a quote). */
export const colorValue = v => {
  const s = oneLine(v)
  return HEX.test(s) || FUNC.test(s) ? s : null
}
const FONT_NAME = /(?:^|[-_. ])(?:font|typeface)(?:$|[-_. ])/i
const NOT_FAMILY = /size|weight|line|height|spacing|style|tracking|leading|stretch/i
const swatchName = v => oneLine(v).slice(0, 60)

/** `--name: value;` of a CSS text. A `var(--other)` is resolved one level (with its fallback). First occurrence of a name wins. Bounded. */
export function parseTokensCss(text) {
  const css = str(text).replace(/\/\*[\s\S]*?\*\//g, '')
  const vars = new Map()
  for (const m of css.matchAll(/--([A-Za-z0-9_-]{1,60})\s*:\s*([^;{}]{1,300})/g)) if (!vars.has(m[1])) vars.set(m[1], m[2].trim())
  const resolve = raw => {
    const ref = /^var\(\s*--([A-Za-z0-9_-]+)\s*(?:,\s*([^)]*))?\)$/.exec(raw)
    return ref ? (vars.get(ref[1]) ?? ref[2]?.trim() ?? raw) : raw
  }
  const swatches = []
  const fonts = []
  for (const [key, raw] of vars) {
    const value = resolve(raw)
    const color = colorValue(value)
    if (color) { if (swatches.length < 200) swatches.push({ name: swatchName(key), value: color }) }
    else if (FONT_NAME.test(key) && !NOT_FAMILY.test(key) && /[A-Za-z]/.test(value) && fonts.length < 20) fonts.push({ name: swatchName(key), value: oneLine(value).slice(0, 120) })
  }
  return { swatches, fonts }
}

/** The leaves of a JSON of design tokens (`{ "color": { "bg": { "value": "...", "type": "color" } } }` or plain `{ "bg": "..." }`), bounded and shallow. */
export function parseTokensJson(text) {
  let root
  try { root = JSON.parse(str(text)) } catch { return { swatches: [], fonts: [] } }
  const swatches = []
  const fonts = []
  const visit = (node, path, depth) => {
    if (depth > 8 || swatches.length >= 200 || fonts.length >= 20) return
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      const leaf = node.value ?? node.$value
      if (typeof leaf === 'string' || Array.isArray(leaf)) { take(path, leaf, str(node.type ?? node.$type)); return }
      for (const [k, v] of Object.entries(node)) visit(v, [...path, k], depth + 1)
    } else if (typeof node === 'string') take(path, node, '')
    else if (Array.isArray(node) && node.every(x => typeof x === 'string')) take(path, node, '')
  }
  const take = (path, leaf, type) => {
    const label = swatchName(path.join('.'))
    const value = Array.isArray(leaf) ? leaf.map(oneLine).join(', ') : leaf
    const color = colorValue(value)
    if (color) swatches.push({ name: label, value: color })
    else if ((/font-?famil/i.test(type) || /font-?famil/i.test(label)) && /[A-Za-z]/.test(value)) fonts.push({ name: label, value: oneLine(value).slice(0, 120) })
  }
  visit(root, [], 0)
  return { swatches, fonts }
}

/** Swatches and fonts of a tokens file, by its extension (anything else: none). */
export const tokensOf = (file, ext) => (ext === '.css' ? parseTokensCss(file) : ext === '.json' ? parseTokensJson(file) : { swatches: [], fonts: [] })
/** A file the docs viewer draws as swatches (it is still listed and readable as text). */
export const isTokensFile = path => /(?:^|\/)tokens\.(?:css|json)$/i.test(str(path))

/* ---------- Markdown, as blocks of text ---------- */

/** Inline text -> `[{ k: 't' | 'b' | 'c', text }]`: bold and code only; a link keeps its words and loses its address; no HTML is ever interpreted. */
export function mdInline(text) {
  const plain = str(text).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  const out = []
  for (const part of plain.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (!part) continue
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) out.push({ k: 'b', text: part.slice(2, -2) })
    else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) out.push({ k: 'c', text: part.slice(1, -1) })
    else out.push({ k: 't', text: part })
  }
  return out
}

const BLOCKS_MAX = 2000
/** Markdown -> blocks: `h` (level, text), `p`, `ul` / `ol` (items: `{ text, depth }`), `code` / `pre` (a table is shown as it is written), `hr`. */
export function mdBlocks(text) {
  const lines = str(text).replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let para = []
  const flush = () => { if (para.length) { out.push({ k: 'p', text: para.join(' ') }); para = [] } }
  for (let i = 0; i < lines.length && out.length < BLOCKS_MAX; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      flush()
      const body = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i])
      out.push({ k: 'code', text: body.join('\n') })
      continue
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (h) { flush(); out.push({ k: 'h', level: h[1].length, text: h[2] }); continue }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flush(); out.push({ k: 'hr' }); continue }
    if (/^\s*\|/.test(line)) {
      flush()
      const rows = [line]
      while (i + 1 < lines.length && /^\s*\|/.test(lines[i + 1])) rows.push(lines[++i])
      out.push({ k: 'pre', text: rows.join('\n') })
      continue
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (item) {
      flush()
      const ordered = /\d/.test(item[2])
      const items = []
      let m = item
      while (m) {
        items.push({ text: m[3], depth: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)) })
        m = i + 1 < lines.length ? /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i + 1]) : null
        if (m) i++
      }
      out.push({ k: ordered ? 'ol' : 'ul', items })
      continue
    }
    if (!line.trim()) { flush(); continue }
    para.push(line.replace(/^\s*>\s?/, '').trim())
  }
  flush()
  return out
}

/* ---------- small formats ---------- */

/** « 12 KB », « 1.4 MB »: a size of a listed file. */
export function sizeText(bytes) {
  const n = count(bytes)
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
