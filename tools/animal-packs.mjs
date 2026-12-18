#!/usr/bin/env node
/* Animal sprite packs for Officecraft (docs/SPRITES.md, "Animal packs generator").
 *
 *   node tools/animal-packs.mjs <dest> [--only jaguar,owl] [--force] [--preview <dir>]
 *
 * For every profile of tools/animal-species.mjs it draws the procedural bot of Officecraft (src/scene/agent.js, the body only: `opt.bare`) for every action,
 * side and frame of a pack, turns it into its animal (fur for skin, an animal head over the head, a tail and the other features that stand out of the
 * silhouette) and writes `<dest>/<profile>/`: `manifest.json` and the PNG strips `<action>_<front|back>.png`. The clothes of the role, the poses and the
 * rhythm stay the procedural bot's; the anchors are placed so that a frame covers the same cells as the procedural body (tests/js/animal-packs.test.mjs).
 * Previews (a contact sheet per profile and `all.png`) go to `--preview` (default: `<dest>/_preview`). Node only, no dependency. Deterministic. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { agentSprite, STAND } from '../src/scene/agent.js'
import { SEAT_Z } from '../src/scene/constants.js'
import { lookOf, PAL } from '../src/scene/palette.js'
import { headOf } from '../src/scene/poses.js'
import { Spr } from '../src/scene/raster.js'
import { encodePng } from './animal-png.mjs'
import { PEN, SPECIES } from './animal-species.mjs'
import { allSheet, packSheets } from './animal-sheet.mjs'

/** The size of a frame, and where the origin of the procedural bot (its seat) falls in it. */
export const FRAME = Object.freeze({ w: 48, h: 64, ox: 24, oy: 50 })

/**
 * The actions of a pack: how to ask the procedural bot for each frame. `sides`: the sides drawn; `n`: frames of the strip; `ticks`: images of 260 ms a
 * frame (the procedural cycle); `standing`: the anchor is the floor (the origin + SEAT_Z); `at(i, side)`: the arguments of agentSprite.
 * The state that draws a sprite is the state of its action (docs/SPRITES.md, "How an action is chosen").
 */
const BOTH = ['front', 'back']
export const ACTIONS = Object.freeze([
  { id: 'working', sides: BOTH, n: 4, at: i => ({ state: 'working', frame: i }) },
  { id: 'waiting', sides: BOTH, n: 4, at: i => ({ state: 'waiting', frame: i }) },
  { id: 'active', sides: BOTH, n: 14, at: i => ({ state: 'active', frame: i }) },
  { id: 'stale', sides: BOTH, n: 1, at: () => ({ state: 'stale', frame: 1 }) },
  { id: 'unknown', sides: BOTH, n: 1, at: () => ({ state: 'unknown', frame: 1 }) },
  { id: 'idle', sides: BOTH, n: 1, at: () => ({ state: 'idle', frame: 1 }) },
  { id: 'sleep', sides: BOTH, n: 1, at: () => ({ state: 'idle', sleepy: true, frame: 1 }) },
  // a bot that waits for a colleague's card is drawn on its feet, arms down: the first step of the walk
  { id: 'queued', sides: BOTH, n: 1, standing: true, at: () => ({ state: 'idle', pose: 'walk', step: 0, frame: 0 }) },
  { id: 'walk', sides: BOTH, n: 4, standing: true, at: i => ({ state: 'idle', pose: 'walk', step: i, frame: 0 }) },
  { id: 'foosball', sides: BOTH, n: 4, standing: true, at: i => ({ state: 'idle', pose: 'foosball', seat: 'foosball', frame: i }) },
  { id: 'coffee', sides: BOTH, n: 12, standing: true, at: i => ({ state: 'idle', pose: 'coffee', seat: 'coffee', frame: i }) },
  { id: 'sofa', sides: ['front'], n: 1, at: () => ({ state: 'idle', seatKind: 'sofa', frame: 1 }) },
  { id: 'sit', sides: BOTH, n: 1, at: () => ({ state: 'idle', seat: 'table', frame: 1 }) },
  { id: 'nap', sides: BOTH, n: 1, at: (i, side) => ({ state: 'idle', pose: 'nap', ...(side === 'front' ? { seatKind: 'sofa' } : { seat: 'table' }), frame: 1 }) },
  { id: 'doze', sides: BOTH, n: 1, at: () => ({ state: 'idle', pose: 'doze', seat: 'table', frame: 1 }) },
  { id: 'eat', sides: BOTH, n: 12, at: i => ({ state: 'idle', pose: 'eat', seat: 'table', frame: i }) },
  { id: 'read', sides: BOTH, n: 12, at: (i, side) => ({ state: 'idle', pose: 'read', ...(side === 'front' ? { seat: 'bean' } : {}), frame: i }) },
  { id: 'board', sides: BOTH, n: 12, at: i => ({ state: 'idle', pose: 'board', seat: 'arm', frame: i }) },
  { id: 'console', sides: BOTH, n: 12, at: i => ({ state: 'idle', pose: 'console', seat: 'console', frame: i }) },
  { id: 'portrait', sides: ['front'], n: 1, portrait: true, at: () => ({ state: 'active', frame: 1 }) }
])

