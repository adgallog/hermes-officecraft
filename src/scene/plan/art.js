/* The plan office's painters: floors, rugs, walls and every piece of furniture, seen from above (a top and a short front face; src/scene/plan/raster.js pbox).
   Each painter draws one piece into the base (src/scene/plan/base.js), which records the pixels it touched. Pure. */
import { E, hslc, mixc, mulc } from '../color.js'
import { hash } from '../util.js'
import { DESK_H, T, WALL_H } from './constants.js'
import { FAMILY_METAL, TIER_METAL } from '../decor.js'
import { hx } from '../color.js'
import { achievementIds } from '../model.js'
import { PLAN } from './palette.js'
import { paint, pbox } from './raster.js'

const px8 = v => Math.round(v)
const O = PLAN.line

/* ---------- floors ---------- */

const planks = (wx, wy, tones, seam, len, row) => {
  const r = Math.floor(wy * 3)
  const off = (hash('r' + r) % 100) / 50
  const seg = Math.floor((wx + off) / len)
  if (wy * 3 - r < 0.1 || (wx + off) / len - seg < 0.012) return seam
  const c = tones[hash(r + ':' + seg + row) % tones.length]
  return hash(Math.floor(wx * 9) + '/' + r) % 9 === 0 ? mulc(c, 0.95) : c
}

/** The colour of a floor at (wx, wy) in tiles. `kind`: wood | walnut | carpet | carpetTeal | checker | tile | stone. */
export function floorColor(kind, wx, wy, sx, sy) {
  switch (kind) {
    case 'wood': return planks(wx, wy, PLAN.wood, PLAN.woodSeam, 2.6, 'w')
    case 'walnut': return planks(wx, wy, PLAN.walnut, PLAN.walnutSeam, 2.2, 'n')
    case 'carpet': case 'carpetTeal': {
      const t = kind === 'carpet' ? PLAN.carpet : PLAN.carpetTeal
      return ((sx + sy) & 1) === 0 && hash(sx + ',' + sy) % 3 === 0 ? t[1] : ((sx ^ sy) & 3) === 0 ? t[1] : t[0]
    }
    case 'checker': return (Math.floor(wx * 2) + Math.floor(wy * 2)) % 2 ? PLAN.checkA : PLAN.checkB
    case 'tile': {
      const u = wx * 2 - Math.floor(wx * 2)
      const v = wy * 2 - Math.floor(wy * 2)
      if (u < 0.07 || v < 0.07) return PLAN.grout
      return PLAN.tile[(Math.floor(wx * 2) + Math.floor(wy * 2)) % 2]
    }
    case 'stone': {
      const u = wx - Math.floor(wx)
      const v = wy - Math.floor(wy)
      if (u < 0.04 || v < 0.04) return PLAN.stoneSeam
      return PLAN.stone[hash(Math.floor(wx) + ':' + Math.floor(wy)) % 3]
    }
    default: return PLAN.wood[0]
  }
}

/** A room's floor: its pixels, the foot of the walls a shade darker (they stand on it). */
export function paintFloor(px, r) {
  const X0 = px8(px.ox + r.x0 * T)
  const X1 = px8(px.ox + r.x1 * T)
  const Y0 = px8(px.oy + r.y0 * T)
  const Y1 = px8(px.oy + r.y1 * T)
  px.fill(X0, Y0, X1, Y1, (sx, sy) => {
    const c = floorColor(r.floor, (sx + 0.5 - px.ox) / T, (sy + 0.5 - px.oy) / T, sx, sy)
    const e = Math.min(sx - X0, X1 - 1 - sx, sy - Y0, Y1 - 1 - sy)
    return e < 2 ? mulc(c, 0.8) : e < 5 ? mulc(c, 0.92) : c
  })
}

/** The floor of a door: a lighter threshold with a line at each jamb. */
export function paintDoor(px, d) {
  const X0 = px8(px.ox + d.x0 * T)
  const X1 = px8(px.ox + d.x1 * T)
  const Y0 = px8(px.oy + d.y0 * T)
  const Y1 = px8(px.oy + d.y1 * T)
  px.fill(X0, Y0, X1, Y1, PLAN.doorFloor)
  if (d.axis === 'h') { px.fill(X0, Y0, X1, Y0 + 1, PLAN.doorEdge); px.fill(X0, Y1 - 1, X1, Y1, PLAN.doorEdge) } else { px.fill(X0, Y0, X0 + 1, Y1, PLAN.doorEdge); px.fill(X1 - 1, Y0, X1, Y1, PLAN.doorEdge) }
}

