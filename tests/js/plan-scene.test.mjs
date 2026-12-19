// The plan office in the page (phase 3): the anchors of the labels and the hit boxes lie where the bots are drawn, the labels do not collide, the bots walk on real paths and face the
// way they walk, the zones and the hotspots are in the room, the camera fills the pane, and the game layer's pieces are drawn.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DECOR_OFF, ZONE_IDS, planBaseKey, anchors, boardAnchors, buildBase, decorMap, dimOf, drawScene, hotspots, islandSpots, layoutScene, overlappingPairs, placeLabels, project, solidRects, spriteBoxes, toSceneModel, wanderStep, withMotion } from '../../src/scene/index.js'
import { fitScale } from '../../src/scene/fit.js'
import { chooseView } from '../../src/core/hud.js'
import { carryOver, geometrySig, roomStep } from '../../src/scene/room.js'
import { BLOCK_MS, findPath, gridOf } from '../../src/scene/wander.js'
import { ASPECTS, T } from '../../src/scene/plan/constants.js'
import { aspectBucket } from '../../src/scene/plan/aspect.js'
import { spanPx } from '../../src/scene/proj.js'

const NOW = 1_800_000_000_000
const STATES = ['working', 'idle', 'idle', 'queued', 'idle', 'working', 'idle', 'idle', 'new', 'waiting']
const BOARDS = ['alpha', 'beta', 'gamma', 'delta']
const T0 = Math.floor(NOW / BLOCK_MS) * BLOCK_MS

function model(n, p, { size = 'plan', night = false, decor = DECOR_OFF, ops = null } = {}) {
  const slugs = BOARDS.slice(0, p)
  const boards = slugs.map(slug => ({ slug, counts: { todo: 1, running: 1, done: 2 }, total: 4, done: 2, blocked: [] }))
  const agents = Array.from({ length: n }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: STATES[i % STATES.length], home: p && i % 5 !== 4 ? slugs[i % p] : null, description: '', lastActivityMs: 1, officeMeta: {}, cards: i % 4 }))
  const m = toSceneModel({ agents, boards, ops }, { nowMs: NOW, night, decor, officeSize: size })
  m.markers = false
  return m
}
const planOf = (n, p, aspect, o) => { const m = model(n, p, o); return { m, layout: layoutScene(m, { aspect }) } }

/** The room as the page shows it, `s` seconds into a block: walkers set apart (the planner is stepped each second, as the page's ticks do). */
function roomAt(m, layout, seconds, night = false) {
  let prev = null
  let res = null
  for (let s = 0; s <= seconds; s++) { res = wanderStep(m.agents, layout, T0 + s * 1000, prev, { night }); prev = res.prev }
  return { res, eff: withMotion(layout, res) }
}

test('the anchors, the boxes of the bots, the board spots and the hotspots lie inside the picture and where the bots are drawn', () => {
  for (const [n, p, aspect] of [[3, 1, 1.1], [14, 2, 1.9], [14, 3, 1.33], [40, 4, 1.6], [25, 2, 2.3]]) {
    const { m, layout } = planOf(n, p, aspect)
    const { W, H } = layout
    for (const room of [layout, roomAt(m, layout, 40).eff]) {
      const at = anchors(room)
      assert.equal(at.length, room.pods.reduce((k, q) => k + q.seats.filter(s => s.agent).length, 0) + room.lounge.seats.length)
      for (const a of at) {
        assert.ok(a.sx > 0 && a.sx < W && a.sy > 0 && a.sy < H, `${n}/${aspect}: ${a.name} anchor`)
        assert.equal(a.below, false, 'the plan office looks down the screen: every label hangs above its bot')
      }
      for (const b of spriteBoxes(room, { art: true, marker: false })) assert.ok(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= W && b.y1 <= H, `${n}/${aspect}: ${b.name} box ${JSON.stringify(b)}`)
      for (const sp of hotspots(room, m)) assert.ok(sp.rect.x >= 0 && sp.rect.y >= 0 && sp.rect.x + sp.rect.w <= W && sp.rect.y + sp.rect.h <= H, `${n}/${aspect}: ${sp.id}`)
    }
    // a bot at a desk is boxed where the base draws it: the box contains the screen point of its seat
    const boxes = new Map(spriteBoxes(layout, { art: true, marker: false }).map(b => [b.name, b]))
    for (const q of layout.pods) for (const s of q.seats) {
      if (!s.agent) continue
      const [x, y] = project(layout, s.x, s.y, 9 + 6)   // the sitting bot's body, a hand above the seat
      const b = boxes.get(s.agent.name)
      assert.ok(x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1, `${s.agent.name} is boxed at its seat`)
    }
    for (const b of boardAnchors(layout)) {
      assert.equal(b.slope, 0)
      for (const [x, y] of [[b.sx, b.sy], [b.wx, b.wy]]) assert.ok(x > 0 && x < W && y > 0 && y < H)
      assert.deepEqual(islandSpots(b).map(sp => sp.slope), [0, 0])
    }
  }
})

