// The large office (src/scene/zones.js): an annex of open zones in front of the common room, which stays where it is. Geometry, places, the way to every place,
// the drawing of every kind of block, the visits by zone, and the zoom of the drawn scene (src/scene/view.js, fit.js cropScale).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  BLOCKS, BLOCK_PIECES, DECOR_OFF, LIST_BELOW, LIST_BELOW_LARGE, ZONE_IDS, anchors, annexOf, artToScreen, buildBase, clampView, cropOf, cropScale, drawScene, fitScale, fittedView, layoutScene,
  listBelowOf, loungeFurniture, normalizeView, dragOver, wheelAccumulate, isTypingTarget, placesFor, roomStep, screenToArt, stepStop, toSceneModel, upscale, zoomAt, zoomStops
} from '../../src/scene/index.js'
import { ACTIONS, spriteAction } from '../../src/scene/spritePacks.js'
import { POSES, accessOf, activityOf, gridOf, obstacles, routeOf } from '../../src/scene/wander.js'
import { ANNEX_IDS, ZONE_PLAN, zoneLiking } from '../../src/scene/zones.js'
import { TD } from '../../src/scene/constants.js'
import { benchScene, sceneOf } from './helpers/walker-depth.mjs'

const NOW = 1_800_000_000_000
const STATES = ['working', 'idle', 'idle', 'queued', 'idle', 'working', 'idle', 'idle', 'new', 'idle']
const BOARDS = ['alpha', 'beta', 'gamma', 'delta', 'omega', 'sigma', 'theta', 'zeta']

function team(n, p, { homes = true, size = 'large', night = false, state = null } = {}) {
  const slugs = BOARDS.slice(0, p)
  const boards = slugs.map(slug => ({ slug, counts: { todo: 1, done: 2 }, total: 3, blocked: [] }))
  const agents = Array.from({ length: n }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: state ? state(i) : STATES[i % STATES.length], home: homes && p && i % 5 !== 4 ? slugs[i % p] : null, description: '', lastActivityMs: 1, officeMeta: {} }))
  const model = toSceneModel({ agents, boards, ops: null }, { nowMs: NOW, night, decor: DECOR_OFF, officeSize: size })
  return { model, layout: layoutScene(model) }
}

const overlap = (a, b, pad = 0) => a.x < b.x + b.w - pad && b.x < a.x + a.w - pad && a.y < b.y + b.d - pad && b.y < a.y + a.d - pad

/* ---------- the compact office is what it was ---------- */

test('the size is a model fact: absent or anything else is the compact office, with no zone and the same room as ever', () => {
  const c = team(14, 2, { size: 'compact' }).layout
  const other = team(14, 2, { size: 'huge' }).layout
  assert.equal(c.large, undefined)
  assert.equal(c.zones, undefined)
  assert.deepEqual([other.W, other.H, other.X, other.Y], [c.W, c.H, c.X, c.Y])
  assert.ok(!c.lounge.blocks.some(b => b.zone))
})

/* ---------- the geometry ---------- */