/** A rug lying on the floor: a border, a lighter band inside it, the field with a faint weave. */
export function paintRug(px, p) {
  const d = p.data || {}
  const base = d.hue != null ? hslc(d.hue, 30, 60) : mixc(PLAN.tone[d.tone] || PLAN.tone.slate, [255, 255, 255], 0.12)
  const X0 = px8(px.ox + p.x * T)
  const X1 = px8(px.ox + (p.x + p.w) * T)
  const Y0 = px8(px.oy + p.y * T)
  const Y1 = px8(px.oy + (p.y + p.d) * T)
  px.fill(X0, Y0, X1, Y1, (sx, sy) => {
    const e = Math.min(sx - X0, X1 - 1 - sx, sy - Y0, Y1 - 1 - sy)
    if (e < 1) return mulc(base, 0.5)
    if (e < 3) return mulc(base, 0.78)
    if (e < 4) return mixc(base, [255, 255, 255], 0.18)
    return ((sx + sy) & 1) === 0 ? mulc(base, 0.97) : base
  })
}

/** The mat at the street door. */
export function paintMat(px, p) {
  const X0 = px8(px.ox + p.x * T)
  const X1 = px8(px.ox + (p.x + p.w) * T)
  const Y0 = px8(px.oy + p.y * T)
  const Y1 = px8(px.oy + (p.y + p.d) * T)
  px.fill(X0, Y0, X1, Y1, (sx, sy) => {
    const e = Math.min(sx - X0, X1 - 1 - sx, sy - Y0, Y1 - 1 - sy)
    return e < 1 ? PLAN.charcoal : (sy - Y0) % 4 < 2 ? PLAN.slateD : PLAN.slate
  })
}

/* ---------- walls ---------- */

/**
 * One piece of wall (at most a tile long): the top band (lifted by WALL_H) with a lit steel edge, the south face under it, a dark line at the foot. `glass`: the windows
 * of the outer wall that cut this piece, [{ x0, y0, x1, y1, side }] in tiles. A window is glass in the face of a north / south wall, a strip in the top of a west / east one.
 */
export function paintWall(px, w, glass, night) {
  const X0 = px8(px.ox + w.x0 * T)
  const X1 = px8(px.ox + w.x1 * T)
  const yT0 = px8(px.oy + w.y0 * T - WALL_H)
  const yT1 = px8(px.oy + w.y1 * T - WALL_H)
  const yF1 = px8(px.oy + w.y1 * T)
  px.fill(X0, yT1, X1, yF1, PLAN.wallFace)
  px.fill(X0, yT1, X1, yT1 + 1, mixc(PLAN.wallFace, PLAN.wallEdge, 0.25))   // the lip under the top
  px.fill(X0, yF1 - 1, X1, yF1, PLAN.wallFoot)
  px.fill(X0, yT0, X1, yT1, PLAN.wallTop)
  px.fill(X0, yT0, X1, yT0 + 1, PLAN.wallEdge)
  if (w.axis === 'v') { px.fill(X0, yT0, X0 + 1, yT1, PLAN.wallEdge); px.fill(X1 - 1, yT0, X1, yT1, PLAN.wallSide) }
  if (yT1 > yT0 + 1) px.fill(X0, yT1 - 1, X1, yT1, PLAN.wallSide)
  for (const g of glass || []) {
    const a = px8(px.ox + Math.max(g.x0, w.x0) * T)
    const b = px8(px.ox + Math.min(g.x1, w.x1) * T)
    if (b <= a) continue
    if (g.side === 'N' || g.side === 'S') glassPane(px, a, yT1 + 3, b, yF1 - 4, g.x0, night, w.axis)
    else glassPane(px, X0 + 5, Math.max(yT0, px8(px.oy + Math.max(g.y0, w.y0) * T - WALL_H)) + (g.y0 > w.y0 ? 0 : 0), X1 - 5, px8(px.oy + Math.min(g.y1, w.y1) * T - WALL_H), g.y0, night, 'v')
  }
}