test('hotspots: the boards, the breaker box, the pigeon-holes, the night-shift board and your desk, each on its own piece', () => {
  for (const aspect of ASPECTS) {
    const { m, layout } = planOf(14, 3, aspect)
    const spots = hotspots(layout, m)
    const ids = spots.map(s => s.id)
    assert.equal(new Set(ids).size, ids.length)
    for (const id of ['gateway', 'mail', 'crons', 'desk', ...layout.pods.map(p => `board:${p.b.slug}`)]) assert.ok(ids.includes(id), `${aspect}: ${id}`)
    for (const s of spots) assert.ok(typeof s.factKey === 'string' && s.rect.w >= 14 && s.rect.h >= 14)
    // a zone of the scene never lies on another: no two hotspots coincide
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i].rect
      const b = spots[j].rect
      assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, `${aspect}: ${spots[i].id} and ${spots[j].id} overlap`)
    }
  }
})

test('the bots walk on real paths: for two minutes, nobody is inside a wall or a piece of furniture, and everyone is home at the end of the block', () => {
  for (const [n, p, aspect] of [[14, 2, 1.9], [14, 3, 1.33], [40, 4, 1.6]]) {
    const { m, layout } = planOf(n, p, aspect)
    let prev = null
    let walks = 0
    const places = [...layout.lounge.spots.map(s => [s.x, s.y]), ...layout.pods.flatMap(q => q.seats.map(s => [s.x, s.y]))]
    for (let s = 0; s <= 120; s++) {
      const r = wanderStep(m.agents, layout, T0 + s * 1000, prev, { night: false })
      prev = r.prev
      if (s === BLOCK_MS / 1000 - 1) {   // the last second of the block
        assert.equal(r.walkers.length, 0, `${n}/${aspect}: everybody is home before the block ends`)
        const seats = new Map(layout.lounge.seats.map(q => [q.agent.name, q.spot]))
        for (const [name, b] of r.bots) if (b.at === 'lounge') assert.equal(b.spot, seats.get(name), `${n}/${aspect}: ${name} is on its own place`)
      }
      for (const w of r.walkers) {
        walks++
        // a walk starts on a seat and ends on one: the bot is then at the foot of the piece it sits at (the chair, the sofa), the only places where it is allowed to be in a box
        if (places.some(([x, y]) => Math.hypot(w.x - x, w.y - y) < 0.75)) continue
        for (const b of layout.obstacles) assert.ok(!(w.x > b[0] + 0.02 && w.x < b[2] - 0.02 && w.y > b[1] + 0.02 && w.y < b[3] - 0.02), `${n}/${aspect}: ${w.name} walks inside a box at ${w.x.toFixed(2)},${w.y.toFixed(2)} (t=${s})`)
        assert.ok(w.x > 0 && w.x < layout.X && w.y > 0 && w.y < layout.Y)
      }
    }
    assert.ok(walks > 0, `${n}/${aspect}: somebody walked`)
  }
})

