/* The plan office's geometry for the labels and the hit boxes, in art pixels: what a label may never cover (solid strips), the decor map (how much of a rectangle is furniture),
   the anchors of the island labels. Pure: built from the layout only (the same boxes the base paints). */
import { T, WALL_H } from './constants.js'

const STRIP = 2   // the height of a solid strip (src/scene/labels.js solidRects)

/** The screen rectangle of a box standing on the floor: its top is lifted by its height, its front face reaches the floor. */
export function propRect(layout, p) {
  const { ox, oy } = layout.origin
  return { x0: Math.floor(ox + p.x * T), y0: Math.floor(oy + p.y * T - p.h), x1: Math.ceil(ox + (p.x + p.w) * T), y1: Math.ceil(oy + (p.y + p.d) * T) }
}
/** A wall piece: its top band is lifted by WALL_H, its south face reaches the floor line of its front edge. */
export function wallRect(layout, w) {
  const { ox, oy } = layout.origin
  return { x0: Math.floor(ox + w.x0 * T), y0: Math.floor(oy + w.y0 * T - WALL_H), x1: Math.ceil(ox + w.x1 * T), y1: Math.ceil(oy + w.y1 * T) }
}

/** Every rectangle of the scene that is solid: [{ x0, y0, x1, y1, board?, pod? }] (furniture, desks with their chairs, boards, walls). */
export function planRects(layout) {
  const out = []
  for (const p of layout.props) {
    if (p.layer === 'flat') continue
    const r = propRect(layout, p)
    if (p.kind === 'standBoard' && p.data?.pod) out.push({ ...r, board: p.data.pod })
    else out.push(p.data?.pod ? { ...r, pod: p.data.pod } : r)
  }
  const { ox, oy } = layout.origin
  for (const pod of layout.pods) {
    for (const s of pod.seats) out.push({ x0: Math.floor(ox + (s.x - 0.36) * T), y0: Math.floor(oy + (s.y - 0.5) * T - 17), x1: Math.ceil(ox + (s.x + 0.36) * T), y1: Math.ceil(oy + (s.y + 0.28) * T), pod: pod.b.slug })
  }
  for (const w of layout.walls) out.push(wallRect(layout, w))
  return out
}

/** The strips a label may never cover (labels.js solidRects for the plan office). */
export function planSolidRects(layout) {
  const out = []
  for (const r of planRects(layout)) {
    for (let y = r.y0; y < r.y1; y += STRIP) out.push({ ...r, y0: y, y1: Math.min(y + STRIP, r.y1) })
  }
  return out
}

/** The decor map of the plan office: `frac(rect)` = the share of a rectangle (art pixels) covered by furniture or walls. */
export function planDecorMap(layout) {
  const { W, H } = layout
  const m = new Uint8Array(W * H)
  for (const r of planRects(layout)) {
    for (let y = Math.max(0, r.y0); y < Math.min(H, r.y1); y++) for (let x = Math.max(0, r.x0); x < Math.min(W, r.x1); x++) m[y * W + x] = 1
  }
  return rect => {
    let n = 0
    let hit = 0
    for (let y = Math.floor(rect.y0); y < rect.y1; y += 2) {
      for (let x = Math.floor(rect.x0); x < rect.x1; x += 2) {
        n++
        if (x >= 0 && y >= 0 && x < W && y < H && m[y * W + x]) hit++
      }
    }
    return n ? hit / n : 0
  }
}

/** The two label spots of a pod (the plan has no slope: an edge is level): the front edge of its rug, the head of its standing whiteboard. */
export function planBoardAnchors(layout) {
  const { ox, oy } = layout.origin
  return layout.pods.map(p => ({
    slug: p.b.slug,
    sx: ox + (p.x0 + p.w / 2) * T, sy: oy + (p.y0 + p.d + 0.1) * T, span: (p.w / 2) * T,
    wx: ox + (p.wb.x + p.wb.w / 2) * T, wy: oy + p.wb.y * T - 34, wspan: (p.wb.w / 2) * T,
    slope: 0
  }))
}

const MIN_SPOT = 14   // the smallest hover target, in art pixels (src/scene/index.js)
const fitRect = r => {
  const w = Math.max(MIN_SPOT, Math.ceil(r.x1 - r.x0))
  const h = Math.max(MIN_SPOT, Math.ceil(r.y1 - r.y0))
  return { x: Math.round((r.x0 + r.x1) / 2 - w / 2), y: Math.round((r.y0 + r.y1) / 2 - h / 2), w, h }
}

/** The zones that cite a source, on the plan office: the boards, your desk, the breaker box, the pigeon-holes and the night-shift board (same ids as src/scene/index.js hotspots). */
export function planHotspots(layout) {
  const by = id => layout.props.find(p => p.id === id)
  const out = []
  for (const p of layout.pods) {
    const b = by(`${p.b.slug}.board`)
    if (b) out.push({ id: `board:${p.b.slug}`, kind: 'board', rect: fitRect(propRect(layout, b)), factKey: 'tip.board', board: p.b.slug })
  }
  for (const [id, kind, prop, factKey] of [['gateway', 'gateway', 'svc.breaker', 'tip.gateway'], ['mail', 'mail', 'entry.mail', 'tip.mail'], ['crons', 'crons', 'svc.crons', 'tip.crons'], ['desk', 'desk', 'boss.desk', 'tip.desk']]) {
    const p = by(prop)
    if (p) out.push({ id, kind, rect: fitRect(propRect(layout, p)), factKey })
  }
  return out
}
