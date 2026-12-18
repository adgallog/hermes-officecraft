/* The zones of the large office: open areas of its annex (no inner walls, no doors), under the islands and the common room, which keep their place
   and become the zone « rest ». Pure: no DOM, no clock, no random. Same team -> same zones.

   THE ANNEX. A row of zones (4 wide when the room is wide enough, else 2 by 2) starts where the common room ends (`yStart`). A zone is a floor of its
   own (a carpet, tiles: drawn into the base) with a header strip for its label, and BLOCKS of lounge.js laid on a grid under it. A zone grows by
   blocks (its own cycle) when the team needs more places; a block that is added later never renames the others.
     cafe   coffee bars (stand: 'coffee') and tables laid for a meal ('eat'), a fridge
     meet   meeting tables with chairs round them (sit)
     lib    shelves and armchairs ('read')
     games  foosball tables ('foosball') and a screen with its sofa ('console')
   Every block kind is one of lounge.js (its front version: a bot that sits or stands still faces the camera, and what it uses stands in front of it), and every kind does one of the actions a sprite pack may hold (spritePacks.js ACTIONS): no new action. */
import { BLOCKS, BLOCK_D, BLOCK_W, CYCLE_FRONT, loungeKinds, restingFacing, slotsOf } from './lounge.js'
import { CAP } from './constants.js'
import { hslc } from './color.js'
import { hash } from './util.js'

/** The zones in the order they are drawn and listed; `rest` is the common room of the compact office. */
export const ZONE_IDS = Object.freeze(['rest', 'cafe', 'meet', 'lib', 'games'])
/** The zones of the annex only. */
export const ANNEX_IDS = Object.freeze(['cafe', 'meet', 'lib', 'games'])

/** The blocks of each zone, in the order they are added (the cycle starts again when it ends). The front versions of lounge.js: every bot faces the camera. */
export const ZONE_PLAN = Object.freeze({
  cafe: Object.freeze(['coffeeF', 'tableF', 'tableF', 'coffeeF', 'tableF']),
  meet: Object.freeze(['meetF']),
  lib: Object.freeze(['libF', 'bean']),
  games: Object.freeze(['foosballF', 'consoleF'])
})
/** How many blocks a zone has at least (a zone is never a bare floor). */
const BASE_BLOCKS = 4
/** The common room of the large office holds this share of the team (the zones hold the rest). */
export const REST_SHARE = 0.4
/** The places the large office offers: at least twice the team and four more. */
export const placesFor = n => 2 * n + 4

/** The pitch of the rows of blocks of a zone: a block is 3 deep, and the 0.6 left is an aisle (a shelf in front of a row of seats would hide the bots on them). */
export const ROW_D = BLOCK_D + 0.6
export const HEADER = 1.5          // the strip of a zone where its label hangs
const MARGIN_X = 1.5               // from the left wall to the first zone
const MARGIN_R = 0.7
const MARGIN_B = 0.9
/** A zone is at least two blocks and two tiles wide: its furniture keeps a tile from its side edges, where the partition walls (and their doorways) are. */
const ZONE_W_MIN = 2 * BLOCK_W + 2.0
const WIDE = MARGIN_X + 4 * ZONE_W_MIN + MARGIN_R   // the room is this wide (tiles): the four zones stand in one row
const ZONE_GAP = 0

/** The team the common room of the large office is sized for. */
export const restOf = n => Math.ceil(n * REST_SHARE)
const blockKind = (zone, k) => ZONE_PLAN[zone][k % ZONE_PLAN[zone].length]
const placesOf = kinds => kinds.reduce((s, k) => s + BLOCKS[k].spots.length, 0)

/**
 * The annex for a team of `n`: { zones, blocks, spots, X, Y }, in tiles (absolute x, y). `X0`, `yStart`: the width of the room before the annex and where it begins.
 * The annex holds what the common room (sized for REST_SHARE of the team) does not: with it, at least `placesFor(n)` places. The need never falls as the team
 * grows (the greatest of the needs of every smaller team), so a zone only gains blocks and no place is ever renamed or removed.
 * zones: [{ id, x0, y0, w, d, row, cols, blocks: [blockId] }]   blocks / spots as lounge.js lists them, plus `zone`
 */