test('a bot shows its back only when it walks up the screen, and its front in every other case', () => {
  const { m, layout } = planOf(14, 3, 1.9)
  let prev = null
  const track = new Map()
  let back = 0
  let front = 0
  for (let s = 0; s <= 240; s++) {
    const r = wanderStep(m.agents, layout, T0 + s * 1000, prev, { night: false })
    prev = r.prev
    for (const w of r.walkers) {
      const was = track.get(w.name)
      if (was && was.t === s - 1) {
        const dy = w.y - was.y
        const dx = w.x - was.x
        if (w.facing === 'back') { back++; assert.ok(dy <= 0.05 || was.dy <= 0.05, `${w.name} turns its back while it walks down (dy ${dy.toFixed(2)})`) }
        else {
          front++
          if (dy < -0.8 && -dy >= 2 * Math.abs(dx) && was.dy < -0.8) assert.fail(`${w.name} shows its front while it walks up (dy ${dy.toFixed(2)}, dx ${dx.toFixed(2)})`)
        }
        track.set(w.name, { t: s, x: w.x, y: w.y, dy })
      } else track.set(w.name, { t: s, x: w.x, y: w.y, dy: 0 })
    }
    for (const b of r.bots.values()) if (!b.walking) assert.equal(b.facing, 'front', `${b.name} at rest faces the camera`)
  }
  assert.ok(back > 0 && front > 0, `both facings were seen (${back} back, ${front} front)`)
})

/** The overlaps of the labels of a scene at scale 1, each label 70 x 18, each zone label 58 x 16 (the page measures the real ones). */
function overlapsOf(layout, m, eff) {
  const sprites = spriteBoxes(eff, { art: true, marker: false })
  const frac = decorMap(layout, buildBase(layout, m).d)
  const solids = solidRects(layout)
  const agents = anchors(eff).map(a => ({ name: a.name, w: 70, h: 18, state: m.agents.find(x => x.name === a.name).state, selected: false, dot: false }))
  const bas = new Map(boardAnchors(layout).map(b => [b.slug, b]))
  const islands = layout.pods.map(p => ({ key: p.b.slug, sizes: [{ w: 74, h: 18, mode: 'full', min: 40 }, { w: 36, h: 18, mode: 'short' }, { w: 16, h: 16, mode: 'dot' }], spots: islandSpots(bas.get(p.b.slug)) }))
  const tile = spanPx(layout)
  const lab = layout.plan ? new Map(layout.zones.map(z => [z.id, z])) : null
  if (lab) {
    for (const id of ZONE_IDS) {
      const z = lab.get(id)
      const [x, y] = project(layout, z.label.x, z.label.y, 0)
      const [x2, y2] = project(layout, z.label.x, z.y0 + z.d - 1.0, 0)
      islands.push({ key: `zone:${id}`, sizes: [{ w: 58, h: 16, mode: 'full', min: 40 }, { w: 16, h: 16, mode: 'dot' }], spots: [{ a: [x, y], span: z.label.span * tile, kind: 'floor', slope: 0 }, { a: [x2, y2], span: z.label.span * tile, kind: 'floor', slope: 0, drop: [-40, -4] }] })
    }
  }
  const res = placeLabels({ agents, islands, sprites, frac, solids, S: 1, size: { w: layout.W, h: layout.H } })
  const rects = res.placed.map(r => ({ ...r, key: r.key }))
  return { pairs: overlappingPairs(rects).length, folded: [...res.agents.values()].filter(a => a.folded).length, n: agents.length }
}

test('the labels of the plan office collide no more than the ones of the large isometric office (same team), and most agents keep their full label', () => {
  for (const [n, p, aspect] of [[14, 3, 1.9], [14, 3, 1.33], [25, 3, 1.6], [40, 4, 1.9]]) {
    const plan = planOf(n, p, aspect)
    const iso = { m: model(n, p, { size: 'large' }) }
    iso.layout = layoutScene(iso.m)
    const a = overlapsOf(plan.layout, plan.m, roomAt(plan.m, plan.layout, 40).eff)
    const b = overlapsOf(iso.layout, iso.m, iso.layout)
    assert.ok(a.pairs <= b.pairs, `${n}/${aspect}: ${a.pairs} overlapping pairs on the plan, ${b.pairs} on the large office`)
    assert.ok(a.folded <= Math.ceil(a.n * 0.35), `${n}/${aspect}: ${a.folded} of ${a.n} labels folded into their dot`)
  }
})

