// Custom sprite packs: the action an agent does, the strip that answers it, the frame shown, the pixels of a frame, the signs over it, and the
// page's loader. The procedural bot must not change by one pixel while no pack is there.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { agentSprite, agentSpriteKept } from '../../src/scene/agent.js'
import { needsAnimation } from '../../src/scene/model.js'
import { face, portrait } from '../../src/scene/portrait.js'
import { Spr } from '../../src/scene/raster.js'
import {
  buildPack, clearPacks, frameIndex, packNames, packRev, packsVersion, resolveAnim, rgbaToSpr, setPack, spriteAction, subscribePacks
} from '../../src/scene/spritePacks.js'
import { packFromBody, resetSprites, syncPacks } from '../../src/data/spriteLoad.js'

afterEach(() => { clearPacks(); resetSprites() })

const key = (x, y) => ((y + 128) << 9) | (x + 256)
const cells = spr => [...spr.m.entries()].map(([k, c]) => [(k & 511) - 256, (k >> 9) - 128, c[0], c[1], c[2], c.e === true])

/** An RGBA image w x h; `fn(x, y)` -> [r, g, b, a] or null (transparent). */
function image(w, h, fn) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = fn(x, y); if (p) data.set(p, (y * w + x) * 4) }
  return { w, h, data }
}
/** A strip of `n` frames of fw x fh, each frame a solid colour of its own at the given pixel. */
const strip = (n, fw = 4, fh = 6, px = [1, 2]) => image(fw * n, fh, (x, y) => (x % fw === px[0] && y === px[1] ? [10 * (Math.floor(x / fw) + 1), 20, 30, 255] : null))
const manifest = (extra = {}) => ({ version: 1, frame: { w: 4, h: 6 }, anchor: [2, 5], emissive: false, animations: {}, ...extra })
const FRAME_OPT = { art: true, marker: false }

// ---------- the action ----------
test('spriteAction: the state, the place it sits on, sleepiness and the pose', () => {
  const act = (state, opt = {}, seat, extra = {}) => spriteAction({ name: 'x', state, ...extra }, 'front', seat, { art: true, ...opt })
  for (const s of ['working', 'waiting', 'active', 'stale', 'unknown', 'new']) assert.equal(act(s), s)
  assert.equal(act('queued'), 'queued')
  assert.equal(act('queued', {}, 'sofa'), 'sofa')
  assert.equal(act('queued', { seat: 'table' }), 'queued')
  assert.equal(act('idle'), 'idle')
  assert.equal(act('idle', {}, undefined, { sleepy: true }), 'sleep')
  assert.equal(act('idle', {}, 'sofa'), 'sofa')
  assert.equal(act('idle', { seat: 'bean' }), 'sit')
  assert.equal(act('idle', { seat: 'sofa' }), 'sofa')
  assert.equal(act('mystery'), 'unknown')
  for (const p of ['nap', 'doze', 'eat', 'read', 'board', 'console', 'foosball', 'coffee']) assert.equal(act('idle', { pose: p, seat: 'bean' }), p)
  assert.equal(act('queued', { pose: 'coffee' }), 'coffee')
  assert.equal(act('working', { pose: 'walk' }), 'walk')   // any bot walks
  assert.equal(act('working', { pose: 'nap' }), 'working')   // only a bot at rest has an activity
  assert.equal(act('new', { pose: 'walk' }), 'new')
  assert.equal(spriteAction({ name: 'x', state: 'idle' }, 'front', undefined, { pose: 'nap' }), 'idle')   // the first art direction knows no pose
})