test('large: the zones lie inside the room, in front of the common room and the islands, and their furniture overlaps nothing', () => {
  for (const [n, p] of [[0, 1], [3, 1], [14, 2], [14, 8], [30, 3], [40, 1], [40, 8]]) {
    const { layout } = team(n, p)
    assert.equal(layout.large, true)
    const annex = layout.zones.filter(z => z.id !== 'rest')
    assert.deepEqual(annex.map(z => z.id), [...ANNEX_IDS])
    const furniture = loungeFurniture(layout).map(f => ({ ...f }))
    const label = `${n} bots, ${p} boards`
    for (const z of annex) {
      assert.ok(z.x0 >= 1 && z.x0 + z.w <= layout.X + 1e-9 && z.y0 + z.d <= layout.Y + 1e-9, `${label}: ${z.id} inside the room`)
      for (const o of layout.pods) assert.ok(z.y0 >= o.y0 + TD, `${label}: ${z.id} starts after the islands`)
    }
    // every block of the annex stands in its zone's rectangle, below its header
    const zoneBy = new Map(annex.map(z => [z.id, z]))
    for (const b of layout.lounge.blocks.filter(b => b.zone && b.zone !== 'rest' && b.kind !== 'fridge')) {
      const z = zoneBy.get(b.zone)
      const fs = furniture.filter(f => f.kind === b.kind && f.x >= b.x - 1e-9 && f.x < b.x + 3.4 && f.y >= b.y - 1e-9 && f.y < b.y + 3)
      assert.ok(fs.length, `${label}: ${b.id} has furniture`)
      for (const f of fs) assert.ok(f.x >= z.x0 && f.x + f.w <= z.x0 + z.w + 1e-9 && f.y >= z.y0 + 1.4 && f.y + f.d <= z.y0 + z.d + 1e-9, `${label}: ${b.id} in ${z.id}`)
    }
    // no two pieces of furniture overlap, nor an island's desk
    for (let i = 0; i < furniture.length; i++) {
      for (let j = i + 1; j < furniture.length; j++) assert.ok(!overlap(furniture[i], furniture[j], 0.01), `${label}: ${furniture[i].kind} / ${furniture[j].kind} overlap`)
      for (const p2 of layout.pods) assert.ok(!overlap(furniture[i], { x: p2.x0, y: p2.y0, w: p2.w, d: TD }), `${label}: ${furniture[i].kind} on an island`)
    }
    // the places: inside the room, clear of the furniture
    for (const sp of layout.lounge.spots) {
      assert.ok(sp.x > 0.9 && sp.x < layout.X - 0.6 && sp.y > 0.9 && sp.y < layout.Y - 0.6, `${label}: ${sp.id} inside`)
      assert.ok(layout.lounge.spots.filter(q => q.id === sp.id).length === 1, `${label}: ${sp.id} is unique`)
    }
  }
})

test('large: at least 2n + 4 places, spread over every zone, whatever the team', () => {
  for (const [n, p] of [[0, 0], [1, 1], [7, 2], [14, 2], [25, 4], [40, 8]]) {
    const { layout } = team(n, p)
    assert.ok(layout.lounge.spots.length >= placesFor(n), `${n} bots: ${layout.lounge.spots.length} places`)
    assert.equal(placesFor(n), 2 * n + 4)
    const by = new Map()
    for (const sp of layout.lounge.spots) by.set(sp.zone, (by.get(sp.zone) || 0) + 1)
    for (const z of ZONE_IDS) assert.ok(by.get(z) > 0, `${n} bots: places in ${z}`)
  }
})

test('large: the ids of the places and the blocks are stable when the team grows, and every bot of the room has a place of its own', () => {
  let before = null
  for (let n = 0; n <= 40; n++) {
    const { layout } = team(n, 2, { homes: false, state: () => 'idle' })
    const ids = new Set(layout.lounge.spots.map(s => s.id))
    const blocks = new Set(layout.lounge.blocks.map(b => b.id))
    if (before) {
      for (const id of before.ids) assert.ok(ids.has(id), `${n} bots: place ${id} is still there`)
      for (const id of before.blocks) assert.ok(blocks.has(id), `${n} bots: block ${id} is still there`)
    }
    before = { ids, blocks }
    assert.equal(layout.lounge.seats.length, n)
    assert.equal(new Set(layout.lounge.seats.map(s => s.spot)).size, n, `${n} bots: one place each`)
    for (const s of layout.lounge.seats) assert.ok(ids.has(s.spot))
  }
})

test('large: a bot keeps its place when another arrives (the places go round the zones by the hash of the name)', () => {
  const at = n => new Map(team(n, 0, { state: () => 'idle' }).layout.lounge.seats.map(s => [s.agent.name, s.spot]))
  const small = at(10)
  const big = at(11)
  let kept = 0
  for (const [name, spot] of small) if (big.get(name) === spot) kept++
  assert.ok(kept >= 5, `${kept} of 10 keep their place`)
  const zones = new Set([...at(14)].map(([, spot]) => spot.split('-')[0]))
  assert.ok(zones.size >= 4, `14 idle bots sit in ${[...zones].join(', ')}`)
})

