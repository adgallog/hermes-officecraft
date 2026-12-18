/* The fourteen animals of tools/animal-packs.mjs (a fox for `default`). A species draws what makes the procedural bot an animal, in pieces:
 *   kit.head    the head, over the body (its outline is Officecraft's own); the origin (0, 0) is the centre of the head as agent.js sets it, x grows to the
 *               right, y down, and a head is symmetrical about x = -0.5 (`sp`, `sr`, `se` draw a shape and its mirror)
 *   kit.behind  what stands out of the silhouette behind the body (a tail seen from the front, a fan, wings): the origin is the seat of the bot (`kit.by`
 *               lifts it when the bot stands)
 *   kit.over    what lies over the body (a tail seen from behind, a mane, tentacles)
 *   kit.paint   what is painted ON the body (a shell, a stripe): only where the body has a cell, no outline
 * and `kit.side` ('front' | 'back'), `kit.eyes` ('open' | 'closed' | 'down'), `kit.talk` (the bot calls you). Colours are the species' own. Pure and deterministic. */
import { hx } from '../src/scene/color.js'
import { Lay } from '../src/scene/raster.js'

/** A pen over a layer, in local coordinates: its origin is (ox, oy) of the sprite. */
export class PEN {
  constructor(ox, oy) { this.ox = ox; this.oy = oy; this.lay = new Lay() }

  p(x, y, c) { if (c) this.lay.set(this.ox + x, this.oy + y, c); return this }

  r(x0, y0, x1, y1, c) { this.lay.rect(this.ox + Math.min(x0, x1), this.oy + Math.min(y0, y1), this.ox + Math.max(x0, x1), this.oy + Math.max(y0, y1), c); return this }

  e(cx, cy, rx, ry, c, keep) { this.lay.ell(this.ox + cx, this.oy + cy, rx, ry, c, keep ? (x, y) => keep(x - this.ox, y - this.oy) : undefined); return this }

  /** Mirror about x = -0.5. */
  sp(x, y, c) { return this.p(x, y, c).p(-1 - x, y, c) }

  sr(x0, y0, x1, y1, c) { return this.r(x0, y0, x1, y1, c).r(-1 - x1, y0, -1 - x0, y1, c) }

  se(cx, cy, rx, ry, c, keep) { return this.e(cx, cy, rx, ry, c, keep).e(-1 - cx, cy, rx, ry, c, keep ? (x, y) => keep(-1 - x, y) : undefined) }

  /** A thick line (a square brush of `w` pixels) through the points. `c` may be a function (i, x, y) -> colour, for spots and stripes. */
  line(pts, w, c) {
    let n = 0
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i]
      const [x1, y1] = pts[i + 1]
      const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
      for (let s = i ? 1 : 0; s <= steps; s++) {
        const x = Math.round(x0 + ((x1 - x0) * s) / steps)
        const y = Math.round(y0 + ((y1 - y0) * s) / steps)
        const col = typeof c === 'function' ? c(n++, x, y) : c
        if (col) this.r(x, y, x + w - 1, y + w - 1, col)
      }
    }
    return this
  }

  /** A filled triangle. */
  tri(a, b, c, col) {
    const x0 = Math.min(a[0], b[0], c[0]); const x1 = Math.max(a[0], b[0], c[0])
    const y0 = Math.min(a[1], b[1], c[1]); const y1 = Math.max(a[1], b[1], c[1])
    const s = (p, q, r) => (p[0] - r[0]) * (q[1] - r[1]) - (q[0] - r[0]) * (p[1] - r[1])
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = [x, y]
      const d1 = s(t, a, b); const d2 = s(t, b, c); const d3 = s(t, c, a)
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) this.p(x, y, col)
    }
    return this
  }

  has(x, y) { return this.lay.has(this.ox + x, this.oy + y) }

  /** Recolour the cells already drawn: fn(x, y, colour) -> colour | null. */
  shade(fn) { this.lay.shade((x, y, c) => fn(x - this.ox, y - this.oy, c)); return this }
}

/** The two eyes (the left one at x .. x + w - 1, mirrored): open, closed (a line), or looking down. */
function eyes(P, k, x, y, w, h, c, hi = null) {
  const one = X => {
    if (k.eyes === 'closed') P.r(X, y + h - 1, X + w - 1, y + h - 1, c)
    else if (k.eyes === 'down') P.r(X, y + 1, X + w - 1, y + h, c)
    else { P.r(X, y, X + w - 1, y + h - 1, c); if (hi) P.p(X, y, hi) }
  }
  one(x)
  one(-1 - (x + w - 1))
}

/** A mouth: a line, or open when the bot calls you. */
function mouth(P, k, x0, x1, y, line, inside) {
  if (k.talk) P.r(x0 + 1, y, x1 - 1, y + 1, inside)
  else P.r(x0, y, x1, y, line)
}

const C = {
  ink: hx('#2a1d17'), white: hx('#ffffff'), glint: hx('#fff6e0')
}

/** Shade the right side of a head (the light comes from the left), as the human head is. */
const rightShade = (P, dark, x0 = 3, y0 = -1) => P.shade((x, y, c) => (x >= x0 && y >= y0 ? dark(c) : null))

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const gold = [hx('#e2a233'), hx('#bd7a1f'), hx('#f1c45c')]
const jag = { cream: hx('#f4e6bf'), dark: hx('#3b2517'), nose: hx('#b4655e'), mouth: hx('#7a2a2a') }

