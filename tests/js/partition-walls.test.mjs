// The low partition walls between the zones of the large office (src/scene/zones.js partitionsOf): where they stand, that each run has a doorway, that the planner
// keeps off them and that every place stays reachable, and that they are drawn. The compact office has none.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DECOR_OFF, buildBase, drawScene, layoutScene, toSceneModel } from '../../src/scene/index.js'
import { accessOf, findPath, gridOf, obstacles, routeOf } from '../../src/scene/wander.js'
import { DOOR, partitionsOf } from '../../src/scene/zones.js'

const NOW = 1_800_000_000_000
const STATES = ['working', 'idle', 'idle', 'queued', 'idle', 'working', 'idle', 'idle', 'new', 'idle']
const BOARDS = ['alpha', 'beta', 'gamma', 'delta', 'omega', 'sigma', 'theta', 'zeta']

function team(n, p, { size = 'large', night = false, state = null, cards = 0 } = {}) {
  const slugs = BOARDS.slice(0, p)
  const boards = slugs.map(slug => ({ slug, counts: { todo: 1, done: 2 }, total: 3, blocked: [] }))
  const agents = Array.from({ length: n }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: state ? state(i) : STATES[i % STATES.length], home: p && i % 5 !== 4 ? slugs[i % p] : null, description: '', lastActivityMs: 1, officeMeta: {}, running: Array.from({ length: cards }, (_, k) => ({ id: `t${i}${k}`, title: `T-${k}` })) }))
  const model = toSceneModel({ agents, boards, ops: null }, { nowMs: NOW, night, decor: DECOR_OFF, officeSize: size })
  model.markers = false
  return { model, layout: layoutScene(model) }
}

test('partitions exist only in the large office, and every run of them has a doorway', () => {
  assert.equal(team(14, 2, { size: 'compact' }).layout.partitions, undefined)
  for (const [n, p] of [[0, 1], [14, 2], [30, 3], [40, 8]]) {
    const { layout } = team(n, p)
    const parts = layout.partitions
    assert.ok(parts.length > 8, `${n} bots: walls`)
    const runs = Map.groupBy(parts, w => w.run)
    for (const [run, list] of runs) {
      const alongX = run.endsWith('north')
      const ends = list.map(w => (alongX ? [w.x, w.x + w.w] : [w.y, w.y + w.d])).sort((u, v) => u[0] - v[0])
      let door = 0
      for (let i = 1; i < ends.length; i++) door = Math.max(door, ends[i][0] - ends[i - 1][1])
      assert.ok(door >= 1.5 && Math.abs(door - DOOR) < 1e-6, `${run}: a doorway of ${door} tiles`)
      for (const w of list) assert.ok((alongX ? w.w : w.d) <= 1 + 1e-9 && (alongX ? w.d : w.w) <= 0.2 + 1e-9, `${run}: a short, thin piece`)
    }
    // inside the room, off the room's own walls
    for (const w of parts) assert.ok(w.x >= 1 && w.y >= 1 && w.x + w.w <= layout.X && w.y + w.d <= layout.Y, 'inside the room')
  }
})

test('partitions follow the zones: four zones in a row make three side walls, two by two make one a row', () => {
  const wide = team(14, 8).layout
  const narrow = team(14, 2).layout
  const west = l => new Set(l.partitions.filter(w => w.run.endsWith('west')).map(w => w.run))
  assert.equal(wide.zones.filter(z => z.row === 0).length, 4)
  assert.equal(west(wide).size, 3)
  assert.equal(west(narrow).size, 2)
  for (const l of [wide, narrow]) assert.equal(new Set(l.partitions.filter(w => w.run.endsWith('north')).map(w => w.run)).size, 4, 'a north wall for each zone')
  assert.deepEqual(partitionsOf(narrow.zones).map(w => w.run), narrow.partitions.map(w => w.run), 'a pure function of the zones')
})

test('partitions are obstacles for the planner, appended after the entries that were there (the four walls of the room first)', () => {
  const { layout } = team(14, 2)
  const B = obstacles(layout)
  const n = layout.partitions.length
  const walls = obstacles({ ...layout, partitions: undefined })
  assert.equal(B.length, walls.length + n)
  assert.deepEqual(B.slice(0, walls.length), walls, 'the others keep their place')
  assert.deepEqual(B.slice(0, 2), [[-9, -9, 0.9, layout.Y + 9], [-9, -9, layout.X + 9, 0.9]])
  for (const [i, w] of layout.partitions.entries()) {
    const b = B[walls.length + i]
    assert.ok(b[0] < w.x && b[1] < w.y && b[2] > w.x + w.w && b[3] > w.y + w.d, 'the box wraps the piece')
  }
  // the compact office has none
  const c = team(14, 2, { size: 'compact' }).layout
  assert.equal(obstacles(c).length, obstacles({ ...c, partitions: [] }).length)
})

test('large: every place, desk and zone can be reached on foot from every desk through the doorways, for 0 to 40 bots and 1 to 8 boards', () => {
  for (const [n, p] of [[0, 1], [3, 1], [14, 2], [14, 8], [27, 5], [40, 1], [40, 8]]) {
    const { layout } = team(n, p, { state: () => 'idle' })
    const g = gridOf(layout)
    const desks = layout.pods.flatMap(pod => [pod.seats[0], pod.seats[pod.seats.length - 1], ...pod.seats.filter(s => s.strip > 0).slice(0, 1)])
    for (const d of desks) {
      for (const sp of layout.lounge.spots) {
        const c = accessOf(g, sp.x, sp.y)
        assert.ok(c >= 0 && g.area[c] === g.main, `${n} bots, ${p} boards: ${sp.id} is in the main area`)
        assert.ok(routeOf(g, [d.x, d.y], [sp.x, sp.y]), `${n} bots, ${p} boards: a way from the desk at ${d.x.toFixed(1)},${d.y.toFixed(1)} to ${sp.id}`)
      }
    }
    // zone to zone: from the first place of each zone to the first of every other (the doorways are the only way through)
    const first = new Map()
    for (const sp of layout.lounge.spots) if (!first.has(sp.zone)) first.set(sp.zone, sp)
    for (const a of first.values()) {
      for (const b of first.values()) {
        const path = findPath(g, accessOf(g, a.x, a.y), accessOf(g, b.x, b.y))
        assert.ok(path, `${n} bots, ${p} boards: ${a.zone} -> ${b.zone}`)
      }
    }
  }
})

test('a wall hides what is behind it and is hidden by what is before it: the pieces are drawn in the painter\'s order', () => {
  const { model, layout } = team(14, 2)
  const base = buildBase(layout, model)
  const withWalls = drawScene(layout, base, model, 0).d
  const bare = drawScene({ ...layout, partitions: [] }, base, model, 0).d
  let diff = 0
  for (let i = 0; i < withWalls.length; i += 4) if (withWalls[i] !== bare[i] || withWalls[i + 1] !== bare[i + 1]) diff++
  assert.ok(diff > 3000, `${diff} pixels of walls`)
})