test('annexOf: a team that asks for more places adds blocks to the zones in turn, and never takes a place away', () => {
  const a = annexOf(5, 17, 6)
  const b = annexOf(60, 17, 6)
  assert.ok(b.spots.length > a.spots.length && b.Y > a.Y)
  const have = new Set(b.spots.map(s => s.id))
  for (const s of a.spots) assert.ok(have.has(s.id))
  for (const z of ANNEX_IDS) assert.ok(b.zones.find(q => q.id === z).blocks.length >= a.zones.find(q => q.id === z).blocks.length)
  assert.equal(annexOf(0, 40, 6).zones.filter(z => z.row === 0).length, 4, 'a wide room: the four zones in one row')
  assert.equal(annexOf(0, 17, 6).zones.filter(z => z.row === 0).length, 2, 'a narrow one: two by two')
})

/* ---------- the way to every place ---------- */

test('large: every place can be reached on foot from the islands (one single walkable area), for 0 to 40 bots and 1 to 8 boards', () => {
  for (const p of [1, 2, 3, 5, 8]) {
    for (const n of [0, 3, 14, 27, 40]) {
      const { layout } = team(n, p, { state: () => 'idle' })
      const g = gridOf(layout)
      const desk = layout.pods[0].seats[0]
      for (const sp of layout.lounge.spots) {
        const c = accessOf(g, sp.x, sp.y)
        assert.ok(c >= 0 && g.area[c] === g.main, `${p} boards, ${n} bots: ${sp.id} is in the main area`)
        assert.ok(routeOf(g, [desk.x, desk.y], [sp.x, sp.y]), `${p} boards, ${n} bots: a way from the first desk to ${sp.id}`)
      }
    }
  }
})

test('large: the planner\'s frame and its grid follow the room (nobody walks out of the bigger walls)', () => {
  const { layout } = team(14, 2)
  const walls = obstacles(layout).slice(0, 4)
  assert.deepEqual(walls[3], [-9, layout.Y - 0.6, layout.X + 9, layout.Y + 9])
  assert.deepEqual(walls[2], [layout.X - 0.6, -9, layout.X + 9, layout.Y + 9])
  const g = gridOf(layout)
  assert.equal(g.ny, Math.ceil(layout.Y / 0.5))
})

/* ---------- every kind is drawn, and does an action a pack may hold ---------- */

test('every kind of block has its pieces to draw (a kind without an entry would be left bare, silently), and every piece named is drawn', () => {
  for (const kind of Object.keys(BLOCKS)) assert.ok(Array.isArray(BLOCK_PIECES[kind]), `${kind} has no entry in BLOCK_PIECES (draw.js)`)
  assert.deepEqual(Object.keys(BLOCK_PIECES).sort(), Object.keys(BLOCKS).sort(), 'nothing is drawn that is not a kind')
  for (const [kind, steps] of Object.entries(BLOCK_PIECES)) for (const s of steps) if (typeof s === 'number') assert.ok(s < BLOCKS[kind].spots.length, `${kind}: place ${s} exists`)
  const draw = readFileSync(new URL('../../src/scene/draw.js', import.meta.url), 'utf8')
  for (const s of new Set(Object.values(BLOCK_PIECES).flat().filter(x => typeof x === 'string'))) assert.match(draw, new RegExp(`case '${s}':`), `prop ${s}`)
  for (const kind of ANNEX_IDS.flatMap(z => ZONE_PLAN[z])) assert.ok(BLOCKS[kind], `${kind} is a kind of block`)
})

test('every furnished kind of the large office changes the picture where it stands', () => {
  const { layout, model } = team(40, 1, { state: () => 'idle' })
  model.markers = false
  const base = buildBase(layout, model)
  const frame = drawScene(layout, base, { ...model, agents: [] }, 0)
  const lay2 = { ...layout, lounge: { ...layout.lounge, seats: [] } }
  const room = drawScene(lay2, base, { ...model, agents: [] }, 0)
  assert.equal(frame.d.length, room.d.length)
  const kinds = new Set()
  for (const b of layout.lounge.blocks) {
    if (b.kind === 'sofa') continue
    const f = BLOCKS[b.kind].foot[0]
    const pts = [[0, 0], [f.w, 0], [0, f.d], [f.w, f.d]].flatMap(([dx, dy]) => [0, f.h].map(z => [layout.origin.ox + (b.x + f.x + dx - b.y - f.y - dy) * 16, layout.origin.oy + (b.x + f.x + dx + b.y + f.y + dy) * 8 - z]))
    const x0 = Math.floor(Math.min(...pts.map(q => q[0])))
    const x1 = Math.ceil(Math.max(...pts.map(q => q[0])))
    const y0 = Math.floor(Math.min(...pts.map(q => q[1])))
    const y1 = Math.ceil(Math.max(...pts.map(q => q[1])))
    let changed = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * layout.W + x) * 4; if (room.d[i] !== base.d[i] || room.d[i + 1] !== base.d[i + 1] || room.d[i + 2] !== base.d[i + 2]) changed++ }
    assert.ok(changed > 25, `${b.id}: ${changed} pixels drawn`)
    kinds.add(b.kind)
  }
  for (const kind of ['coffeeF', 'tableF', 'meetF', 'libF', 'bean', 'foosballF', 'consoleF', 'fridge']) assert.ok(kinds.has(kind), `${kind} is in the large office`)
})