export function annexOf(n, X0, yStart) {
  const X = Math.max(X0, MARGIN_X + 2 * ZONE_W_MIN + MARGIN_R)
  const per = X >= WIDE ? 4 : 2   // zones in a row
  const zw = (X - MARGIN_X - MARGIN_R) / per
  const bc = Math.max(2, Math.floor((zw - 2.0) / BLOCK_W))   // block columns of a zone
  const count = Object.fromEntries(ANNEX_IDS.map(z => [z, BASE_BLOCKS]))
  const kindsOf = z => Array.from({ length: count[z] }, (_, k) => blockKind(z, k))
  const total = () => ANNEX_IDS.reduce((s, z) => s + placesOf(kindsOf(z)), 0)
  let need = 0
  for (let m = 0; m <= n; m++) need = Math.max(need, placesFor(m) - placesOf(loungeKinds(restOf(m), CYCLE_FRONT)))
  for (let i = 0; total() < need && i < 10_000; i++) count[ANNEX_IDS[i % ANNEX_IDS.length]]++
  // rows of zones: the depth of a row is that of its deepest zone
  const rows = []
  ANNEX_IDS.forEach((z, i) => {
    const r = Math.floor(i / per)
    if (!rows[r]) rows[r] = []
    rows[r].push(z)
  })
  const zones = []
  const blocks = []
  const spots = []
  let y = yStart + 0.1
  rows.forEach((row, r) => {
    const depthOf = z => HEADER + Math.ceil(count[z] / bc) * ROW_D + 0.2
    const depth = Math.max(...row.map(depthOf))
    row.forEach((z, c) => {
      const x0 = MARGIN_X + c * (zw + ZONE_GAP)
      const zone = { id: z, x0, y0: y, w: zw, d: depth, row: r, cols: bc, blocks: [] }
      const seen = {}
      const left = x0 + (zw - bc * BLOCK_W) / 2
      for (let k = 0; k < count[z]; k++) {
        const kind = blockKind(z, k)
        seen[kind] = (seen[kind] || 0) + 1
        const id = `${z}-${kind}-${seen[kind]}`
        const o = { x: left + (k % bc) * BLOCK_W, y: y + HEADER + Math.floor(k / bc) * ROW_D }
        const ids = BLOCKS[kind].spots.map((s, j) => {
          const sp = { id: `${id}.${j}`, kind: s.kind, x: o.x + s.dx, y: o.y + s.dy, z: s.z, facing: restingFacing({ large: true }, s.facing), seat: s.seat, block: id, zone: z }
          spots.push(sp)
          return sp.id
        })
        blocks.push({ id, kind, x: o.x, y: o.y, spots: ids, zone: z })
        zone.blocks.push(id)
      }
      // the fridge of the café stands at the right end of its header strip (the label hangs at the left end)
      if (z === 'cafe') {
        const id = 'cafe-fridge-1'
        blocks.push({ id, kind: 'fridge', x: x0 + zw - 1.3, y: y + 0.35, spots: [], zone: z })
        zone.blocks.push(id)
      }
      zones.push(zone)
    })
    y += depth
  })
  return { zones, blocks, spots, X, Y: y + MARGIN_B }
}

/**
 * The permanent place of each bot of the large office: name -> index in the spot list. The bots, in the order of lounge.js slotsOf (a hash of the
 * name), go round the zones one after the other (rest, cafe, meet, lib, games), each on the next free place of its zone; a zone that is full gives
 * its turn to the next. Depends on the team only (the names and the places), not on who is in the room; a bot that comes or goes can move the places of others
 * (the rank of each one in the hash order shifts), the places themselves never change.
 */
export function slotsByZone(names, spots) {
  const rank = slotsOf(names)
  const free = new Map(ZONE_IDS.map(z => [z, []]))
  spots.forEach((s, i) => free.get(s.zone || 'rest').push(i))
  const out = new Map()
  const order = [...rank.entries()].sort((p, q) => p[1] - q[1])
  order.forEach(([name], i) => {
    for (let k = 0; k < ZONE_IDS.length; k++) {
      const list = free.get(ZONE_IDS[(i + k) % ZONE_IDS.length])
      if (list.length) { out.set(name, list.shift()); break }
    }
  })
  return out
}

/** The zone a spot belongs to ('rest' for the common room's). */
export const zoneOfSpot = sp => (sp && sp.zone) || 'rest'

/**
 * How much a bot likes a zone for its next visit (0 to 1, more is better): the zone of its slot (drawn from its name and the epoch, so that it changes
 * every EPOCH_MS), the common room at night, the café around noon. A bias only: the planner still takes any free place when its favourites are taken.
 */
export function zoneLiking(name, zone, { night = false, hour = 12, epoch = 0 } = {}) {
  let k = 0
  if (hash(`${name}|zone|${epoch}`) % ZONE_IDS.length === ZONE_IDS.indexOf(zone)) k += 0.45
  if (night && zone === 'rest') k += 0.5
  if (!night && hour >= 12 && hour < 14 && zone === 'cafe') k += 0.4
  return k
}