// ---------- the fallbacks ----------
test('resolveAnim: own side, the other side, then the chain of its group; the jacket of `new` stays procedural', () => {
  const pk = names => ({ anims: new Map(names.map(n => [n, { id: n }])) })
  const id = (names, action, facing = 'front') => resolveAnim(pk(names), action, facing)?.anim.id
  assert.equal(id(['working.front', 'working.back'], 'working', 'back'), 'working.back')
  assert.equal(id(['working.front'], 'working', 'back'), 'working.front')
  assert.equal(id(['working.back'], 'working', 'front'), 'working.back')
  assert.equal(id(['idle.front'], 'working'), 'idle.front')
  assert.equal(id(['sleep.front', 'idle.front'], 'nap'), 'sleep.front')
  assert.equal(id(['idle.front'], 'doze'), 'idle.front')
  assert.equal(id(['queued.front', 'idle.front'], 'foosball'), 'queued.front')
  assert.equal(id(['idle.front'], 'walk'), 'idle.front')
  assert.equal(id(['sleep.front', 'idle.front'], 'eat'), 'idle.front')   // not the sleeping group
  assert.equal(id(['nap.front', 'idle.front'], 'sleep'), 'idle.front')
  assert.equal(id(['idle.front'], 'new'), undefined)
  assert.equal(id(['new.front', 'idle.front'], 'new'), 'new.front')
  assert.equal(id(['working.front'], 'sofa'), undefined)   // nothing applies: the procedural bot
  assert.equal(id(['active.front', 'idle.front'], 'portrait'), 'active.front')
})

// ---------- the frame ----------
test('frameIndex: ticks images a frame; a walk follows its step', () => {
  const anim = { frames: 4, ticks: 2 }
  assert.deepEqual([0, 1, 2, 3, 4, 7, 8, 9].map(f => frameIndex(anim, f, 'working')), [0, 0, 1, 1, 2, 3, 0, 0])
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(s => frameIndex({ frames: 4, ticks: 9 }, 100, 'walk', s)), [0, 1, 2, 3, 0, 1])
  assert.equal(frameIndex({ frames: 1, ticks: 1 }, 123, 'idle'), 0)
})

// ---------- RGBA -> cells ----------
test('rgbaToSpr: alpha threshold, anchor, emissive, no outline', () => {
  const img = image(8, 4, (x, y) => (x === 5 && y === 1 ? [200, 100, 50, 128] : x === 6 && y === 2 ? [1, 2, 3, 127] : x === 4 && y === 0 ? [9, 9, 9, 255] : null))
  const s = rgbaToSpr(img.data, img.w, 4, 4, 4, 2, 3)   // the second frame, anchor (2, 3)
  assert.ok(s instanceof Spr)
  assert.deepEqual(cells(s).sort(), [[-2, -3, 9, 9, 9, false], [-1, -2, 200, 100, 50, false]].sort())
  const e = rgbaToSpr(img.data, img.w, 4, 4, 4, 2, 3, true)
  assert.ok(cells(e).every(c => c[5]))
  assert.equal(s.m.get(key(-1, -2)).e, undefined)
})

// ---------- a pack ----------
test('buildPack: strips by name, both sides from one file, the manifest tunes them, a bad strip is left out', () => {
  const images = new Map([
    ['working_front.png', strip(4)], ['working_back.png', strip(2)], ['idle.png', strip(1)],
    ['walk_front.png', strip(4)], ['bad_front.png', strip(1)], ['sofa.png', image(7, 6, () => null)], ['portrait.png', strip(1)], ['notes.png', strip(1)]
  ])
  const p = buildPack({ rev: 'r1', manifest: manifest({ bubble_y: -30, animations: { 'working.front': { ticks: 3, frames: 3 }, walk: { anchor: [1, 5] } } }), images })
  assert.equal(p.anims.get('working.front').frames, 3)
  assert.equal(p.anims.get('working.front').ticks, 3)
  assert.equal(p.anims.get('working.back').frames, 2)
  assert.equal(p.anims.get('working.back').ticks, 1)
  assert.ok(p.anims.has('idle.front') && p.anims.has('idle.back'))
  assert.deepEqual(p.anims.get('walk.front').anchor, [1, 5])
  assert.deepEqual(p.anims.get('idle.front').anchor, [2, 5])
  assert.equal(p.anims.has('sofa.front'), false)
  assert.ok(p.errors.some(e => e.startsWith('sofa.png')))
  assert.equal(p.anims.has('bad.front') || p.anims.has('notes.front'), false)
  assert.equal(p.bubbleY, -30)
  assert.equal(p.animated, true)
  // the file of a side wins over the file for both
  const q = buildPack({ manifest: manifest(), images: new Map([['idle_front.png', strip(2)], ['idle.png', strip(1)]]) })
  assert.equal(q.anims.get('idle.front').frames, 2)
  assert.equal(q.anims.get('idle.back').frames, 1)
  // a manifest entry may point to another file
  const r = buildPack({ manifest: manifest({ animations: { 'working.front': { file: 'a.png' } } }), images: new Map([['a.png', strip(2)]]) })
  assert.equal(r.anims.get('working.front').frames, 2)
  assert.equal(r.anims.has('working.back'), false)
})

