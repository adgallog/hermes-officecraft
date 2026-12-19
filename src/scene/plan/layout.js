/* The plan office's layout (top-down 3/4 view): rooms with walls and doors around an open plan of desks. Pure: no DOM, no clock, no random. Same team + same aspect -> same office.

   THE DEMAND (what the office must hold) depends on the team only: one cluster of desks per board (a strip of at most CLUSTER_MAX_COLS desks, more strips below it for a longer
   team), the places of the common room (`rest`) and of the annex zones (cafe, meet, lib, games), grown by blocks exactly as the large office grows its own (src/scene/zones.js:
   a zone only ever gains blocks, no place is renamed). THE SHAPE (where the rooms are) depends on the aspect of the box the office is drawn in: two templates, and a search of the
   width that gives the office the nearest aspect with the least floor; the rows that are left over go to the open plan.
     template A (aspect >= 1.45)       template B (the others)
       boss | meet | cafe                boss | meet | cafe | lib
       open plan | lib / games           open plan
       rest | entry | service            rest | games | entry | service
   Everything is in tiles of T px (src/scene/plan/constants.js); z is in px and lifts a point up the screen (src/scene/proj.js). */
import { presenceOf } from '../lounge.js'
import { hueOfSlug, projectRanks } from '../projects.js'
import { seatOrder } from '../seating.js'
import { ANNEX_IDS, ZONE_IDS, placesFor, restOf, slotsByZone } from '../zones.js'
import { PLAN_BLOCKS, planBlockKind, planSpotsOf } from './blocks.js'
import {
  CLUSTER_GAP, CLUSTER_MAX_COLS, DEFAULT_ASPECT, DESK_D, DESK_H, DESK_W, DOOR_STRIP, DOOR_W, MARGIN_PX, OPEN_MARGIN, OUTER_T, ROW_PITCH, SEAT_GAP, T, WALL_H, WALL_PAD, WALL_T, WB_W
} from './constants.js'

const q4 = v => Math.round(v * 4) / 4   // everything snaps to a quarter of a tile
const up4 = v => Math.ceil(v * 4 - 1e-9) / 4
const up2 = v => Math.ceil(v * 2 - 1e-9) / 2
const localeName = (p, q) => p.name.localeCompare(q.name, 'en')

const GAP = 0.6       // between two blocks of a room
const PADX = 0.7      // from the walls of a room to its blocks
const PADY = 0.35
const PADB = 0.95     // the wall in the south of a room hides the last 0.75 tile of it (its top is lifted: src/scene/plan/art.js paintWall)
const FIND_FROM = 14
const FIND_TO = 220
const TOL = 0.03      // a candidate whose height is this (log) over the target is still fine
const OPEN_MIN_D = 8

/** The box of the chair of a desk whose bot is out of it, pulled back from the desk: the same as src/scene/wander.js pulledChairBox for a back-row seat (not imported: wander.js reads layouts). */
const CHAIR_PULL = 0.34
const chairBox = (s, pad) => [s.x - 0.28 - pad, s.y - CHAIR_PULL - 0.34, s.x + 0.28 + pad, s.y - CHAIR_PULL + 0.28]

/* ---------- the demand ---------- */

const restKinds = n => {
  const kinds = []
  while (!kinds.length || planSpotsOf(kinds) < restOf(n)) kinds.push(planBlockKind('rest', kinds.length))
  return kinds
}

/** The blocks of every zone for a team of `n`: { rest: [kind], cafe: [kind], ... }. The need never falls as the team grows (the greatest of the needs of every smaller team): a zone only gains blocks. */
export function demandOf(n) {
  const count = Object.fromEntries(ANNEX_IDS.map(z => [z, 1]))
  const kindsOf = z => Array.from({ length: count[z] }, (_, k) => planBlockKind(z, k))
  const total = () => ANNEX_IDS.reduce((s, z) => s + planSpotsOf(kindsOf(z)), 0)
  let need = 0
  for (let m = 0; m <= n; m++) need = Math.max(need, placesFor(m) - planSpotsOf(restKinds(m)))
  for (let i = 0; total() < need && i < 10_000; i++) count[ANNEX_IDS[i % ANNEX_IDS.length]]++
  return { rest: restKinds(n), ...Object.fromEntries(ANNEX_IDS.map(z => [z, kindsOf(z)])) }
}

/* ---------- the rooms ---------- */

/** fixed: the depth of the strip along a wall that holds the room's own furniture, `at` the side of that wall. */
const ROOMS = {
  boss: { fixed: 1.2, at: 'N', minW: 8, minD: 5.6, floor: 'walnut' },
  meet: { fixed: 1.5, at: 'N', minW: 6.2, minD: 0, floor: 'carpet', zone: 'meet' },
  cafe: { fixed: 1.5, at: 'N', minW: 5.6, minD: 0, floor: 'checker', zone: 'cafe' },
  lib: { fixed: 0, minW: 5.6, minD: 0, floor: 'carpet', zone: 'lib' },
  games: { fixed: 0, minW: 5.6, minD: 0, floor: 'carpetTeal', zone: 'games' },
  rest: { fixed: 0, minW: 5.6, minD: 0, floor: 'carpetTeal', zone: 'rest' },
  entry: { fixed: 0, minW: 11.5, minD: 5.6, floor: 'stone' },
  service: { fixed: 1.5, at: 'S', minW: 11, minD: 5.0, floor: 'tile' }
}

