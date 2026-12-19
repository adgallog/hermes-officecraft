/* Scale the art into the pane. The page never scrolls: the scene fits in width AND height. */
import { SLAB, TH2, WH } from './constants.js'

/** Scene scale under which pixel art stops being readable: the page shows the same facts as a list. */
export const LIST_BELOW = 0.75
/**
 * The same threshold for the large office (src/scene/zones.js): it is about 1.5 times as big as the compact one, so at the same viewport its art
 * is shown smaller; down to half a device pixel per art pixel the nearest-neighbour shrink still reads (a desk is 6 px, a bot 12) and the
 * pane has the wheel and the drag (src/scene/view.js) to look closer. Under 0.5 the page shows the list.
 */
export const LIST_BELOW_LARGE = 0.5
export const listBelowOf = large => (large ? LIST_BELOW_LARGE : LIST_BELOW)

/** Dense labels (many people on a small scene) and the compact flag of a scene shown at scale `scale`. */
export const densityOf = (scale, people = 0) => ({ dense: people > 14 || (people > 10 && scale < 1.4) || (people > 3 && scale < 1), compact: scale < 1.6 })

/**
 * availW / availH: free CSS pixels (padding already removed). W / H: art size. dpr: devicePixelRatio.
 * people: placed agents (only used for `dense`). Returns { mode: 'scene'|'list', scale, dense, compact }.
 *  - whole device pixels per art pixel when that wastes at most 10 % of the pane, else fill it (nearest neighbour stays crisp enough);
 *  - between LIST_BELOW and 1 the scene shrinks (no sideways scroll) and labels go dense.
 */
export function fitScale({ availW, availH, W, H, dpr = 1, people = 0, listBelow = LIST_BELOW, snap = 0.1 }) {
  const exact = Math.min(availW / W, availH / H)
  if (!(exact >= listBelow)) return { mode: 'list', scale: exact > 0 ? exact : 0, dense: false, compact: false }
  const d = dpr > 0 ? dpr : 1
  const whole = Math.floor(exact * d) / d
  // `snap`: how much of the pane a whole-pixel scale may waste. The iso offices keep 10 % (steps of a tenth); the plan office fills the pane (3 %, steps of a hundredth)
  const fine = snap < 0.1
  const fit = whole >= exact * (1 - snap) ? whole : Math.floor(exact * (fine ? 100 : 10)) / (fine ? 100 : 10)
  const scale = fit >= 1 ? Math.min(4, fit) : Math.max(listBelow, Math.floor(exact * (fine ? 100 : 20)) / (fine ? 100 : 20))
  return { mode: 'scene', scale, ...densityOf(scale, people) }
}

/**
 * The pixel store a canvas of W x H art pixels needs so that the browser never resamples it (JIT).
 * A scale that is not a whole number of device pixels per art pixel (1.3) used to be left to the browser: it stretched the art
 * over a box whose snapped size depends on where the box sits (553 or 554 device px), and each partial repaint (a hover) could pick
 * other rows and columns than the frame before: lines that shimmer across the room. Here the store is a whole number of device
 * pixels (the page scales the art into it itself, nearest neighbour, the whole picture at once) and its CSS size is that number
 * divided by dpr: one store pixel per device pixel, wherever the box sits.
 * `direct`: the scale is already a whole number of device pixels, the art is shown as it is (W x H store).
 * -> { w, h (store), cssW, cssH (CSS px), k (device px per art pixel), direct }
 */
export function backingOf({ W, H, S, dpr = 1 }) {
  const d = dpr > 0 ? dpr : 1
  const k = S * d
  const direct = k >= 1 && Math.abs(k - Math.round(k)) < 1e-6
  if (direct) return { w: W, h: H, cssW: W * S, cssH: H * S, k, direct }
  const w = Math.max(1, Math.round(W * k))
  const h = Math.max(1, Math.round(H * k))
  return { w, h, cssW: w / d, cssH: h / d, k, direct }
}