test('every kind of place does an action a sprite pack may hold: no new action', () => {
  const kinds = new Set(Object.values(BLOCKS).flatMap(b => b.spots.map(s => s.kind)))
  assert.deepEqual([...kinds].sort(), ['arm', 'bean', 'console', 'coffee', 'foosball', 'lib', 'meet', 'sofa', 'table'].sort())
  const known = new Set(ACTIONS)
  for (const kind of kinds) {
    for (const night of [false, true]) {
      for (let epoch = 0; epoch < 6; epoch++) {
        const pose = activityOf(`bot${epoch}`, kind, night, epoch)
        if (pose) assert.ok(POSES.includes(pose) && known.has(pose), `${kind}: pose ${pose}`)
        for (const facing of ['front', 'back']) {
          const act = spriteAction({ state: 'idle' }, facing, kind, { art: true, pose })
          assert.ok(known.has(act), `${kind} ${pose}: action ${act}`)
        }
      }
    }
  }
  assert.equal(activityOf('x', 'lib', false, 0), 'read')
  assert.equal(activityOf('x', 'meet', false, 0), null)
})

/* ---------- visits by zone: the hour, the night, the epoch ---------- */

test('zoneLiking: the café at noon, the lounge at night, and a zone of their own that changes with the epoch', () => {
  assert.ok(zoneLiking('bot', 'cafe', { hour: 13 }) >= 0.4)
  assert.ok(zoneLiking('bot', 'cafe', { hour: 9 }) < 0.5 && zoneLiking('bot', 'cafe', { hour: 15 }) < 0.5)
  assert.ok(zoneLiking('bot', 'rest', { night: true }) >= 0.5)
  assert.ok(zoneLiking('bot', 'cafe', { night: true, hour: 13 }) < 0.5, 'by night the café is not the noon one')
  let moved = 0
  for (let i = 0; i < 20; i++) if (ZONE_IDS.find(z => zoneLiking(`bot${i}`, z, { epoch: 0 }) >= 0.45) !== ZONE_IDS.find(z => zoneLiking(`bot${i}`, z, { epoch: 1 }) >= 0.45)) moved++
  assert.ok(moved >= 8, `${moved} of 20 change zone with the epoch`)
})

test('large: the visits of idle bots go to every zone', () => {
  const { layout, model } = team(14, 2, { state: () => 'idle', homes: true })
  const zoneOf = new Map(layout.lounge.spots.map(s => [s.id, s.zone]))
  const seen = new Set()
  let st = null
  for (let t = NOW; t < NOW + 12 * 105_000; t += 1000) {
    const r = roomStep(st, { agents: model.agents, layout, nowMs: t, night: false })
    st = r.state
    for (const b of r.res.bots.values()) if (b.spot && !b.walking) seen.add(zoneOf.get(b.spot))
  }
  for (const z of ZONE_IDS) assert.ok(seen.has(z), `somebody was in ${z}`)
})

/* ---------- walkers in depth ---------- */

for (const [label, s, opt] of [
  ['2 projects, 14 bots, by day', sceneOf(2, 14, { size: 'large' }), { seconds: 150 }],
  ['3 projects, 20 bots, by night', sceneOf(3, 20, { size: 'large', night: true }), { seconds: 100 }]
]) {
  test(`large office: walkers are in depth order, ${label}`, () => {
    const r = benchScene(s, { dt: 83, ...opt })
    assert.ok(r.samples > 0 && r.walks > 0, 'somebody walks')
    assert.deepEqual({ behind: r.behind, ghost: r.ghost, inside: r.inside }, { behind: 0, ghost: 0, inside: 0 }, JSON.stringify(r.defects.slice(0, 3)))
  })
}