const TEMPLATES = {
  A: {
    top: ['boss', 'meet', 'cafe'], col: ['lib', 'games'], bottom: ['rest', 'entry', 'service'],
    // the sides that have a door (a block-free strip along it): the rooms that lie over or under the column go through the room beside them
    strips: { boss: 'S', meet: 'SE', cafe: 'W', lib: 'W', games: 'W', rest: 'N', entry: 'NSE', service: 'W' }
  },
  B: {
    top: ['boss', 'meet', 'cafe', 'lib'], col: [], bottom: ['rest', 'games', 'entry', 'service'],
    strips: { boss: 'S', meet: 'S', cafe: 'S', lib: 'S', games: 'N', rest: 'N', entry: 'NS', service: 'N' }
  }
}

/** What a room of this kind needs with `bc` columns of blocks: { w, d }. `st`: the sides with a door. */
function needOf(id, kinds, bc, st) {
  const R = ROOMS[id]
  const n = kinds.length
  if (!n) return { w: R.minW, d: R.minD }
  const cw = Math.max(...kinds.map(k => PLAN_BLOCKS[k].w))
  const cd = Math.max(...kinds.map(k => PLAN_BLOCKS[k].d))
  const c = Math.max(1, Math.min(bc, n))
  const rows = Math.ceil(n / c)
  const sw = (st.includes('W') ? DOOR_STRIP : 0) + (st.includes('E') ? DOOR_STRIP : 0)
  const sd = (st.includes('N') ? DOOR_STRIP : 0) + (st.includes('S') ? DOOR_STRIP : 0)
  return { w: up4(Math.max(R.minW, c * cw + (c - 1) * GAP + 2 * PADX + sw)), d: up2(Math.max(R.minD, rows * cd + (rows - 1) * GAP + PADY + (st.includes('S') ? 0 : PADB) + sd + R.fixed)) }
}

/** A band of rooms side by side in a width `Wi`: { widths, depth } or null when they do not fit. Columns of blocks are added to the deepest room as long as the width allows. */
function solveBand(ids, kindsOf, Wi, st) {
  const n = ids.length
  const avail = Wi - WALL_T * (n - 1)
  const bcs = ids.map(() => 1)
  const needs = ids.map((id, i) => needOf(id, kindsOf(id), bcs[i], st(id)))
  let sum = needs.reduce((s, r) => s + r.w, 0)
  if (sum > avail + 1e-9) return null
  for (;;) {
    let pick = -1
    for (let i = 0; i < n; i++) {
      if (bcs[i] >= kindsOf(ids[i]).length) continue
      const nx = needOf(ids[i], kindsOf(ids[i]), bcs[i] + 1, st(ids[i]))
      if (nx.d >= needs[i].d - 1e-9 || sum - needs[i].w + nx.w > avail + 1e-9) continue
      if (pick < 0 || needs[i].d > needs[pick].d) pick = i
    }
    if (pick < 0) break
    bcs[pick]++
    sum -= needs[pick].w
    needs[pick] = needOf(ids[pick], kindsOf(ids[pick]), bcs[pick], st(ids[pick]))
    sum += needs[pick].w
  }
  // the width that is left is shared in proportion to the floor of each room, a quarter of a tile at a time
  const area = needs.map(r => r.w * r.d)
  const tot = area.reduce((s, a) => s + a, 0) || 1
  const widths = needs.map((r, i) => r.w + Math.floor(((avail - sum) * area[i]) / tot * 4) / 4)
  let rest = Math.round((avail - widths.reduce((s, w) => s + w, 0)) * 4) / 4
  for (let i = n - 1; rest > 1e-9; i = (i + n - 1) % n) { widths[i] += 0.25; rest -= 0.25 }
  return { widths, depth: up2(Math.max(...needs.map(r => r.d))), needs }
}

/* ---------- the open plan ---------- */

/** The clusters of desks (one per board), in the order of the boards' ranks. */
function clustersOf(agents, boards, model) {
  const ranks = projectRanks(boards)
  return boards.map(b => {
    const members = seatOrder(agents.filter(a => a.home === b.slug).sort(localeName), model.seating)
    const n = Math.max(2, members.length)
    const strips = Math.ceil(n / CLUSTER_MAX_COLS)
    const cols = Math.ceil(n / strips)
    return { b, hue: hueOfSlug(b.slug, ranks), members, n, strips, cols, w: cols * DESK_W + WB_W, d: strips * ROW_PITCH }
  })
}

