/* The plan office's dynamic layer: the chairs and the bots in painter's order (their y) over the baked base. Each one is drawn, then the pieces of the base that stand in front of it
   (a larger front edge) and touch it give back their pixels (src/scene/plan/base.js records them), so a bot sits behind its desk and walks behind the wall in front of it.
   drawPlanScene(layout, base, model, frame, opts, frameBuffer) -> { W, H, d } */
import { agentSpriteKept, GREY_STATES } from '../agent.js'
import { E, mulc } from '../color.js'
import { SEAT_Z } from '../constants.js'
import { haloOf, screenLight } from '../furniture.js'
import { restPose } from '../wander.js'
import { COL } from './base.js'
import { T } from './constants.js'
import { decorItems, nightPools, powerCutPlan } from './decor.js'
import { gatewayDown } from '../model.js'
import { PLAN, PLAN_WASH, PLAN_WASH_ALPHA } from './palette.js'
import { PlanPx, paint, pbox } from './raster.js'

const CHAIR_PULL = 0.34
const RING_REST = [226, 230, 238]

/** The state halo on the floor of a place: an ellipse of half a tile (src/scene/furniture.js halo is isometric). */
function halo(px, x, y, state, frame) {
  const c = haloOf(state, true)
  if (!c) return
  const steady = state === 'active' || state === 'queued'
  const beat = !steady && frame % 4 < 2
  const [cx, cy] = px.P(x, y + 0.1, 0)
  const rx = 0.55 * T + (beat ? 1 : 0)
  const ry = 0.3 * T + (beat ? 1 : 0)
  for (let py = Math.floor(cy - ry) - 1; py <= cy + ry + 1; py++) {
    for (let qx = Math.floor(cx - rx) - 1; qx <= cx + rx + 1; qx++) {
      const a = (qx + 0.5 - cx) / rx
      const b = (py + 0.5 - cy) / ry
      const d = Math.hypot(a, b)
      if (d <= 1) px.mix(qx, py, c, d >= 0.78 ? 0.9 : beat ? 0.3 : 0.2)
    }
  }
}

/** The selection square of a bot: a rectangle round its feet. */
function ring(px, x, y, state) {
  const c = E(haloOf(state, true) || RING_REST)
  const [x0, y0] = px.P(x - 0.42, y - 0.1)
  const [x1, y1] = px.P(x + 0.42, y + 0.42)
  px.line([x0, y0], [x1, y0], c); px.line([x1, y0], [x1, y1], c); px.line([x1, y1], [x0, y1], c); px.line([x0, y1], [x0, y0], c)
}

/** Give back, from the base, the pixels of the pieces in front of `item` (a larger depth) that touch its rectangle. */
function reblit(px, base, depth, r) {
  const W = px.w
  const lo = Math.max(0, r.y0) * W
  const hi = Math.min(px.h, r.y1) * W
  for (let c = Math.max(0, Math.floor(r.x0 / COL)); c <= Math.min(base.cols.length - 1, Math.floor((r.x1 - 1) / COL)); c++) {
    for (const k of base.cols[c]) {
      const o = base.occ[k]
      if (o.depth <= depth || o.x1 <= r.x0 || o.x0 >= r.x1 || o.y1 <= r.y0 || o.y0 >= r.y1) continue
      const idx = o.idx
      // the first pixel at or after the first row of the rectangle
      let a = 0
      let b = idx.length
      while (a < b) { const m = (a + b) >> 1; if (idx[m] < lo) a = m + 1; else b = m }
      for (let i = a; i < idx.length && idx[i] < hi; i++) {
        const j = idx[i] * 4
        px.d[j] = base.d[j]; px.d[j + 1] = base.d[j + 1]; px.d[j + 2] = base.d[j + 2]; px.d[j + 3] = base.d[j + 3]
      }
    }
  }
}