function glassPane(px, a, y0, b, y1, anchor, night, axis) {
  if (b <= a || y1 <= y0) return
  px.fill(a, y0, b, y1, (sx, sy) => {
    const u = sx - a
    const v = sy - y0
    if (axis === 'v') {
      return night ? E(PLAN.glassNight) : E(((sy + sx) % 7 === 0) ? PLAN.glint : PLAN.glassDay)
    }
    const m = Math.round(anchor * T)
    if (((sx - Math.round(px.ox)) - m) % T === 0 && sx > a) return E(PLAN.mullion)   // a mullion every tile
    if (night) return E((u + v * 2) % 17 === 0 ? PLAN.glassWarm : (u * 2 - v) % 23 === 0 ? PLAN.glassMoon : v > (y1 - y0) / 2 ? PLAN.glassNightD : PLAN.glassNight)
    const glint = (u + v * 2) % 11 === 0 || (u + v * 2) % 11 === 1
    return E(glint && v < (y1 - y0) - 1 ? PLAN.glint : v > (y1 - y0) * 0.6 ? PLAN.glassDayD : PLAN.glassDay)
  })
  px.fill(a, y0, b, y0 + 1, E(PLAN.mullion))
  px.fill(a, y1 - 1, b, y1, E(PLAN.mullion))
}

/* ---------- furniture ---------- */

const wood = paint(PLAN.wood2)
const tone = name => PLAN.tone[name] || PLAN.tone.slate

function books(px, x0, y0, x1, y1, seed, rows) {
  const rh = (y1 - y0) / rows
  for (let r = 0; r < rows; r++) {
    const top = Math.round(y0 + r * rh)
    px.fill(x0, top + Math.round(rh) - 1, x1, top + Math.round(rh), mulc(PLAN.wood2, 0.55))
    let x = x0 + 1
    while (x < x1 - 1) {
      const wdt = 1 + (hash(seed + r + ':' + x) % 3)
      const c = hslc(hash('bk' + seed + r + ':' + x) % 360, 45, 52)
      const hgt = Math.round(rh) - 2 - (hash('h' + seed + r + x) % 3)
      px.fill(x, top + Math.round(rh) - 1 - hgt, Math.min(x + wdt, x1 - 1), top + Math.round(rh) - 1, c)
      x += wdt
    }
  }
}

/** The state of the screen of an owner: the colour of its LED (null = off). */
export const ledOf = state => (state === 'working' || state === 'active' ? PLAN.ledGreen : state === 'waiting' ? PLAN.ledAmber : state === 'queued' ? PLAN.ledBlue : null)

function monitor(px, x, y, z, w, led) {
  pbox(px, x, y, z, w, 0.1, 13, { t: PLAN.charcoal, f: PLAN.monBack, o: O, hi: PLAN.slate })
  const X = px8(px.ox + (x + w / 2) * T)
  const Y = px8(px.oy + (y + 0.1) * T - z) - 3
  px.fill(X - 1, Y, X + 1, Y + 1, led ? E(led) : PLAN.ledOff)
  px.fill(X - 2, px8(px.oy + (y + 0.1) * T - z) - 1, X + 2, px8(px.oy + (y + 0.1) * T - z), PLAN.line)   // the foot
}

function desk(px, p, ctx) {
  const d = p.data
  const hue = d.hue ?? 215
  const grain = (sx, sy) => ((sy + (sx >> 5)) & 3) === 0 ? mulc(PLAN.oak, 0.95) : PLAN.oak
  const face = hslc(hue, 42, 50)
  pbox(px, p.x, p.y, 0, p.w, p.d, DESK_H, { t: grain, f: face, o: O, hi: mixc(PLAN.oak, [255, 255, 255], 0.35), edge: mulc(face, 0.7) })
  const cx = p.x + p.w / 2
  if (d.you) {
    monitor(px, cx - 1.0, p.y + 0.12, DESK_H, 0.56, PLAN.ledBlue)
    monitor(px, cx + 0.44, p.y + 0.12, DESK_H, 0.56, PLAN.ledBlue)
    pbox(px, cx - 0.3, p.y + 0.55, DESK_H, 0.6, 0.3, 1, { t: PLAN.steel, f: PLAN.steelD })
    pbox(px, cx + 0.5, p.y + 0.55, DESK_H, 0.4, 0.3, 2, { t: PLAN.cream, f: PLAN.steel })
    return
  }
  const side = d.side || 1
  monitor(px, cx + side * 0.7 - 0.28, p.y + 0.12, DESK_H, 0.56, null)   // its LED is drawn per frame (src/scene/plan/decor.js): the base does not depend on who works
  pbox(px, cx - 0.34, p.y + 0.6, DESK_H, 0.68, 0.28, 1, { t: PLAN.steel, f: PLAN.steelD })
  const m = hash('mug' + d.pod + d.seat) % 3
  if (m < 2) pbox(px, cx - side * 0.75 - 0.1, p.y + 0.55, DESK_H, 0.2, 0.2, 5, { t: m ? PLAN.white : PLAN.ledRed, f: mulc(m ? PLAN.white : PLAN.ledRed, 0.72), o: O })
  else pbox(px, cx - side * 0.8 - 0.2, p.y + 0.5, DESK_H, 0.4, 0.3, 1, { t: PLAN.white, f: PLAN.steel })
}