/** The agent a profile is: its name and the description of its profile.yaml dress it (src/scene/wardrobe.js roleOf), as the scene model does. */
export const agentOf = (name, extra = {}) => ({
  name, state: 'idle', sleepy: false, description: SPECIES[name].description, skills: [], copiedSkills: [], roleOverride: null, modelRole: null, ...extra
})

/** The procedural body of one frame (no head, no signs). */
export function bareBody(profile, action, i, side) {
  const q = action.at(i, side)
  const a = agentOf(profile, { state: q.state, sleepy: !!q.sleepy })
  const opt = { art: true, marker: false, bare: true, ...(q.pose ? { pose: q.pose, step: q.step || 0 } : {}), ...(q.seat ? { seat: q.seat } : {}) }
  return { spr: agentSprite(a, side, q.frame, q.seatKind, opt), q, a, opt }
}

/** The head as the procedural bot sets it (agent.js): its centre (x, y), the eyes and whether the body stands on its legs. */
export function headSet(a, side, q) {
  const pose = q.pose || null
  const hd = pose ? headOf(pose, q.frame) : { dx: 0, dy: 0, eyes: null }
  const typing = a.state === 'working'
  const bob = typing && q.frame % 2 && pose !== 'walk' ? -1 : 0
  const sleepy = a.state === 'idle' && a.sleepy && !pose
  const droop = a.state === 'stale' ? (side === 'back' ? 3 : 2) : 0
  const up = (a.state === 'waiting' && q.seatKind !== 'sofa' && !pose) || ['walk', 'foosball', 'coffee'].includes(pose)
  const blink = a.state === 'active' && q.frame % 14 === 0
  const eyes = sleepy || blink || hd.eyes === 'closed' ? 'closed' : droop || hd.eyes === 'down' ? 'down' : 'open'
  return { x: (sleepy ? 1 : 0) + hd.dx, y: -22 + bob + (sleepy ? 1 : 0) + droop + hd.dy - (up ? STAND : 0), eyes, talk: a.state === 'waiting', by: up ? -STAND : 0, bob, up, pose, state: a.state }
}

const rgbKey = c => (Math.round(c[0]) << 16) | (Math.round(c[1]) << 8) | Math.round(c[2])

/** The body in the colours of the animal: the skin of the look (hands, neck) becomes fur, the hands of a species may have a colour of their own. */
function furred(spr, sp, a, side, h) {
  const skin = rgbKey(lookOf(a.name).skin[0])
  const skin2 = rgbKey(lookOf(a.name).skin[1])
  const out = new Spr()
  for (const [k, c] of spr.m) {
    const key = rgbKey(c)
    if (key !== skin && key !== skin2) { out.m.set(k, c); continue }
    const x = (k & 511) - 256
    const y = (k >> 9) - 128
    const neck = side === 'front' && x >= -1 && x <= 0 && y >= -16 + h.bob + h.by && y <= -15 + h.bob + h.by
    out.m.set(k, neck ? sp.neck || sp.fur[0] : sp.hand || sp.fur[0])
  }
  return out
}

/** One frame of an animal: the body of the procedural bot in fur, with the pieces of the species around it. */
export function animalFrame(profile, action, i, side) {
  const sp = SPECIES[profile]
  const { spr, q, a } = bareBody(profile, action, i, side)
  const h = headSet(a, side, q)
  const kit = {
    side, back: side === 'back', eyes: h.eyes, talk: h.talk, by: h.by, pose: h.pose, state: h.state, frame: q.frame, up: h.up, hx: h.x, hy: h.y,
    head: new PEN(h.x, h.y), behind: new PEN(0, h.by), over: new PEN(0, h.by), paint: new PEN(0, h.by)
  }
  sp.draw(kit)
  const out = new Spr()
  const outline = PAL.outline
  out.add(kit.behind.lay, outline)
  const body = furred(spr, sp, a, side, h)
  for (const [k, c] of body.m) out.m.set(k, c)
  out.add(kit.over.lay, outline)
  for (const [k, c] of kit.paint.lay.m) { const b = out.m.get(k); if (b && b !== outline) out.m.set(k, c) }   // painted on the body: only where it has a cell
  out.add(kit.head.lay, outline)
  return { spr: out, bare: spr, q, a }
}