/** Shelf-pack the clusters in a width: [{ p, x, y, row }] relative to the packed area's corner, and its height. Each row is centred. */
function packClusters(pods, width) {
  const rows = [[]]
  let x = 0
  for (const p of pods) {
    if (p.w > width + 1e-9) return null
    if (x > 0 && x + p.w > width + 1e-9) { rows.push([]); x = 0 }
    rows[rows.length - 1].push(p)
    x += p.w + CLUSTER_GAP
  }
  if (!pods.length) return { rows: [], height: 0 }
  let y = 0
  const out = []
  rows.forEach((row, r) => {
    const rw = row.reduce((s, p) => s + p.w, 0)
    const gap = Math.min(7, Math.max(CLUSTER_GAP, (width - rw) / (row.length + 1)))   // the clusters of a row are spread over it (space around), not heaped in the middle
    let cx = q4(Math.max(0, (width - rw - gap * (row.length - 1)) / 2))
    for (const p of row) { out.push({ p, x: cx, y, row: r }); cx += p.w + gap }
    y += Math.max(...row.map(p => p.d)) + (r < rows.length - 1 ? CLUSTER_GAP : 0)
  })
  return { rows: out, height: y }
}

/* ---------- the search ---------- */

/** One candidate of width `Wi` for a template: its parts, or null. */
function candidate(template, Wi, kindsOf, clusters, bcCol) {
  const tpl = TEMPLATES[template]
  const st = id => tpl.strips[id]
  const top = solveBand(tpl.top, kindsOf, Wi, st)
  const bottom = solveBand(tpl.bottom, kindsOf, Wi, st)
  if (!top || !bottom) return null
  let col = null
  let Wo = Wi
  if (tpl.col.length) {
    const needs = tpl.col.map(id => needOf(id, kindsOf(id), bcCol, st(id)))
    col = { needs, w: up4(Math.max(...needs.map(r => r.w))), d: needs[0].d + WALL_T + needs[1].d }
    Wo = Wi - WALL_T - col.w
  }
  const pack = packClusters(clusters, Wo - 2 * OPEN_MARGIN)
  if (!pack) return null
  const dm = Math.max(OPEN_MIN_D, up2(pack.height + 2 * OPEN_MARGIN), col ? col.d : 0)
  return { template, Wi, top, bottom, col, pack, dm, Hi: top.depth + WALL_T + dm + WALL_T + bottom.depth }
}

const pxW = Wi => Math.ceil((Wi + 2 * OUTER_T) * T) + 2 * MARGIN_PX
const pxH = Hi => Math.ceil((Hi + 2 * OUTER_T) * T) + WALL_H + 2 * MARGIN_PX

/** The best candidate for the aspect: the narrowest office whose height does not pass the target (rows are added to the open plan up to it), else the nearest to it. */
function solve(template, aspect, kindsOf, clusters) {
  let best = null
  let near = null
  for (let Wi = FIND_FROM; Wi <= FIND_TO; Wi += 0.5) {
    for (const bcCol of template === 'A' ? [1, 2] : [0]) {
      const c = candidate(template, Wi, kindsOf, clusters, bcCol)
      if (!c) continue
      const W = pxW(Wi)
      const Hmin = pxH(c.Hi)
      const target = W / aspect
      const err = Math.abs(Math.log(W / Hmin / aspect))
      if (!near || err < near.err) near = { c, err }
      if (Math.log(Hmin / target) <= TOL) {
        const extra = Hmin >= target ? 0 : Math.round((target - Hmin) / T / 0.5) * 0.5
        const area = W * (Hmin + extra * T)
        if (!best || area < best.area - 1e-6) best = { c, extra, area }
      }
    }
    if (best && Wi > best.c.Wi + 12) break   // wider only costs floor
  }
  return best ? { ...best.c, extra: best.extra } : { ...near.c, extra: 0 }
}

/* ---------- placement ---------- */

const rect = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 })
const overlaps = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad
const boxOf = p => rect(p.x, p.y, p.x + p.w, p.y + p.d)

