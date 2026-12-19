// The plan office (top-down 3/4 view, src/scene/plan/): the layout of rooms, walls, doors, desks and places for every team, project count and aspect of the box,
// the way to every place, and the projection abstraction that the isometric offices share (their pixels never change: tests/js/perf-scene-cost.test.mjs).
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DECOR_OFF, ZONE_IDS, layoutScene, placesFor, project, toSceneModel } from '../../src/scene/index.js'
import { projectAt } from '../../src/scene/constants.js'
import { restOf } from '../../src/scene/zones.js'
import { projOf, spanPx } from '../../src/scene/proj.js'
import { aspectBucket } from '../../src/scene/plan/aspect.js'
import { ASPECTS, DOOR_W, OUTER_T, T } from '../../src/scene/plan/constants.js'
import { accessOf, gridOf, routeOf } from '../../src/scene/wander.js'

const NOW = 1_800_000_000_000
const STATES = ['working', 'idle', 'idle', 'queued', 'idle', 'working', 'idle', 'idle', 'new', 'idle']
const BOARDS = ['alpha', 'beta', 'gamma', 'delta', 'omega', 'sigma', 'theta', 'zeta']

function teamModel(n, p, { size = 'plan', state = null } = {}) {
  const slugs = BOARDS.slice(0, p)
  const boards = slugs.map(slug => ({ slug, counts: { todo: 1, done: 2 }, total: 3, blocked: [] }))
  const agents = Array.from({ length: n }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: state ? state(i) : STATES[i % STATES.length], home: p && i % 5 !== 4 ? slugs[i % p] : null, description: '', lastActivityMs: 1, officeMeta: {} }))
  return toSceneModel({ agents, boards, ops: null }, { nowMs: NOW, night: false, decor: DECOR_OFF, officeSize: size })
}
const planOf = (n, p, aspect, o) => layoutScene(teamModel(n, p, o), { aspect })

const NS = [0, 1, 3, 7, 14, 25, 40]
const PS = [0, 1, 2, 4, 8]
const EPS = 1e-6
const hit = (a, b, pad = 0) => a.x0 < b.x1 - pad && b.x0 < a.x1 - pad && a.y0 < b.y1 - pad && b.y0 < a.y1 - pad
const boxOf = p => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.d })
const inside = (r, x, y) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1

/** Every (team, aspect) case of the grid, laid out once. */
const CASES = []
for (const n of NS) for (const p of PS) for (const aspect of ASPECTS) CASES.push({ n, p, aspect, layout: planOf(n, p, aspect) })
const label = c => `n=${c.n} boards=${c.p} aspect=${c.aspect}`

test('rooms, walls and doors tile the outer rectangle: every quarter-tile cell is in exactly one of them', () => {
  for (const c of CASES.filter(k => [0, 7, 40].includes(k.n))) {
    const { X, Y, rooms, walls, doors } = c.layout
    const parts = [...rooms, ...walls, ...doors]
    for (let cy = 0.125 + 1e-6; cy < Y; cy += 0.25) {   // the centre of a quarter-tile cell, a hair off so that it never lies on a wall piece's edge
      for (let cx = 0.125 + 1e-6; cx < X; cx += 0.25) {
        const n = parts.filter(r => inside(r, cx, cy)).length
        if (n !== 1) assert.fail(`${label(c)}: the cell at (${cx}, ${cy}) is in ${n} parts`)
      }
    }
  }
})

test('every zone and the fixed rooms appear exactly once', () => {
  for (const c of CASES) {
    const ids = c.layout.rooms.map(r => r.id)
    for (const id of [...ZONE_IDS, 'open', 'entry', 'boss', 'service']) assert.equal(ids.filter(x => x === id).length, 1, `${label(c)}: ${id}`)
    assert.equal(ids.length, new Set(ids).size)
    assert.deepEqual(c.layout.zones.map(z => z.id), [...ZONE_IDS])
  }
})

test('every member has a desk in a cluster of its own board; a cluster has two desks at least, lies in the open plan and clears the others', () => {
  for (const c of CASES) {
    const { layout } = c
    const open = layout.rooms.find(r => r.id === 'open')
    for (const p of layout.pods) {
      assert.ok(p.seats.length >= 2, label(c))
      const box = { x0: p.x0, y0: p.y0, x1: p.x0 + p.w, y1: p.y0 + p.d }
      assert.ok(box.x0 >= open.x0 - EPS && box.x1 <= open.x1 + EPS && box.y0 >= open.y0 - EPS && box.y1 <= open.y1 + EPS, `${label(c)}: ${p.b.slug} is in the open plan`)
      for (const q of layout.pods) if (q !== p) assert.ok(!hit(box, { x0: q.x0, y0: q.y0, x1: q.x0 + q.w, y1: q.y0 + q.d }), `${label(c)}: clusters overlap`)
      for (const m of p.members) assert.ok(p.seats.some(s => s.owner && s.owner.name === m.name), `${label(c)}: ${m.name} has a desk`)
    }
    const boards = new Set(layout.pods.map(p => p.b.slug))
    const model = teamModel(c.n, c.p)
    for (const a of model.agents) if (a.home && boards.has(a.home)) assert.ok(layout.pods.find(p => p.b.slug === a.home).members.includes(a) || layout.pods.find(p => p.b.slug === a.home).members.some(m => m.name === a.name))
  }
})

