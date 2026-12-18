// The animal packs generator (tools/animal-packs.mjs): its packs load, every frame covers the cells of the procedural body it replaces (so the bot does not
// move, shrink or float when its pack is on), nothing is empty or left in human skin, and two runs write the same bytes.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'

import { agentSprite } from '../../src/scene/agent.js'
import { lookOf } from '../../src/scene/palette.js'
import { buildPack, clearPacks, setPack } from '../../src/scene/spritePacks.js'
import { ACTIONS, FRAME, agentOf, bareBody, packOf, writePack } from '../../tools/animal-packs.mjs'
import { SPECIES } from '../../tools/animal-species.mjs'
import { decodePng, encodePng } from '../../tools/animal-png.mjs'

afterEach(() => clearPacks())

const PROFILES = Object.keys(SPECIES)
const key = (x, y) => ((y + 128) << 9) | (x + 256)
const keys = spr => new Set(spr.m.keys())
const rgb = c => (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2])

/** A pack as the page loads it: the strips through a PNG round trip, the manifest as the backend sends it. */
function loaded(profile) {
  const pack = packOf(profile)
  const images = new Map(pack.strips.map(s => [s.file, decodePng(encodePng(s.w, s.h, s.rgba))]))
  return { pack, built: buildPack({ rev: 'test', manifest: pack.manifest, images }) }
}

/** What to ask agentSprite for, so that the strip of this action answers. Only `queued` differs from what the generator draws (a standing bot on its feet). */
const ask = (action, i, side) => {
  const q = action.at(i, side)
  return { ...q, state: action.id === 'queued' ? 'queued' : q.state }
}

test('the species are the thirteen of the user, and default is a fox', () => {
  assert.deepEqual(PROFILES.sort(), ['anteater', 'armadillo', 'chameleon', 'eagle', 'elephant', 'jaguar', 'monkey', 'mole', 'octopus', 'owl', 'parrot', 'peacock', 'shark', 'default'].sort())
  assert.match(SPECIES.default.description, /^Fox/)
})

test('png codec: a round trip gives the same pixels', () => {
  const data = new Uint8ClampedArray(3 * 2 * 4).map((_, i) => (i * 37) & 255)
  const back = decodePng(encodePng(3, 2, data))
  assert.equal(back.w, 3); assert.equal(back.h, 2)
  assert.deepEqual([...back.data], [...data])
})

test('every pack loads through buildPack without errors, with every strip, at the size of the manifest', () => {
  for (const profile of PROFILES) {
    const { pack, built } = loaded(profile)
    assert.deepEqual(built.errors, [], profile)
    assert.deepEqual(built.frame, { w: FRAME.w, h: FRAME.h })
    for (const a of ACTIONS) for (const side of a.sides) {
      const anim = built.anims.get(`${a.id}.${side}`)
      assert.ok(anim, `${profile} ${a.id}.${side}`)
      assert.equal(anim.frames, a.n)
    }
    assert.equal(built.anims.has('new.front'), false, 'the jacket of `new` stays procedural')
    assert.equal(pack.clipped, 0, `${profile}: nothing falls out of the frame`)
  }
})

test('the anchors: a sitting action at the seat, a standing one on the floor (the seat + SEAT_Z)', () => {
  const { pack } = loaded('owl')
  assert.deepEqual(pack.manifest.anchor, [FRAME.ox, FRAME.oy])
  for (const a of ACTIONS) {
    const an = pack.manifest.animations[a.id]?.anchor
    if (a.standing) assert.deepEqual(an, [FRAME.ox, FRAME.oy + 9], a.id)
    else if (a.id !== 'portrait') assert.equal(an, undefined, a.id)
  }
})

