/* Custom sprite packs: the pictures an artist drew for an agent, in place of the procedural bot (docs/SPRITES.md).
   This module is the store of the packs (one per profile, filled by src/data/sprites.js), and the pure rules that choose a picture:
   which action an agent does (spriteAction), which strip answers it (resolveAnim), which frame of it is shown (frameIndex), and how a
   frame of RGBA pixels becomes cells of a Spr (rgbaToSpr). Nothing here draws a bubble or touches the scene: src/scene/agent.js does. */
import { E } from './color.js'
import { SLEEP_POSES } from './poses.js'
import { Spr } from './raster.js'

/** Every action a pack may hold a strip for. `portrait` is the inspector's picture (one frame). */
export const ACTIONS = Object.freeze([
  'working', 'waiting', 'active', 'stale', 'unknown', 'idle', 'sleep', 'new',
  'queued', 'walk', 'foosball', 'coffee',
  'sofa', 'sit', 'nap', 'doze', 'eat', 'read', 'board', 'console',
  'portrait'
])
const ACTION_SET = new Set(ACTIONS)
export const DIRECTIONS = Object.freeze(['front', 'back'])
/** The actions drawn on the feet (the anchor is the floor under the bot, not its seat). */
export const STANDING_ACTIONS = new Set(['walk', 'queued', 'foosball', 'coffee'])
const SLEEP_ACTIONS = new Set(['nap', 'doze', 'sleep'])

/** The most a frame, a strip and a tick count may be (the backend checks the same limits). */
export const MAX_FRAME = 128
export const MAX_FRAMES = 64

/** The pose of a bot (src/scene/poses.js), or null: only the second art direction knows them, an activity is a bot at rest, a walk is any bot. */
export function poseOf(a, opt) {
  return opt && opt.art && a.state !== 'new' && opt.pose && (opt.pose === 'walk' || a.state === 'idle' || a.state === 'queued') ? opt.pose : null
}

/**
 * The name of what an agent does, whatever the pictures a pack has: its pose, else its state (and the place it sits on).
 * `seatKind` / `opt.seat`: the place of the common room (sofa, table, bean, arm, console, foosball, coffee); none = its desk.
 */
export function spriteAction(a, facing, seatKind, opt = {}) {
  const pose = poseOf(a, opt)
  if (pose && ACTION_SET.has(pose)) return pose
  const seat = seatKind || opt.seat
  switch (a.state) {
    case 'new': return 'new'
    case 'working': case 'waiting': case 'active': case 'stale': case 'unknown': return a.state
    case 'queued': return seat === 'sofa' ? 'sofa' : 'queued'
    case 'idle': return seat === 'sofa' ? 'sofa' : seat ? 'sit' : a.sleepy ? 'sleep' : 'idle'
    default: return 'unknown'
  }
}

/** The actions tried, in order, for one that a pack may not have. `new` has none: the procedural jacket stays. */
export function fallbackChain(action) {
  if (action === 'new') return ['new']
  if (action === 'portrait') return ['portrait', 'active', 'idle']
  if (SLEEP_ACTIONS.has(action)) return [...new Set([action, 'sleep', 'idle'])]
  if (STANDING_ACTIONS.has(action)) return [...new Set([action, 'queued', 'idle'])]
  return action === 'idle' ? ['idle'] : [action, 'idle']
}

/** The strip for an action: its own direction, then the other one, then the next action of the chain. `{ anim, action }` or null (nothing applies). */
export function resolveAnim(pack, action, facing) {
  const other = facing === 'back' ? 'front' : 'back'
  for (const act of fallbackChain(action)) {
    const anim = pack.anims.get(`${act}.${facing}`) || pack.anims.get(`${act}.${other}`)
    if (anim) return { anim, action: act }
  }
  return null
}

/** The frame of a strip shown at this image: `ticks` images each; a walk follows its step (the distance walked), not the time. */
export function frameIndex(anim, frame, action, step = 0) {
  const n = anim.frames
  const i = action === 'walk' ? step : Math.floor(frame / anim.ticks)
  return ((i % n) + n) % n
}

// ---------- RGBA -> cells ----------
const ALPHA_MIN = 128

