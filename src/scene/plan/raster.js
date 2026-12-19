/* The plan office's rasteriser: Px with the top-down projection, the pixels a piece paints recorded (the painter's order of a frame re-blits them), boxes seen from above
   (their top and a short front face), and a light bake limited to the lights' own rectangles. Pure: draws into a Uint8ClampedArray. */
import { band, mixc, mulc } from '../color.js'
import { LIGHT_STEPS, Px } from '../raster.js'
import { T } from './constants.js'

export class PlanPx extends Px {
  constructor(w, h, ox = 0, oy = 0, buf = null) {
    super(w, h, ox, oy, buf)
    this.rec = null   // an array: every pixel put is appended to it (its index y * w + x)
  }

  /** Tile coordinates (and a height in px that lifts the point up the screen) -> art pixels. */
  P(x, y, z = 0) { return [this.ox + x * T, this.oy + y * T - z] }

  put(x, y, c, e) {
    if (this.rec && x >= 0 && y >= 0 && x < this.w && y < this.h) this.rec.push(y * this.w + x)
    super.put(x, y, c, e)
  }

  /** Fill the screen rectangle [x0, x1) x [y0, y1) with a colour, or a function (x, y) -> colour | null. */
  fill(x0, y0, x1, y1, c, e) {
    const a = Math.max(0, x0)
    const b = Math.min(this.w, x1)
    const f = typeof c === 'function'
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++) {
      for (let x = a; x < b; x++) {
        const k = f ? c(x, y) : c
        if (k) this.put(x, y, k, e || k.e)
      }
    }
  }

  /** Filled ellipse (centre and radii in px), with a colour or a function (x, y) -> colour. */
  disc(cx, cy, rx, ry, c, e) {
    const f = typeof c === 'function'
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const a = (x + 0.5 - cx) / rx
        const b = (y + 0.5 - cy) / ry
        if (a * a + b * b <= 1) { const k = f ? c(x, y) : c; if (k) this.put(x, y, k, e || k.e) }
      }
    }
  }

  /** A screen rectangle darkened by k (what stands on the floor throws its shadow there). */
  shade(x0, y0, x1, y1, k) {
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(this.w, x1); x++) this.dim(x, y, k)
  }

  /**
   * Bake the room light: the ambient, exact, plus the elliptical pools in LIGHT_STEPS bands, as Px.light does it, but each pool only visits its own rectangle.
   * ONE intensity is banded per pixel and the pool's colour is scaled by it (never a band per channel: the hue of what it lights cannot move).
   */
  light(amb, lights) {
    const { w, h } = this
    const L = new Float32Array(w * h * 3)
    for (const l of lights) {
      const y0 = Math.max(0, Math.floor(l.y - l.ry))
      const y1 = Math.min(h - 1, Math.ceil(l.y + l.ry))
      const x0 = Math.max(0, Math.floor(l.x - l.rx))
      const x1 = Math.min(w - 1, Math.ceil(l.x + l.rx))
      for (let y = y0; y <= y1; y++) {
        const dy = (y - l.y) / l.ry
        for (let x = x0; x <= x1; x++) {
          const dx = (x - l.x) / l.rx
          const q = 1 - dx * dx - dy * dy
          if (q <= 0) continue
          const f = q * q * l.p
          const i = (y * w + x) * 3
          L[i] += l.c[0] * f; L[i + 1] += l.c[1] * f; L[i + 2] += l.c[2] * f
        }
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3
        const r = L[i]
        const g = L[i + 1]
        const b = L[i + 2]
        const m = Math.max(r, g, b)
        const q = m > 0 ? band(m, LIGHT_STEPS, x, y) / m : 0
        L[i] = amb[0] + r * q
        L[i + 1] = amb[1] + g * q
        L[i + 2] = amb[2] + b * q
      }
    }
    this.L = L
  }
}

/** The colours of a box from one: its top, its front face, a lit edge and an outline. */
export const paint = base => ({ t: base, f: mulc(base, 0.74), hi: mixc(base, [255, 255, 255], 0.32), o: mulc(base, 0.34) })

/**
 * A box seen from above: its top at height z + h (a rectangle `w` x `d` tiles, lifted), and under it, on the south side, the front face down to z. The painter's
 * order is the caller's: x, y = the corner nearest the north-west. `c`: { t, f, hi?, o? } (t may be a function (x, y) -> colour), one pixel of outline round the
 * silhouette, one of highlight inside the top's north and west edges.
 */
export function pbox(px, x, y, z, w, d, h, c) {
  const X0 = Math.round(px.ox + x * T)
  const X1 = Math.round(px.ox + (x + w) * T)
  const yT0 = Math.round(px.oy + y * T - (z + h))
  const yT1 = Math.round(px.oy + (y + d) * T - (z + h))
  const yF1 = Math.round(px.oy + (y + d) * T - z)
  if (X1 <= X0) return
  if (h > 0 && yF1 > yT1) px.fill(X0, yT1, X1, yF1, c.f)
  px.fill(X0, yT0, X1, yT1, c.t)
  if (c.hi && yT1 - yT0 > 2 && X1 - X0 > 2) {
    px.fill(X0 + 1, yT0 + 1, X1 - 1, yT0 + 2, c.hi)
    px.fill(X0 + 1, yT0 + 1, X0 + 2, yT1 - 1, c.hi)
  }
  if (h > 0 && c.edge !== false) px.fill(X0, yT1 - 1, X1, yT1, c.edge || c.o || c.f)   // where the top meets the face
  if (c.o) {
    const yB = h > 0 ? yF1 : yT1
    px.fill(X0, yT0, X1, yT0 + 1, c.o)
    px.fill(X0, yB - 1, X1, yB, c.o)
    px.fill(X0, yT0, X0 + 1, yB, c.o)
    px.fill(X1 - 1, yT0, X1, yB, c.o)
  }
}

/** The screen rectangle of a box [x, y, w, d] seen at height z + h: { x0, y0, x1, y1 } (x1, y1 excluded). */
export const screenRect = (px, x, y, w, d, z, h) => ({
  x0: Math.round(px.ox + x * T), x1: Math.round(px.ox + (x + w) * T), y0: Math.round(px.oy + y * T - (z + h)), y1: Math.round(px.oy + (y + d) * T - z)
})
