/* Contact sheets of the animal packs (tools/animal-packs.mjs): the strips of a pack at 4x on a neutral floor, and the idle / working / walk of every pack side by side. */

const FLOOR = [196, 178, 150]
const FLOOR2 = [188, 170, 142]
const INK = [34, 28, 26]
const FONT = {
  a: '010101111101101', b: '110101110101110', c: '011100100100011', d: '110101101101110', e: '111100110100111', f: '111100110100100',
  g: '011100101101011', h: '101101111101101', i: '111010010010111', j: '001001001101010', k: '101101110101101', l: '100100100100111',
  m: '101111111101101', n: '110101101101101', o: '010101101101010', p: '110101110100100', q: '010101101111011', r: '110101110101101',
  s: '011100010001110', t: '111010010010010', u: '101101101101111', v: '101101101101010', w: '101101111111101', x: '101101010101101',
  y: '101101010010010', z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
  4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111',
  _: '000000000000111', ' ': '000000000000000', '/': '001001010100100'
}

export class Canvas {
  constructor(w, h) { this.w = w; this.h = h; this.rgba = new Uint8ClampedArray(w * h * 4) }

  fill(c, x0 = 0, y0 = 0, x1 = this.w, y1 = this.h) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * this.w + x) * 4; this.rgba[j] = c[0]; this.rgba[j + 1] = c[1]; this.rgba[j + 2] = c[2]; this.rgba[j + 3] = 255 }
  }

  text(s, x, y, k = 2, c = INK) {
    for (const ch of s) {
      const g = FONT[ch] || FONT[' ']
      for (let i = 0; i < 15; i++) if (g[i] === '1') this.fill(c, x + (i % 3) * k, y + Math.floor(i / 3) * k, x + (i % 3) * k + k, y + Math.floor(i / 3) * k + k)
      x += 4 * k
    }
  }

  /** The frame `fi` of a strip, scaled, over the floor: its pixels with alpha 128 or more. */
  frame(strip, fi, fw, box, S, dx, dy) {
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        const j = (y * strip.w + fi * fw + x) * 4
        if (strip.rgba[j + 3] < 128) continue
        for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
          const px = dx + (x - box.x0) * S + sx
          const py = dy + (y - box.y0) * S + sy
          const o = (py * this.w + px) * 4
          this.rgba[o] = strip.rgba[j]; this.rgba[o + 1] = strip.rgba[j + 1]; this.rgba[o + 2] = strip.rgba[j + 2]; this.rgba[o + 3] = 255
        }
      }
    }
  }
}

/** The box (in frame pixels) that holds every drawn pixel of the given strips. */
function boxOf(strips, fw) {
  const b = { x0: 1e9, y0: 1e9, x1: -1, y1: -1 }
  for (const s of strips) {
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      if (s.rgba[(y * s.w + x) * 4 + 3] < 128) continue
      const fx = x % fw
      b.x0 = Math.min(b.x0, fx); b.x1 = Math.max(b.x1, fx); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y)
    }
  }
  return { x0: Math.max(0, b.x0 - 1), y0: Math.max(0, b.y0 - 1), x1: b.x1 + 1, y1: b.y1 + 1 }
}

const tile = (cv, x0, y0, w, h, k) => { cv.fill(FLOOR, x0, y0, x0 + w, y0 + h); for (let y = 0; y < h; y += k) for (let x = (y / k) % 2 ? k : 0; x < w; x += 2 * k) cv.fill(FLOOR2, x0 + x, y0 + y, Math.min(x0 + x + k, x0 + w), Math.min(y0 + y + k, y0 + h)) }

/**
 * `full`: every strip of a pack at 4x (strips of more than 7 frames wrap), named; `key`: the frames that tell a species apart (idle, working, stale, walk, nap,
 * eat, read, coffee, portrait; front and back) at 8x.
 */
export function packSheets(pack, FRAME) {
  const fw = FRAME.w
  const box = boxOf(pack.strips, fw)
  const bw = box.x1 - box.x0 + 1
  const bh = box.y1 - box.y0 + 1
  const S = 4
  const per = 7
  const rows = pack.strips.reduce((n, s) => n + Math.ceil(s.frames / per), 0)
  const cellW = bw * S + 4
  const cellH = bh * S + 4
  const lab = 14
  const cv = new Canvas(per * cellW + 8, rows * (cellH + lab) + 8)
  cv.fill(FLOOR)
  let r = 0
  for (const s of pack.strips) {
    cv.text(`${pack.profile} ${s.action} ${s.side}`, 6, 8 + r * (cellH + lab), 2)
    for (let line = 0; line < Math.ceil(s.frames / per); line++) {
      const y0 = 8 + r * (cellH + lab) + lab - 2
      tile(cv, 4, y0, per * cellW, cellH, 8)
      for (let c = 0; c < per && line * per + c < s.frames; c++) cv.frame(s, line * per + c, fw, box, S, 6 + c * cellW, y0 + 2)
      r++
    }
  }
  const pick = ['idle', 'working', 'stale', 'walk', 'nap', 'eat', 'read', 'coffee', 'portrait']
  const keys = []
  for (const a of pick) for (const side of ['front', 'back']) { const s = pack.strips.find(t => t.action === a && t.side === side); if (s) keys.push([s, a === 'walk' ? 1 : a === 'eat' ? 3 : a === 'read' ? 1 : a === 'coffee' ? 10 : 0]) }
  const K = 6
  const kw = bw * K + 4
  const kh = bh * K + 4
  const cols = 6
  const kr = Math.ceil(keys.length / cols)
  const key = new Canvas(cols * kw + 8, kr * (kh + 14) + 8)
  key.fill(FLOOR)
  keys.forEach(([s, fi], n) => {
    const x0 = 4 + (n % cols) * kw
    const y0 = 8 + Math.floor(n / cols) * (kh + 14)
    key.text(`${s.action} ${s.side}`, x0 + 2, y0, 2)
    tile(key, x0, y0 + 12, kw, kh, 12)
    key.frame(s, fi, fw, box, K, x0 + 2, y0 + 14)
  })
  return { full: { w: cv.w, h: cv.h, rgba: cv.rgba }, key: { w: key.w, h: key.h, rgba: key.rgba } }
}

/** The idle, working and walk of every pack (front), side by side at 4x, with the name below. */
export function allSheet(packs, FRAME) {
  const fw = FRAME.w
  const all = packs.flatMap(p => p.strips)
  const box = boxOf(all, fw)
  const S = 4
  const bw = box.x1 - box.x0 + 1
  const bh = box.y1 - box.y0 + 1
  const cw = bw * S + 4
  const ch = bh * S + 4
  const picks = [['idle', 'front', 0], ['working', 'front', 0], ['walk', 'front', 0], ['idle', 'back', 0]]
  const cv = new Canvas(packs.length * cw + 8, picks.length * (ch + 4) + 22)
  cv.fill(FLOOR)
  packs.forEach((p, n) => {
    cv.text(p.profile, 6 + n * cw, 5, 2)
    picks.forEach(([a, side, fi], row) => {
      const s = p.strips.find(t => t.action === a && t.side === side)
      const y0 = 18 + row * (ch + 4)
      tile(cv, 4 + n * cw, y0, cw, ch, 12)
      if (s) cv.frame(s, fi, fw, box, S, 6 + n * cw, y0 + 2)
    })
  })
  return { w: cv.w, h: cv.h, rgba: cv.rgba }
}