/* ---------- the list threshold ---------- */

test('the large office keeps the scene down to half a pixel per art pixel; the compact one keeps its 0.75', () => {
  assert.equal(LIST_BELOW, 0.75)
  assert.equal(LIST_BELOW_LARGE, 0.5)
  assert.equal(listBelowOf(true), 0.5)
  assert.equal(listBelowOf(false), 0.75)
  const at = (k, extra = {}) => fitScale({ availW: 1000 * k, availH: 1000 * k, W: 1000, H: 1000, dpr: 1, ...extra })
  assert.equal(at(0.6).mode, 'list', 'the default is the compact threshold')
  assert.equal(at(0.6, { listBelow: LIST_BELOW_LARGE }).mode, 'scene')
  assert.ok(at(0.6, { listBelow: LIST_BELOW_LARGE }).scale >= 0.5)
  assert.equal(at(0.49, { listBelow: LIST_BELOW_LARGE }).mode, 'list')
  assert.deepEqual(at(0.8), fitScale({ availW: 800, availH: 800, W: 1000, H: 1000, dpr: 1, listBelow: LIST_BELOW }), 'the default is the compact threshold')
})

/* ---------- zoom and drag ---------- */

const GEO = { W: 800, H: 500, vw: 600, vh: 400, dpr: 1 }