function standBoard(px, p, ctx) {
  const X0 = px8(px.ox + p.x * T)
  const X1 = px8(px.ox + (p.x + p.w) * T)
  const yB = px8(px.oy + (p.y + p.d) * T)
  // two legs and the board on them
  px.fill(X0 + 2, yB - 8, X0 + 4, yB, PLAN.charcoal)
  px.fill(X1 - 4, yB - 8, X1 - 2, yB, PLAN.charcoal)
  pbox(px, p.x, p.y, 7, p.w, p.d, 27, { t: PLAN.steel, f: PLAN.white, o: O, edge: PLAN.steelD })
  const f0 = px8(px.oy + (p.y + p.d) * T - 7 - 27) + 1
  const f1 = yB - 7 - 1
  const pod = ctx.podOf(p.data.pod)
  if (!pod) {   // a board of the meeting room: a few lines of notes
    for (let i = 0; i < 4; i++) px.fill(X0 + 3, f0 + 3 + i * 5, X1 - 3 - ((i * 7) % 9), f0 + 4 + i * 5, i % 2 ? PLAN.note.run : PLAN.steelD)
    return
  }
  px.fill(X0 + 1, f0, X1 - 1, f0 + 3, hslc(pod.hue, 55, 50))
  const c = pod.b.counts || {}
  const cols = [
    [PLAN.note.todo, (c.todo || 0) + (c.ready || 0) + (c.triage || 0) + (c.scheduled || 0)],
    [PLAN.note.run, (c.running || 0) + (c.review || 0)],
    [PLAN.note.blocked, c.blocked || 0],
    [PLAN.note.done, c.done || 0]
  ]
  const cw = (X1 - X0 - 4) / 4
  cols.forEach(([col, n], i) => {
    const cx0 = Math.round(X0 + 2 + i * cw)
    for (let k = 0; k < Math.min(n, 4); k++) px.fill(cx0, f0 + 5 + k * 5, cx0 + Math.max(2, Math.round(cw) - 2), f0 + 8 + k * 5, col)
  })
}

function sofaSeat(px, p) {
  const base = tone(p.data.hue)
  const n = 3
  pbox(px, p.x, p.y, 0, p.w, p.d, 7, {
    t: (sx, sy) => {
      const u = (sx - px8(px.ox + p.x * T)) / (p.w * T)
      const seam = Math.abs(u * n - Math.round(u * n)) < 0.025 && Math.round(u * n) > 0 && Math.round(u * n) < n
      return seam ? mulc(base, 0.62) : mixc(base, [255, 255, 255], 0.14)
    },
    f: mulc(base, 0.7), o: O, hi: mixc(base, [255, 255, 255], 0.4)
  })
}

function plantArt(px, p) {
  const cx = px.ox + (p.x + p.w / 2) * T
  const cyF = px.oy + (p.y + p.d) * T
  pbox(px, p.x + 0.12, p.y + p.d - 0.32, 0, p.w - 0.24, 0.32, 8, { t: mulc(PLAN.pot, 0.9), f: PLAN.pot, o: O })
  const base = cyF - 8 - 6
  const r = 7 + (hash('pl' + p.id) % 3)
  px.disc(cx, base + 2, r + 1, r, PLAN.line)
  px.disc(cx, base + 2, r, r - 1, (sx, sy) => PLAN.leaf[(hash((sx >> 1) + ':' + (sy >> 1)) % 7 === 0) ? 2 : (sx + sy) % 5 < 2 ? 1 : 0])
  px.disc(cx - 2, base - 3, r - 3, r - 4, (sx, sy) => PLAN.leaf[((sx >> 1) + (sy >> 1)) % 3 === 0 ? 2 : 0])
  px.fill(Math.round(cx) - 1, Math.round(base) - 6, Math.round(cx) + 1, Math.round(base) - 5, PLAN.leaf[2])
}