// ---------- what is drawn ----------
const BOT = { name: 'owl', state: 'working', sleepy: false }

test('without a pack the procedural bot is what is drawn, and a pack of another profile changes nothing', () => {
  const before = cells(agentSprite(BOT, 'front', 3, undefined, FRAME_OPT))
  setPack('other', buildPack({ rev: 'x', manifest: manifest(), images: new Map([['idle.png', strip(1)]]) }))
  assert.deepEqual(cells(agentSprite(BOT, 'front', 3, undefined, FRAME_OPT)), before)
  clearPacks()
  assert.deepEqual(cells(agentSprite(BOT, 'front', 3, undefined, FRAME_OPT)), before)
})

test('a pack replaces the bot: its pixels at its anchor, no outline, the signs over them at bubble_y', () => {
  setPack('owl', buildPack({ rev: 'a', manifest: manifest(), images: new Map([['idle.png', strip(1)], ['working_front.png', strip(2)]]) }))
  // marker false, state idle: the picture alone
  const idle = agentSprite({ ...BOT, state: 'idle' }, 'front', 0, undefined, FRAME_OPT)
  assert.deepEqual(cells(idle), [[-1, -3, 10, 20, 30, false]])
  // the front side of `idle.png` serves the back too
  assert.deepEqual(cells(agentSprite({ ...BOT, state: 'idle' }, 'back', 0, undefined, FRAME_OPT)), cells(idle))
  // working: the frame follows the image; the dots bubble (marker false) is drawn over the picture, at the procedural place by default
  const w0 = agentSprite(BOT, 'front', 0, undefined, FRAME_OPT)
  const w1 = agentSprite(BOT, 'front', 1, undefined, FRAME_OPT)
  assert.deepEqual([w0.m.get(key(-1, -3))[0], w1.m.get(key(-1, -3))[0]], [10, 20])   // frame 0 vs frame 1 of the strip
  assert.ok(w0.m.size > 1 && w0.m.has(key(0, -41 + 5)))   // the white bubble of the running dots
  // the procedural bot is not under it
  assert.ok(![...w0.m.keys()].some(k => (k >> 9) - 128 > 0))
})

test('bubble_y moves every sign; a standing action has its default higher', () => {
  const imgs = new Map([['idle.png', strip(1)], ['waiting.png', strip(1)], ['queued.png', strip(1)]])
  const topOf = (a, opt = FRAME_OPT) => Math.min(...[...agentSprite(a, 'front', 0, undefined, opt).m.keys()].map(k => (k >> 9) - 128))
  setPack('owl', buildPack({ rev: 'a', manifest: manifest(), images: imgs }))
  const sit = topOf({ ...BOT, state: 'waiting' })
  const stand = topOf({ ...BOT, state: 'queued', sleepy: false })
  assert.equal(sit, -45)   // the bubble starts at -44, its outline is one above
  assert.equal(stand, 6)   // a queued bot has no sign: only its picture, its floor (the anchor) SEAT_Z under the origin it is drawn from
  setPack('owl', buildPack({ rev: 'b', manifest: manifest({ bubble_y: -20 }), images: imgs }))
  assert.equal(topOf({ ...BOT, state: 'waiting' }), -21)
  // zz of a bot that naps, over a standing walk picture
  setPack('owl', buildPack({ rev: 'c', manifest: manifest(), images: new Map([['walk.png', strip(1)], ['idle.png', strip(1)]]) }))
  const nap = agentSprite({ ...BOT, state: 'idle' }, 'front', 0, undefined, { ...FRAME_OPT, pose: 'nap' })
  assert.equal(Math.min(...[...nap.m.keys()].map(k => (k >> 9) - 128)) <= -40, true)   // the zz
  const walk = agentSprite({ ...BOT, state: 'queued' }, 'front', 0, undefined, { ...FRAME_OPT, pose: 'walk', step: 0 })
  assert.deepEqual(cells(walk), [[-1, 6, 10, 20, 30, false]])
})