test('another aspect is another room plan: the geometry signature changes, and a bot keeps its place (the ids are the same in every plan)', () => {
  const a = planOf(14, 3, 1.9)
  const b = planOf(14, 3, 1.33)
  assert.notEqual(a.layout.planKey, b.layout.planKey)
  assert.notEqual(geometrySig(a.layout), geometrySig(b.layout))
  assert.equal(geometrySig(a.layout), geometrySig(planOf(14, 3, 1.9).layout), 'the same plan gives the same signature')
  const state = roomStep(null, { agents: a.m.agents, layout: a.layout, nowMs: T0 + 20_000, night: false })
  const carried = carryOver(state.state.prev, b.layout)
  const have = new Set(b.layout.lounge.spots.map(s => s.id))
  for (const [name, bot] of state.state.prev.bots) {
    if (bot.at === 'lounge' && !bot.walk) { assert.ok(carried.bots.has(name)); assert.equal(carried.bots.get(name).spot, bot.spot); assert.ok(have.has(bot.spot)) }
  }
  // the room goes on in the new plan from where it was: no bot is lost
  const next = roomStep({ ...state.state, sig: geometrySig(a.layout) }, { agents: a.m.agents, layout: b.layout, nowMs: T0 + 21_000, night: false })
  assert.equal(next.res.bots.size, a.m.agents.length)
})

test('the page buckets the shape of its pane (with hysteresis) and the plan fills it', () => {
  let prev = null
  let jumps = 0
  for (let w = 1000; w <= 1400; w += 5) {
    const next = aspectBucket(w / 700, prev)
    if (prev != null && next !== prev) jumps++
    prev = next
  }
  assert.ok(jumps <= 2, `a window dragged across 1000-1400 px wide changes the plan ${jumps} times`)
  for (const [aw, ah] of [[1280, 720], [1000, 700], [900, 900], [1600, 700], [1100, 560]]) {
    for (const dpr of [1, 1.25, 2]) {
      const aspect = aspectBucket(aw / ah, null)
      const { layout } = planOf(14, 3, aspect)
      const v = chooseView({ availW: aw, availH: ah, W: layout.W, H: layout.H, dpr, people: 14, listBelow: 0.5, snap: 0.03 })
      assert.equal(v.mode, 'scene', `${aw}x${ah}@${dpr}`)
      const fill = Math.max(layout.W * v.scale / aw, layout.H * v.scale / ah)
      assert.ok(fill <= 1 + 1e-9, `${aw}x${ah}@${dpr}: the plan overflows its pane`)
      assert.ok(fill >= 0.94, `${aw}x${ah}@${dpr}: the plan fills ${(fill * 100).toFixed(1)} % of its pane`)
    }
  }
  // the isometric offices keep their own steps
  assert.equal(fitScale({ availW: 399, availH: 399, W: 100, H: 100, dpr: 1 }).scale, 3.9)
  assert.equal(fitScale({ availW: 399, availH: 399, W: 100, H: 100, dpr: 1, snap: 0.1 }).scale, 3.9)
})

test('the zones of the plan office carry their own label spot, inside their room; the common room is the zone « rest »', () => {
  for (const aspect of ASPECTS) {
    const { layout } = planOf(14, 3, aspect)
    for (const z of layout.zones) {
      assert.ok(z.label.x > z.x0 && z.label.x < z.x0 + z.w && z.label.y > z.y0 && z.label.y < z.y0 + z.d, `${aspect}: ${z.id}`)
      assert.ok(z.label.span > 0)
    }
    assert.equal(layout.zones[0].id, 'rest')
    assert.deepEqual(layout.lounge.label, layout.zones[0].label)
  }
})

test('the project filter washes the other clusters and leaves the chosen one alone', () => {
  const { m, layout } = planOf(14, 3, 1.9)
  const base = buildBase(layout, m)
  const plain = drawScene(layout, base, m, 0)
  const dim = drawScene(layout, base, { ...m, dim: dimOf('alpha', layout) }, 0)
  const rect = p => ({ x0: Math.round(layout.origin.ox + p.x0 * T), x1: Math.round(layout.origin.ox + (p.x0 + p.w) * T), y0: Math.round(layout.origin.oy + p.y0 * T), y1: Math.round(layout.origin.oy + (p.y0 + p.d) * T) })
  const same = r => { let k = 0; for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const i = (y * layout.W + x) * 4; if (plain.d[i] !== dim.d[i] || plain.d[i + 1] !== dim.d[i + 1]) k++ } return k }
  for (const p of layout.pods) {
    const changed = same(rect(p))
    if (p.b.slug === 'alpha') assert.equal(changed, 0, 'the chosen project stays vivid')
    else assert.ok(changed > 0.8 * (rect(p).x1 - rect(p).x0) * (rect(p).y1 - rect(p).y0), `${p.b.slug} is washed`)
  }
})