function armchairArt(px, p, base, big) {
  const back = big ? 0.3 : 0.28
  pbox(px, p.x, p.y, 0, p.w, back, p.h + 6, paint(base))
  pbox(px, p.x, p.y + back, 0, 0.2, p.d - back, p.h - 1, paint(base))
  pbox(px, p.x + p.w - 0.2, p.y + back, 0, 0.2, p.d - back, p.h - 1, paint(base))
  pbox(px, p.x + 0.2, p.y + back, 0, p.w - 0.4, p.d - back, 6, { ...paint(mixc(base, [255, 255, 255], 0.12)), hi: mixc(base, [255, 255, 255], 0.45) })
}

function chairArt(px, p) {
  const base = PLAN.slate
  pbox(px, p.x + 0.05, p.y, 0, p.w - 0.1, 0.22, 17, paint(PLAN.slateD))
  pbox(px, p.x, p.y + 0.22, 0, p.w, p.d - 0.22, 7, paint(base))
}

/** The trophy cabinet of the reception: the medals of the real achievements on three shelves, the glass in front (nothing in sober mode). */
function trophyArt(px, p, ctx) {
  const decor = ctx.decor || {}
  pbox(px, p.x, p.y, 0, p.w, p.d, p.h, { t: PLAN.wood2, f: PLAN.wood2, o: O, hi: PLAN.oak })
  const X0 = px8(px.ox + p.x * T)
  const X1 = px8(px.ox + (p.x + p.w) * T)
  const yb = px8(px.oy + (p.y + p.d) * T)
  px.fill(X0 + 2, yb - p.h + 3, X1 - 2, yb - 2, mixc(PLAN.charcoal, [255, 255, 255], 0.1))
  const medals = decor.sober ? [] : decor.medals?.length ? decor.medals : achievementIds(decor).map(id => ({ id, family: null, tier: null, pips: 0 }))
  for (let k = 0; k < 3; k++) {
    const sy = yb - p.h + 3 + (k + 1) * 11
    px.fill(X0 + 2, sy, X1 - 2, sy + 1, PLAN.oak)
    for (let c = 0; c < 4; c++) {
      const m = medals[k * 4 + c]
      if (!m) continue
      const metal = hx(m.pips ? TIER_METAL[m.tier] || TIER_METAL.bronze : FAMILY_METAL[m.family] || '#c9d1d9')
      const cx = X0 + 6 + c * Math.floor((X1 - X0 - 10) / 4)
      px.fill(cx, sy - 5, cx + 4, sy - 1, metal)
      px.fill(cx + 1, sy - 5, cx + 2, sy - 4, mixc(metal, [255, 255, 255], 0.5))
    }
  }
  px.fill(X0 + 2, yb - p.h + 3, X1 - 2, yb - p.h + 4, PLAN.glassDay)   // the glass catches the light at its top
}

