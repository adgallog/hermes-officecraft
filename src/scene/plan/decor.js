/* The plan office's per-frame pieces besides the bots: what the game layer and the infrastructure put in the rooms (steam over a hot cup, the pile of folders of a bot with
   several cards, a moving box beside a new recruit's desk, the decisions waiting on your desk, the season's piece and the mascot of the common room, the breaker's LED, the power cut).
   decorItems(layout, model, frame, px) -> [{ depth, order, rect, run }] for draw.js, in the same shape as its chairs and bots. Pure: draws into `px`. */
import { E, hx } from '../color.js'
import { gatewayDegraded, gatewayDown, gatewayKnown, gatewayStateOf } from '../model.js'
import { mascot, pumpkin } from '../decor.js'
import { pendingDecisions } from '../infra.js'
import { pileOf } from '../pile.js'
import { sprite } from '../raster.js'
import { steam } from '../furniture.js'
import { hash } from '../util.js'
import { DESK_H, SEAT_GAP, T } from './constants.js'
import { ledOf } from './art.js'
import { PLAN, PLAN_NIGHT_AMBIENT } from './palette.js'
import { pbox } from './raster.js'

const SHEET = { t: hx('#fbf8f1'), f: hx('#d8d2c6'), o: PLAN.line }
const COVER = { t: hx('#7a5bd1'), f: hx('#5a41a3'), o: PLAN.line }
const CARTON = { t: hx('#d8b07a'), f: hx('#a87f4c'), o: hx('#7a5a30') }
const EPS = 0.001   // a piece on a desk is drawn after the desk (a larger depth), so the desk does not take it back

const rectAt = (px, x, y, z, w = 1.2, up = 40, down = 10) => { const [ax, ay] = px.P(x, y, z); return { x0: Math.round(ax - w * T), y0: Math.round(ay - up), x1: Math.round(ax + w * T), y1: Math.round(ay + down) } }

export function decorItems(layout, model, frame, px) {
  const items = []
  const push = (depth, order, rect, run) => items.push({ depth, order, rect, run })
  const decor = model.decor || {}
  const sober = Boolean(decor.sober)

  for (const pod of layout.pods) {
    pod.seats.forEach((s, i) => {
      const a = s.agent
      const dy = s.y + SEAT_GAP
      const depth = dy + 1.1 + EPS
      const cx = s.x
      const side = i % 2 ? 1 : -1
      if (a) {
        // the LED of its screen: the colour of its state (the base draws every screen off)
        const led = ledOf(a.state)
        if (led) {
          push(depth, 3, rectAt(px, cx, dy, DESK_H, 1.2, 20, 4), () => {
            const X = Math.round(px.ox + (cx + side * 0.7) * T)
            const Y = Math.round(px.oy + (dy + 0.1) * T - DESK_H) - 3
            px.fill(X - 1, Y, X + 1, Y + 1, E(led))
          })
        }
        // a hot cup: the one of a bot at work (the mug is on the desk when the seat's hash says so, as the painter drew it)
        if (a.state === 'working' && hash('mug' + pod.b.slug + i) % 3 < 2) push(depth, 3, rectAt(px, cx, dy, DESK_H + 5, 0.5, 14, 4), () => steam(px, cx - side * 0.65, dy + 0.65, DESK_H + 5, frame + hash(a.name)))
        // the pile of folders: one per running card beyond the first, between the screens and the keyboard
        const n = pileOf(a)
        if (n) {
          push(depth, 3, rectAt(px, cx, dy, DESK_H, 0.6, 14, 4), () => {
            const x = cx - side * 0.4 - 0.16
            for (let k = 0; k < n; k++) { pbox(px, x, dy + 0.14, DESK_H + k * 2, 0.33, 0.2, 1, SHEET); pbox(px, x, dy + 0.14, DESK_H + k * 2 + 1, 0.33, 0.2, 1, COVER) }
          })
        }
      }
      // a new recruit's moving box, beside its chair
      if (!sober && s.owner && (decor.recruits || []).includes(s.owner.name)) {
        push(s.y + 0.4, 1, rectAt(px, s.x + 0.7, s.y + 0.4, 0, 0.5, 14, 3), () => { pbox(px, s.x + 0.55, s.y + 0.1, 0, 0.34, 0.3, 7, CARTON) })
      }
    })
  }

  // your desk: the decisions that wait for you, as sheets, a red flag when there are some
  const boss = layout.props.find(p => p.id === 'boss.desk')
  if (boss) {
    const n = Math.min(10, pendingDecisions(model))
    if (n) {
      push(boss.y + boss.d + EPS, 3, rectAt(px, boss.x + boss.w / 2, boss.y + boss.d, DESK_H, 1.3, 26, 4), () => {
        for (let i = 0; i < n; i++) pbox(px, boss.x + 0.25 + (i % 2) * 0.04, boss.y + 0.5, DESK_H + i * 2, 0.5, 0.36, 2, SHEET)
        sprite(px, boss.x + 0.3, boss.y + 0.7, DESK_H + n * 2 + 1, l => l.rect(0, -6, 0, 0, hx('#3a3f48')).rect(1, -6, 3, -4, hx('#ff5a4a')))
      })
    }
  }

  // the breaker box: its LED is the gateway's state
  const br = layout.props.find(p => p.id === 'svc.breaker')
  if (br) {
    const ops = model.ops
    const down = gatewayDown(ops)
    const c = !gatewayKnown(ops) || gatewayStateOf(ops) === 'starting' ? hx('#8a8f99') : down ? (frame % 4 < 2 ? hx('#ff4b3e') : hx('#8a1d17')) : gatewayDegraded(ops) ? hx('#f2a516') : hx('#36d27c')
    push(br.y + br.d + EPS, 3, rectAt(px, br.x + br.w / 2, br.y + br.d, 22, 0.6, 8, 4), () => {
      const [lx, ly] = px.P(br.x + br.w - 0.15, br.y + br.d, br.h - 4)
      px.fill(Math.round(lx) - 1, Math.round(ly) - 1, Math.round(lx) + 2, Math.round(ly) + 1, E(c), true)
    })
  }

  // the season's piece and the mascot of the common room (the layout kept a free spot for each)
  for (const p of layout.props) {
    if (p.kind !== 'tree' && p.kind !== 'pumpkin' && p.kind !== 'mascot') continue
    const x = p.x + p.w / 2
    const y = p.y + p.d - 0.1
    push(p.y + p.d, 2, rectAt(px, x, y, 0, 1, 44, 6), () => {
      if (p.kind === 'pumpkin') pumpkin(px, x, y)
      else if (p.kind === 'mascot') mascot(px, x, y, p.data.mood, frame)
      else {
        pbox(px, x - 0.12, y - 0.12, 0, 0.24, 0.24, 4, { t: hx('#7a4a2a'), f: hx('#5a361e'), o: PLAN.line })
        sprite(px, x, y, 4, l => {
          for (let k = 0; k < 4; k++) l.ell(0, -4 - k * 5, 7 - k * 1.5, 3.4, hx(['#2f7d45', '#3a9554', '#2f7d45', '#45a862'][k]))
          l.rect(-1, -26, 1, -24, E(hx('#ffd75e')))
          ;[[-4, -5], [3, -8], [-2, -12], [2, -16], [-3, -19]].forEach(([a, b], i) => l.set(a, b, E(hx(['#ff5a4a', '#7cc8ff', '#ffd75e'][(i + (frame >> 2)) % 3]))))
        }, hx('#173d22'))
      }
    })
  }
  return items
}