test('a profile with a pack that holds nothing for it, and a new bot, keep the procedural bot', () => {
  setPack('owl', buildPack({ rev: 'a', manifest: manifest(), images: new Map([['working.png', strip(1)]]) }))
  const idle = { ...BOT, state: 'idle' }
  const plain = cells(agentSprite({ ...idle, name: 'plain' }, 'front', 0, undefined, FRAME_OPT))
  assert.ok(cells(agentSprite(idle, 'front', 0, undefined, FRAME_OPT)).length > 100)   // the procedural bot, not the picture
  assert.ok(plain.length > 100)
  setPack('owl', buildPack({ rev: 'b', manifest: manifest(), images: new Map([['idle.png', strip(1)]]) }))
  assert.ok(cells(agentSprite({ ...BOT, state: 'new' }, 'front', 0, undefined, FRAME_OPT)).length > 20)   // the jacket
  assert.ok(cells(agentSprite({ ...BOT, state: 'new' }, 'front', 0, undefined, FRAME_OPT)).some(c => c[1] < -3))
})

test('emissive packs are drawn at full brightness', () => {
  setPack('owl', buildPack({ rev: 'a', manifest: manifest({ emissive: true }), images: new Map([['idle.png', strip(1)]]) }))
  assert.ok(cells(agentSprite({ ...BOT, state: 'idle' }, 'front', 0, undefined, FRAME_OPT)).every(c => c[5]))
})

test('the kept sprite follows the pack revision, the action and the frame', () => {
  const idle = { ...BOT, state: 'idle' }
  const a = strip(1)
  const b = image(4, 6, (x, y) => (x === 0 && y === 0 ? [1, 1, 1, 255] : null))
  setPack('owl', buildPack({ rev: 'a', manifest: manifest(), images: new Map([['idle.png', a]]) }))
  const first = agentSpriteKept(idle, 'front', 0, undefined, FRAME_OPT)
  assert.equal(agentSpriteKept(idle, 'front', 0, undefined, FRAME_OPT), first)
  setPack('owl', buildPack({ rev: 'b', manifest: manifest(), images: new Map([['idle.png', b]]) }))
  assert.equal(packRev('owl'), 'b')
  const second = agentSpriteKept(idle, 'front', 0, undefined, FRAME_OPT)
  assert.notEqual(second, first)
  assert.deepEqual(cells(second), [[-2, -5, 1, 1, 1, false]])
  clearPacks()
  assert.ok(cells(agentSpriteKept(idle, 'front', 0, undefined, FRAME_OPT)).length > 100)
  // the frames of a strip are different sprites; the same frame is the same sprite
  setPack('owl', buildPack({ rev: 'c', manifest: manifest(), images: new Map([['idle.png', strip(3)]]) }))
  const f = n => agentSpriteKept(idle, 'front', n, undefined, FRAME_OPT)
  assert.notEqual(f(0), f(1))
  assert.equal(f(0), f(0))
  assert.equal(f(1), f(1))
})