export function drawPlanScene(layout, base, model, frame = 0, opts = null, frameBuffer = null) {
  const night = Boolean(model.night)
  const sprOpt = { art: true, marker: model.markers !== false }
  const px = new PlanPx(layout.W, layout.H, layout.origin.ox, layout.origin.oy, opts?.reuse && frameBuffer ? frameBuffer(layout.W, layout.H) : null)
  px.d.set(base.d)
  px.L = base.L
  const selected = model.selected
  const agentBy = new Map((model.agents || []).map(a => [a.name, a]))

  // what is drawn, with its depth (the front edge of its foot, y), the rectangle it may touch and a function
  const items = []
  const push = (depth, order, rect, run) => items.push({ depth, order, rect, run })
  const dim = model.dim || null   // { boards: [slug], hall, project }: what the project filter washes
  const wash = night ? PLAN_WASH.night : PLAN_WASH.day
  const washHall = a => Boolean(dim?.hall) && (dim.project == null || a.home !== dim.project)
  // what a function paints is washed (the pixels it put, not the floor under them)
  const washed = (on, fn) => {
    if (!on) { fn(); return }
    px.rec = []
    fn()
    const r = px.rec
    px.rec = null
    for (const i of r) px.mix(i % px.w, Math.floor(i / px.w), wash, PLAN_WASH_ALPHA)
  }
  const sprite = (a, x, y, z, facing, kind, pose, step, seat) => {
    const [ax, ay] = px.P(x, y, z)
    const spr = agentSpriteKept(a, facing, frame, kind, pose || seat ? { ...sprOpt, ...(pose ? { pose, step } : {}), ...(seat ? { seat } : {}) } : sprOpt)
    const X0 = Math.round(ax)
    const Y0 = Math.round(ay)
    const lit = night && facing === 'front' && !kind && !seat ? screenLight(a.state) : null
    if (haloOf(a.state, true)) spr.aura(px, X0, Y0, haloOf(a.state, true), a.state === 'active' || a.state === 'queued' || frame % 4 < 2)
    spr.blit(px, X0, Y0, GREY_STATES.has(a.state) && a.state !== 'new', lit ? { c: lit, a: 0.1, y0: -30, y1: -8 } : undefined)
  }
  const spriteRect = (x, y, z) => { const [ax, ay] = px.P(x, y, z); return { x0: Math.round(ax) - 28, y0: Math.round(ay) - 58, x1: Math.round(ax) + 28, y1: Math.round(ay) + 34 } }
  const chairRect = (x, y) => { const [ax, ay] = px.P(x, y, 0); return { x0: Math.round(ax) - 16, y0: Math.round(ay) - 36, x1: Math.round(ax) + 16, y1: Math.round(ay) + 16 } }

  for (const p of layout.pods) {
    for (const s of p.seats) {
      const cy = s.agent ? s.y : s.y - CHAIR_PULL   // the chair of a bot that is away is pulled back from its desk
      const cbase = paint(mulc(PLAN.slate, 1))
      push(cy - 0.3, 0, chairRect(s.x, cy), () => { pbox(px, s.x - 0.36, cy - 0.5, 0, 0.72, 0.22, 17, { ...paint(PLAN.slateD), hi: PLAN.slate }) })
      push(cy - 0.01, 1, chairRect(s.x, cy), () => { pbox(px, s.x - 0.34, cy - 0.28, 0, 0.68, 0.56, 7, { ...cbase, hi: undefined }) })
      if (s.agent) {
        const a = s.agent
        push(s.y, 2, spriteRect(s.x, s.y, SEAT_Z), () => {
          halo(px, s.x, s.y, a.state, frame)
          if (a.name === selected) ring(px, s.x, s.y, a.state)
          if (!(a.state === 'new')) sprite(a, s.x, s.y, SEAT_Z, 'front')
          else sprite(a, s.x, s.y + 0.3, SEAT_Z + 3, 'back')   // a jacket on the chair's back
        })
      }
    }
  }
  const spotBy = new Map(layout.lounge.spots.map(s => [s.id, s]))
  for (const s of layout.lounge.seats) {
    if (s.walking) continue
    const sp = spotBy.get(s.spot) || s
    const a = s.agent
    const pose = s.pose !== undefined ? s.pose : restPose(a, s, night)
    push(sp.y, 2, spriteRect(sp.x, sp.y, sp.z), () => {
      halo(px, sp.x, sp.y, a.state, frame)
      if (a.name === selected) ring(px, sp.x, sp.y, a.state)
      washed(washHall(a), () => sprite(a, sp.x, sp.y, sp.z, 'front', sp.kind === 'sofa' ? 'sofa' : undefined, pose, 0, sp.kind === 'sofa' ? undefined : sp.kind))
    })
  }
  for (const w of layout.walkers || []) {
    const a = agentBy.get(w.name)
    if (!a) continue
    push(w.y, 2, spriteRect(w.x, w.y, SEAT_Z), () => {
      halo(px, w.x, w.y, a.state, frame)
      if (a.name === selected) ring(px, w.x, w.y, a.state)
      washed(washHall(a), () => sprite(a, w.x, w.y, SEAT_Z, w.facing, undefined, 'walk', w.step))
    })
  }
  items.push(...decorItems(layout, model, frame, px))
  items.sort((a, b) => a.depth - b.depth || a.order - b.order)
  for (const it of items) {
    it.run()
    reblit(px, base, it.depth, it.rect)
  }
  if (night) nightPools(px, layout)
  // the project filter: the clusters of the other projects are washed, whoever sits there (the bots of the common room were washed one by one)
  if (dim) {
    const { ox, oy } = layout.origin
    const boards = new Set(dim.boards || [])
    for (const p of layout.pods) {
      if (!boards.has(p.b.slug)) continue
      const x0 = Math.max(0, Math.round(ox + (p.x0 - 0.3) * T))
      const x1 = Math.min(px.w, Math.round(ox + (p.x0 + p.w + 0.3) * T))
      const y0 = Math.max(0, Math.round(oy + p.y0 * T - 60))
      const y1 = Math.min(px.h, Math.round(oy + (p.y0 + p.d + 0.1) * T))
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.mix(x, y, wash, PLAN_WASH_ALPHA)
    }
  }
  if (gatewayDown(model.ops)) powerCutPlan(px, layout, frame)
  return { W: layout.W, H: layout.H, d: px.d }
}