test('the places: at least placesFor(n), the common room has restOf(n), the ids and their order are the same in every aspect, every bot of the room has a seat', () => {
  for (const n of NS) {
    const teams = CASES.filter(c => c.n === n && c.p === 2)
    const ref = teams[0].layout.lounge.spots.map(s => s.id)
    for (const c of teams) {
      const { spots, seats } = c.layout.lounge
      assert.ok(spots.length >= placesFor(n), `${label(c)}: ${spots.length} places`)
      assert.ok(spots.filter(s => s.zone === 'rest').length >= restOf(n), label(c))
      assert.deepEqual(spots.map(s => s.id), ref, `${label(c)}: ids and order do not depend on the aspect`)
      assert.equal(new Set(ref).size, ref.length)
      const model = teamModel(n, 2)
      const known = new Set(c.layout.pods.map(p => p.b.slug))
      const want = model.agents.filter(a => !a.home || !known.has(a.home) || !['working', 'active', 'waiting', 'stale'].includes(a.state))
      assert.equal(seats.length, want.length, label(c))
      assert.equal(new Set(seats.map(s => s.spot)).size, seats.length, 'a place a bot')
      for (const s of seats) assert.ok(spots.some(sp => sp.id === s.spot), label(c))
    }
  }
})

test('the way: every place and every desk is reachable on foot from the door of the office', () => {
  for (const c of CASES) {
    const { layout } = c
    if (![0, 3, 14, 40].includes(c.n) || ![0, 2, 8].includes(c.p)) continue   // the grid is walked on a spread of teams (each is a few thousand cells and routes)
    const g = gridOf(layout)
    const from = [layout.entryPoint.x, layout.entryPoint.y]
    const points = [...layout.lounge.spots.map(s => [s.x, s.y, s.id]), ...layout.pods.flatMap(p => p.seats.filter(s => s.owner).map(s => [s.x, s.y, `${p.b.slug} seat`]))]
    for (const [x, y, id] of points) {
      const cell = accessOf(g, x, y)
      assert.ok(cell >= 0, `${label(c)}: no way to ${id}`)
      assert.equal(g.area[cell], g.main, `${label(c)}: ${id} is cut off`)
      assert.ok(routeOf(g, from, [x, y]), `${label(c)}: no route to ${id}`)
    }
  }
})

test('doors: every room has one, the entry opens on the street in its south wall, DOOR_W wide, and nothing stands in front of one', () => {
  for (const c of CASES) {
    const { layout } = c
    for (const r of layout.rooms) assert.ok(layout.doors.some(d => d.rooms.includes(r.id)), `${label(c)}: ${r.id} has no door`)
    const street = layout.doors.filter(d => d.rooms.includes('outside'))
    assert.equal(street.length, 1)
    assert.deepEqual(street[0].rooms, ['entry', 'outside'])
    assert.ok(Math.abs(street[0].y1 - layout.Y) < EPS && street[0].axis === 'h', 'the street door is in the south wall')
    for (const d of layout.doors) {
      assert.ok(Math.abs((d.axis === 'h' ? d.x1 - d.x0 : d.y1 - d.y0) - DOOR_W) < EPS, `${label(c)}: door width`)
      const clear = d.axis === 'h' ? { x0: d.x0, y0: d.y0 - 1.5, x1: d.x1, y1: d.y1 + 1.5 } : { x0: d.x0 - 1.5, y0: d.y0, x1: d.x1 + 1.5, y1: d.y1 }
      for (const p of layout.props) if (p.layer !== 'flat') assert.ok(!hit(clear, boxOf(p)), `${label(c)}: ${p.id} (${p.kind}) stands in front of a door`)
      for (const p of layout.pods) for (const s of p.seats) assert.ok(!hit(clear, { x0: s.x - 1, y0: s.y - 0.4, x1: s.x + 1, y1: s.y + 1.5 }), `${label(c)}: a desk stands in front of a door`)
    }
  }
})

test('pieces lie inside their room and never overlap one another or a wall (rugs and mats lie flat: exempt)', () => {
  for (const c of CASES) {
    const { layout } = c
    const solid = layout.props.filter(p => p.layer !== 'flat')
    for (const p of layout.props) {
      const r = layout.rooms.find(x => x.id === p.room)
      assert.ok(r, `${label(c)}: ${p.id} has a room`)
      const b = boxOf(p)
      assert.ok(b.x0 >= r.x0 - EPS && b.x1 <= r.x1 + EPS && b.y0 >= r.y0 - EPS && b.y1 <= r.y1 + EPS, `${label(c)}: ${p.id} (${p.kind}) is inside ${r.id}`)
    }
    for (let i = 0; i < solid.length; i++) {
      const a = boxOf(solid[i])
      for (let j = i + 1; j < solid.length; j++) if (hit(a, boxOf(solid[j]), EPS)) assert.fail(`${label(c)}: ${solid[i].id} (${solid[i].kind}) overlaps ${solid[j].id} (${solid[j].kind})`)
      for (const w of layout.walls) assert.ok(!hit(a, w, EPS), `${label(c)}: ${solid[i].id} is in a wall`)
    }
  }
})

