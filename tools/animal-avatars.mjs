#!/usr/bin/env node
/* Profile pictures from the animal packs: `node tools/animal-avatars.mjs <spritesRoot> <profilesRoot> [--only a,b] [--force] [--preview dir]`.
 * For every pack under <spritesRoot> that has a profile under <profilesRoot>, writes `<profile>/assets/avatar.png` (what Hermes Desktop's
 * profiles.set_asset stores and its sidebar shows in a circle): 256 x 256, opaque, the head of the animal (the idle_front frame of its pack, a window
 * around the head the generator places, see headSet) scaled by an integer factor with nearest neighbour, on the pastel of AVATAR_BG. The profile
 * `default` is HERMES_HOME itself (the parent of `profiles/`), as hermes_cli.profiles.get_profile_dir resolves it. An existing avatar is kept unless
 * `--force`. Node only, no dependency. Deterministic. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ACTIONS, FRAME, agentOf, headSet } from './animal-packs.mjs'
import { decodePng, encodePng } from './animal-png.mjs'
import { AVATAR_BG } from './animal-species.mjs'
import { Canvas } from './animal-sheet.mjs'

export const SIZE = 256
export const SCALE = 10
export const CROP = 24                     // frame columns: 24 x 10 = 240, 8 px of margin on each side
export const ROWS = 26                     // frame rows: 26 x 10 = 260, the 4 px over the edge are cut (the body fills the circle down to its rim)
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))

/** The window of the idle_front frame that holds the head: centred on the head (its centre row 13 of 26), so the ears fit the circle. */
export function headWindow(profile) {
  const idle = ACTIONS.find(a => a.id === 'idle')
  const q = idle.at(0, 'front')
  const h = headSet(agentOf(profile, { state: q.state, sleepy: !!q.sleepy }), 'front', q)
  const cx = FRAME.ox + h.x            // the head is symmetrical about x = -0.5: the boundary between two columns
  const cy = FRAME.oy + h.y
  return { x0: cx - CROP / 2, y0: cy - 13 }
}

/** `strip`: the decoded idle_front.png of a pack. Returns the 256 x 256 RGBA of the avatar and the number of animal pixels in it. */
export function renderAvatar(profile, strip, bgHex) {
  const bg = hex(bgHex)
  const out = new Uint8ClampedArray(SIZE * SIZE * 4)
  for (let i = 0; i < SIZE * SIZE; i++) { out[i * 4] = bg[0]; out[i * 4 + 1] = bg[1]; out[i * 4 + 2] = bg[2]; out[i * 4 + 3] = 255 }
  const { x0, y0 } = headWindow(profile)
  const off = (SIZE - CROP * SCALE) / 2
  const offY = (SIZE - ROWS * SCALE) / 2
  let drawn = 0
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < CROP; x++) {
      const sx = x0 + x
      const sy = y0 + y
      if (sx < 0 || sy < 0 || sx >= strip.w || sy >= strip.h) continue
      const j = (sy * strip.w + sx) * 4
      if (strip.data[j + 3] < 128) continue
      drawn++
      for (let dy = 0; dy < SCALE; dy++) for (let dx = 0; dx < SCALE; dx++) {
        const py = offY + y * SCALE + dy
        if (py < 0 || py >= SIZE) continue
        const o = (py * SIZE + off + x * SCALE + dx) * 4
        out[o] = strip.data[j]; out[o + 1] = strip.data[j + 1]; out[o + 2] = strip.data[j + 2]
      }
    }
  }
  return { rgba: out, drawn }
}

/** Where the avatar of a profile goes: `default` is HERMES_HOME (the parent of the profiles folder), the others `<profilesRoot>/<name>`. */
export const profileDir = (profilesRoot, name) => (name === 'default' ? dirname(resolve(profilesRoot)) : join(resolve(profilesRoot), name))

function parse(argv) {
  const o = { sprites: null, profiles: null, only: null, force: false, preview: null }
  const pos = []
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]
    if (v === '--force') o.force = true
    else if (v === '--only') o.only = String(argv[++i] || '').split(',').map(s => s.trim()).filter(Boolean)
    else if (v === '--preview') o.preview = argv[++i]
    else if (v.startsWith('--')) throw new Error(`unknown option ${v}`)
    else pos.push(v)
  }
  if (pos.length !== 2) throw new Error('usage: node tools/animal-avatars.mjs <spritesRoot> <profilesRoot> [--only a,b] [--force] [--preview dir]')
  ;[o.sprites, o.profiles] = pos
  return o
}