/* ---------- the partition walls ---------- */

/** The doorway of every run of a partition wall: the gap between the two ends of the wall (tiles). A bot passes at 0.5 tile from a wall's end, so 1.8 is free. */
export const DOOR = 2.4
/** A wall is made of short pieces so that a bot who walks along it is drawn in front of one and behind the next, in the right order. */
const PIECE = 1

/** The pieces of a run along an axis: [{ a, b }] from `from` to `to`, a doorway in the middle, none shorter than a bit and none longer than PIECE. */
function piecesOf(from, to) {
  const mid = (from + to) / 2
  const out = []
  for (const [a, b] of [[from, mid - DOOR / 2], [mid + DOOR / 2, to]]) {
    const n = Math.max(1, Math.ceil((b - a) / PIECE - 1e-9))
    for (let i = 0; i < n; i++) out.push({ a: a + ((b - a) * i) / n, b: a + ((b - a) * (i + 1)) / n })
  }
  return out
}

/**
 * The low partition walls of the large office, along the borders of its zones: the north edge of every zone (against the common room and the islands for the
 * first row, against the zone above for the next ones) and the west edge of every zone that has a neighbour on its left. Each run has a doorway in the middle
 * (DOOR), so that every zone stays reachable. Derived from the zone rectangles, never from coordinates: any size of room gives its own walls.
 * -> [{ x, y, w, d, zone, run }] boxes in tiles, thickness `t` (the wall caps' CAP), in the order of the runs (north edges first, then west edges).
 */
export function partitionsOf(zones, t = CAP) {
  const annex = zones.filter(z => z.id !== 'rest')
  const out = []
  for (const z of annex) for (const { a, b } of piecesOf(z.x0, z.x0 + z.w)) out.push({ x: a, y: z.y0 - t / 2, w: b - a, d: t, zone: z.id, run: `${z.id}-north` })
  for (const z of annex) {
    if (!annex.some(o => o.row === z.row && o.x0 < z.x0 - 1e-9)) continue   // the first zone of its row has the room's left wall on its left
    for (const { a, b } of piecesOf(z.y0 + t / 2, z.y0 + z.d - t / 2)) out.push({ x: z.x0 - t / 2, y: a, w: t, d: b - a, zone: z.id, run: `${z.id}-west` })
  }
  return out
}

/* ---------- the floors (drawn into the base) ---------- */

const FLOOR_HUE = Object.freeze({ cafe: [28, 36, 66, 61], meet: [215, 22, 44, 40], lib: [150, 24, 40, 36], games: [275, 24, 38, 34] })

/** The floor of a zone: a carpet or tiles of its own colour, a darker edge, a lighter band inside it. `P`: px.P. */
export function drawZoneFloor(px, zone) {
  const [h, s, l1, l2] = FLOOR_HUE[zone.id]
  const { x0, y0, w, d } = zone
  const ox = px.ox
  const oy = px.oy
  const pts = [px.P(x0, y0), px.P(x0 + w, y0), px.P(x0 + w, y0 + d), px.P(x0, y0 + d)]
  px.poly(pts, (sx, sy) => {
    const a = (sx - ox) / 16
    const b = (sy - oy) / 8
    const u = (a + b) / 2 - x0
    const v = (b - a) / 2 - y0
    const e = Math.min(u, v, w - u, d - v)
    if (e < 0.1) return hslc(h, s, l1 - 16)
    if (e < 0.26) return hslc(h, s - 4, l1 + 12)
    const cu = Math.floor(u * 2)
    const cv = Math.floor(v * 2)
    switch (zone.id) {
      case 'cafe': return (cu + cv) % 2 ? hslc(h, s, l1) : hslc(h, s - 8, l2 + 8)   // tiles, a checker
      case 'meet': return cv % 3 === 0 ? hslc(h, s, l2) : hslc(h, s, l1)            // a carpet with fine stripes
      case 'lib': return (cu + cv) % 4 === 0 ? hslc(h, s + 4, l2) : hslc(h, s, l1) // a woven carpet
      default: return ((cu - cv) % 4 + 4) % 4 === 0 ? hslc(h, s + 6, l1 + 8) : hslc(h, s, l2)   // diagonal bars
    }
  })
}

/** The label spot of a zone, in tiles: the left part of its header strip. */
export const zoneLabel = zone => ({ x: zone.x0 + 1.7, y: zone.y0 + 0.62, span: 1.4 })