test('the game layer and the infrastructure draw: the mascot and the season piece stand in the common room, the breaker\'s LED follows the gateway, a power cut darkens the room', () => {
  const plain = planOf(14, 3, 1.9)
  assert.equal(plain.layout.props.filter(p => /^decor\./.test(p.id)).length, 0, 'sober: no game object')
  const decor = { ...DECOR_OFF, sober: false, season: 'xmas', mascotMood: 'play', recruits: ['bot02'], medals: [{ id: 'chain', family: 'chains', tier: 'gold', pips: 3 }] }
  const rich = planOf(14, 3, 1.9, { decor })
  const pieces = rich.layout.props.filter(p => /^decor\./.test(p.id))
  assert.deepEqual(pieces.map(p => p.kind).sort(), ['mascot', 'tree'])
  const rest = rich.layout.rooms.find(r => r.id === 'rest')
  for (const p of pieces) assert.ok(p.x >= rest.x0 && p.x + p.w <= rest.x1 && p.y >= rest.y0 && p.y + p.d <= rest.y1, `${p.id} is in the common room`)
  for (const p of pieces) assert.ok(rich.layout.obstacles.some(b => b[0] <= p.x && b[1] <= p.y && b[2] >= p.x + p.w && b[3] >= p.y + p.d), `nobody walks through ${p.id}`)
  const frame = (o, f = 0) => { const base = buildBase(o.layout, o.m); return drawScene(o.layout, base, o.m, f) }
  const a = frame(plain)
  const b = frame(rich)
  assert.notDeepEqual(a.d, b.d)
  // the LED of the breaker box: green when the gateway runs, red (it blinks) when it is down
  const br = plain.layout.props.find(p => p.id === 'svc.breaker')
  const [lx, ly] = project(plain.layout, br.x + br.w - 0.15, br.y + br.d, br.h - 4)
  const led = o => { const i = (Math.round(ly) * o.W + Math.round(lx)) * 4; return [o.d[i], o.d[i + 1], o.d[i + 2]] }
  const up = planOf(14, 3, 1.9, { ops: { gateway: { state: 'running' } } })
  const down = planOf(14, 3, 1.9, { ops: { gateway: { state: 'stopped' } } })
  assert.ok(led(frame(up))[1] > led(frame(up))[0], 'green')
  assert.ok(led(frame(down, 0))[0] > led(frame(down, 0))[1], 'red')
  const lum = o => { let s = 0; for (let i = 0; i < o.d.length; i += 4) s += o.d[i] + o.d[i + 1] + o.d[i + 2]; return s / (o.d.length / 4) }
  assert.ok(lum(frame(down)) < 0.6 * lum(frame(up)), 'a power cut darkens the whole room')
})

test('the planner of a big plan office stays cheap: 40 bots over ten minutes, no step costs a second (searches that find no way used to flood the room again and again)', () => {
  for (const aspect of [1.9, 2.3]) {
    const { m, layout } = planOf(40, 4, aspect)
    let prev = null
    let worst = 0
    let walked = 0
    for (let s = 0; s <= 600; s++) {
      const t = performance.now()
      const r = wanderStep(m.agents, layout, T0 + s * 1000, prev, { night: false })
      worst = Math.max(worst, performance.now() - t)
      prev = r.prev
      walked += r.walkers.length
    }
    assert.ok(walked > 100, `${aspect}: the bots walk (${walked} walker-seconds)`)
    assert.ok(worst < 1000, `${aspect}: the slowest step took ${worst.toFixed(0)} ms`)
  }
})