/** The layout of a team for an aspect (width / height of the box the office is drawn in). See the header for the shape; the fields are listed in docs/ and read by src/scene/plan/*. */
export function layoutPlan(model, opt = {}) {
  const aspect = Number.isFinite(opt.aspect) && opt.aspect > 0 ? opt.aspect : DEFAULT_ASPECT
  const agents = model.agents || []
  const boards = model.boards || []
  const known = new Set(boards.map(b => b.slug))
  const demand = demandOf(agents.length)
  const clusters = clustersOf(agents, boards, model)
  const kindsOf = id => (ROOMS[id].zone ? demand[ROOMS[id].zone] : [])
  const template = aspect >= 1.45 ? 'A' : 'B'
  const tpl = TEMPLATES[template]
  const sol = solve(template, aspect, kindsOf, clusters)
  const O = OUTER_T
  const I = WALL_T
  const dm = sol.dm + sol.extra
  const Wt = sol.Wi + 2 * O
  const Ht = sol.top.depth + I + dm + I + sol.bottom.depth + 2 * O
  const yTop0 = O
  const yTop1 = yTop0 + sol.top.depth
  const yMid0 = yTop1 + I
  const yMid1 = yMid0 + dm
  const yBot0 = yMid1 + I
  const yBot1 = yBot0 + sol.bottom.depth
  const rooms = []
  const walls = []
  const doors = []
  const props = []
  const doorsAt = []
  const addRoom = (id, x0, y0, x1, y1, floor) => { const r = { id, x0, y0, x1, y1, floor }; rooms.push(r); return r }
  const vWalls = []
  const bandWalls = { top: [], bottom: [] }
  const bandRooms = (ids, band, y0, y1, key) => {
    let x = O
    ids.forEach((id, i) => {
      const w = band.widths[i]
      addRoom(id, x, y0, x + w, y1, ROOMS[id].floor)
      x += w
      if (i < ids.length - 1) { vWalls.push({ x, y0, y1 }); bandWalls[key].push(x); x += I }
    })
  }
  bandRooms(tpl.top, sol.top, yTop0, yTop1, 'top')
  bandRooms(tpl.bottom, sol.bottom, yBot0, yBot1, 'bottom')
  let openX1 = Wt - O
  const hCol = []
  if (sol.col) {
    const colX0 = Wt - O - sol.col.w
    openX1 = colX0 - I
    const lib = addRoom('lib', colX0, yMid0, Wt - O, yMid0 + sol.col.needs[0].d, ROOMS.lib.floor)
    addRoom('games', colX0, lib.y1 + I, Wt - O, yMid1, ROOMS.games.floor)
    vWalls.push({ x: openX1, y0: yMid0, y1: yMid1 })
    hCol.push({ y: lib.y1, x0: colX0, x1: Wt - O })
  }
  const open = addRoom('open', O, yMid0, openX1, yMid1, 'wood')
  const room = id => rooms.find(r => r.id === id)

  // doors: a gap of DOOR_W. A room in front of the open plan opens on it, centred on what they share; one that lies over or under the column opens on the room beside it.
  const hDoor = (id, y0, y1) => {
    const r = room(id)
    const a = Math.max(r.x0, open.x0)
    const b = Math.min(r.x1, open.x1)
    const cx = q4((a + b) / 2)
    const d = { axis: 'h', x0: cx - DOOR_W / 2, y0, x1: cx + DOOR_W / 2, y1 }
    doorsAt.push(d)
    doors.push({ ...d, rooms: [id, 'open'] })
  }
  const vDoor = (x, y0, y1, a, b) => {
    const cy = q4((y0 + y1) / 2)
    const d = { axis: 'v', x0: x, y0: cy - DOOR_W / 2, x1: x + I, y1: cy + DOOR_W / 2 }
    doorsAt.push(d)
    doors.push({ ...d, rooms: [a, b] })
  }
  tpl.top.forEach((id, i) => { if (tpl.strips[id].includes('W') && i > 0) vDoor(bandWalls.top[i - 1], yTop0, yTop1, tpl.top[i - 1], id); else hDoor(id, yTop1, yTop1 + I) })
  tpl.bottom.forEach((id, i) => { if (tpl.strips[id].includes('W') && i > 0) vDoor(bandWalls.bottom[i - 1], yBot0, yBot1, tpl.bottom[i - 1], id); else hDoor(id, yMid1, yMid1 + I) })
  for (const id of tpl.col) { const r = room(id); vDoor(openX1, r.y0, r.y1, id, 'open') }
  const entry = room('entry')
  const entryCx = q4((entry.x0 + entry.x1) / 2)
  const outerDoor = { axis: 'h', x0: entryCx - DOOR_W / 2, y0: Ht - O, x1: entryCx + DOOR_W / 2, y1: Ht }
  doorsAt.push(outerDoor)
  doors.push({ ...outerDoor, rooms: ['entry', 'outside'] })

  // walls: runs with the doors cut out, then pieces of at most a tile (a bot passes behind one piece and in front of the next)
  const pieces = []
  const wall = (x0, y0, x1, y1, outer) => {
    if (x1 - x0 < 1e-9 || y1 - y0 < 1e-9) return
    const axis = x1 - x0 >= y1 - y0 ? 'h' : 'v'
    const len = axis === 'h' ? x1 - x0 : y1 - y0
    const n = Math.max(1, Math.ceil(len - 1e-9))
    for (let i = 0; i < n; i++) {
      const a = (len * i) / n
      const b = (len * (i + 1)) / n
      pieces.push(axis === 'h' ? { x0: x0 + a, y0, x1: x0 + b, y1, outer, axis } : { x0, y0: y0 + a, x1, y1: y0 + b, outer, axis })
    }
  }
  const cut = (x0, y0, x1, y1, outer) => {
    const hz = x1 - x0 >= y1 - y0
    const ds = doorsAt.filter(d => d.axis === (hz ? 'h' : 'v') && d.x0 < x1 - 1e-9 && d.x1 > x0 + 1e-9 && d.y0 < y1 - 1e-9 && d.y1 > y0 + 1e-9).map(d => (hz ? [d.x0, d.x1] : [d.y0, d.y1])).sort((a, b) => a[0] - b[0])
    let at = hz ? x0 : y0
    const end = hz ? x1 : y1
    for (const [a, b] of [...ds, [end, end]]) {
      if (a > at + 1e-9) { if (hz) wall(at, y0, a, y1, outer); else wall(x0, at, x1, a, outer) }
      at = Math.max(at, b)
    }
  }
  cut(0, 0, Wt, O, true)
  cut(0, Ht - O, Wt, Ht, true)
  cut(0, O, O, Ht - O, true)
  cut(Wt - O, O, Wt, Ht - O, true)
  cut(O, yTop1, Wt - O, yTop1 + I, false)
  cut(O, yMid1, Wt - O, yMid1 + I, false)
  for (const v of vWalls) cut(v.x, v.y0, v.x + I, v.y1, false)
  for (const h of hCol) cut(h.x0, h.y, h.x1, h.y + I, false)

  // windows on the outer walls: 2-tile panes with a 1-tile gap, never at a corner, a door or a junction
  const windows = []
  const junction = {
    N: vWalls.filter(v => v.y0 === yTop0).map(v => [v.x, v.x + I]),
    S: [...vWalls.filter(v => v.y0 === yBot0).map(v => [v.x, v.x + I]), [outerDoor.x0, outerDoor.x1]],
    W: [[yTop1, yTop1 + I], [yMid1, yMid1 + I]],
    E: [[yTop1, yTop1 + I], [yMid1, yMid1 + I], ...hCol.map(h => [h.y, h.y + I])]
  }
  const strip = (side, len, from) => {
    for (let a = from; a + 2 <= len - from + 1e-9; a += 3) {
      if (junction[side].some(([j0, j1]) => a < j1 + 0.5 && a + 2 > j0 - 0.5)) continue
      const b = a + 2
      windows.push(side === 'N' ? { x0: a, y0: 0, x1: b, y1: O, side } : side === 'S' ? { x0: a, y0: Ht - O, x1: b, y1: Ht, side } : side === 'W' ? { x0: 0, y0: a, x1: O, y1: b, side } : { x0: Wt - O, y0: a, x1: Wt, y1: b, side })
    }
  }
  strip('N', Wt, 2)
  strip('S', Wt, 2)
  strip('W', Ht, 2.5)
  strip('E', Ht, 2.5)

  // the open plan: a cluster of desks per board
  const pods = []
  const ox0 = open.x0 + OPEN_MARGIN
  const oy0 = open.y0 + OPEN_MARGIN + q4((open.y1 - open.y0 - 2 * OPEN_MARGIN - sol.pack.height) / 2)
  const placed = new Map(sol.pack.rows.map(r => [r.p.b.slug, r]))
  for (const c of clusters) {
    const r = placed.get(c.b.slug)
    const x0 = ox0 + r.x
    const y0 = oy0 + r.y
    const seats = []
    for (let i = 0; i < c.n; i++) {
      const strip = Math.floor(i / c.cols)
      const col = i - strip * c.cols
      const owner = c.members[i] || null
      const away = Boolean(owner) && presenceOf(owner, known) === 'lounge'   // its desk stays, empty: the chair pulled back, the screen off
      seats.push({ row: 0, strip, x: x0 + WB_W + col * DESK_W + DESK_W / 2, y: y0 + strip * ROW_PITCH + 1.5 + 0.3, agent: away ? null : owner, owner, away })
    }
    pods.push({ b: c.b, hue: c.hue, x0, y0, w: c.w, d: c.d, n: c.n, cols: c.cols, strips: c.strips, members: c.members, seats, wb: { x: x0 + 0.1, y: y0 + 0.55, w: WB_W - 0.2 }, row: r.row })
  }
  const add = (r, id, kind, x, y, w, d, h, layer = 'over', extra = {}) => {
    const p = { id, kind, x, y, w, d, h, zone: r.zone ?? r.id, room: r.id, layer, ...extra }
    props.push(p)
    return p
  }
  for (const p of pods) {
    add(open, `${p.b.slug}.rug`, 'rug', p.x0 - 0.3, p.y0 - 0.1, p.w + 0.6, p.d + 0.2, 0, 'flat', { data: { hue: p.hue, pod: p.b.slug } })
    add(open, `${p.b.slug}.board`, 'standBoard', p.wb.x, p.wb.y, p.wb.w, 0.2, 34, 'over', { data: { pod: p.b.slug } })
    p.seats.forEach((s, i) => add(open, `${p.b.slug}.desk-${i}`, 'desk', s.x - DESK_W / 2, s.y + SEAT_GAP, DESK_W, DESK_D, DESK_H, 'over', { data: { pod: p.b.slug, seat: i, side: i % 2 ? 1 : -1, hue: p.hue } }))
  }

  // the places of the zones, block by block (stable ids: the zone, the kind, how many of that kind came before)
  const spots = []
  const blocks = []
  const roomOfZone = z => rooms.find(r => ROOMS[r.id] && ROOMS[r.id].zone === z)
  const blockAt = (r, kinds, zone) => {
    const R = ROOMS[r.id]
    const st = tpl.strips[r.id]
    const n = kinds.length
    const cw = Math.max(...kinds.map(k => PLAN_BLOCKS[k].w))
    const cd = Math.max(...kinds.map(k => PLAN_BLOCKS[k].d))
    const ax0 = r.x0 + PADX + (st.includes('W') ? DOOR_STRIP : 0)
    const ax1 = r.x1 - PADX - (st.includes('E') ? DOOR_STRIP : 0)
    const ay0 = r.y0 + PADY + (st.includes('N') ? DOOR_STRIP : 0) + R.fixed
    const c = Math.max(1, Math.min(n, Math.floor((ax1 - ax0 + GAP) / (cw + GAP) + 1e-9)))
    // the blocks of a row are spread over the room (space around, at most 3.5 tiles between two), not heaped in its middle
    const gapX = c > 1 ? Math.min(3.5, Math.max(GAP, (ax1 - ax0 - c * cw) / (c + 1))) : GAP
    const rowW = c * cw + (c - 1) * gapX
    const seen = {}
    kinds.forEach((kind, k) => {
      const def = PLAN_BLOCKS[kind]
      seen[kind] = (seen[kind] || 0) + 1
      const id = `${zone}.${kind}-${seen[kind]}`
      const bx = q4(ax0 + (ax1 - ax0 - rowW) / 2 + (k % c) * (cw + gapX) + (cw - def.w) / 2)
      const by = q4(ay0 + Math.floor(k / c) * (cd + GAP))
      const ids = def.spots.map((s, j) => {
        spots.push({ id: `${id}.${j}`, kind: s.kind, x: bx + s.dx, y: by + s.dy, z: s.z, facing: 'front', seat: s.seat, block: id, zone })
        return `${id}.${j}`
      })
      blocks.push({ id, kind, x: bx, y: by, w: def.w, d: def.d, spots: ids, zone, foot: def.pieces.filter(p => p.layer !== 'flat').map(p => ({ x: p.x, y: p.y, w: p.w, d: p.d, h: p.h })), ...(def.pocket ? { pocket: [bx + def.pocket[0], by + def.pocket[1], def.pocket[2], def.pocket[3]] } : {}) })
      def.pieces.forEach((p, i) => add(r, `${id}.p${i}`, p.kind, bx + p.x, by + p.y, p.w, p.d, p.h, p.layer, { zone, ...(p.depth != null ? { depth: by + p.depth } : {}), ...(p.data ? { data: p.data } : {}) }))
    })
  }
  for (const z of ZONE_IDS) blockAt(roomOfZone(z), demand[z], z)
  fixedProps(room, add)

  // plants in the corners of every room and along the open plan: only where nothing stands, no door opens and no cluster of desks is near
  const clear = doorsAt.map(d => (d.axis === 'h' ? rect(d.x0, d.y0 - 1.5, d.x1, d.y1 + 1.5) : rect(d.x0 - 1.5, d.y0, d.x1 + 1.5, d.y1)))
  const pockets = blocks.filter(b => b.pocket).map(b => rect(b.pocket[0], b.pocket[1], b.pocket[0] + b.pocket[2], b.pocket[1] + b.pocket[3]))
  const podBoxes = pods.map(p => rect(p.x0 - 0.5, p.y0 - 1, p.x0 + p.w + 0.5, p.y0 + p.d + 0.5))
  let nPlant = 0
  const plant = (r, x, y) => {
    const b = rect(x, y, x + 0.6, y + 0.6)
    if (b.x0 < r.x0 + 0.4 || b.x1 > r.x1 - 0.4 || b.y0 < r.y0 + 0.3 || b.y1 > r.y1 - 0.3) return
    if (clear.some(c => overlaps(b, c)) || pockets.some(c => overlaps(b, c)) || podBoxes.some(c => overlaps(b, c))) return
    if (props.some(p => p.layer !== 'flat' && p.room === r.id && overlaps(b, boxOf(p), p.kind === 'plant' ? 0.4 : 0.1))) return
    add(r, `plant-${nPlant++}`, 'plant', x, y, 0.6, 0.6, 20)
  }
  for (const r of rooms) {
    if (r.id === 'open') continue
    for (const [cx, cy] of [[r.x0 + 0.5, r.y0 + 0.4], [r.x1 - 1.1, r.y0 + 0.4], [r.x0 + 0.5, r.y1 - 1.6], [r.x1 - 1.1, r.y1 - 1.6]]) plant(r, q4(cx), q4(cy))   // the wall in the south hides the last 0.75 tile of a room
  }
  for (let x = open.x0 + 1.0; x < open.x1 - 1.6; x += 11) { plant(open, q4(x), q4(open.y0 + 0.5)); plant(open, q4(x + 5.5), q4(open.y1 - 1.6)) }

  // the game layer's pieces that stand on the floor of the common room (the season's, the mascot's): on a free spot of it, never where somebody sits, walks in or out
  const decor = model.decor || {}
  const restRoom = room('rest')
  const freeSlot = (w, d) => {
    for (let y = restRoom.y1 - 0.95 - d; y >= restRoom.y0 + 0.4; y -= 0.5) {
      for (let x = restRoom.x1 - 0.6 - w; x >= restRoom.x0 + 0.5; x -= 0.5) {
        const b = rect(x, y, x + w, y + d)
        if (clear.some(c => overlaps(b, c)) || pockets.some(c => overlaps(b, c, 0.3))) continue
        if (props.some(p => p.layer !== 'flat' && p.room === restRoom.id && overlaps(b, boxOf(p), 0.35))) continue
        if (spots.some(s => s.x > b.x0 - 0.9 && s.x < b.x1 + 0.9 && s.y > b.y0 - 0.9 && s.y < b.y1 + 0.9)) continue
        return { x: q4(x), y: q4(y) }
      }
    }
    return null
  }
  if (!decor.sober) {
    if (decor.season === 'xmas' || decor.season === 'halloween') {
      const s = freeSlot(1.0, 0.9)
      if (s) add(restRoom, 'decor.season', decor.season === 'xmas' ? 'tree' : 'pumpkin', s.x, s.y, 1.0, 0.9, decor.season === 'xmas' ? 30 : 8)
    }
    if (decor.mascotMood) {
      const s = freeSlot(0.9, 0.7)
      if (s) add(restRoom, 'decor.mascot', 'mascot', s.x, s.y, 0.9, 0.7, 10, 'over', { data: { mood: decor.mascotMood === 'hidden' ? 'hide' : decor.mascotMood } })
    }
  }

  // the common room's seats: who sits where
  const slots = slotsByZone(agents.map(a => a.name), spots)
  const seats = []
  for (const a of agents) {
    if (presenceOf(a, known) !== 'lounge') continue
    const sp = spots[slots.get(a.name)]
    seats.push({ index: slots.get(a.name), spot: sp.id, agent: a, kind: sp.kind, x: sp.x, y: sp.y, z: sp.z, facing: 'front', seat: sp.seat, hall: !a.home || !known.has(a.home) })
  }
  seats.sort((p, q) => p.index - q.index)
  for (const s of seats) delete s.index
  const label = r => ({ x: q4((r.x0 + r.x1) / 2), y: r.y0 + 0.5, span: Math.max(1.6, (r.x1 - r.x0) / 2 - 1.2) })
  const rest = room('rest')
  const boss = room('boss')
  const you = { x: q4((boss.x0 + boss.x1) / 2), y: boss.y0 + 1.8 + DESK_D / 2 }
  const lounge = { x0: rest.x0, w: rest.x1 - rest.x0, left: rest.x0, d: rest.y1 - rest.y0, front: rest.y1, cols: 0, label: label(rest), blocks, spots, seats, you }
  const zones = ZONE_IDS.map(z => { const r = roomOfZone(z); return { id: z, x0: r.x0, y0: r.y0, w: r.x1 - r.x0, d: r.y1 - r.y0, label: label(r) } })
  const layout = {
    plan: true, aspect, template, planKey: `${template}|${aspect}|${Wt}x${Ht}`, proj: { kind: 'plan', T, ox: MARGIN_PX, oy: MARGIN_PX + WALL_H }, origin: { ox: MARGIN_PX, oy: MARGIN_PX + WALL_H },
    W: Math.ceil(Wt * T) + 2 * MARGIN_PX, H: Math.ceil(Ht * T) + WALL_H + 2 * MARGIN_PX, X: Wt, Y: Ht,
    rooms, walls: pieces, doors, windows, props, pods, lounge, zones, you, rows: 1, furniture: [], cabinetY: 4, entryPoint: { x: entryCx, y: Ht - O - 0.9 }, obstacles: []
  }
  layout.obstacles = obstaclesOf(layout)
  return layout
}