// ---------- strips ----------
/** A Spr as RGBA at (ox, oy) of a frame. Cells that fall out of it are counted (`clipped`). */
function paint(spr, rgba, stride, x0, ox, oy, fh) {
  let clipped = 0
  for (const [k, c] of spr.m) {
    const x = ox + (k & 511) - 256
    const y = oy + (k >> 9) - 128
    if (x < 0 || x >= FRAME.w || y < 0 || y >= fh) { clipped++; continue }
    const j = (y * stride + x0 + x) * 4
    rgba[j] = Math.round(c[0]); rgba[j + 1] = Math.round(c[1]); rgba[j + 2] = Math.round(c[2]); rgba[j + 3] = 255
  }
  return clipped
}

/** The strips of a profile: [{ file, action, side, frames, w, h, rgba }], and the manifest. */
export function packOf(profile) {
  const strips = []
  const animations = {}
  let clipped = 0
  for (const action of ACTIONS) {
    for (const side of action.sides) {
      const w = FRAME.w * action.n
      const rgba = new Uint8ClampedArray(w * FRAME.h * 4)
      let ay = FRAME.oy
      for (let i = 0; i < action.n; i++) {
        const { spr } = animalFrame(profile, action, i, side)
        if (action.portrait) {   // the window of the inspector: 28 x 30, its bottom centre on the anchor
          let top = 1e9
          for (const k of spr.m.keys()) top = Math.min(top, FRAME.oy + (k >> 9) - 128)
          ay = Math.max(FRAME.oy - 4, top + 29)
        }
        clipped += paint(spr, rgba, w, i * FRAME.w, FRAME.ox, FRAME.oy, FRAME.h)
      }
      strips.push({ file: `${action.id}_${side}.png`, action: action.id, side, frames: action.n, w, h: FRAME.h, rgba, ay })
    }
    const anchor = action.standing ? [FRAME.ox, FRAME.oy + SEAT_Z] : action.portrait ? [FRAME.ox, strips[strips.length - 1].ay] : null
    animations[action.id] = { ticks: 1, ...(anchor ? { anchor } : {}) }
  }
  const manifest = { version: 1, frame: { w: FRAME.w, h: FRAME.h }, anchor: [FRAME.ox, FRAME.oy], emissive: false, bubble_y: -44, animations }
  return { profile, strips, manifest, clipped }
}

const manifestText = m => `${JSON.stringify(m, null, 2)}\n`

/** Write a pack into `<dest>/<profile>/`. Returns the files written and the ones kept (they exist, no `force`). */
export function writePack(dest, pack, force = false) {
  const dir = join(dest, pack.profile)
  mkdirSync(dir, { recursive: true })
  const written = []
  const kept = []
  const put = (name, data) => {
    const p = join(dir, name)
    if (existsSync(p) && !force) { kept.push(name); return }
    writeFileSync(p, data)
    written.push(name)
  }
  for (const s of pack.strips) put(s.file, encodePng(s.w, s.h, s.rgba))
  put('manifest.json', manifestText(pack.manifest))
  return { written, kept }
}

// ---------- the command ----------
function parse(argv) {
  const o = { dest: null, only: null, force: false, preview: null }
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]
    if (v === '--force') o.force = true
    else if (v === '--only') o.only = String(argv[++i] || '').split(',').map(s => s.trim()).filter(Boolean)
    else if (v === '--preview') o.preview = argv[++i]
    else if (v.startsWith('--')) throw new Error(`unknown option ${v}`)
    else if (!o.dest) o.dest = v
    else throw new Error(`unexpected argument ${v}`)
  }
  if (!o.dest) throw new Error('usage: node tools/animal-packs.mjs <dest> [--only jaguar,owl] [--force] [--preview <dir>]')
  return o
}

export async function main(argv) {
  const o = parse(argv)
  const dest = resolve(o.dest)
  const names = Object.keys(SPECIES).filter(n => !o.only || o.only.includes(n))
  for (const n of o.only || []) if (!SPECIES[n]) throw new Error(`no species for ${n} (known: ${Object.keys(SPECIES).join(', ')})`)
  const preview = resolve(o.preview || join(dest, '_preview'))
  mkdirSync(preview, { recursive: true })
  const packs = []
  for (const n of names) {
    const pack = packOf(n)
    if (pack.clipped) throw new Error(`${n}: ${pack.clipped} cells fall out of the ${FRAME.w}x${FRAME.h} frame`)
    const r = writePack(dest, pack, o.force)
    console.log(`${n}: ${r.written.length} written, ${r.kept.length} kept${r.kept.length ? ' (use --force to overwrite)' : ''}`)
    packs.push(pack)
    const sheets = packSheets(pack, FRAME)
    writeFileSync(join(preview, `${n}.png`), encodePng(sheets.full.w, sheets.full.h, sheets.full.rgba))
    writeFileSync(join(preview, `${n}_key.png`), encodePng(sheets.key.w, sheets.key.h, sheets.key.rgba))
  }
  if (packs.length) {
    const all = allSheet(packs, FRAME)
    writeFileSync(join(preview, 'all.png'), encodePng(all.w, all.h, all.rgba))
  }
  return packs
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exit(1) })
}