test('the portrait and the face use the pack: its portrait by its anchor, else the top of its first frame', () => {
  const px = (d, w, x, y) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)]
  setPack('owl', buildPack({ rev: 'a', manifest: manifest(), images: new Map([['portrait.png', strip(1)]]) }))
  const p = portrait({ ...BOT, state: 'idle' })
  assert.deepEqual(px(p.d, p.W, 14 - 1, 29 - 3), [10, 20, 30, 255])
  setPack('owl', buildPack({ rev: 'b', manifest: manifest(), images: new Map([['idle.png', strip(1)]]) }))
  const f = face({ ...BOT, state: 'idle' })
  assert.equal(f.W, 14)
  assert.deepEqual(px(f.d, f.W, 7, 0), [10, 20, 30, 255])
  assert.equal([...f.d].filter((_, i) => i % 4 === 3 && f.d[i] > 0).length, 1)
})

test('a standing custom bot has its feet where the procedural one has them', () => {
  const low = spr => Math.max(...[...spr.m.keys()].map(k => (k >> 9) - 128))
  const walker = { name: 'owl', state: 'queued', sleepy: false }
  const opt = { ...FRAME_OPT, pose: 'walk', step: 1 }
  const proc = low(agentSprite(walker, 'front', 0, undefined, opt))
  // the artist's feet are on the anchor row (y = 5 of 6): the floor
  setPack('owl', buildPack({ rev: 'f', manifest: manifest(), images: new Map([['walk.png', image(4, 6, (x, y) => (y === 5 ? [1, 2, 3, 255] : null))]]) }))
  const custom = agentSprite(walker, 'front', 0, undefined, opt)
  assert.ok(Math.abs(low(custom) - proc) <= 1, `custom ${low(custom)} vs procedural ${proc}`)
  // the cached frame is not touched by the shift
  assert.equal(low(agentSprite(walker, 'front', 0, undefined, opt)), low(custom))
  // the sign over it is relative to the floor: a bubble_y of the pack is where its top is, from the anchor
  setPack('owl', buildPack({ rev: 'g', manifest: manifest({ bubble_y: -30 }), images: new Map([['queued.png', strip(1)]]) }))
  const waiting = { ...walker, state: 'waiting' }
  setPack('owl', buildPack({ rev: 'h', manifest: manifest({ bubble_y: -30 }), images: new Map([['waiting.png', strip(1)], ['idle.png', strip(1)]]) }))
  assert.equal(Math.min(...[...agentSprite(waiting, 'front', 0, undefined, FRAME_OPT).m.keys()].map(k => (k >> 9) - 128)), -31)
})

test('an unpainted strip (every pixel under alpha 128) is left out, so the fallback or the procedural bot shows', () => {
  const blank = image(4, 6, (x, y) => (x === 1 ? [9, 9, 9, 127] : null))
  const p = buildPack({ manifest: manifest(), images: new Map([['working.png', blank], ['idle.png', strip(1)]]) })
  assert.equal(p.anims.has('working.front'), false)
  assert.ok(p.errors.includes('working.png: nothing drawn (every pixel under alpha 128)'))
  setPack('owl', p)
  assert.deepEqual(cells(agentSprite({ ...BOT, state: 'working' }, 'front', 0, undefined, FRAME_OPT)).filter(c => c[2] === 10), [[-1, -3, 10, 20, 30, false]])   // idle, not an invisible bot
  setPack('owl', buildPack({ manifest: manifest(), images: new Map([['idle.png', blank]]) }))
  assert.ok(cells(agentSprite({ ...BOT, state: 'idle' }, 'front', 0, undefined, FRAME_OPT)).length > 100)   // nothing at all: the procedural bot
})