function jaguarTail(P, side) {
  const spot = (i, x, y) => (i % 3 === 2 ? jag.dark : gold[0])
  const pts = side === 'front' ? [[6, -3], [9, -2], [12, -4], [13, -8], [12, -12], [10, -14]] : [[1, -4], [4, -2], [8, -1], [11, -3], [12, -7], [11, -11]]
  P.line(pts, 2, spot)
  const e = pts[pts.length - 1]
  P.r(e[0], e[1], e[0] + 1, e[1] + 1, jag.dark)
}

function jaguar(k) {
  const H = k.head
  const [f, d, l] = gold
  if (k.back) {
    jaguarTail(k.over, 'back')
    H.se(-4.5, -5, 2.2, 2.2, d)
    H.e(-0.5, 0, 5.8, 5.3, f)
    H.se(-4.5, -5, 1.1, 1.1, jag.dark)
    for (const [x, y] of [[-3, -2], [-5, 1], [-2, 2], [-1, -4], [-4, 3]]) H.sp(x, y, jag.dark).sp(x + 1, y, d)
    rightShade(H, c => d)
    return
  }
  jaguarTail(k.behind, 'front')
  H.se(-4.5, -4.5, 2.4, 2.4, f)
  H.e(-0.5, 0, 5.8, 5.3, f)
  H.se(-4.5, -4.5, 1.2, 1.2, jag.cream)
  rightShade(H, c => d)
  H.e(-0.5, 2.7, 3.4, 2.4, jag.cream)
  H.sp(-3, -3, jag.dark).sp(-5, -1, jag.dark).sp(-1, -4, jag.dark).sp(-5, 1, jag.dark).sp(-4, -5, jag.dark)
  H.sp(-4, -3, d)
  eyes(H, k, -4, -1, 2, 2, jag.dark, C.glint)
  H.r(-1, 1, 0, 1, jag.nose).p(-1, 2, jag.dark).p(0, 2, jag.dark)
  mouth(H, k, -2, 1, 4, jag.dark, jag.mouth)
  H.sp(-3, 3, jag.dark)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const rust = [hx('#e07a2d'), hx('#b95a1c'), hx('#f19a4c')]
const fx = { cream: hx('#fbf1e0'), creamD: hx('#dccdb4'), dark: hx('#2b1c17'), amber: hx('#f2b21c'), nose: hx('#1d1513'), mouth: hx('#7a2a2a'), inner: hx('#f6d3b0') }

function foxTail(P, side) {
  const pts = side === 'front' ? [[6, -3], [9, -2], [12, -4], [14, -8], [14, -12], [12, -15]] : [[1, -4], [4, -2], [8, -1], [12, -3], [14, -7], [14, -11], [12, -14]]
  const n = pts.length
  P.line(pts, 4, rust[0])
  // the white tip: the last cells of the brush, a darker underside on the right
  const e = pts[n - 1]
  const p = pts[n - 2]
  P.line([p, e], 4, fx.cream)
  P.r(e[0], e[1] - 1, e[0] + 3, e[1] - 1, fx.cream)
  P.line(pts.slice(0, n - 2), 1, rust[1])
}

/** A mirrored triangle: the left ear and the right one. */
function fear(H, a, b, c, col) {
  H.tri(a, b, c, col)
  H.tri([-1 - a[0], a[1]], [-1 - b[0], b[1]], [-1 - c[0], c[1]], col)
}

function fox(k) {
  const H = k.head
  const [f, d, l] = rust
  if (k.back) {
    foxTail(k.over, 'back')
    fear(H, [-7, -2], [-6, -11], [-2, -5], f)
    fear(H, [-6, -4], [-6, -9], [-4, -5], fx.dark)
    H.e(-0.5, 0, 5.8, 5.3, f)
    H.sr(-6, -6, -4, -4, f)
    rightShade(H, c => d)
    H.sp(-3, -3, l).sp(-2, -4, l)
    return
  }
  foxTail(k.behind, 'front')
  fear(H, [-7, -2], [-6, -11], [-2, -5], f)
  fear(H, [-6, -4], [-6, -9], [-4, -5], fx.dark)
  fear(H, [-5, -4], [-5, -8], [-4, -5], fx.inner)
  H.e(-0.5, 0, 5.8, 5.3, f)
  H.sr(-6, -6, -4, -4, f)
  rightShade(H, c => d)
  // the white of the cheeks and the muzzle
  H.se(-3.6, 2.4, 3.3, 2.4, fx.cream).e(-0.5, 3.2, 2.8, 2.2, fx.cream)
  H.shade((x, y, c) => (c === fx.cream && x >= 3 ? fx.creamD : null))
  H.sp(-6, 1, fx.cream).sp(-6, 2, fx.cream)
  eyes(H, k, -4, -2, 2, 2, k.eyes === 'closed' ? fx.dark : fx.amber, fx.dark)
  H.r(-1, 1, 0, 2, fx.nose)
  mouth(H, k, -2, 1, 4, fx.dark, fx.mouth)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const brown = [hx('#8c6b48'), hx('#694c31'), hx('#b38d5f')]
const owlC = { disk: hx('#eadbb4'), diskD: hx('#cdb88a'), amber: hx('#f5a623'), beak: hx('#e8a12a'), beakD: hx('#b87413') }

function owl(k) {
  const H = k.head
  const [f, d, l] = brown
  if (k.back) {
    k.over.r(-3, -3, 2, 1, d).sp(-3, 2, f).sp(-2, 2, f).r(-1, 2, 0, 2, f).sr(-3, 1, -3, 1, l)
    H.sp(-5, -7, f).sp(-5, -6, f).sp(-4, -6, f).sp(-4, -5, f)
    H.e(-0.5, 0, 5.8, 5.3, f)
    rightShade(H, c => d)
    for (const [x, y] of [[-3, -2], [-1, -3], [-4, 1], [-2, 2], [-1, 0]]) H.sp(x, y, l)
    H.r(-1, 3, 0, 4, d)
    return
  }
  H.sp(-5, -7, f).sp(-5, -6, f).sp(-4, -6, f).sp(-4, -5, f).sp(-6, -5, f)
  H.e(-0.5, 0, 5.8, 5.3, f)
  rightShade(H, c => d)
  H.se(-3.2, 0.6, 3.1, 3.2, owlC.disk)
  H.sp(-4, -3, owlC.diskD).sp(-1, -2, owlC.diskD)
  H.r(-1, -2, 0, -1, f)
  if (k.eyes === 'closed') { H.sr(-5, 0, -3, 0, d) } else {
    H.sr(-5, -1, -3, 1, owlC.amber)
    H.sp(-4, 0, C.ink).sp(-5, -1, C.glint)
    if (k.eyes === 'down') { H.sr(-5, -1, -3, -1, owlC.disk).sp(-4, 1, C.ink).sp(-4, 0, owlC.amber) }
  }
  H.r(-1, 1, 0, 2, owlC.beak)
  H.p(-1, 3, owlC.beakD).p(0, 3, owlC.beakD)
  if (k.talk) H.r(-1, 3, 0, 4, hx('#7a2a2a'))
  H.sp(-4, 4, l).sp(-2, 4, l)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const gray = [hx('#939cab'), hx('#707a89'), hx('#b8c0cc')]
const ele = { ear: hx('#c99ca4'), tusk: hx('#f5efe2'), earD: hx('#7c8594') }

function elephant(k) {
  const H = k.head
  const [f, d, l] = gray
  if (k.back) {
    k.over.r(0, -3, 1, 1, d).r(0, 2, 1, 3, d).r(-1, 3, 2, 4, hx('#4d4440'))
    H.se(-8.2, 0, 3.2, 4.8, f).se(-8, 0.5, 1.6, 3, ele.earD)
    H.e(-0.5, 0, 5.8, 5.3, f)
    rightShade(H, c => d)
    H.r(-3, -3, 2, -3, l).r(-2, 1, 1, 1, d)
    return
  }
  H.se(-8.2, 0, 3.2, 4.8, f).se(-8, 0.5, 1.6, 3.2, ele.ear)
  H.e(-0.5, 0, 5.8, 5.3, f)
  rightShade(H, c => d)
  H.r(-3, -3, 2, -3, l)
  // the trunk hangs from the middle of the face, curling at its tip
  H.r(-2, 0, 1, 2, f).r(-1, 3, 0, 6, f).p(-2, 6, f).p(-2, 7, f)
  H.r(-2, 0, -2, 2, l)
  for (const y of [1, 3, 5]) H.sr(-1, y, 0, y, d).r(-1, y, 0, y, d)
  H.sp(-3, 3, ele.tusk).sp(-4, 4, ele.tusk)
  eyes(H, k, -4, -2, 1, 2, C.ink)
  if (k.talk) H.r(-1, 5, 0, 6, hx('#7a2a2a'))
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const blue = [hx('#7c97b2'), hx('#5d7894'), hx('#a1bad0')]
const sh = { belly: hx('#e9eff4'), jaw: hx('#c8d6e2'), mouth: hx('#4a2c3a'), fin: hx('#5b7894'), finD: hx('#46607a') }

function shark(k) {
  const H = k.head
  const [f, d, l] = blue
  const tailFin = P => {
    const bx = k.back ? 2 : 6
    P.r(bx, -3, bx + 3, -1, sh.fin)
    P.tri([bx + 2, -3], [bx + 8, -12], [bx + 7, -3], sh.fin).tri([bx + 2, -1], [bx + 9, 5], [bx + 6, -1], sh.fin)
    P.r(bx + 7, -3, bx + 8, -3, sh.fin)
  }
  if (k.back) {
    tailFin(k.over)
    H.tri([-3, -5], [-1, -10], [-1, -5], sh.fin).tri([0, -5], [0, -10], [2, -5], sh.fin)
    H.r(-3, -5, 2, -5, sh.fin)
    H.e(-0.5, 0, 5.9, 5.2, f)
    rightShade(H, c => d)
    H.sp(-6, 0, d).sp(-6, 2, d)
    H.r(-1, -3, 0, 4, l)
    return
  }
  tailFin(k.behind)
  H.tri([-3, -5], [-1, -10], [-1, -5], sh.fin).tri([0, -5], [0, -10], [2, -5], sh.fin)
  H.r(-3, -5, 2, -5, sh.fin)
  H.e(-0.5, 0, 5.9, 5.2, f)
  H.e(-0.5, 0, 5.9, 5.2, sh.jaw, (x, y) => y >= 2)
  rightShade(H, c => d, 3, -1)
  H.shade((x, y, c) => (y >= 3 && x >= 3 ? hx('#a8b9c8') : null))
  // the mouth: a dark gap and white teeth
  H.r(-4, 2, 3, 3, sh.mouth)
  if (!k.talk) H.r(-4, 3, 3, 3, sh.jaw)
  for (let x = -4; x <= 3; x += 2) H.p(x, 2, C.white)
  if (k.talk) for (let x = -3; x <= 3; x += 2) H.p(x, 3, C.white)
  else for (let x = -3; x <= 3; x += 2) H.p(x, 3, C.white)
  H.sp(-6, 0, d).sp(-6, 2, d)
  eyes(H, k, -5, -2, 2, 2, C.ink, C.white)
  H.sp(-3, 0, l)
  H.r(-1, 0, 0, 1, d)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const purple = [hx('#a066b8'), hx('#7c4894'), hx('#c690d8')]
const oct = { sucker: hx('#f1cde6'), white: hx('#f7f1f6') }

function octoArm(P, sgn, cx) {
  const m = x => (sgn < 0 ? -1 - x : x)
  const pts = [[6, -3], [9, -1], [11, 2], [12, 5], [10, 7], [8, 6]].map(([x, y]) => [m(x), y])
  P.line(pts, 2, (i, x, y) => purple[0])
  for (let i = 1; i < pts.length - 1; i++) P.p(m(pts[i][0] + (sgn < 0 ? 0 : 1)), pts[i][1] + 1, oct.sucker)
  void cx
}

function octopus(k) {
  const H = k.head
  const [f, d, l] = purple
  const arms = P => { octoArm(P, 1); octoArm(P, -1) }
  const mantle = () => {
    H.e(-0.5, -1.5, 6.3, 6.3, f)
    H.e(-0.5, 1.5, 5.8, 4.3, f)
    H.shade((x, y) => (x >= 3 && y >= -3 ? d : null))
  }
  if (k.back) {
    arms(k.over)
    mantle()
    for (const [x, y] of [[-3, -4], [-1, -6], [2, -3], [-4, 0], [1, 1], [-2, 3]]) H.p(x, y, l).p(x + 1, y, oct.sucker)
    H.sp(-5, 4, d).sp(-4, 5, d)
    return
  }
  arms(k.behind)
  mantle()
  for (const [x, y] of [[-3, -5], [0, -6], [2, -4], [-5, -3]]) H.p(x, y, l)
  H.sp(-1, -4, oct.sucker)
  // the eyes: big, white, a dark pupil looking at you
  if (k.eyes === 'closed') H.sr(-5, 1, -2, 1, d)
  else {
    H.sr(-5, -1, -3, 2, oct.white)
    const py = k.eyes === 'down' ? 1 : 0
    H.sr(-4, py, -3, py + 1, C.ink)
    H.sp(-4, py, oct.white)
  }
  H.r(-1, 3, 0, k.talk ? 4 : 3, hx('#5a2f6e'))
  // four short tentacles under the chin, with their suckers
  for (const [x, n] of [[-5, 4], [-3, 3], [2, 3], [4, 4]]) { H.r(x, 5, x + 1, 5 + n - 1, f); H.p(x, 6 + (n - 3), oct.sucker); H.p(x + 1, 5 + n, d) }
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const aeat = [hx('#8f8070'), hx('#6c5f51'), hx('#b0a291')]
const ant = { stripe: hx('#2b221d'), edge: hx('#efe6d2'), nose: hx('#231c19'), tongue: hx('#d98a8a'), tail: hx('#4f4439'), tuft: hx('#b9ab94'), tube: hx('#cdbfa9'), tubeD: hx('#a69783') }

function anteaterTail(P, side) {
  // a furry plume that starts low behind the legs and curves up, no higher than the shoulders: darker than the body, with pale tufts and a ragged edge
  const dx = side === 'front' ? 0 : -4
  const segs = [[[4 + dx, 1], [8 + dx, 0], 3], [[8 + dx, 0], [12 + dx, -4], 5], [[12 + dx, -4], [13 + dx, -9], 6], [[13 + dx, -9], [12 + dx, -13], 5]]
  for (const [a, b, w] of segs) P.line([a, b], w, ant.tail)
  for (const [a, b, w] of segs) P.line([[a[0] + 1, a[1]], [b[0] + 1, b[1]]], 1, ant.tuft)
  P.line([[10 + dx, -2], [12 + dx, -9]], 1, ant.tuft)
  // ragged fur on the outside and the tip
  for (const [x, y] of [[17, -3], [18, -6], [18, -9], [17, -12], [14, -15], [11, -15], [9, 2], [12, 3], [15, -1], [10 + 0, -11]]) P.p(x + dx, y, ant.tail)
  for (const [x, y] of [[16, -5], [17, -8], [16, -11], [13, -14]]) P.p(x + dx, y, ant.tuft)
  P.r(10 + dx, -14, 13 + dx, -14, ant.stripe)
}

function anteater(k) {
  const H = k.head
  const [f, d, l] = aeat
  // the diagonal band of the species, across the shoulder, with a pale edge on both sides
  const sash = P => {
    for (let t = 0; t <= 11; t++) {
      const x = 4 - t
      const y = -17 + t
      P.p(x - 1, y, ant.edge).r(x, y, x + 1, y, ant.stripe).p(x + 2, y, ant.edge)
    }
  }
  if (k.back) {
    anteaterTail(k.over, 'back')
    sash(k.paint)
    H.se(-3.6, -5, 1.5, 2, d)
    H.e(-0.5, 0, 4.7, 5.3, f)
    rightShade(H, c => d)
    H.r(-1, -5, 0, 3, d).sp(-3, -1, l)
    return
  }
  anteaterTail(k.behind, 'front')
  sash(k.paint)
  H.se(-3.6, -5, 1.5, 2, d)
  H.e(-0.5, 0, 4.7, 5.3, f)
  rightShade(H, c => d)
  H.r(-4, -3, 3, -3, l)
  // the long snout: a thin pale tube that runs down in a diagonal, with a dark tip
  H.r(-2, -1, 0, 2, ant.tube).r(-1, 3, 1, 4, ant.tube).r(0, 5, 1, 6, ant.tube)
  H.r(1, -1, 1, 2, ant.tubeD).r(1, 3, 1, 4, ant.tubeD).r(1, 5, 1, 6, ant.tubeD)
  H.r(0, 7, 1, 9, ant.nose)
  if (k.talk) H.r(0, 8, 1, 10, ant.tongue)
  eyes(H, k, -4, -2, 1, 2, C.ink)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const tan = [hx('#bd9f7c'), hx('#947b5d'), hx('#d6bd9b')]
const arm = { shell: hx('#8a7869'), shellD: hx('#5d4f44'), shellL: hx('#b3a18f'), face: hx('#dcb7a3'), faceD: hx('#b98f7e'), faceL: hx('#efd3c4'), ear: hx('#e2aea6'), nose: hx('#3a2a26') }

function armadillo(k) {
  const H = k.head
  const [f, d, l] = tan
  const tail = P => {
    const bx = k.back ? 2 : 6
    P.line([[bx, -3], [bx + 3, -1], [bx + 6, 1], [bx + 8, 4]], 2, (i) => (i % 3 === 2 ? arm.shellD : arm.shell))
  }
  // plates of a shell: rows of tiles, each row shifted, a dark seam between rows
  const plates = (P, x0, x1, y0, y1, seam = 3) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const row = Math.floor((y - y0) / seam)
      const inRow = (y - y0) % seam
      const col = (x + row * 2 + 40) % 4
      P.p(x, y, inRow === seam - 1 ? arm.shellD : col === 0 ? arm.shellD : inRow === 0 ? arm.shellL : arm.shell)
    }
  }
  // the same plates, over the cells of the shell a head already has
  const tiles = (P, y0) => P.shade((x, y, c) => {
    if (c !== arm.shell) return null
    const row = Math.floor((y - y0) / 3)
    const inRow = (y - y0 + 30) % 3
    return inRow === 2 ? arm.shellD : (x + row * 2 + 40) % 4 === 0 ? arm.shellD : inRow === 0 ? arm.shellL : null
  })
  if (k.back) {
    tail(k.over)
    plates(k.paint, -7, 6, -16, -7)
    H.sp(-5, -8, arm.ear).sp(-5, -7, arm.ear).sp(-4, -7, arm.ear)
    H.e(-0.5, 0, 5.8, 5.3, arm.shell)
    tiles(H, -6)
    return
  }
  tail(k.behind)
  H.sp(-5, -8, arm.ear).sp(-5, -7, arm.ear).sp(-4, -7, arm.ear).sp(-6, -6, d)
  // a small head: a banded shield on top, a pink-beige face that runs down into a long conical snout with a dark nose
  const sk = arm.face
  H.r(-5, -2, 4, 0, sk).r(-4, 1, 3, 2, sk).r(-3, 3, 2, 4, sk).r(-2, 5, 1, 6, sk).r(-1, 7, 0, 8, sk)
  H.shade((x, y, c) => (x >= 1 && c === sk ? arm.faceD : null))
  H.r(-1, 1, 0, 6, arm.faceL)
  H.e(-0.5, -3.6, 5.6, 3.2, arm.shell, (x, y) => y <= -2)
  tiles(H, -6)
  H.shade((x, y, c) => (y === -2 && (c === arm.shell || c === arm.shellL) ? arm.shellD : null))
  H.r(-1, 7, 0, 8, arm.nose)
  eyes(H, k, -4, -1, 1, 2, C.ink)
  if (k.talk) H.r(-1, 6, 0, 7, hx('#7a2a2a'))
  plates(k.paint, -7, -5, -16, -15, 2)
  plates(k.paint, 4, 6, -16, -15, 2)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const green = [hx('#6cb24e'), hx('#478a39'), hx('#a0d35f')]
const cha = { teal: hx('#2fa5a0'), yellow: hx('#ecd64a'), throat: hx('#d3e8a3'), red: hx('#d2573e') }

function chameleonTail(P, back) {
  const cx = back ? 10 : 11
  const cy = back ? 0 : -1
  P.line(back ? [[2, -4], [6, -3], [9, -3]] : [[6, -3], [9, -4]], 2, (i) => green[0])
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
    const r = Math.hypot(x, y)
    if (r >= 1.5 && r <= 3.6 && !(x > 0 && y < 0 && Math.abs(y) < 2)) P.p(cx + x, cy + y, ((x + y) & 3) === 0 ? green[1] : green[0])
  }
  P.p(cx, cy, cha.teal)
}

function chameleon(k) {
  const H = k.head
  const [f, d, l] = green
  if (k.back) {
    chameleonTail(k.over, true)
    H.tri([-3, -4], [-1, -9], [-1, -4], f).tri([0, -4], [0, -9], [2, -4], f).r(-2, -6, 1, -4, d)
    H.se(-5.2, -2, 2.4, 2.4, f)
    H.e(-0.5, 0.5, 5.2, 4.6, f)
    rightShade(H, c => d)
    for (const [x, y] of [[-3, -3], [-4, 1], [-2, 2], [-1, -1]]) H.sp(x, y, cha.teal)
    H.sp(-6, -2, d)
    return
  }
  chameleonTail(k.behind, false)
  H.tri([-3, -4], [-1, -9], [-1, -4], d).tri([0, -4], [0, -9], [2, -4], d).r(-2, -6, 1, -4, f)
  H.e(-0.5, 0.5, 5.2, 4.6, f)
  rightShade(H, c => d)
  H.e(-0.5, 4, 3.2, 1.5, cha.throat, (x, y) => y >= 3)
  for (const [x, y] of [[-3, 1], [-1, -4], [-4, 3]]) H.sp(x, y, cha.teal)
  // eyes on turrets: a ring of skin around a yellow iris and a dark pupil
  H.se(-5.2, -2, 2.5, 2.5, f).se(-5.2, -2, 2.5, 2.5, f)
  H.se(-5.2, -2, 1.5, 1.5, cha.yellow)
  if (k.eyes === 'closed') H.sr(-7, -2, -3, -2, d).sr(-6, -1, -4, -1, d)
  else H.sp(-5, k.eyes === 'down' ? -1 : -2, C.ink)
  mouth(H, k, -3, 2, 3, d, hx('#7a2a2a'))
  H.sp(-3, 2, d)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const eag = { body: [hx('#5d3e26'), hx('#432a19'), hx('#7e5737')], white: hx('#f4f4f0'), whiteD: hx('#cdd1d8'), beak: hx('#f4b81c'), beakD: hx('#c28a0e'), eye: hx('#f7c42c'), brow: hx('#7a5a22') }

function eagle(k) {
  const H = k.head
  const wing = P => {
    for (const sgn of [1, -1]) {
      const m = x => (sgn < 0 ? -1 - x : x)
      for (let y = -14; y <= -5; y++) P.r(m(8), y, m(9), y, eag.body[y % 2 ? 0 : 1])
      P.r(m(8), -4, m(8), -3, eag.body[1]).p(m(9), -4, eag.body[2])
    }
  }
  const tail = P => P.r(-4, -4, 3, 0, eag.body[0]).r(-3, 1, 2, 3, eag.body[0]).r(-4, -2, 3, -2, eag.white).r(-3, 1, 2, 1, eag.white).sp(-3, 3, eag.body[1])
  // the dark feathers of its mantle over the shoulders (scalloped), on the body
  const mantle = (P, rows) => {
    for (let y = -16; y <= -16 + rows; y++) for (let x = -7; x <= 6; x++) P.p(x, y, y === -16 + rows ? ((x & 1) ? null : eag.body[1]) : ((x + y) & 1) ? eag.body[0] : eag.body[2])
  }
  if (k.back) {
    mantle(k.paint, 6)
    wing(k.behind)
    tail(k.over)
    H.e(-0.5, 0, 5.8, 5.3, eag.white)
    rightShade(H, c => eag.whiteD)
    for (const x of [-4, -2, 0, 2]) H.p(x, 4, eag.whiteD)
    H.shade((x, y, c) => (y >= 4 && ((x & 1) === 0) ? eag.white : null))
    H.r(-4, 5, 3, 5, eag.white)
    return
  }
  wing(k.behind)
  mantle(k.paint, 2)
  H.e(-0.5, 0, 5.8, 5.3, eag.white)
  rightShade(H, c => eag.whiteD)
  H.r(-4, 5, 3, 5, eag.white).p(-5, 5, eag.whiteD).p(4, 5, eag.whiteD)
  // a fierce look: the brow slants down to the beak
  H.p(-5, -2, eag.brow).p(-4, -2, eag.brow).p(-3, -1, eag.brow).p(-2, -1, eag.brow).p(4, -2, eag.brow).p(3, -2, eag.brow).p(2, -1, eag.brow).p(1, -1, eag.brow)
  if (k.eyes === 'closed') H.sr(-5, 0, -3, 0, eag.brow)
  else H.sr(-5, 0, -3, 1, eag.eye).sp(-4, k.eyes === 'down' ? 1 : 0, C.ink)
  H.r(-2, 0, 1, 1, eag.beak).r(-2, 2, 1, 3, eag.beak).r(-1, 4, 0, 4, eag.beak).p(-1, 5, eag.beakD).p(0, 5, eag.beakD).sp(-2, 1, eag.beakD).sp(-2, 3, eag.beakD)
  if (k.talk) H.r(-1, 4, 0, 5, hx('#7a2a2a'))
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const mol = [hx('#52525f'), hx('#393945'), hx('#6d6d7d')]
const mo = { pink: hx('#f09ba4'), pinkD: hx('#c9747f'), pinkL: hx('#fbc9cd') }

function mole(k) {
  const H = k.head
  const [f, d, l] = mol
  if (k.back) {
    k.over.p(0, -2, mo.pink).p(1, -2, mo.pink).p(1, -1, mo.pinkD)
    H.e(-0.5, 0.5, 5.8, 5.2, f)
    rightShade(H, c => d)
    H.sp(-3, -3, l).sp(-2, -4, l)
    return
  }
  k.behind.line([[6, -2], [8, -2], [9, -4]], 1, mo.pink)
  H.e(-0.5, 0.5, 5.8, 5.2, f)
  rightShade(H, c => d)
  H.sp(-3, -3, l).sp(-2, -4, l)
  // the nose: a pink star, big, at the front of the face
  H.e(-0.5, 3, 3, 2.3, mo.pink)
  H.sr(-3, 5, -3, 5, mo.pinkL).sr(-2, 6, -2, 6, mo.pinkL).r(-1, 6, 0, 6, mo.pinkL).sr(-4, 3, -4, 3, mo.pinkL)
  H.r(-1, 3, 0, 4, mo.pinkD).p(-1, 3, mo.pinkL)
  if (k.eyes === 'closed') H.sr(-5, 0, -4, 0, d)
  else H.sp(-4, k.eyes === 'down' ? 0 : -1, C.ink)
  if (k.talk) H.r(-1, 6, 0, 7, hx('#7a2a2a'))
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const brn = [hx('#8d5f3c'), hx('#6a4429'), hx('#ac7b52')]
const mon = { face: hx('#efd2ab'), faceD: hx('#cfae84'), ear: hx('#e8c29a'), mouth: hx('#8a5446') }

function monkeyTail(P, back) {
  const pts = back ? [[1, -3], [5, -1], [10, -2], [13, -6], [13, -11], [10, -14], [8, -13]] : [[6, -3], [10, -2], [13, -5], [13, -10], [11, -13], [9, -12]]
  P.line(pts, 2, (i) => brn[0])
  const e = pts[pts.length - 1]
  P.p(e[0], e[1], brn[2])
}

function monkey(k) {
  const H = k.head
  const [f, d, l] = brn
  if (k.back) {
    monkeyTail(k.over, true)
    H.se(-7, 0, 2.5, 2.7, f).se(-7, 0.3, 1.2, 1.5, mon.ear)
    H.e(-0.5, 0, 5.8, 5.3, f)
    rightShade(H, c => d)
    H.sp(-3, -3, l).sp(-2, -4, l).sp(-4, -2, l)
    return
  }
  monkeyTail(k.behind, false)
  H.se(-7, 0, 2.5, 2.7, f).se(-7, 0.3, 1.3, 1.6, mon.ear)
  H.e(-0.5, 0, 5.8, 5.3, f)
  rightShade(H, c => d)
  H.sp(-1, -5, d).sp(-2, -4, l)
  // the face: two lobes round the eyes and a muzzle, in a lighter skin
  H.se(-2.6, -0.5, 2.8, 2.5, mon.face).e(-0.5, 2.7, 3.6, 2.7, mon.face)
  H.shade((x, y, c) => (c === mon.face && x >= 3 ? mon.faceD : null))
  eyes(H, k, -4, -1, 1, 2, C.ink, C.glint)
  H.r(-1, 2, 0, 2, mon.faceD)
  mouth(H, k, -2, 1, 4, mon.mouth, hx('#7a2a2a'))
  H.sp(-3, 3, mon.mouth)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const red = [hx('#d93c30'), hx('#a82921'), hx('#ef6c55')]
const par = { beak: hx('#f2a636'), beakL: hx('#ffd486'), beakS: hx('#c97a1e'), beakD: hx('#3d332e'), cheek: hx('#f5eedd'), blue: hx('#2f6fd2'), green: hx('#31ab63'), yellow: hx('#f3c531') }

function parrotTail(P, back) {
  if (back) {
    P.r(-2, -3, 1, 2, par.blue).r(-3, -3, -3, 1, red[0]).r(2, -3, 2, 1, red[0]).r(-2, 3, 1, 7, red[0]).r(-1, 3, 0, 6, par.yellow).r(-2, 8, 1, 10, par.blue).r(-1, 5, 0, 6, par.green)
  } else {
    P.line([[5, -2], [8, 2], [9, 6], [9, 10]], 2, (i) => (i < 4 ? red[0] : i < 9 ? par.yellow : par.blue))
    P.line([[4, -1], [5, 3], [5, 7]], 2, (i) => (i < 5 ? red[1] : par.green))
  }
}

function parrotWings(P) {
  for (const sgn of [1, -1]) {
    const m = x => (sgn < 0 ? -1 - x : x)
    for (let y = -15; y <= -5; y++) P.r(m(8), y, m(10), y, y < -9 ? par.blue : y < -7 ? par.green : par.yellow)
    P.r(m(9), -4, m(10), -3, par.blue)
  }
}

function parrot(k) {
  const H = k.head
  const [f, d, l] = red
  if (k.back) {
    parrotTail(k.over, true)
    parrotWings(k.behind)
    H.tri([-3, -4], [-2, -8], [-1, -4], par.blue).tri([0, -4], [1, -8], [2, -4], par.green).r(-1, -4, 0, -7, par.blue)
    H.e(-0.5, 0, 5.8, 5.3, f)
    rightShade(H, c => d)
    H.sp(-3, -3, l).sp(-4, 0, l).r(-3, 3, 2, 4, d).sp(-2, 1, d)
    return
  }
  parrotWings(k.behind)
  parrotTail(k.behind, false)
  H.tri([-3, -4], [-2, -8], [-1, -4], par.blue).tri([0, -4], [1, -8], [2, -4], par.green).r(-1, -4, 0, -7, par.blue)
  H.e(-0.5, 0, 5.8, 5.3, f)
  rightShade(H, c => d)
  H.sp(-3, -3, l)
  H.se(-4.2, 0.8, 2.1, 2.4, par.cheek)
  H.shade((x, y, c) => (c === par.cheek && x >= 3 ? hx('#d9d1bc') : null))
  eyes(H, k, -5, 0, 2, 2, C.ink, C.white)
  // the hooked beak, big and orange, a dark tip curving down
  H.r(-1, -1, 0, -1, par.beak).r(-2, 0, 1, 2, par.beak).r(-1, 3, 0, 3, par.beak).r(-1, 4, 0, 4, par.beakD)
  H.sp(-2, 0, par.beakL).sp(-2, 1, par.beakL).sr(1, 1, 1, 2, par.beakS).p(1, 0, par.beakS)
  H.r(-1, 2, 0, 2, par.beakS)
  if (k.talk) H.r(-1, 3, 0, 5, hx('#7a2a2a')).r(-1, 3, 0, 3, par.beak)
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
const pea = [hx('#2f6fd8'), hx('#1f4eab'), hx('#5b99f0')]
const pc = { fan: hx('#2f9a64'), fanD: hx('#1f7a52'), fanL: hx('#56c07e'), gold: hx('#e6b82e'), eyeC: hx('#17348f'), teal: hx('#1fa6a0'), beak: hx('#bfae88') }

/** The fan: a half disc of feathers behind the bot, with an eye on the tip of each. */
function fan(P, rx, ry, cy, floor) {
  P.e(-0.5, cy, rx, ry, pc.fan, (x, y) => y <= floor)
  P.shade((x, y, c) => {
    const dx = (x + 0.5) / rx
    const dy = (y - cy) / ry
    const r = Math.hypot(dx, dy)
    if (r > 0.97) return null
    const ang = Math.atan2(dy, dx)
    return Math.round(ang * 9) % 2 ? pc.fanD : (r > 0.55 ? pc.fanL : null)
  })
  const n = 9
  for (let i = 0; i < n; i++) {
    const ang = Math.PI * (1.08 + (0.84 * i) / (n - 1))
    const x = Math.round(-0.5 + Math.cos(ang) * rx * 0.78)
    const y = Math.round(cy + Math.sin(ang) * ry * 0.78)
    P.r(x - 1, y - 1, x + 1, y + 1, pc.gold).p(x, y, pc.eyeC).p(x, y - 1, pc.teal)
  }
}

function peacock(k) {
  const H = k.head
  const [f, d, l] = pea
  if (k.back) {
    fan(k.behind, 17, 16, -13, -3)
    H.r(-1, -6, 0, -9, d).r(-1, -10, 0, -10, pc.teal).sp(-3, -6, d).sp(-4, -7, d).sp(-4, -8, pc.teal)
    H.e(-0.5, 0, 5.4, 5.2, f)
    rightShade(H, c => d)
    H.sp(-3, -2, l).sp(-4, 1, l)
    return
  }
  fan(k.behind, 13, 14, -13, -5)
  H.r(-1, -6, 0, -9, d).r(-1, -10, 0, -10, pc.teal).sp(-3, -6, d).sp(-4, -7, d).sp(-4, -8, pc.teal).sp(-2, -6, d)
  H.e(-0.5, 0, 5.4, 5.2, f)
  rightShade(H, c => d)
  H.sp(-3, -3, l)
  // the white stripes over and under the eye, the little pale beak
  H.sr(-5, -2, -3, -2, C.white).sr(-5, 1, -4, 1, C.white)
  eyes(H, k, -4, -1, 2, 2, C.ink)
  H.r(-1, 1, 0, 3, pc.beak).p(-1, 4, hx('#8d7d5c')).p(0, 4, hx('#8d7d5c'))
  if (k.talk) H.r(-1, 3, 0, 5, hx('#7a2a2a'))
  H.shade((x, y, c) => (y >= 3 && c === f ? d : null))
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
/** profile -> { description (the profile.yaml of the user's Hermes), fur: [base, shade, light], hand?, neck?, draw(kit) } */
export const SPECIES = {
  jaguar: { description: 'Jaguar · CEO', fur: gold, draw: jaguar },
  owl: { description: 'Owl · Researcher', fur: brown, draw: owl },
  elephant: { description: 'Elephant · Product Manager', fur: gray, draw: elephant },
  shark: { description: 'Shark · Frontend Dev', fur: blue, draw: shark },
  octopus: { description: 'Octopus · DevOps / Release', fur: purple, draw: octopus },
  anteater: { description: 'Anteater · QA', fur: aeat, draw: anteater },
  armadillo: { description: 'Armadillo · Security & Privacy', fur: tan, hand: arm.face, neck: arm.face, draw: armadillo },
  chameleon: { description: 'Chameleon · UX/UI Designer', fur: green, draw: chameleon },
  eagle: { description: 'Eagle · Code Reviewer', fur: eag.body, draw: eagle },
  mole: { description: 'Mole · Backend Dev', fur: mol, hand: mo.pink, draw: mole },
  monkey: { description: 'Monkey · Architect', fur: brn, draw: monkey },
  parrot: { description: 'Parrot · Spanish Copywriter', fur: red, draw: parrot },
  peacock: { description: 'Peacock · Marketing', fur: pea, draw: peacock },
  default: { description: 'Fox · Default', fur: rust, hand: fx.dark, neck: fx.cream, draw: fox }
}

/** The soft colour behind the head of each animal in its profile picture (tools/animal-avatars.mjs): a pastel that contrasts with the fur. */
export const AVATAR_BG = {
  jaguar: '#cfe3f2', owl: '#f6e3c4', elephant: '#f6d6dc', shark: '#f5e2c0', octopus: '#cdebd9', anteater: '#d5dcf5', armadillo: '#cfe5cf',
  chameleon: '#ecd3ee', eagle: '#cfe6f5', mole: '#f7ecbf', monkey: '#cdeae6', parrot: '#e6f1c4', peacock: '#f8dcc8', default: '#d9d4f5'
}