const POOL = { working: [0.9, [0.35, 0.75, 1]], active: [0.9, [0.35, 0.75, 1]], waiting: [0.45, [1, 0.7, 0.3]] }
/** At night, the light of the screen of every bot at work on its desk: a warm or cold pool, as the baked light of the old base did it, laid over the finished frame. */
export function nightPools(px, layout) {
  const amb = PLAN_NIGHT_AMBIENT
  for (const pod of layout.pods) {
    for (const s of pod.seats) {
      const pool = s.agent && POOL[s.agent.state]
      if (!pool) continue
      const [p, c] = pool
      const [cx, cy] = px.P(s.x, s.y + 0.9, 14)
      const rx = 34
      const ry = 24
      for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(px.h - 1, Math.ceil(cy + ry)); y++) {
        const dy = (y - cy) / ry
        for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(px.w - 1, Math.ceil(cx + rx)); x++) {
          const dx = (x - cx) / rx
          const q = 1 - dx * dx - dy * dy
          if (q <= 0) continue
          const f = q * q * p * 0.8
          const j = (y * px.w + x) * 4
          px.d[j] = Math.min(255, px.d[j] * (1 + (c[0] * f) / amb[0]))
          px.d[j + 1] = Math.min(255, px.d[j + 1] * (1 + (c[1] * f) / amb[1]))
          px.d[j + 2] = Math.min(255, px.d[j + 2] * (1 + (c[2] * f) / amb[2]))
        }
      }
    }
  }
}

/** The room goes dark; the exit sign above the street door stays on (the plan office's power cut). */
export function powerCutPlan(px, layout, frame) {
  for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) px.dim(x, y, 0.38)
  const door = layout.doors.find(d => d.rooms.includes('outside'))
  if (!door) return
  const [sx, sy] = px.P((door.x0 + door.x1) / 2, door.y0, 0)
  const blink = frame % 6 < 3
  px.fill(Math.round(sx) - 7, Math.round(sy) - 24, Math.round(sx) + 7, Math.round(sy) - 17, E(hx(blink ? '#2fd27a' : '#1fa35c')), true)
  px.fill(Math.round(sx) - 4, Math.round(sy) - 22, Math.round(sx) + 4, Math.round(sy) - 21, E(hx('#ffffff')), true)
}