/** Paint one piece of furniture (not a wall, not a floor). `ctx`: { night, podOf(slug), stateAt(slug, seat) }. */
export function paintProp(px, p, ctx) {
  const x = p.x
  const y = p.y
  const w = p.w
  const d = p.d
  const h = p.h
  switch (p.kind) {
    case 'desk': desk(px, p, ctx); break
    case 'standBoard': standBoard(px, p, ctx); break
    case 'sofaBack': { const b = tone(p.data.hue); pbox(px, x, y, 0, w, d, h, { ...paint(b), hi: mixc(b, [255, 255, 255], 0.4) }); break }
    case 'sofaSeat': sofaSeat(px, p); break
    case 'sofaArm': pbox(px, x, y, 0, w, d, h, paint(mixc(tone(p.data.hue), [0, 0, 0], 0.1))); break
    case 'sofaBackView': { const b = tone(p.data.hue); pbox(px, x, y, 0, w, d, h, paint(b)); px.fill(px8(px.ox + x * T) + 3, px8(px.oy + (y + d) * T) - 4, px8(px.ox + (x + w) * T) - 3, px8(px.oy + (y + d) * T) - 3, mulc(b, 0.6)); break }
    case 'coffeeTable': {
      pbox(px, x, y, 0, w, d, h, { t: PLAN.oak, f: PLAN.oakD, o: O, hi: mixc(PLAN.oak, [255, 255, 255], 0.35) })
      pbox(px, x + 0.25, y + 0.2, h, 0.3, 0.22, 4, paint(PLAN.white))
      pbox(px, x + w - 0.7, y + 0.25, h, 0.4, 0.3, 1, paint(PLAN.ledRed))
      break
    }
    case 'beanBag': {
      const c = PLAN.bean[hash('bean' + p.id) % PLAN.bean.length]
      const cx = px.ox + (x + w / 2) * T
      const cy = px.oy + (y + d) * T - 8
      px.disc(cx, cy + 1, w * T / 2 + 1, 10, O)
      px.disc(cx, cy, w * T / 2, 9, (sx, sy) => (sy < cy - 3 ? mixc(c, [255, 255, 255], 0.2) : sy > cy + 4 ? mulc(c, 0.72) : c))
      break
    }
    case 'shelf': case 'bookshelf': {
      pbox(px, x, y, 0, w, d, h, { t: mixc(PLAN.wood2, [255, 255, 255], 0.2), f: mulc(PLAN.wood2, 0.8), o: O, hi: mixc(PLAN.wood2, [255, 255, 255], 0.45) })
      const x0 = px8(px.ox + x * T) + 2
      const x1 = px8(px.ox + (x + w) * T) - 2
      const yb = px8(px.oy + (y + d) * T)
      books(px, x0, yb - h + 1, x1, yb - 1, p.id, h > 28 ? 3 : 2)
      break
    }
    case 'armchair': armchairArt(px, p, tone('plum'), true); break
    case 'chair': chairArt(px, p); break
    case 'chairBackView': pbox(px, x, y, 0, w, d, h, paint(PLAN.slate)); break
    case 'armchairBackView': { const b = tone('wine'); pbox(px, x, y, 0, w, d, h, paint(b)); pbox(px, x - 0.12, y + 0.1, 0, 0.14, d - 0.1, 9, paint(mulc(b, 0.85))); pbox(px, x + w - 0.02, y + 0.1, 0, 0.14, d - 0.1, 9, paint(mulc(b, 0.85))); break }
    case 'roundTable': {
      const cx = px.ox + (x + w / 2) * T
      const cyF = px.oy + (y + d / 2) * T
      const rx = (w / 2) * T
      const ry = (d / 2) * T
      px.disc(cx, cyF + 1, rx + 1, ry + 1, O)
      px.disc(cx, cyF, rx, ry, mulc(PLAN.oakD, 0.9))
      px.disc(cx, cyF - h, rx, ry, O)
      px.disc(cx, cyF - h, rx - 1, ry - 1, (sx, sy) => (sy < cyF - h - ry * 0.45 ? mixc(PLAN.oak, [255, 255, 255], 0.3) : PLAN.oak))
      px.fill(Math.round(cx) - 4, Math.round(cyF - h) - 2, Math.round(cx) + 2, Math.round(cyF - h), PLAN.white)   // a cup and a plate
      break
    }
    case 'longTable': {
      pbox(px, x, y, 0, w, d, h, { t: mixc(PLAN.oak, [255, 255, 255], 0.15), f: PLAN.oakD, o: O, hi: mixc(PLAN.oak, [255, 255, 255], 0.5) })
      for (let i = 0; i < 3; i++) pbox(px, x + 0.5 + i * 1.0, y + 0.3, h, 0.38, 0.3, 1, paint(i % 2 ? PLAN.steel : PLAN.white))
      pbox(px, x + w / 2 - 0.2, y + 0.8, h, 0.4, 0.3, 3, paint(PLAN.charcoal))
      break
    }
    case 'tvBack': {
      pbox(px, x + w / 2 - 0.3, y + 0.05, 0, 0.6, d - 0.1, 5, paint(PLAN.charcoal))
      pbox(px, x, y, 5, w, d - 0.15, h - 5, { t: PLAN.tv, f: PLAN.charcoal, o: O, hi: PLAN.slate })
      const yb = px8(px.oy + (y + d - 0.15) * T - 5)
      px.fill(px8(px.ox + x * T) + 4, yb - 6, px8(px.ox + x * T) + 12, yb - 5, mulc(PLAN.slate, 0.8))
      px.fill(px8(px.ox + (x + w) * T) - 6, yb - 4, px8(px.ox + (x + w) * T) - 4, yb - 2, ctxLed(px, PLAN.ledBlue))
      break
    }
    case 'foosTable': {
      for (const lx of [x + 0.1, x + w - 0.3]) pbox(px, lx, y + d - 0.25, 0, 0.2, 0.2, 7, paint(PLAN.charcoal))
      pbox(px, x, y, 7, w, d, h - 7, { t: (sx, sy) => ((sx + sy) % 9 === 0 ? PLAN.greenD : PLAN.green), f: PLAN.wood2, o: O, hi: PLAN.white })
      const X0 = px8(px.ox + x * T)
      const X1 = px8(px.ox + (x + w) * T)
      const Y0 = px8(px.oy + y * T - h)
      const Y1 = px8(px.oy + (y + d) * T - h)
      for (const fx of [0.3, 0.55, 0.8]) { const rx = X0 + Math.round((X1 - X0) * fx); px.fill(rx, Y0 - 1, rx + 1, Y1 + 1, PLAN.steelD); px.fill(rx - 1, Y0 + 3, rx + 2, Y0 + 5, PLAN.ledRed); px.fill(rx - 1, Y1 - 5, rx + 2, Y1 - 3, PLAN.ledBlue) }
      px.fill(X0 + 1, Y0 + (Y1 - Y0) / 2 | 0, X1 - 1, (Y0 + (Y1 - Y0) / 2 | 0) + 1, PLAN.white)
      break
    }
    case 'counter': {
      pbox(px, x, y, 0, w, d, h, { t: PLAN.cream, f: PLAN.wood2, o: O, hi: PLAN.white })
      if (p.data && p.data.machine) {
        pbox(px, x + w * 0.62, y + 0.1, h, 0.55, 0.38, 9, { t: PLAN.charcoal, f: PLAN.slateD, o: O, hi: PLAN.steel })
        const mx = px8(px.ox + (x + w * 0.62) * T) + 3
        const my = px8(px.oy + (y + 0.48) * T - h) - 3
        px.fill(mx, my, mx + 2, my + 1, E(PLAN.ledRed))
        pbox(px, x + 0.4, y + 0.22, h, 0.22, 0.22, 4, paint(PLAN.white))
        pbox(px, x + 0.9, y + 0.2, h, 0.2, 0.2, 4, paint(PLAN.ledAmber))
      }
      if (p.data && p.data.sink) {
        const bx = px8(px.ox + (x + w - 1.2) * T)
        const by = px8(px.oy + (y + 0.1) * T - h)
        px.fill(bx, by, bx + 14, by + 8, PLAN.steelD)
        px.fill(bx + 1, by + 1, bx + 13, by + 7, PLAN.steel)
        px.fill(bx + 6, by - 3, bx + 8, by + 1, PLAN.line)
      }
      break
    }
    case 'fridge': {
      pbox(px, x, y, 0, w, d, h, { t: PLAN.foam, f: PLAN.steel, o: O, hi: PLAN.white })
      const X = px8(px.ox + (x + w) * T) - 5
      const yb = px8(px.oy + (y + d) * T)
      px.fill(px8(px.ox + x * T) + 1, yb - Math.round(h * 0.42), px8(px.ox + (x + w) * T) - 1, yb - Math.round(h * 0.42) + 1, PLAN.steelD)
      px.fill(X, yb - Math.round(h * 0.42) - 8, X + 1, yb - Math.round(h * 0.42) - 2, PLAN.line)
      px.fill(X, yb - Math.round(h * 0.42) + 3, X + 1, yb - Math.round(h * 0.42) + 9, PLAN.line)
      break
    }
    case 'reception': {
      pbox(px, x, y, 0, w, d, h, { t: PLAN.cream, f: hslc(215, 40, 40), o: O, hi: PLAN.white })
      pbox(px, x + 0.3, y + 0.2, h, 0.5, 0.35, 5, paint(PLAN.charcoal))
      pbox(px, x + w - 0.6, y + 0.3, h, 0.25, 0.25, 3, paint(PLAN.ledAmber))
      break
    }
    case 'mail': {
      pbox(px, x, y, 0, w, d, h, { t: mixc(PLAN.wood2, [255, 255, 255], 0.2), f: PLAN.wood2, o: O })
      const X0 = px8(px.ox + x * T) + 2
      const yb = px8(px.oy + (y + d) * T)
      for (let r = 0; r < 3; r++) for (let c = 0; c < Math.floor((w * T - 4) / 6); c++) {
        px.fill(X0 + c * 6, yb - h + 2 + r * 8, X0 + c * 6 + 5, yb - h + 8 + r * 8, PLAN.line)
        if (hash('mail' + r + c) % 3 === 0) px.fill(X0 + c * 6 + 1, yb - h + 6 + r * 8, X0 + c * 6 + 4, yb - h + 7 + r * 8, PLAN.white)
      }
      break
    }
    case 'lockers': {
      pbox(px, x, y, 0, w, d, h, { t: mixc(PLAN.steelD, [255, 255, 255], 0.2), f: PLAN.steelD, o: O, hi: PLAN.steel })
      const X0 = px8(px.ox + x * T)
      const yb = px8(px.oy + (y + d) * T)
      const n = Math.round(w / 0.6)
      for (let i = 1; i < n; i++) px.fill(X0 + Math.round((i * w * T) / n), yb - h + 1, X0 + Math.round((i * w * T) / n) + 1, yb - 1, PLAN.line)
      for (let i = 0; i < n; i++) { const lx = X0 + Math.round(((i + 0.5) * w * T) / n); px.fill(lx - 2, yb - h + 4, lx + 2, yb - h + 6, PLAN.line); px.fill(lx + 1, yb - 14, lx + 3, yb - 11, PLAN.steel) }
      break
    }
    case 'copier': {
      pbox(px, x, y, 0, w, d, 12, { t: PLAN.cream, f: PLAN.steel, o: O })
      pbox(px, x + 0.05, y + 0.05, 12, w - 0.1, d - 0.2, h - 12, { t: PLAN.steel, f: PLAN.white, o: O, hi: PLAN.white })
      const yb = px8(px.oy + (y + d - 0.15) * T - 12)
      px.fill(px8(px.ox + x * T) + 3, yb - 4, px8(px.ox + x * T) + 7, yb - 2, PLAN.ledGreen)
      break
    }
    case 'cooler': {
      pbox(px, x, y, 0, w, d, 14, { t: PLAN.white, f: PLAN.steel, o: O })
      const cx = px.ox + (x + w / 2) * T
      const cy = px.oy + (y + d) * T - 14 - 5
      px.disc(cx, cy, 6, 7, PLAN.line)
      px.disc(cx, cy, 5, 6, (sx, sy) => (sy < cy - 2 ? mixc(PLAN.ledBlue, [255, 255, 255], 0.35) : PLAN.ledBlue))
      break
    }
    case 'wc': {
      pbox(px, x, y, 0, w, d, h, { t: mixc(PLAN.cream, [0, 0, 0], 0.06), f: PLAN.steel, o: O, hi: PLAN.white })
      const X0 = px8(px.ox + x * T)
      const X1 = px8(px.ox + (x + w) * T)
      const yb = px8(px.oy + (y + d) * T)
      px.fill(X0 + 4, yb - h + 3, X1 - 4, yb - 1, PLAN.wcDoor)
      px.fill(X0 + 4, yb - h + 3, X1 - 4, yb - h + 4, PLAN.wood2)
      px.fill(X0 + (X1 - X0) / 2 - 2 | 0, yb - h + 7, X0 + (X1 - X0) / 2 + 2 | 0, yb - h + 11, PLAN.ledBlue)
      px.fill(X1 - 8, yb - 12, X1 - 6, yb - 10, PLAN.line)
      break
    }
    case 'plant': plantArt(px, p); break
    case 'breaker': pbox(px, x, y, 0, w, d, h, { t: PLAN.steel, f: mulc(PLAN.steel, 0.82), o: O, hi: PLAN.white }); for (let k = 0; k < 3; k++) px.fill(px8(px.ox + x * T) + 3 + k * 5, px8(px.oy + (y + d) * T) - 8, px8(px.ox + x * T) + 6 + k * 5, px8(px.oy + (y + d) * T) - 5, PLAN.charcoal); break   // its LED is the gateway: drawn per frame
    case 'cronboard': {
      pbox(px, x, y, 0, w, d, h, { t: PLAN.charcoal, f: PLAN.charcoal, o: O, hi: PLAN.slate })
      const X0 = px8(px.ox + x * T)
      const yb = px8(px.oy + (y + d) * T)
      for (let i = 0; i < 3; i++) px.fill(X0 + 3, yb - h + 4 + i * 6, X0 + 3 + 10 + ((i * 11) % 14), yb - h + 5 + i * 6, i % 2 ? PLAN.note.run : PLAN.note.todo)   // the night shift: a line per cron (the detail is in the tooltip)
      break
    }
    case 'trophy': trophyArt(px, p, ctx); break
    case 'tree': case 'pumpkin': case 'mascot': break   // standing pieces of the game layer: drawn per frame (src/scene/plan/decor.js)
    default: pbox(px, x, y, 0, w, d, h, paint(PLAN.steel))
  }
}

const ctxLed = (px, c) => E(c)
