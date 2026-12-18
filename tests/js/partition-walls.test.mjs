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
  const wide = team(70, 8).layout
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

/* ---------- the doorways are walkable, the reading chairs are entered from the front ---------- */

test('every doorway has at least 2 straight-through rows of free cells (0 to 8 boards, 0 to 70 bots, two and four zones a row)', () => {
  let rooms = 0
  const cols = new Set()
  for (const p of [0, 1, 2, 3, 5, 8]) {
    for (const n of [0, 5, 14, 27, 33, 40, 55, 70]) {
      const { layout } = team(n, p, { state: () => 'idle' })
      cols.add(layout.zones.filter(z => z.row === 0).length)
      const g = gridOf(layout)
      const free = (x, y) => { const i = Math.floor(x / 0.5); const j = Math.floor(y / 0.5); return i >= 0 && j >= 0 && i < g.nx && j < g.ny && !g.blocked[j * g.nx + i] }
      for (const [run, list] of Map.groupBy(layout.partitions, w => w.run)) {
        const alongX = run.endsWith('north')
        const ends = list.map(w => (alongX ? [w.x, w.x + w.w] : [w.y, w.y + w.d])).sort((u, v) => u[0] - v[0])
        let gap = null
        for (let i = 1; i < ends.length; i++) if (!gap || ends[i][0] - ends[i - 1][1] > gap[1] - gap[0]) gap = [ends[i - 1][1], ends[i][0]]
        const w0 = list[0]
        const line = alongX ? w0.y + w0.d / 2 : w0.x + w0.w / 2   // where the wall stands
        let straight = 0
        for (let a = gap[0] + 0.25; a < gap[1]; a += 0.5) {
          // the cells before, in and after the wall in line with this row (or column) of the doorway
          const ok = [-0.5, 0, 0.5].every(d => (alongX ? free(a, line + d) : free(line + d, a)))
          if (ok) straight++
        }
        assert.ok(straight >= 2, `${p} boards, ${n} bots: ${run} has ${straight} straight rows`)
      }
      rooms++
    }
  }
  assert.ok(rooms >= 40 && cols.has(2) && cols.has(4), 'both sizes of room are covered')
})

test('large: a reading chair is entered from the front, never from the slot between the shelf and the chairs', () => {
  for (const [n, p] of [[14, 2], [27, 3], [40, 3], [40, 8], [55, 8]]) {
    const { layout } = team(n, p, { state: () => 'idle' })
    const g = gridOf(layout)
    let seen = 0
    for (const b of layout.lounge.blocks.filter(q => q.kind === 'libF')) {
      for (const id of b.spots) {
        const sp = layout.lounge.spots.find(q => q.id === id)
        const c = accessOf(g, sp.x, sp.y)
        const cy = (Math.floor(c / g.nx) + 0.5) * 0.5
        assert.ok(!(cy > b.y + 0.65 && cy < b.y + 1.0), `${n} bots, ${p} boards: ${id} is entered at y ${cy}, behind its chair`)
        seen++
      }
    }
    assert.ok(seen > 0)
  }
})
