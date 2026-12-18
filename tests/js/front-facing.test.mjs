// The large office: a bot that sits or stands still always faces the camera (it only turns its back while it walks), which asks for one-sided desks and
// for places on the far side of what they use. The compact office is what it was: its pixels are pinned by the digests of perf-scene-cost /
// perf-scene-reuse / scene-island-labels.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { TD } from '../../src/scene/constants.js'
import { BLOCKS, DECOR_OFF, buildBase, drawScene, layoutScene, restingFacing, roomStep, toSceneModel } from '../../src/scene/index.js'
import { alongRoute } from '../../src/scene/wander.js'
import { ZONE_PLAN } from '../../src/scene/zones.js'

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


test('restingFacing: the large office always looks at the camera, the compact one keeps what its places say', () => {
  assert.equal(restingFacing({ large: true }, 'back'), 'front')
  assert.equal(restingFacing({ large: true }, 'front'), 'front')
  assert.equal(restingFacing({}, 'back'), 'back')
  assert.equal(restingFacing(null, 'back'), 'back')
  assert.equal(restingFacing({}, 'front'), 'front')
})

test('large: every place of every kind of block faces the camera, and every desk is a one-sided desk behind which the bot sits', () => {
  const kinds = new Set()
  for (const [n, p] of [[14, 2], [40, 3], [40, 1]]) {
    const { layout } = team(n, p, { state: () => 'idle' })
    for (const sp of layout.lounge.spots) { assert.equal(sp.facing, 'front', `${sp.id} faces the camera`); kinds.add(sp.kind) }
    for (const s of layout.lounge.seats) assert.equal(s.facing, 'front', `${s.agent.name} on ${s.spot}`)
    for (const pod of layout.pods) for (const s of pod.seats) assert.equal(s.row, 0, 'one-sided: no seat on the near side of a desk')
  }
  assert.deepEqual([...kinds].sort(), ['arm', 'bean', 'coffee', 'console', 'foosball', 'lib', 'meet', 'sofa', 'table'], 'every kind of place is in the large office')
  // every block the zones are made of is a front version, and each of its places faces the camera
  for (const kind of Object.values(ZONE_PLAN).flat()) for (const sp of BLOCKS[kind].spots) assert.equal(sp.facing, 'front', `${kind}`)
})

test('the compact office keeps its back-facing places and its two-sided islands', () => {
  const { layout } = team(14, 2, { size: 'compact', state: () => 'idle' })
  assert.equal(layout.large, undefined)
  assert.ok(layout.lounge.spots.some(s => s.facing === 'back'))
  assert.ok(layout.pods.some(p => p.seats.some(s => s.row === 1)))
  assert.ok(layout.pods.every(p => p.strips === 1 && p.d === TD))
})

test('large: whoever is not walking faces the camera at every instant; a walker turns its back going towards -x or -y', () => {
  const { model, layout } = team(30, 3, { state: i => (i % 7 === 0 ? 'working' : 'idle') })
  let state = null
  const seen = { front: 0, back: 0 }
  let checked = 0
  const t0 = Math.floor(NOW / 105_000) * 105_000
  for (let t = t0; t < t0 + 150_000; t += 1000) {
    const r = roomStep(state, { agents: model.agents, layout, nowMs: t })
    state = r.state
    for (const p of r.res.bots.values()) {
      if (!p.walking) assert.equal(p.facing, 'front', `${p.name} at rest at ${t - t0} ms`)
      else seen[p.facing]++
    }
    for (const s of r.eff.lounge.seats) if (!s.walking) assert.equal(s.facing, 'front', `${s.agent.name} on ${s.spot}`)
    // the face of a walker is the way it goes: a tenth of a second later it is at +x / +y of where it was (front) or at -x / -y (back)
    const later = roomStep(r.state, { agents: model.agents, layout, nowMs: t + 100 })
    for (const w of r.res.walkers) {
      const u = later.res.bots.get(w.name)
      if (!u.walking || u.facing !== w.facing) continue
      const d = (u.x - w.x) + (u.y - w.y)
      if (Math.abs(d) < 0.05) continue
      assert.equal(w.facing, d > 0 ? 'front' : 'back', `${w.name} at ${t - t0} ms`)
      checked++
    }
  }
  assert.ok(seen.back > 0 && seen.front > 0, `walkers show both faces: ${JSON.stringify(seen)}`)
  assert.ok(checked > 20, `${checked} walkers checked`)
})

test('a walker\'s facing follows its way: +x / +y towards the camera, -x / -y away from it (alongRoute)', () => {
  const route = { pts: [[10, 10], [13, 10], [13, 7]], len: 6 }
  const a = alongRoute({ ...route, cum: [0, 3, 6] }, 1)
  const b = alongRoute({ ...route, cum: [0, 3, 6] }, 4.5)
  assert.ok(a.dx + a.dy > 0, 'going +x: front')
  assert.ok(b.dx + b.dy < 0, 'going -y: back')
})

/* ---------- the desks ---------- */

test('large: a long team sits in several strips of one-sided desks, one behind the other, and everybody has a desk of their own', () => {
  const { layout } = team(40, 1, { state: () => 'working' })
  const pod = layout.pods[0]
  assert.ok(pod.strips >= 2 && pod.d > TD, 'the island has more than one strip')
  assert.ok(pod.cols <= 8, 'a strip is at most 8 seats long')
  const at = new Set(pod.seats.map(s => `${s.x.toFixed(2)},${s.y.toFixed(2)}`))
  assert.equal(at.size, pod.seats.length, 'no two seats on the same spot')
  const owners = pod.seats.filter(s => s.owner).length
  assert.equal(owners, pod.members.length)
  for (const s of pod.seats) assert.ok(s.y > 0.9 && s.y < layout.Y - 0.6 && s.x > 0.9 && s.x < layout.X - 0.6, 'inside the room')
  for (const [i, s] of pod.seats.entries()) assert.equal(s.strip, Math.floor(i / pod.cols))
})

test('large: the pile of folders lies on a one-sided desk (a bot with several cards), where the camera sees it', () => {
  const states = () => 'working'
  const a = team(6, 1, { state: states, cards: 3 })
  const b = team(6, 1, { state: states, cards: 0 })
  assert.deepEqual([a.layout.W, a.layout.H], [b.layout.W, b.layout.H])
  const pa = drawScene(a.layout, buildBase(a.layout, a.model), a.model, 0).d
  const pb = drawScene(b.layout, buildBase(b.layout, b.model), b.model, 0).d
  let diff = 0
  for (let i = 0; i < pa.length; i += 4) if (pa[i] !== pb[i] || pa[i + 1] !== pb[i + 1] || pa[i + 2] !== pb[i + 2]) diff++
  assert.ok(diff > 40, `${diff} pixels differ: the piles are drawn`)
})