test('a pack that animates keeps the scene moving only for who shows an animated strip; the page is told when the packs change', () => {
  const model = { agents: [{ name: 'owl', state: 'idle' }], decor: undefined, ops: null }
  assert.equal(needsAnimation(model), false)
  setPack('owl', buildPack({ rev: 'a', manifest: manifest(), images: new Map([['idle.png', strip(1)]]) }))
  assert.equal(needsAnimation(model), false)
  // an animated strip of the common room only (coffee) does not animate an idle bot at its desk
  setPack('owl', buildPack({ rev: 'c', manifest: manifest(), images: new Map([['idle.png', strip(1)], ['coffee.png', strip(12)]]) }))
  assert.equal(needsAnimation(model), false)
  assert.equal(needsAnimation({ ...model, agents: [{ name: 'owl', state: 'idle', sleepy: true }] }), false)
  // the strip an idle bot falls back to counts
  setPack('owl', buildPack({ rev: 'd', manifest: manifest(), images: new Map([['idle.png', strip(3)]]) }))
  assert.equal(needsAnimation({ ...model, agents: [{ name: 'owl', state: 'idle', sleepy: true }] }), true)
  setPack('owl', buildPack({ rev: 'a2', manifest: manifest(), images: new Map([['idle.png', strip(1)]]) }))
  let told = 0
  const off = subscribePacks(() => { told++ })
  const v = packsVersion()
  setPack('owl', buildPack({ rev: 'b', manifest: manifest(), images: new Map([['idle.png', strip(2)]]) }))
  assert.equal(needsAnimation(model), true)
  assert.equal(told, 1)
  assert.ok(packsVersion() > v)
  off()
  clearPacks()
  assert.equal(told, 1)
})

// ---------- the page's loader ----------
const b64 = s => Buffer.from(s).toString('base64')
/** A decoder for the tests: the "PNG" is a JSON of { w, h } and the pixels are a strip of that many frames. */
const fakeDecode = async s => {
  const { w, h, bad } = JSON.parse(Buffer.from(s, 'base64').toString())
  if (bad) throw new Error('bad')
  return strip(w / 4, 4, h)
}
const png = (w, h, extra = {}) => b64(JSON.stringify({ w, h, ...extra }))

test('packFromBody: decodes the files, a picture that cannot be decoded is left out and said', async () => {
  const pack = await packFromBody({ rev: 'r', manifest: manifest(), files: { 'idle.png': png(4, 6), 'working_front.png': png(8, 6), 'walk.png': png(4, 6, { bad: true }) }, errors: ['x: warned'] }, fakeDecode)
  assert.equal(pack.rev, 'r')
  assert.equal(pack.anims.get('working.front').frames, 2)
  assert.equal(pack.anims.has('walk.front'), false)
  assert.ok(pack.errors.includes('x: warned') && pack.errors.some(e => e.startsWith('walk.png')))
})

test('syncPacks: reads a pack when its revision is new, once, forgets the ones that are gone, never throws', async () => {
  const asked = []
  const rest = async path => {
    asked.push(path)
    if (path === '/sprites/boom') throw new Error('offline')
    return { rev: 'r1', manifest: manifest(), files: { 'idle.png': png(4, 6) }, errors: [] }
  }
  const listing = packs => ({ packs })
  const warn = console.warn
  console.warn = () => {}
  try {
    await syncPacks(rest, listing({ owl: { rev: 'r1', files: ['idle.png'], errors: [] }, boom: { rev: 'z', files: ['idle.png'], errors: [] }, empty: { rev: 'e', files: [], errors: ['manifest.json is missing'] } }), fakeDecode)
    assert.deepEqual(packNames().sort(), ['owl'])
    assert.deepEqual(asked, ['/sprites/owl', '/sprites/boom'])
    await syncPacks(rest, listing({ owl: { rev: 'r1', files: ['idle.png'], errors: [] }, boom: { rev: 'z', files: ['idle.png'], errors: [] } }), fakeDecode)
    assert.deepEqual(asked, ['/sprites/owl', '/sprites/boom', '/sprites/boom'])   // owl is known; boom is asked again (it failed)
    await syncPacks(rest, listing({ owl: { rev: 'r2', files: ['idle.png'], errors: [] } }), fakeDecode)
    assert.equal(asked.at(-1), '/sprites/owl')
    await syncPacks(rest, listing({}), fakeDecode)
    assert.deepEqual(packNames(), [])
    await syncPacks(rest, null, fakeDecode)   // a bad answer is nothing to draw
  } finally { console.warn = warn }
})
