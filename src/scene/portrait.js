/* Inspector portrait: the same sprite, front view, on a 28 x 30 buffer. */
import { agentSprite, GREY_STATES } from './agent.js'
import { Px } from './raster.js'
import { frameSpr, getPack, resolveAnim } from './spritePacks.js'

/**
 * The picture of an agent's pack for the portrait and the face: `{ spr, own }` or null. `own`: the pack drew a `portrait`, placed by its anchor like
 * the procedural bot is; else it is the first frame of `active` / `idle` (front), and the picture is put where its head and shoulders fit (its top
 * centre at the top centre of the buffer) since a whole body is bigger than a portrait.
 */
function packPicture(a) {
  const pack = getPack(a.name)
  const hit = pack ? resolveAnim(pack, 'portrait', 'front') : null
  return hit ? { spr: frameSpr(pack, hit.anim, 0), own: hit.action === 'portrait' } : null
}

/** Blit `spr` with the top centre of its cells at (cx, top). */
function blitTop(spr, px, cx, top, grey) {
  let x0 = 1e9
  let x1 = -1e9
  let y0 = 1e9
  for (const k of spr.m.keys()) {
    const x = (k & 511) - 256
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, (k >> 9) - 128)
  }
  if (x0 > x1) return
  spr.blit(px, cx - Math.round((x0 + x1) / 2), top - y0, grey)
}

/** The head alone, 14 x 14, for the labels of the scene (the same sprite: who knows the character knows its label). */
export const FACE_SIZE = 14
export function face(a) {
  const px = new Px(FACE_SIZE, FACE_SIZE)
  const grey = GREY_STATES.has(a.state) && a.state !== 'stale'
  const pic = packPicture(a)
  if (pic) { blitTop(pic.spr, px, 7, 0, grey); return { W: FACE_SIZE, H: FACE_SIZE, d: px.d } }
  agentSprite({ ...a, state: 'active', sleepy: false }, 'front', 1).blit(px, 7, 30, grey)   // no bubble, no crystal row: the head only
  return { W: FACE_SIZE, H: FACE_SIZE, d: px.d }
}

export function portrait(a) {
  const px = new Px(28, 30)
  const pic = packPicture(a)
  if (pic) {
    const grey = GREY_STATES.has(a.state) && a.state !== 'stale'
    if (pic.own) pic.spr.blit(px, 14, 29, grey)
    else blitTop(pic.spr, px, 14, 0, grey)
    return { W: 28, H: 30, d: px.d }
  }
  const shown = { ...a, state: a.state === 'waiting' ? 'active' : a.state }
  agentSprite(shown, 'front', 1).blit(px, 14, 29, GREY_STATES.has(a.state) && a.state !== 'stale')
  return { W: 28, H: 30, d: px.d }
}
