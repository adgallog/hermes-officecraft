// Renders the scene engine to PNGs, for a look at a layout (nothing here is shipped: the plugin is built from src/ only).
//   node tools/scene-preview.mjs <outDir> [--size plan|large|compact] [--aspect 16:9,4:3] [--agents N] [--frame F] [--zoom K] [--crop x0,y0,x1,y1] [--packs <dir>|none]
// Writes day.png and night.png (the postcard of the room: no HUD, no labels), plus day-zoom.png / night-zoom.png when --zoom is given
// (the plan office, --size plan, is laid out for an aspect of its box: one pair per aspect, day-16x9.png, night-16x9.png... default 16:9; --aspect takes W:H or a number)
// The bots wear the animal packs of --packs (default: officecraft-sprites next to the Hermes home, if there is one: one species per bot, in turn), else they are the procedural bot
// (the picture enlarged K times, nearest neighbour; with --crop, only that rectangle of art pixels). The team is fixed (names, states), so two
// renders of two versions are comparable: some bots work at their desks, the rest rest in the zones, and a few of them are caught while they walk.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DECOR_OFF, layoutScene, toSceneModel, wanderStep, withMotion } from '../src/scene/index.js'
import { buildPack, clearPacks, setPack } from '../src/scene/spritePacks.js'
import { postcardBuffer } from '../src/ui/postcard.js'
import { decodePng, encodePng } from './animal-png.mjs'

const args = process.argv.slice(2)
const out = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'))
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null }
if (!out) { console.error('usage: node tools/scene-preview.mjs <outDir> [--size plan|large|compact] [--aspect 16:9,4:3] [--agents N] [--frame F] [--zoom K] [--crop x0,y0,x1,y1] [--packs <dir>|none]'); process.exit(1) }
const size = ['compact', 'plan'].includes(opt('size')) ? opt('size') : 'large'
const aspects = (opt('aspect') || '16:9').split(',').map(s => { const [a, b] = s.split(':').map(Number); return { label: s.replace(':', 'x'), ratio: b ? a / b : a } })
const N = Number(opt('agents') || 14)
const frame = Number(opt('frame') || 0)
const zoom = Number(opt('zoom') || 0)
const crop = opt('crop') ? opt('crop').split(',').map(Number) : null
const NOW0 = 1_800_000_000_000
const PACKS_DIR = opt('packs') || 'E:/CODE/Hermes/officecraft-sprites'
const STATES = ['working', 'idle', 'idle', 'working', 'idle', 'working', 'idle', 'queued', 'working', 'waiting', 'idle', 'working', 'idle', 'new']

/** The animal packs on disk (one folder a species: its manifest and its strips), given to the bots in turn; the species used, or [] when there is none. */
function loadPacks(names) {
  clearPacks()
  if (PACKS_DIR === 'none' || !existsSync(PACKS_DIR)) return []
  const species = readdirSync(PACKS_DIR).filter(d => existsSync(join(PACKS_DIR, d, 'manifest.json'))).sort()
  const built = species.map(sp => {
    const dir = join(PACKS_DIR, sp)
    const images = new Map(readdirSync(dir).filter(f => f.endsWith('.png') && f !== 'portrait_front.png').map(f => [f, decodePng(readFileSync(join(dir, f)))]))
    return buildPack({ rev: sp, manifest: JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), images })
  })
  names.forEach((n, i) => setPack(n, built[i % built.length]))
  return species
}

function sceneOf(night, aspect) {
  const slugs = ['alpha', 'beta']
  const boards = slugs.map(slug => ({ slug, counts: { todo: 1, done: 2 }, total: 3, blocked: [] }))
  const agents = Array.from({ length: N }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: STATES[i % STATES.length], home: i % 5 !== 4 ? slugs[i % 2] : null, description: '', lastActivityMs: 1, officeMeta: {}, running: Array.from({ length: i % 4 }, (_, k) => ({ id: `t${i}${k}`, title: `T-${k}` })) }))
  const model = toSceneModel({ agents, boards, ops: null }, { nowMs: NOW0, night, officeSize: size, decor: DECOR_OFF })
  model.markers = false
  return { model, layout: layoutScene(model, { aspect }) }
}

/** The room a few seconds into a block where several bots are on their way (the second with the most walkers, within a minute). */
function withWalkers({ model, layout }, night) {
  let prev = null
  let best = null
  const t0 = Math.floor(NOW0 / 105_000) * 105_000
  for (let s = 0; s <= 60; s++) {
    const r = wanderStep(model.agents, layout, t0 + s * 1000, prev, { night })
    prev = r.prev
    if (!best || r.walkers.length > best.walkers.length) best = r
  }
  return best && best.walkers.length ? withMotion(layout, best) : layout
}

function save(name, buf) {
  writeFileSync(join(out, name), encodePng(buf.W, buf.H, buf.d))
  if (!zoom) return
  const [x0, y0, x1, y1] = crop ? [Math.max(0, crop[0]), Math.max(0, crop[1]), Math.min(buf.W, crop[2]), Math.min(buf.H, crop[3])] : [0, 0, buf.W, buf.H]
  const W = (x1 - x0) * zoom
  const H = (y1 - y0) * zoom
  const d = new Uint8ClampedArray(W * H * 4)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = ((y0 + Math.floor(y / zoom)) * buf.W + x0 + Math.floor(x / zoom)) * 4
      d.set(buf.d.subarray(i, i + 4), (y * W + x) * 4)
    }
  }
  writeFileSync(join(out, name.replace('.png', '-zoom.png')), encodePng(W, H, d))
}

mkdirSync(out, { recursive: true })
const used = loadPacks(Array.from({ length: N }, (_, i) => `bot${String(i).padStart(2, '0')}`))
for (const a of size === 'plan' ? aspects : [null]) {
  for (const night of [false, true]) {
    const s = sceneOf(night, a?.ratio)
    save(`${night ? 'night' : 'day'}${a ? `-${a.label}` : ''}.png`, postcardBuffer(withWalkers(s, night), s.model, frame))
  }
}
console.log(`${size}${size === 'plan' ? ` ${aspects.map(a => a.label).join(',')}` : ''}, ${N} agents, ${used.length ? `packs: ${used.join(' ')}` : 'procedural bots'}, frame ${frame} -> ${out}`)