test('the plan base does not depend on who works: its key and its pixels survive a change of state, description or skills; the LED and the night pool still follow the state in the frame', () => {
  const mk = (night, mut) => {
    const m0 = model(14, 3, { night })
    const m = mut ? { ...m0, agents: m0.agents.map(mut) } : m0
    return { m, layout: layoutScene(m, { aspect: 1.9 }) }
  }
  for (const night of [false, true]) {
    const a = mk(night, null)
    const b = mk(night, x => (x.state === 'working' ? { ...x, state: 'waiting', description: 'changed', skills: [{ name: 'x' }] } : x.state === 'waiting' ? { ...x, state: 'working' } : { ...x, description: 'other' }))
    assert.ok(a.layout.pods.some(p => p.seats.some(s => s.agent?.state === 'working')))
    assert.equal(planBaseKey(a.layout, a.m), planBaseKey(b.layout, b.m), 'same structure, same key')
    const ba = buildBase(a.layout, a.m)
    const bb = buildBase(b.layout, b.m)
    assert.deepEqual(ba.d, bb.d, 'the same base, pixel for pixel')
    // the frame shows the state: the LED of a seat that works is green, then amber when it waits
    const seat = a.layout.pods.flatMap(p => p.seats).find(s => s.agent?.state === 'working')
    const fa = drawScene(a.layout, ba, a.m, 0)
    const fb = drawScene(b.layout, bb, b.m, 0)
    assert.notDeepEqual(fa.d, fb.d, 'the frames differ: the state is drawn per frame')
    const pod = a.layout.pods.find(q => q.seats.includes(seat))
    const side = pod.seats.indexOf(seat) % 2 ? 1 : -1
    const lx = Math.round(a.layout.origin.ox + (seat.x + side * 0.7) * T)
    const ly = Math.round(a.layout.origin.oy + (seat.y + 0.2 + 0.1) * T - 12) - 3
    const led = f => [0, 1, 2].map(k => f.d[(ly * f.W + lx) * 4 + k])
    assert.ok(led(fa)[1] > led(fa)[0] && led(fa)[1] > led(fa)[2], 'working: a green LED')
    assert.ok(led(fb)[0] > led(fb)[2] && led(fb)[1] > led(fb)[2], 'waiting: an amber LED')
    // the pool of a desk: brighter at night near a seat that works than the same place in the base
    if (night) {
      const [x, y] = project(a.layout, seat.x, seat.y + 0.9, 14)
      const at = (f, k) => f.d[(Math.round(y) * f.W + Math.round(x)) * 4 + k]
      assert.ok(at(fa, 2) > at(ba, 2), 'the screen lights its desk')
    }
  }
  // a structure change is another key
  const c = mk(false, x => (x.state === 'working' ? { ...x, state: 'idle' } : x))
  const d = mk(false, null)
  assert.notEqual(planBaseKey(c.layout, c.m), planBaseKey(d.layout, d.m), 'somebody leaving a desk is a structure change')
})

test('the planner: a search after a block() in the same step sees the new soft cell (the cached costs are read again when the set grew)', () => {
  const { layout } = planOf(14, 3, 1.9)
  const g = gridOf(layout)
  const free = []
  for (let c = 0; c < g.nx * g.ny; c++) if (!g.blocked[c] && g.area[c] === g.main) free.push(c)
  const from = free[0]
  const to = free[free.length - 1]
  const soft = new Set()
  const dyn = { hard: new Set(), soft }
  const first = findPath(g, from, to, dyn)
  assert.ok(first && first.length > 10)
  for (const c of first.slice(1, -1)) soft.add(c)   // the way is now costly
  const second = findPath(g, from, to, dyn)
  const fresh = findPath(g, from, to, { hard: new Set(), soft: new Set(soft) })   // a set never seen before: read from scratch
  assert.deepEqual(second, fresh, 'the same way as with a set read from scratch')
  assert.notDeepEqual(second, first, 'the costly cells are avoided')
  const hard = new Set()
  const open = findPath(g, from, to, { hard, soft: null })
  for (const c of open.slice(1, -1)) hard.add(c)
  const around = findPath(g, from, to, { hard, soft: null })
  assert.ok(!around || around.slice(1, -1).every(c => !hard.has(c)), 'a cell shut after the first search is shut for the next')
})
