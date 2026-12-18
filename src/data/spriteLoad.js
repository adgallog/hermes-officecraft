/* Sprite packs, page side: PNG files (base64) -> RGBA -> packs of src/scene/spritePacks.js. No SDK, no React: the hook is in sprites.js. */
import { buildPack, packNames, removePack, setPack } from '../scene/spritePacks.js'

const bytesOf = b64 => {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** The pixels of a canvas-sized drawing of `src` (an ImageBitmap or an Image): `{ w, h, data }` RGBA, not premultiplied. */
function pixelsOf(src, w, h) {
  const cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h })
  const g = cv.getContext('2d', { willReadFrequently: true })
  g.drawImage(src, 0, 0)
  return { w, h, data: g.getImageData(0, 0, w, h).data }
}

/** A PNG (base64) as RGBA pixels. Blob -> createImageBitmap; where that fails, an Image on a data URL. Throws when neither can read it. */
export async function decodePng(b64) {
  const bytes = bytesOf(b64)
  try {
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    try { return pixelsOf(bmp, bmp.width, bmp.height) } finally { bmp.close?.() }
  } catch {
    return new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => { try { resolve(pixelsOf(img, img.naturalWidth, img.naturalHeight)) } catch (e) { reject(e) } }
      img.onerror = () => reject(new Error('image not readable'))
      img.src = `data:image/png;base64,${b64}`
    })
  }
}

const loaded = new Map()   // profile -> the revision last read (whether it worked or not: a broken pack is not asked for again until it changes)
const warned = new Set()

const warn = (profile, rev, errors) => {
  const key = `${profile}@${rev}`
  if (!errors.length || warned.has(key)) return
  warned.add(key)
  console.warn(`hermes-officecraft: sprite pack "${profile}":`, errors.join('; '))
}

/** One pack from the answer of `GET /sprites/{profile}`: decodes the pictures and builds the pack. Never throws for a bad picture (it is left out). */
export async function packFromBody(body, decode = decodePng) {
  const names = Object.keys(body?.files || {})
  const images = new Map()
  const errors = [...(body?.errors || [])]
  const done = await Promise.allSettled(names.map(n => decode(body.files[n])))
  done.forEach((r, i) => { if (r.status === 'fulfilled' && r.value?.data) images.set(names[i], r.value); else errors.push(`${names[i]}: could not be decoded`) })
  const pack = buildPack({ rev: String(body?.rev || ''), manifest: body?.manifest, images })
  pack.errors.unshift(...errors)
  return pack
}

/**
 * Bring the packs the page holds to what `GET /sprites` lists: read the ones whose revision changed, forget the ones that are gone. A pack that fails to
 * load leaves the procedural bot (and a message in the console); nothing here throws.
 */
export async function syncPacks(rest, list, decode = decodePng) {
  const packs = list?.packs && typeof list.packs === 'object' ? list.packs : {}
  for (const name of packNames()) if (!(name in packs)) { removePack(name); loaded.delete(name) }
  for (const [name, info] of Object.entries(packs)) {
    const rev = String(info?.rev || '')
    if (loaded.get(name) === rev) continue
    loaded.set(name, rev)
    try {
      if (!info?.files?.length) { removePack(name); warn(name, rev, info?.errors || []); continue }
      const body = await rest(`/sprites/${encodeURIComponent(name)}`, { timeoutMs: 20_000 })
      const pack = await packFromBody(body, decode)
      if (body?.manifest && pack.anims.size) setPack(name, pack)
      else removePack(name)
      warn(name, rev, pack.errors)
    } catch (e) {
      loaded.delete(name)   // asked again at the next poll
      console.warn(`hermes-officecraft: sprite pack "${name}" could not be read:`, e?.message || e)
    }
  }
}

/** Forget what was read (tests). */
export function resetSprites() { loaded.clear(); warned.clear(); for (const n of packNames()) removePack(n) }