/** What each room holds that is not a block: against a wall, or beside the way between its doors. */
function fixedProps(room, add) {
  const boss = room('boss')
  const cx = q4((boss.x0 + boss.x1) / 2)
  add(boss, 'boss.rug', 'rug', cx - 3, boss.y0 + 1.2, 6, 3.4, 0, 'flat', { data: { tone: 'wine' } })
  add(boss, 'boss.shelf', 'bookshelf', boss.x0 + 0.6, boss.y0 + 0.25, 3.2, 0.55, 30)
  add(boss, 'boss.cabinet', 'bookshelf', boss.x1 - 3.8, boss.y0 + 0.25, 3.2, 0.55, 30)
  add(boss, 'boss.chair', 'chair', cx - 0.4, boss.y0 + 1.0, 0.8, 0.7, 8, 'over', { depth: boss.y0 + 1.75 })
  add(boss, 'boss.desk', 'desk', cx - 1.2, boss.y0 + 1.8, 2.4, DESK_D, DESK_H, 'over', { data: { you: true, hue: 215 } })
  add(boss, 'boss.arm0', 'armchairBackView', cx - 2.8, boss.y0 + 3.3, 0.8, 0.8, 14)
  add(boss, 'boss.arm1', 'armchairBackView', cx + 2.0, boss.y0 + 3.3, 0.8, 0.8, 14)
  const meet = room('meet')
  add(meet, 'meet.board', 'standBoard', q4((meet.x0 + meet.x1) / 2) - 1.4, meet.y0 + 0.4, 2.8, 0.2, 34, 'over', { data: { pod: null } })
  const cafe = room('cafe')
  add(cafe, 'cafe.fridge', 'fridge', cafe.x1 - 1.6, cafe.y0 + 0.3, 0.9, 0.7, 44)
  add(cafe, 'cafe.counter', 'counter', cafe.x0 + 0.6, cafe.y0 + 0.3, 2.6, 0.7, 14, 'over', { data: { sink: true } })
  const entry = room('entry')
  const ex = q4((entry.x0 + entry.x1) / 2)
  add(entry, 'entry.mat', 'mat', ex - 1.0, entry.y1 - 1.6, 2.0, 0.9, 0, 'flat')
  add(entry, 'entry.mail', 'mail', entry.x0 + 0.6, entry.y0 + 0.35, 1.6, 0.4, 26)
  add(entry, 'entry.counter', 'reception', entry.x0 + 0.6, entry.y0 + 2.0, ex - 2.0 - (entry.x0 + 0.6), 0.9, 14)
  add(entry, 'entry.trophy', 'trophy', entry.x1 - 2.4, entry.y0 + 0.3, 1.8, 0.5, 40)
  add(entry, 'entry.sofa', 'sofaBackView', ex + 1.9, entry.y0 + 2.0, 2.2, 0.8, 14, 'over', { data: { hue: 'teal' } })
  const svc = room('service')
  add(svc, 'svc.breaker', 'breaker', svc.x1 - 1.4, svc.y0 + 0.3, 0.8, 0.3, 22)
  add(svc, 'svc.crons', 'cronboard', svc.x1 - 3.4, svc.y0 + 0.3, 1.8, 0.2, 24)
  const y1 = svc.y1 - 0.95
  let x = svc.x0 + 0.5
  add(svc, 'svc.lockers', 'lockers', x, y1 - 0.7, 2.4, 0.7, 34); x += 2.4 + 0.4
  add(svc, 'svc.copier', 'copier', x, y1 - 0.8, 1.2, 0.8, 20); x += 1.2 + 0.4
  add(svc, 'svc.cooler', 'cooler', x, y1 - 0.7, 0.7, 0.7, 26); x += 0.7 + 0.5
  add(svc, 'svc.wc0', 'wc', x, y1 - 2.0, 1.7, 2.0, 26); x += 1.7 + 0.2
  add(svc, 'svc.wc1', 'wc', x, y1 - 2.0, 1.7, 2.0, 26)
}

