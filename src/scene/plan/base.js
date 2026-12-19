/* The plan office's static layer: the baked light, the floors, the rugs, the contact shadows and every piece of furniture and wall in painter's order (their front edge, y).
   Every piece records the pixels it painted: a frame puts a bot between the pieces behind it and the pieces in front by giving those pixels back (src/scene/plan/draw.js).
   buildPlanBase(layout, model) -> { W, H, d, L, occ, cols }
     occ   [{ depth, idx: Int32Array (sorted, no duplicate), x0, y0, x1, y1 }]  one per piece, in painter's order
     cols  occ indices by column bucket of COL px */
import { T } from './constants.js'
import { paintDoor, paintFloor, paintMat, paintProp, paintRug, paintWall } from './art.js'
import { PLAN, PLAN_DAY_AMBIENT, PLAN_NIGHT_AMBIENT } from './palette.js'
import { PlanPx } from './raster.js'

export const COL = 64

/** What the base depends on, as a string: the structure of the office, never who works, an agent's description or skills (those are drawn per frame). */
export const planBaseKey = (layout, model) =>
  JSON.stringify([
    layout.W, layout.H, layout.planKey, model.night, model.decor, model.seating,
    layout.props.map(p => [p.id, p.x, p.y]),
    layout.pods.map(p => p.seats.map(s => s.agent?.name ?? null)),
    layout.lounge.seats.map(s => [s.spot ?? null, s.agent.name]),
    model.boards.map(b => [b.slug, b.total, b.counts])
  ])
const LAMPS_MAX = 24

const sortedUnique = list => {
  const a = Int32Array.from(list)
  a.sort()
  let n = 0
  for (let i = 0; i < a.length; i++) if (!i || a[i] !== a[i - 1]) a[n++] = a[i]
  return a.slice(0, n)
}

export function buildPlanBase(layout, model) {
  const { W, H, rooms, pods, props, walls, doors, windows } = layout
  const { ox, oy } = layout.origin
  const night = Boolean(model.night)
  const px = new PlanPx(W, H, ox, oy)
  const P = (x, y, z) => px.P(x, y, z)

  // the light first: it is applied as the pixels are put. Pools of warm light over the rooms and the clusters, a pool on each desk of a bot that works at night.
  const lights = []
  const lamp = (x, y, rx, ry) => { const [sx, sy] = P(x, y, 10); lights.push({ x: sx, y: sy, rx, ry, p: night ? 0.78 : 0.1, c: [1, 0.82, 0.55] }) }
  for (const r of rooms) {
    if (r.id === 'open') continue
    lamp((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, Math.min(((r.x1 - r.x0) * T) / 1.35, 200), Math.min(((r.y1 - r.y0) * T) / 1.2, 140))
  }
  for (const p of pods) lamp(p.x0 + p.w / 2, p.y0 + p.d / 2, Math.max(110, (p.w * T) / 1.4), Math.max(80, (p.d * T) / 1.1))
  if (!pods.length) { const o = rooms.find(r => r.id === 'open'); lamp((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, 200, 120) }
  lights.length = Math.min(lights.length, LAMPS_MAX)
  // (the pools of the desks of the bots at work are a per-frame overlay, src/scene/plan/decor.js: the base does not depend on who works)
  px.light(night ? PLAN_NIGHT_AMBIENT : PLAN_DAY_AMBIENT, lights)

  // ground, floors, doors, rugs
  px.fill(0, 0, W, H, PLAN.ground)
  for (const r of rooms) paintFloor(px, r)
  for (const d of doors) paintDoor(px, d)
  for (const p of props) if (p.layer === 'flat') (p.kind === 'mat' ? paintMat : paintRug)(px, p)

  // contact shadows: what stands on the floor throws a short one to the south-east; a wall one to the south
  for (const p of props) {
    if (p.layer === 'flat') continue
    const X0 = Math.round(ox + p.x * T)
    const X1 = Math.round(ox + (p.x + p.w) * T)
    const Y0 = Math.round(oy + p.y * T)
    const Y1 = Math.round(oy + (p.y + p.d) * T)
    const k = Math.min(8, Math.round(p.h * 0.3))
    px.shade(X0 + 2, Y0 + 2, X1 + k, Y1 + k, 0.72)
  }
  for (const p of pods) for (const s of p.seats) px.shade(Math.round(ox + (s.x - 0.35) * T), Math.round(oy + (s.y - 0.25) * T), Math.round(ox + (s.x + 0.4) * T), Math.round(oy + (s.y + 0.4) * T), 0.74)
  for (const w of walls) if (w.axis === 'h') px.shade(Math.round(ox + w.x0 * T), Math.round(oy + w.y1 * T), Math.round(ox + w.x1 * T), Math.round(oy + w.y1 * T) + 5, 0.8)

  // the pieces, in painter's order
  const items = []
  const glassOf = w => (w.outer ? windows.filter(g => g.x0 < w.x1 && g.x1 > w.x0 && g.y0 < w.y1 && g.y1 > w.y0) : null)
  walls.forEach((w, i) => items.push({ depth: w.y1, layer: 0, i, paint: () => paintWall(px, w, glassOf(w), night) }))
  const ctx = {
    night,
    decor: model.decor || {},
    podOf: slug => pods.find(p => p.b.slug === slug) || null,
  }
  props.forEach((p, i) => { if (p.layer !== 'flat') items.push({ depth: p.depth ?? p.y + p.d, layer: p.layer === 'under' ? 0 : 1, i: walls.length + i, paint: () => paintProp(px, p, ctx) }) })
  items.sort((a, b) => a.depth - b.depth || a.layer - b.layer || a.i - b.i)
  const occ = []
  const cols = Array.from({ length: Math.ceil(W / COL) }, () => [])
  for (const it of items) {
    px.rec = []
    it.paint()
    const idx = sortedUnique(px.rec)
    px.rec = null
    if (!idx.length) continue
    let x0 = W
    let x1 = 0
    for (const i of idx) { const x = i % W; if (x < x0) x0 = x; if (x > x1) x1 = x }
    const o = { depth: it.depth, idx, x0, x1: x1 + 1, y0: Math.floor(idx[0] / W), y1: Math.floor(idx[idx.length - 1] / W) + 1 }
    occ.push(o)
    for (let c = Math.floor(o.x0 / COL); c <= Math.floor((o.x1 - 1) / COL); c++) cols[c].push(occ.length - 1)
  }
  return { W, H, d: px.d, L: px.L, occ, cols }
}