test('zoomStops: whole device pixels per art pixel, above the fitted scale, up to 6 CSS px', () => {
  assert.deepEqual(zoomStops(0.7, 1), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(zoomStops(1.3, 1), [2, 3, 4, 5, 6])
  assert.deepEqual(zoomStops(1.9, 1), [2, 3, 4, 5, 6].filter(s => s > 1.9 * 1.04))
  assert.deepEqual(zoomStops(1, 2), [1.5, 2, 2.5, 3, 4, 5, 6])
  for (const dpr of [1, 1.25, 1.5, 2, 3]) for (const S of zoomStops(0.6, dpr)) assert.ok(Math.abs(S * dpr - Math.round(S * dpr)) < 1e-9 && S <= 6 + 1e-9, `dpr ${dpr}: ${S}`)
  assert.deepEqual(zoomStops(6, 1), [])
})

test('stepStop: closer, farther, and back to the fitted view past the first stop', () => {
  const stops = [2, 3, 4]
  assert.equal(stepStop(1.3, 1, stops), 2)
  assert.equal(stepStop(2, 1, stops), 3)
  assert.equal(stepStop(4, 1, stops), 4, 'no closer than the last stop')
  assert.equal(stepStop(3, -1, stops), 2)
  assert.equal(stepStop(2, -1, stops), null, 'past the first stop: fitted')
  assert.equal(stepStop(2, -1, stops, false), 2, 'when the fitted view is the list the page does not go back to it')
  assert.equal(stepStop(1, 1, []), null)
})

test('screen -> scene: the transformation of the zoomed view, and its inverse', () => {
  const view = { S: 3, px: -120, py: -45 }
  assert.deepEqual(screenToArt(view, 0, 0), [40, 15])
  assert.deepEqual(screenToArt(view, 300, 150), [140, 65])
  for (const [ax, ay] of [[0, 0], [10, 20], [799, 499], [123.5, 77.25]]) {
    const [sx, sy] = artToScreen(view, ax, ay)
    const [bx, by] = screenToArt(view, sx, sy)
    assert.ok(Math.abs(bx - ax) < 1e-9 && Math.abs(by - ay) < 1e-9)
  }
  // a click on a bot at art (200, 130) is where the page puts its box (art * S + offset)
  const [sx, sy] = artToScreen(view, 200, 130)
  assert.deepEqual([sx, sy], [480, 345])
  assert.deepEqual(screenToArt(view, sx, sy), [200, 130])
})

test('zoomAt keeps the art pixel under the cursor where it is, and clamps the result', () => {
  const geo = { ...GEO }
  const cur = { S: 1, px: -100, py: -50 }
  for (const [cx, cy] of [[300, 200], [10, 10], [590, 390]]) {
    for (const S2 of [2, 3, 6]) {
      const next = zoomAt(cur, S2, cx, cy, geo)
      assert.equal(next.S, S2)
      const [ax, ay] = screenToArt(cur, cx, cy)
      const [bx, by] = screenToArt(next, cx, cy)
      // the art pixel under the cursor stays under it, unless the clamp (the art may only be dragged a quarter of the pane past its edge) had to move the view
      const c = clampView({ S: S2, px: cx - ax * S2, py: cy - ay * S2 }, geo)
      assert.deepEqual([next.px, next.py], [c.px, c.py])
      if (Math.abs(next.px - (cx - ax * S2)) < 1e-9 && Math.abs(next.py - (cy - ay * S2)) < 1e-9) assert.ok(Math.abs(bx - ax) < 1e-9 && Math.abs(by - ay) < 1e-9)
    }
  }
  const mid = zoomAt({ S: 1, px: -100, py: -50 }, 2, 300, 200, geo)
  assert.deepEqual(screenToArt(mid, 300, 200), [400, 250])
})

test('clampView: the office is never lost from sight; a small art is centred; whole device pixels', () => {
  const lost = clampView({ S: 2, px: -5000, py: 5000 }, GEO)
  assert.equal(lost.px, GEO.vw - GEO.W * 2 - GEO.vw * 0.25)
  assert.equal(lost.py, GEO.vh * 0.25)
  assert.deepEqual(clampView({ S: 0.5, px: 90, py: -70 }, GEO), { S: 0.5, px: (600 - 400) / 2, py: (400 - 250) / 2 })
  const r = clampView({ S: 2.5, px: -33.337, py: -12.113 }, { ...GEO, dpr: 2 })
  assert.equal(r.px * 2, Math.round(r.px * 2))
  assert.equal(r.py * 2, Math.round(r.py * 2))
  const inside = { S: 2, px: -300, py: -200 }
  assert.deepEqual(clampView(inside, GEO), inside, 'a view in range is left as it is')
})

test('fittedView: the start of the first zoom is where the fitted scene stands, so that zooming does not jump', () => {
  const { layout } = team(14, 2)
  const v = fittedView(layout, 0.8, { vw: 1000, vh: 700 })
  assert.equal(v.S, 0.8)
  assert.equal(v.px, (1000 - layout.W * 0.8) / 2)
})

test('cropScale: the zoomed view is the whole upscaled picture, cut where the viewport lies (and transparent where the art ends)', () => {
  const W = 7
  const H = 5
  const src = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) { src[i * 4] = i * 5; src[i * 4 + 1] = 255 - i; src[i * 4 + 2] = i; src[i * 4 + 3] = 255 }
  for (const k of [1, 2, 3, 5]) {
    const full = upscale(src, W, H, new Uint8ClampedArray(W * k * H * k * 4), W * k, H * k)
    for (const [ox, oy, w, h] of [[0, 0, W * k, H * k], [3, 2, 9, 8], [k, 0, 6, 6], [-4, -3, W * k + 8, H * k + 6], [W * k - 5, H * k - 4, 10, 9]]) {
      const out = cropScale(src, W, H, new Uint8ClampedArray(w * h * 4).fill(7), w, h, k, ox, oy)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const sx = x + ox
        const sy = y + oy
        const inside = sx >= 0 && sy >= 0 && sx < W * k && sy < H * k
        for (let c = 0; c < 4; c++) assert.equal(out[(y * w + x) * 4 + c], inside ? full[(sy * W * k + sx) * 4 + c] : 0, `k ${k} at ${x},${y}`)
      }
    }
  }
})

test('cropOf: the window of a view in store pixels, whole numbers', () => {
  const c = cropOf({ S: 2, px: -150, py: -20.5 }, { vw: 600, vh: 400, dpr: 1.5 })
  assert.deepEqual(c, { w: 900, h: 600, k: 3, ox: 225, oy: 31 })
})

