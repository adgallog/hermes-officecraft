// The plan office's picture (src/scene/plan/): the frame is the same bytes every time, has no hole, is darker at night, the pixels the base records for the painter's order are
// real, and a frame does not cost much more than the large isometric office's.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DECOR_OFF, buildBase, drawScene, layoutScene, toSceneModel } from '../../src/scene/index.js'

const NOW = 1_800_000_000_000
const STATES = ['working', 'idle', 'idle', 'queued', 'idle', 'working', 'idle', 'idle', 'new', 'idle', 'waiting']
const BOARDS = ['alpha', 'beta', 'gamma', 'delta']

function scene(n, p, { size = 'plan', night = false, aspect = 1.78 } = {}) {
  const slugs = BOARDS.slice(0, p)
  const boards = slugs.map(slug => ({ slug, counts: { todo: 2, running: 1, done: 3 }, total: 6, blocked: [] }))
  const agents = Array.from({ length: n }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: STATES[i % STATES.length], home: p && i % 5 !== 4 ? slugs[i % p] : null, description: '', lastActivityMs: 1, officeMeta: {} }))
  const model = toSceneModel({ agents, boards, ops: null }, { nowMs: NOW, night, decor: DECOR_OFF, officeSize: size })
  model.markers = false
  const layout = layoutScene(model, { aspect })
  return { model, layout, base: buildBase(layout, model) }
}

const luminance = d => {
  let s = 0
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
  return s / (d.length / 4)
}

test('a plan frame is deterministic: two draws of the same room are the same bytes, and a frame is never the base itself', () => {
  for (const night of [false, true]) {
    const { model, layout, base } = scene(14, 2, { night })
    const a = drawScene(layout, base, model, 0)
    const b = drawScene(layout, base, model, 0)
    assert.equal(a.W, layout.W)
    assert.equal(a.H, layout.H)
    assert.equal(a.d.length, layout.W * layout.H * 4)
    assert.deepEqual(a.d, b.d)
    assert.notEqual(a.d, b.d)
    assert.notEqual(a.d, base.d)
    const again = scene(14, 2, { night })
    assert.deepEqual(drawScene(again.layout, again.base, again.model, 0).d, a.d, 'the base is a pure function of the room')
  }
})

test('the page\'s reuse contract holds for the plan office: the same buffer for a size, overwritten whole', () => {
  const s = scene(9, 2)
  const first = drawScene(s.layout, s.base, s.model, 0, { reuse: true })
  assert.equal(drawScene(s.layout, s.base, s.model, 1, { reuse: true }).d, first.d)
  const plain = drawScene(s.layout, s.base, s.model, 1)
  assert.deepEqual(first.d, plain.d)
})

test('no pixel of the picture is transparent (the outer walls and the ground round them are drawn too), for every size of team and aspect', () => {
  for (const [n, p, aspect] of [[0, 0, 1.78], [3, 1, 0.9], [14, 2, 1.78], [25, 4, 2.3], [40, 4, 1.1]]) {
    for (const night of [false, true]) {
      const { model, layout, base } = scene(n, p, { night, aspect })
      for (const buf of [base.d, drawScene(layout, base, model, 0).d]) {
        for (let i = 3; i < buf.length; i += 4) if (buf[i] !== 255) assert.fail(`n=${n} boards=${p} aspect=${aspect}: a transparent pixel at ${((i - 3) / 4) % layout.W}, ${Math.floor((i - 3) / 4 / layout.W)}`)
      }
    }
  }
})

test('the night is darker than the day', () => {
  const day = scene(14, 2)
  const night = scene(14, 2, { night: true })
  const d = luminance(drawScene(day.layout, day.base, day.model, 0).d)
  const n = luminance(drawScene(night.layout, night.base, night.model, 0).d)
  assert.ok(n < d * 0.8, `night ${n.toFixed(1)} < day ${d.toFixed(1)}`)
})

test('the pieces the base records are real: every pixel in bounds, sorted, and ordered by depth; a bot sits behind the desk in front of it', () => {
  const { layout, base } = scene(14, 2)
  const total = layout.W * layout.H
  assert.ok(base.occ.length > layout.walls.length)
  let last = -Infinity
  for (const o of base.occ) {
    assert.ok(o.depth >= last - 1e-9, 'painter\'s order')
    last = o.depth
    assert.ok(o.idx.length > 0)
    for (let i = 0; i < o.idx.length; i++) {
      assert.ok(o.idx[i] >= 0 && o.idx[i] < total, 'in bounds')
      if (i) assert.ok(o.idx[i] > o.idx[i - 1], 'sorted, no duplicate')
    }
    assert.ok(o.x0 >= 0 && o.x1 <= layout.W && o.y0 >= 0 && o.y1 <= layout.H)
    for (let c = Math.floor(o.x0 / 64); c <= Math.floor((o.x1 - 1) / 64); c++) assert.ok(base.cols[c].includes(base.occ.indexOf(o)))
  }
  // the desk of a seated bot is given back over the bot: its pixels in the frame are the base's
  const { model } = scene(14, 2)
  const frame = drawScene(layout, base, model, 0)
  const seat = layout.pods[0].seats.find(s => s.agent)
  const desk = base.occ.find(o => o.depth === seat.y + 0.2 + 1.1)
  assert.ok(desk, 'the desk of the seat is a recorded piece')
  let same = 0
  for (const i of desk.idx) if (frame.d[i * 4] === base.d[i * 4] && frame.d[i * 4 + 1] === base.d[i * 4 + 1] && frame.d[i * 4 + 2] === base.d[i * 4 + 2]) same++
  assert.ok(desk.idx.length - same <= 4, 'nothing of the desk is under a bot (but the 2 x 1 px LED of its screen, drawn per frame)')
})

test('the plan dispatch leaves the isometric offices alone: a large office is still built and drawn by the isometric code', () => {
  const large = scene(9, 2, { size: 'large' })
  assert.ok(!large.layout.plan)
  assert.ok(!('occ' in large.base))
})

test('cost: a 40-bot plan frame takes at most 1.5 times a 40-bot large isometric one (measured here, relative)', () => {
  const plan = scene(40, 4)
  const iso = scene(40, 4, { size: 'large' })
  const time = s => {
    for (let i = 0; i < 2; i++) drawScene(s.layout, s.base, s.model, i, { reuse: true })   // warm up
    const t = []
    for (let i = 0; i < 9; i++) { const t0 = process.hrtime.bigint(); drawScene(s.layout, s.base, s.model, i, { reuse: true }); t.push(Number(process.hrtime.bigint() - t0) / 1e6) }
    t.sort((a, b) => a - b)
    return t[Math.floor(t.length / 2)]
  }
  const p = time(plan)
  const i = time(iso)
  assert.ok(p <= i * 1.5, `plan ${p.toFixed(1)} ms vs large ${i.toFixed(1)} ms`)
})