/**
 * One frame of an RGBA strip as a Spr. A pixel with an alpha of 128 or more is an opaque cell of its colour (emissive when asked: drawn at full
 * brightness whatever the light), anything less is empty. No outline is added: the artist draws their own. `(ax, ay)` = the pixel of the frame that
 * lands on the seat / the feet of the bot. Cells that do not fit the cell keys (x -256..255, y -128..127) are dropped.
 */
export function rgbaToSpr(data, imgW, fx, fw, fh, ax, ay, emissive = false, colors = new Map()) {
  const s = new Spr()
  for (let y = 0; y < fh; y++) {
    const dy = y - ay
    if (dy < -128 || dy > 127) continue
    for (let x = 0; x < fw; x++) {
      const i = ((y * imgW) + fx + x) * 4
      if (data[i + 3] < ALPHA_MIN) continue
      const dx = x - ax
      if (dx < -256 || dx > 255) continue
      const rgb = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
      let c = colors.get(rgb)
      if (!c) { c = [data[i], data[i + 1], data[i + 2]]; if (emissive) c = E(c); colors.set(rgb, c) }
      s.m.set(((dy + 128) << 9) | (dx + 256), c)
    }
  }
  return s
}

// ---------- building a pack ----------
const DRAWN = new WeakMap()   // image -> does any pixel reach the alpha threshold (a strip is looked at once)
function drawn(img) {
  let v = DRAWN.get(img)
  if (v === undefined) {
    v = false
    for (let i = 3; i < img.data.length; i += 4) if (img.data[i] >= ALPHA_MIN) { v = true; break }
    DRAWN.set(img, v)
  }
  return v
}

const FILE_RE = /^([a-z]+)(?:_(front|back))?\.png$/

const clampInt = (v, lo, hi, d) => (Number.isInteger(v) && v >= lo && v <= hi ? v : d)
const pointOf = (v, d) => (Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) && Number.isInteger(v[1]) ? [v[0], v[1]] : d)

/**
 * A pack from what the backend sent (`manifest`, the validated manifest) and the pictures decoded (`images`: file name -> { w, h, data: RGBA }).
 * Strips are found by their names (`working_front.png`, `working.png` for both sides); the manifest's `animations` change their `frames`,
 * `ticks` and `anchor`, or name another `file`. A strip that is not `frame.h` tall, or not a whole number of frames wide, is left out (`errors`).
 */
export function buildPack({ rev = '', manifest, images }) {
  const errors = []
  const fw = clampInt(manifest?.frame?.w, 1, MAX_FRAME, 32)
  const fh = clampInt(manifest?.frame?.h, 1, MAX_FRAME, 48)
  const anchor = pointOf(manifest?.anchor, [fw >> 1, fh - 1])
  const emissive = manifest?.emissive === true
  const files = new Map()   // 'action.dir' -> { file, frames?, ticks?, anchor? }
  const names = images instanceof Map ? [...images.keys()] : Object.keys(images || {})
  const get = n => (images instanceof Map ? images.get(n) : images[n])
  for (const pass of [false, true]) {   // a file for both sides first, then the ones of one side: they win
    for (const n of names) {
      const m = FILE_RE.exec(n)
      if (!m || !ACTION_SET.has(m[1]) || Boolean(m[2]) !== pass) continue
      for (const d of m[2] ? [m[2]] : DIRECTIONS) files.set(`${m[1]}.${d}`, { file: n })
    }
  }
  for (const [key, spec] of Object.entries(manifest?.animations || {})) {
    const [act, dir] = key.split('.')
    if (!ACTION_SET.has(act) || !spec || typeof spec !== 'object') continue
    for (const d of dir ? [dir] : DIRECTIONS) {
      const k = `${act}.${d}`
      const file = spec.file || files.get(k)?.file
      if (!file) continue
      files.set(k, { ...files.get(k), ...spec, file })
    }
  }
  const anims = new Map()
  const colors = new Map()
  let animated = false
  for (const [key, e] of files) {
    const img = get(e.file)
    if (!img || !img.data) { errors.push(`${e.file}: not loaded`); continue }
    if (img.h !== fh || img.w < fw || img.w % fw) { errors.push(`${e.file}: ${img.w}x${img.h} is not a strip of ${fw}x${fh} frames`); continue }
    const whole = img.w / fw
    if (whole > MAX_FRAMES) { errors.push(`${e.file}: more than ${MAX_FRAMES} frames`); continue }
    if (!drawn(img)) { errors.push(`${e.file}: nothing drawn (every pixel under alpha ${ALPHA_MIN})`); continue }
    const frames = Math.min(whole, clampInt(e.frames, 1, MAX_FRAMES, whole))
    const [ax, ay] = pointOf(e.anchor, anchor)
    if (frames > 1) animated = true
    anims.set(key, { file: e.file, frames, ticks: clampInt(e.ticks, 1, 100, 1), anchor: [ax, ay], img, fw, fh, sprs: new Array(frames).fill(null), colors })
  }
  const by = manifest?.bubble_y
  return { rev, frame: { w: fw, h: fh }, anchor, emissive, bubbleY: Number.isInteger(by) ? by : null, anims, animated, errors }
}