/** Circle mask of a 256 avatar sampled to `n` pixels, onto `cv` at (dx, dy). */
function circle(cv, rgba, n, dx, dy, bg) {
  const step = SIZE / n
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const inside = (x + 0.5 - n / 2) ** 2 + (y + 0.5 - n / 2) ** 2 <= (n / 2) ** 2
    if (!inside) continue
    const j = (Math.floor((y + 0.5) * step) * SIZE + Math.floor((x + 0.5) * step)) * 4
    cv.fill([rgba[j], rgba[j + 1], rgba[j + 2]], dx + x, dy + y, dx + x + 1, dy + y + 1)
  }
}

export function contactSheet(items) {
  const small = 64
  const pad = 16
  const perSmall = 7
  const perBig = 4
  const W = Math.max(perSmall * (small + pad), perBig * (SIZE + pad)) + pad
  const rowsSmall = Math.ceil(items.length / perSmall)
  const rowsBig = Math.ceil(items.length / perBig)
  const H = pad + rowsSmall * (small + 28) + pad + rowsBig * (SIZE + 28) + pad
  const cv = new Canvas(W, H)
  cv.fill([236, 232, 226])
  items.forEach((it, n) => {
    const x = pad + (n % perSmall) * (small + pad)
    const y = pad + Math.floor(n / perSmall) * (small + 28)
    circle(cv, it.rgba, small, x, y)
    cv.text(it.name, x, y + small + 6, 2)
  })
  const top = pad + rowsSmall * (small + 28) + pad
  items.forEach((it, n) => {
    const x = pad + (n % perBig) * (SIZE + pad)
    const y = top + Math.floor(n / perBig) * (SIZE + 28)
    circle(cv, it.rgba, SIZE, x, y)
    cv.text(it.name, x, y + SIZE + 6, 2)
  })
  return { w: cv.w, h: cv.h, rgba: cv.rgba }
}

export function main(argv) {
  const o = parse(argv)
  const sprites = resolve(o.sprites)
  const names = readdirSync(sprites, { withFileTypes: true }).filter(d => d.isDirectory() && AVATAR_BG[d.name] && (!o.only || o.only.includes(d.name))).map(d => d.name).sort()
  const preview = o.preview ? resolve(o.preview) : null
  if (preview) mkdirSync(preview, { recursive: true })
  const items = []
  const results = []
  for (const name of names) {
    const dir = profileDir(o.profiles, name)
    const idle = join(sprites, name, 'idle_front.png')
    if (!existsSync(dir)) { console.log(`${name}: no profile folder ${dir}, skipped`); results.push({ name, status: 'no-profile' }); continue }
    if (!existsSync(idle)) { console.log(`${name}: no idle_front.png in its pack, skipped`); results.push({ name, status: 'no-pack' }); continue }
    const { rgba, drawn } = renderAvatar(name, decodePng(readFileSync(idle)), AVATAR_BG[name])
    if (!drawn) throw new Error(`${name}: no animal pixel in the head window`)
    const png = encodePng(SIZE, SIZE, rgba)
    if (png.length >= 2000000) throw new Error(`${name}: avatar of ${png.length} bytes, over the 2,000,000 of Hermes`)
    const file = join(dir, 'assets', 'avatar.png')
    let status = 'written'
    if (existsSync(file) && !o.force) status = 'kept'
    else { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, png) }
    console.log(`${name}: ${status} ${file} (${png.length} bytes)${status === 'kept' ? ' (use --force to overwrite)' : ''}`)
    results.push({ name, status, file })
    items.push({ name, rgba })
    if (preview) writeFileSync(join(preview, `${name}.png`), png)
  }
  if (preview && items.length) { const s = contactSheet(items); writeFileSync(join(preview, 'all.png'), encodePng(s.w, s.h, s.rgba)) }
  return results
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)) } catch (e) { console.error(e.message); process.exit(1) }
}