/** The source column of each store column, for a frame W art pixels wide shown w store pixels wide: a few tables kept (the room and its ground, a resize), not one per frame. */
const COLUMNS = new Map()
const COLUMNS_MAX = 8
function columnsOf(W, w) {
  const key = `${W}x${w}`
  let xs = COLUMNS.get(key)
  if (!xs) {
    xs = new Int32Array(w)
    for (let x = 0; x < w; x++) xs[x] = Math.min(W - 1, Math.floor((x + 0.5) * W / w))
    if (COLUMNS.size >= COLUMNS_MAX) COLUMNS.clear()
    COLUMNS.set(key, xs)
  }
  return xs
}

/**
 * Nearest-neighbour copy of a W x H RGBA frame into a w x h one (`out`: w * h * 4 bytes, owned and reused by the caller). The whole
 * picture is scaled in one pass from one origin: the same art pixel always lands on the same store pixels (JIT). -> out
 */
export function upscale(src, W, H, out, w, h) {
  const s = new Uint32Array(src.buffer, src.byteOffset, W * H)
  const o = new Uint32Array(out.buffer, out.byteOffset, w * h)
  const xs = columnsOf(W, w)
  let prev = -1
  for (let y = 0; y < h; y++) {
    const sy = Math.min(H - 1, Math.floor((y + 0.5) * H / h))
    const row = y * w
    if (sy === prev) { o.copyWithin(row, row - w, row); continue }   // a repeated art row: copy the store row above
    const base = sy * W
    for (let x = 0; x < w; x++) o[row + x] = s[base + xs[x]]
    prev = sy
  }
  return out
}

/**
 * How many CSS px the room is lifted so that the BUILDING is centred in its frame, not the canvas: the canvas keeps `WH + 46` art
 * pixels above the floor corner (headroom for what stands above the walls) and only 6 below the slab, so a canvas centred in the frame
 * left far more lawn above the building than below it. Half the difference of the empty rows above and below it, at scale S, whole CSS px.
 * The headroom that remains is empty canvas (the ground is a separate layer, the labels sit below the wall tops): nothing the page draws is cut.
 */
export function liftOf(layout, S) {
  if (layout.plan) return 0   // the plan office has no headroom: the building fills its canvas
  const top = layout.origin.oy - WH
  const bottom = layout.H - (layout.origin.oy + (layout.X + layout.Y) * TH2 + SLAB)
  return Math.max(0, Math.round(((top - bottom) / 2) * S))
}

/**
 * The zoomed view: a viewport of `w` x `h` store pixels on the art (W x H), at `k` store pixels per art pixel (a whole number, so the art is never
 * resampled unevenly), its top-left corner at (ox, oy) in zoomed store pixels (negative when the art is smaller than the viewport: the
 * rest stays transparent). Nearest neighbour, one pass, the same art pixel always on the same store pixels. `out`: w * h * 4 bytes. -> out
 */
const CROP = { cols: new Int32Array(0) }   // the column table, kept from one frame to the next
export function cropScale(src, W, H, out, w, h, k, ox, oy) {
  const s = new Uint32Array(src.buffer, src.byteOffset, W * H)
  const o = new Uint32Array(out.buffer, out.byteOffset, w * h)
  if (CROP.cols.length < w) CROP.cols = new Int32Array(Math.max(w, CROP.cols.length * 2))
  const xs = CROP.cols
  for (let x = 0; x < w; x++) {
    const a = Math.floor((x + ox) / k)
    xs[x] = a >= 0 && a < W ? a : -1
  }
  let prev = -2
  for (let y = 0; y < h; y++) {
    const sy = Math.floor((y + oy) / k)
    const row = y * w
    if (sy < 0 || sy >= H) { o.fill(0, row, row + w); prev = -2; continue }
    if (sy === prev) { o.copyWithin(row, row - w, row); continue }   // a repeated art row: copy the store row above
    const base = sy * W
    for (let x = 0; x < w; x++) o[row + x] = xs[x] < 0 ? 0 : s[base + xs[x]]
    prev = sy
  }
  return out
}