/** The cells of one frame of a strip (worked out once). The Spr is shared: whoever has it must not add to it. */
export function frameSpr(pack, anim, i) {
  let s = anim.sprs[i]
  if (!s) {
    s = rgbaToSpr(anim.img.data, anim.img.w, i * anim.fw, anim.fw, anim.fh, anim.anchor[0], anim.anchor[1], pack.emissive, anim.colors)
    anim.sprs[i] = s
  }
  return s
}

// ---------- the store ----------
const PACKS = new Map()   // profile -> pack
const LISTENERS = new Set()
const STATE = { version: 0 }

const bump = () => { STATE.version += 1; for (const f of [...LISTENERS]) { try { f() } catch { /* a listener that fails never breaks the others */ } } }

/** Keep (or replace) the pack of a profile, and tell whoever draws. */
export function setPack(name, pack) { PACKS.set(name, pack); bump() }
/** Forget the pack of a profile (its folder is gone). */
export function removePack(name) { if (PACKS.delete(name)) bump() }
/** Forget every pack (tests). */
export function clearPacks() { if (PACKS.size) { PACKS.clear(); bump() } }
export const getPack = name => (PACKS.size ? PACKS.get(name) || null : null)
export const packRev = name => (PACKS.size ? PACKS.get(name)?.rev || '' : '')
/**
 * Does the strip this agent shows at its desk (its state's action and what it falls back to, either side) have more than one frame? Then the scene
 * animates even when nobody works. The activities of the common room (eat, read, coffee...) do not count: they animate when something else does,
 * as the procedural ones do (the planner of the room knows who is where; this does not).
 */
export function packAnimatesFor(a) {
  const pack = PACKS.size ? PACKS.get(a.name) : null
  if (!pack || !pack.animated) return false
  return fallbackChain(spriteAction(a, 'front', undefined, {})).some(act => DIRECTIONS.some(d => (pack.anims.get(`${act}.${d}`)?.frames || 0) > 1))
}
export const packNames = () => [...PACKS.keys()]
/** A number that changes whenever a pack does (the page repaints on it), with the `subscribe` of useSyncExternalStore. */
export const packsVersion = () => STATE.version
export const subscribePacks = f => { LISTENERS.add(f); return () => { LISTENERS.delete(f) } }

/**
 * What an agent shows from its pack at this image: `{ pack, action, anim, idx, standing }`, or null (no pack, or nothing in it applies:
 * the procedural bot is drawn).
 */
export function pickCustom(a, facing, frame, seatKind, opt = {}) {
  const pack = getPack(a.name)
  if (!pack) return null
  const action = spriteAction(a, facing, seatKind, opt)
  const hit = resolveAnim(pack, action, facing)
  if (!hit) return null
  return { pack, action: hit.action, anim: hit.anim, idx: frameIndex(hit.anim, frame, hit.action, opt.step || 0), standing: STANDING_ACTIONS.has(hit.action) }
}

/** `sleeping` as the procedural bot knows it (a "zz" by a bot that dozes or naps). */
export const sleepsAt = (a, opt) => SLEEP_POSES.has(poseOf(a, opt))