/** The boxes nobody walks through, in tiles: [x0, y0, x1, y1]. */
function obstaclesOf(layout) {
  const B = []
  for (const w of layout.walls) B.push([w.x0 - WALL_PAD, w.y0 - WALL_PAD, w.x1 + WALL_PAD, w.y1 + WALL_PAD])
  for (const p of layout.pods) {
    for (let k = 0; k < p.strips; k++) {
      const seats = p.seats.filter(s => s.strip === k)
      if (!seats.length) continue
      const x0 = Math.min(...seats.map(s => s.x)) - DESK_W / 2
      const x1 = Math.max(...seats.map(s => s.x)) + DESK_W / 2
      B.push([x0 - 0.2, seats[0].y - 0.3, x1 + 0.2, seats[0].y + SEAT_GAP + DESK_D + 0.15])
    }
    for (const s of p.seats) if (s.owner) B.push(chairBox(s, 0.1))
  }
  for (const p of layout.props) if (p.layer !== 'flat') B.push([p.x - 0.1, p.y - 0.1, p.x + p.w + 0.1, p.y + p.d + 0.1])
  for (const b of layout.lounge.blocks) if (b.pocket) B.push([b.pocket[0], b.pocket[1], b.pocket[0] + b.pocket[2], b.pocket[1] + b.pocket[3]])
  return B
}