test('the office has the aspect it was asked for', () => {
  for (const c of CASES) {
    const err = Math.abs(Math.log(c.layout.W / c.layout.H / c.aspect))
    const strict = c.n <= 25 && c.aspect >= 0.9 && c.aspect <= 2.3
    assert.ok(err <= (strict ? 0.08 : 0.2), `${label(c)}: ln error ${err.toFixed(3)}`)
  }
})

test('deterministic, and who works and who rests never moves a room, a cluster, a place or a box', () => {
  const shape = l => ({
    rooms: l.rooms, walls: l.walls, doors: l.doors, windows: l.windows, props: l.props, obstacles: l.obstacles, spots: l.lounge.spots, blocks: l.lounge.blocks, W: l.W, H: l.H,
    pods: l.pods.map(p => ({ slug: p.b.slug, x0: p.x0, y0: p.y0, w: p.w, d: p.d, seats: p.seats.map(s => ({ x: s.x, y: s.y, owner: s.owner?.name })) }))
  })
  for (const [n, p, aspect] of [[14, 2, 1.78], [7, 4, 1.1], [25, 8, 0.9], [40, 4, 2.3]]) {
    const a = planOf(n, p, aspect)
    assert.deepEqual(shape(planOf(n, p, aspect)), shape(a))
    assert.deepEqual(shape(planOf(n, p, aspect, { state: () => 'working' })), shape(a))
    assert.deepEqual(shape(planOf(n, p, aspect, { state: () => 'idle' })), shape(a))
  }
})

test('aspect buckets: the nearest in log space, with hysteresis; a ratio that is not a number keeps the last one', () => {
  assert.equal(aspectBucket(1.78), 1.9)
  assert.equal(aspectBucket(1.0), 1.1)
  assert.equal(aspectBucket(0.95), 0.9)
  assert.equal(aspectBucket(5), 2.8)
  assert.equal(aspectBucket(0.1), 0.75)
  for (const a of ASPECTS) assert.equal(aspectBucket(a), a)
  assert.equal(aspectBucket(NaN), 1.78)
  assert.equal(aspectBucket(Infinity, 1.6), 1.6)
  assert.equal(aspectBucket(0, 1.1), 1.1)
  // it stays where it is until the new one is closer by more than 0.05 (log)
  const mid = Math.sqrt(1.6 * 1.9)
  assert.equal(aspectBucket(mid * 1.02, 1.6), 1.6)
  assert.equal(aspectBucket(mid * 0.98, 1.9), 1.9)
  assert.equal(aspectBucket(mid * 1.1, 1.6), 1.9)
  assert.equal(aspectBucket(mid * 0.9, 1.9), 1.6)
  assert.equal(aspectBucket(mid * 1.02), 1.9)
})

test('projections: the isometric offices project exactly as before, the plan office is flat (a tile is T px, z lifts)', () => {
  for (const size of ['compact', 'large']) {
    const layout = layoutScene(teamModel(9, 2, { size }))
    assert.ok(!layout.plan)
    for (const [x, y, z] of [[0, 0, 0], [3.5, 2.25, 9], [layout.X ?? 6, layout.Y ?? 7, 22]]) assert.deepEqual(project(layout, x, y, z), projectAt(layout.origin.ox, layout.origin.oy, x, y, z))
    assert.deepEqual(projOf(layout).project(1, 2, 3), projectAt(layout.origin.ox, layout.origin.oy, 1, 2, 3))
    assert.equal(spanPx(layout), 16)
    assert.equal(projOf(layout).depth(2, 3), 5)
  }
  const plan = planOf(14, 2, 1.78)
  const { ox, oy } = plan.origin
  assert.deepEqual(project(plan, 3, 4, 9), [ox + 3 * T, oy + 4 * T - 9])
  assert.equal(spanPx(plan), T)
  assert.equal(projOf(plan).depth(2, 3), 3)
  assert.equal(plan.W, Math.ceil(plan.X * T) + 2 * 6)
  assert.ok(plan.X > 2 * OUTER_T)
})

test('the plan office is only for officeSize plan: compact, large and the classic art keep their own layouts; the layout survives an empty team', () => {
  assert.ok(!layoutScene(teamModel(5, 1, { size: 'large' })).plan)
  assert.ok(!layoutScene(teamModel(5, 1, { size: 'compact' })).plan)
  const model = { ...teamModel(5, 1), classic: true }
  assert.ok(!layoutScene(model).plan)
  const empty = planOf(0, 0, 1.78)
  assert.equal(empty.pods.length, 0)
  assert.ok(empty.lounge.spots.length >= placesFor(0))
})