test('alignment: every frame covers the cells of the procedural body, on the same rows (feet included)', () => {
  for (const profile of PROFILES) {
    const { built } = loaded(profile)
    setPack(profile, built)
    for (const a of ACTIONS) {
      if (a.portrait) continue
      for (const side of a.sides) {
        for (let i = 0; i < a.n; i++) {
          const q = ask(a, i, side)
          const agent = agentOf(profile, { state: q.state, sleepy: !!q.sleepy })
          const opt = { art: true, marker: false, ...(q.pose ? { pose: q.pose, step: q.step || 0 } : {}), ...(q.seat ? { seat: q.seat } : {}) }
          const custom = agentSprite(agent, side, q.frame, q.seatKind, opt)
          const bare = bareBody(profile, a, i, side).spr
          const have = keys(custom)
          const skin = new Set(lookOf(profile).skin.map(rgb))
          for (const c of custom.m.values()) if (skin.has(rgb(c))) assert.fail(`${profile} ${a.id}.${side}#${i}: the pack is not what is drawn (human skin)`)
          let low = -1e9
          for (const k of bare.m.keys()) low = Math.max(low, k >> 9)
          for (const k of bare.m.keys()) {
            if (!have.has(k)) assert.fail(`${profile} ${a.id}.${side}#${i}: the cell (${(k & 511) - 256}, ${(k >> 9) - 128}) of the procedural body is not in the animal`)
          }
          // the lowest row of the body (the shoes of a bot on its feet) is where it was
          let lowCustom = -1e9
          for (const k of have) if (bare.m.has(k)) lowCustom = Math.max(lowCustom, k >> 9)
          assert.equal(lowCustom, low, `${profile} ${a.id}.${side}#${i} feet`)
        }
      }
    }
    clearPacks()
  }
})

test('no frame is empty, none is left in human skin', () => {
  for (const profile of PROFILES) {
    const { pack } = loaded(profile)
    const skin = new Set(lookOf(profile).skin.map(rgb))
    for (const s of pack.strips) {
      const fw = FRAME.w
      for (let f = 0; f < s.frames; f++) {
        let n = 0
        for (let y = 0; y < s.h; y++) for (let x = 0; x < fw; x++) {
          const j = (y * s.w + f * fw + x) * 4
          if (s.rgba[j + 3] < 128) continue
          n++
          assert.equal(skin.has((s.rgba[j] << 16) | (s.rgba[j + 1] << 8) | s.rgba[j + 2]), false, `${profile} ${s.file}#${f}: a pixel of human skin at (${x}, ${y})`)
        }
        assert.ok(n > 150, `${profile} ${s.file}#${f} has only ${n} pixels`)
      }
    }
  }
})

test('the head is not the human one: every animal frame differs from the procedural bot in its head rows', () => {
  for (const profile of PROFILES) {
    const idle = ACTIONS.find(a => a.id === 'idle')
    const human = agentSprite(agentOf(profile), 'front', 1, undefined, { art: true, marker: false })
    const animal = packOf(profile).strips.find(s => s.file === 'idle_front.png')
    let same = 0
    let total = 0
    for (const [k, c] of human.m) {
      const x = (k & 511) - 256
      const y = (k >> 9) - 128
      if (y > -17) continue
      total++
      const j = ((FRAME.oy + y) * animal.w + FRAME.ox + x) * 4
      if (animal.rgba[j + 3] >= 128 && animal.rgba[j] === Math.round(c[0]) && animal.rgba[j + 1] === Math.round(c[1]) && animal.rgba[j + 2] === Math.round(c[2])) same++
    }
    assert.ok(same / total < 0.2, `${profile}: ${same} of ${total} head pixels are the human's`)
    void idle
  }
})

test('deterministic: two runs write the same bytes', () => {
  for (const profile of ['jaguar', 'peacock']) {
    const a = packOf(profile)
    const b = packOf(profile)
    assert.deepEqual(a.manifest, b.manifest)
    for (let i = 0; i < a.strips.length; i++) assert.ok(encodePng(a.strips[i].w, a.strips[i].h, a.strips[i].rgba).equals(encodePng(b.strips[i].w, b.strips[i].h, b.strips[i].rgba)), a.strips[i].file)
  }
})

test('writePack: files by their names, nothing overwritten without force', () => {
  const dir = mkdtempSync(join(tmpdir(), 'animal-packs-'))
  try {
    const pack = packOf('mole')
    const first = writePack(dir, pack)
    assert.equal(first.written.length, pack.strips.length + 1)
    assert.ok(existsSync(join(dir, 'mole', 'manifest.json')) && existsSync(join(dir, 'mole', 'idle_front.png')))
    writeFileSync(join(dir, 'mole', 'idle_front.png'), 'mine')
    const again = writePack(dir, pack)
    assert.equal(again.written.length, 0)
    assert.equal(again.kept.length, pack.strips.length + 1)
    assert.equal(readFileSync(join(dir, 'mole', 'idle_front.png'), 'utf8'), 'mine')
    const forced = writePack(dir, pack, true)
    assert.equal(forced.written.length, pack.strips.length + 1)
    assert.equal(JSON.parse(readFileSync(join(dir, 'mole', 'manifest.json'), 'utf8')).version, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