test('the page: wheel (not passive), drag past 4 px, keys + - 0, double click on the floor, no list while zoomed, reset when the size changes', () => {
  const src = readFileSync(new URL('../../src/ui/OfficeScene.jsx', import.meta.url), 'utf8')
  assert.match(src, /addEventListener\('wheel', onWheel, \{ passive: false \}\)/)
  assert.match(src, /const DRAG_MIN = 4/)
  assert.match(src, /e\.key === '\+'/)
  assert.match(src, /e\.key === '0'\) setZoom\(null\)/)
  assert.match(src, /onDoubleClick=\{fitOnFloor\}/)
  assert.match(src, /onClickCapture=\{swallowClick\}/)
  assert.match(src, /const view = zoomed \? \{ mode: 'scene'/)
  assert.match(src, /SESSION_ZOOM\.view = null/)
  assert.doesNotMatch(src, /storage|localStorage/)
})

test('normalizeView: a saved zoom follows a device pixel ratio that changed (canvas, HUD and crop share one scale)', () => {
  const geo = { ...GEO, dpr: 1 }
  const saved = { S: 2.5, px: -300, py: -200 }   // made at dpr 2: 5 device pixels per art pixel
  const v = normalizeView(saved, { ...geo, dpr: 2 })
  assert.equal(v.k, 5)
  assert.equal(v.S, 2.5)
  const w = normalizeView(saved, { ...geo, dpr: 1 })   // the window moved to a dpr 1 screen: 3 device pixels (2.5 rounded), S = 3
  assert.equal(w.k, 3)
  assert.equal(w.S, 3)
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    const n = normalizeView({ S: 2.37, px: -50, py: -50 }, { ...geo, dpr })
    assert.equal(cropOf(n, { vw: geo.vw, vh: geo.vh, dpr }).k, n.k)
    assert.ok(Math.abs(n.S * dpr - n.k) < 1e-9)
  }
})

test('dragOver: a button let go out of the page ends the drag at the next move', () => {
  assert.equal(dragOver(1, false), false)
  assert.equal(dragOver(0, false), true)
  assert.equal(dragOver(4, true), false)
  assert.equal(dragOver(1, true), true)
  assert.equal(dragOver(undefined, false), true)
})

test('wheelAccumulate: a notch is a step, a trackpad adds up to a step per 100 px, a pause forgets, a pinch counts more, lines and pages are scaled', () => {
  const ev = (deltaY, extra = {}) => ({ deltaY, deltaMode: 0, ctrlKey: false, ...extra })
  assert.equal(wheelAccumulate(null, ev(-100), 0).steps, 1)
  assert.equal(wheelAccumulate(null, ev(100), 0).steps, -1)
  assert.equal(wheelAccumulate(null, ev(-3, { deltaMode: 1 }), 0).steps, 0, '3 lines are 48 px')
  assert.equal(wheelAccumulate(null, ev(-7, { deltaMode: 1 }), 0).steps, 1)
  assert.equal(wheelAccumulate(null, ev(-1, { deltaMode: 2 }), 0, 800).steps, 8, 'a page is the height of the viewport')
  let acc = null
  let total = 0
  for (let i = 0; i < 50; i++) { const r = wheelAccumulate(acc, ev(-8), i * 16); acc = r.acc; total += r.steps }   // 400 px in 800 ms of small deltas
  assert.equal(total, 4)
  let r = wheelAccumulate(null, ev(-60), 0)
  r = wheelAccumulate(r.acc, ev(-60), 500)   // 500 ms of silence: the 60 are forgotten
  assert.equal(r.steps, 0)
  r = wheelAccumulate(null, ev(-60), 0)
  r = wheelAccumulate(r.acc, ev(-60), 100)
  assert.equal(r.steps, 1)
  assert.equal(wheelAccumulate(null, ev(-20, { ctrlKey: true }), 0).steps, 1, 'a pinch sends small deltas')
})

test('the zoom keys leave a field alone, and the page checks it', () => {
  assert.equal(isTypingTarget({ tagName: 'INPUT' }), true)
  assert.equal(isTypingTarget({ tagName: 'textarea' }), true)
  assert.equal(isTypingTarget({ tagName: 'SELECT' }), true)
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true)
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false)
  assert.equal(isTypingTarget(null), false)
  const src = readFileSync(new URL('../../src/ui/OfficeScene.jsx', import.meta.url), 'utf8')
  assert.match(src, /isTypingTarget\(e\.target\)/)
  assert.match(src, /onLostPointerCapture=\{onUp\}/)
  assert.match(src, /onDoubleClickCapture=\{swallowClick\}/)
})
