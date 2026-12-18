// Renders the scene engine to PNGs, for a look at a layout (nothing here is shipped: the plugin is built from src/ only).
//   node tools/scene-preview.mjs <outDir> [--size large|compact] [--agents N] [--frame F] [--zoom K] [--crop x0,y0,x1,y1]
// Writes day.png and night.png (the postcard of the room: no HUD, no labels), plus day-zoom.png / night-zoom.png when --zoom is given
// (the picture enlarged K times, nearest neighbour; with --crop, only that rectangle of art pixels). The team is fixed (names, states), so two
// renders of two versions are comparable: some bots work at their desks, the rest rest in the zones, and a few of them are caught while they walk.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DECOR_OFF, layoutScene, toSceneModel, wanderStep, withMotion } from '../src/scene/index.js'
import { postcardBuffer } from '../src/ui/postcard.js'
import { encodePng } from './animal-png.mjs'

const args = process.argv.slice(2)
const out = args.find((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--'))
const opt = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null }
if (!out) { console.error('usage: node tools/scene-preview.mjs <outDir> [--size large|compact] [--agents N] [--frame F] [--zoom K] [--crop x0,y0,x1,y1]'); process.exit(1) }
const size = opt('size') === 'compact' ? 'compact' : 'large'
const N = Number(opt('agents') || 14)
const frame = Number(opt('frame') || 0)
const zoom = Number(opt('zoom') || 0)
const crop = opt('crop') ? opt('crop').split(',').map(Number) : null
const NOW0 = 1_800_000_000_000
const STATES = ['working', 'idle', 'idle', 'working', 'idle', 'working', 'idle', 'queued', 'working', 'waiting', 'idle', 'working', 'idle', 'new']

function sceneOf(night) {
  const slugs = ['alpha', 'beta']
  const boards = slugs.map(slug => ({ slug, counts: { todo: 1, done: 2 }, total: 3, blocked: [] }))
  const agents = Array.from({ length: N }, (_, i) => ({ name: `bot${String(i).padStart(2, '0')}`, state: STATES[i % STATES.length], home: i % 5 !== 4 ? slugs[i % 2] : null, description: '', lastActivityMs: 1, officeMeta: {}, running: Array.from({ length: i % 4 }, (_, k) => ({ id: `t${i}${k}`, title: `T-${k}` })) }))
  const model = toSceneModel({ agents, boards, ops: null }, { nowMs: NOW0, night, officeSize: size, decor: DECOR_OFF })
  model.markers = false
  return { model, layout: layoutScene(model) }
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
for (const night of [false, true]) {
  const s = sceneOf(night)
  save(`${night ? 'night' : 'day'}.png`, postcardBuffer(withWalkers(s, night), s.model, frame))
}
console.log(`${size}, ${N} agents, frame ${frame} -> ${out}`)
