/* The furniture of the common room's corners, drawn in the office's pixel art: a screen and a console, a table laid for a meal, a foosball table,
   a board game on a low table, a tea bar. It is the room, not the game: nothing here stands for a fact (no trophy, no tooltip); a corner has at most
   a name. Each function stands its piece at a block's corner (tiles) and stays inside the box lounge.js gives that block (shadows, labels, way finding). */
import { E, hx, mulc } from './color.js'
import { PART_H } from './constants.js'
import { PAL } from './palette.js'
import { box, onY, shadeFor } from './raster.js'

const WOOD = { t: PAL.woodT, l: PAL.wood, r: PAL.woodD, hi: mulc(PAL.woodT, 1.15) }
const wood = () => WOOD

/**
 * A screen on a low cabinet, a console and two pads on the floor before it. The picture is a small platform game that scrolls with the frame
 * (it is a toy: never data); by night the screen lights the floor before it.
 */
export function tvCorner(px, X0, Y0, frame, night) {
  box(px, X0 + 0.75, Y0 + 0.2, 0, 1.9, 0.45, 8, wood())
  // the screen: a bezel and a lit picture on its front face
  const sx0 = X0 + 1.05
  const sw = 1.3
  const z0 = 10
  const zh = 10
  box(px, sx0 - 0.06, Y0 + 0.3, 8, sw + 0.12, 0.1, zh + 4, { t: PAL.bezel, l: PAL.bezel, r: PAL.bezel })
  const Yf = Y0 + 0.4
  const map = onY(px, Yf)
  px.poly([px.P(sx0, Yf, z0), px.P(sx0 + sw, Yf, z0), px.P(sx0 + sw, Yf, z0 + zh), px.P(sx0, Yf, z0 + zh)], (sx, sy) => {
    const [wx, wz] = map(sx, sy)
    const u = ((wx - sx0) / sw) * 26   // 26 x 10 cells of the picture
    const v = (1 - (wz - z0) / zh) * 10
    return E(gameCell(Math.floor(u), Math.floor(v), frame))
  })
  // a speaker at each end, a console and two pads before the cabinet
  box(px, X0 + 0.8, Y0 + 0.25, 8, 0.22, 0.3, 6, { t: PAL.rackT, l: PAL.rack, r: mulc(PAL.rack, 0.8) })
  box(px, X0 + 2.4, Y0 + 0.25, 8, 0.22, 0.3, 6, { t: PAL.rackT, l: PAL.rack, r: mulc(PAL.rack, 0.8) })
  box(px, X0 + 1.55, Y0 + 0.5, 0, 0.5, 0.26, 2, { t: hx('#e9edf1'), l: hx('#c3cbd3'), r: hx('#9aa5b0') })
  px.put(...px.P(X0 + 1.62, Y0 + 0.78, 1).map(Math.round), E(night || frame % 4 < 2 ? hx('#5cd68a') : hx('#2f6f4a')), true)
  box(px, X0 + 1.15, Y0 + 1.0, 0, 0.2, 0.14, 1, { t: hx('#2c3040'), l: hx('#23262f'), r: hx('#1b1d25') })
  box(px, X0 + 2.0, Y0 + 1.05, 0, 0.2, 0.14, 1, { t: hx('#4a2c3a'), l: hx('#3a2230'), r: hx('#2b1a24') })
  // by night the lit screen lights the floor before it
  if (night) {
    px.poly([px.P(X0 + 0.7, Y0 + 0.7, 0), px.P(X0 + 2.7, Y0 + 0.7, 0), px.P(X0 + 2.9, Y0 + 1.55, 0), px.P(X0 + 0.5, Y0 + 1.55, 0)], (x, y) => { px.mix(Math.floor(x), Math.floor(y), [120, 170, 255], 0.13); return null })
  }
}

/** One cell of the toy game's picture (the sky, a hill, a pipe, a hero who runs and jumps, a coin that spins). */
function gameCell(ix, iy, frame) {
  const t = frame % 12
  const hx0 = 3 + Math.floor((t / 12) * 16)        // the hero runs along
  const hy0 = 6 - (t % 12 > 5 && t % 12 < 11 ? Math.min(3, (t % 12) - 5, 11 - (t % 12)) : 0)
  if (ix >= hx0 && ix <= hx0 + 1 && iy >= hy0 - 1 && iy <= hy0) return iy === hy0 - 1 ? hx('#e0525a') : hx('#3f6fb8')
  if (iy >= 8) return (ix + Math.floor(t / 3)) % 4 === 0 ? hx('#7a5230') : hx('#8a5a36')   // ground
  if (iy === 7) return hx('#58c46a')
  const px0 = 20 - Math.floor(t / 4)
  if (ix >= px0 && ix <= px0 + 1 && iy >= 5) return iy === 5 ? hx('#3fae52') : hx('#2f8f44')   // a pipe
  if (ix === 11 && iy === 3 && t % 6 < 4) return hx('#ffd75e')   // a coin
  if (iy === 2 && ix >= 4 + (t >> 2) && ix <= 7 + (t >> 2)) return hx('#ffffff')   // a cloud
  return iy < 4 ? hx('#7fd0ff') : hx('#a9e2ff')
}

/** A table laid for four: a plate and a cup at each place, something to share in the middle. */
export function laidTable(px, X0, Y0) {
  box(px, X0 + 1.6, Y0 + 1.4, 0, 0.2, 0.2, 12, shadeFor(PAL.leg))
  box(px, X0 + 0.95, Y0 + 1.1, 12, 1.5, 0.8, 2, wood())
  const plate = (x, y, food) => {
    box(px, x, y, 14, 0.3, 0.22, 0.5, shadeFor(hx('#f2efe9')))
    box(px, x + 0.09, y + 0.06, 14.5, 0.12, 0.1, 1.2, shadeFor(food))
  }
  const cup = (x, y, c) => box(px, x, y, 14, 0.1, 0.1, 3, shadeFor(c))
  plate(1.08 + X0, Y0 + 1.15, hx('#e8a23a'))
  plate(1.95 + X0, Y0 + 1.15, hx('#d9644c'))
  plate(1.08 + X0, Y0 + 1.6, hx('#7bc47f'))
  plate(1.95 + X0, Y0 + 1.6, hx('#e8a23a'))
  cup(X0 + 1.45, Y0 + 1.2, hx('#4d8cff'))
  cup(X0 + 2.32, Y0 + 1.7, hx('#e76f51'))
  cup(X0 + 1.4, Y0 + 1.7, hx('#f2efe9'))
  // a basket of bread and a jug in the middle
  box(px, X0 + 1.62, Y0 + 1.42, 14, 0.26, 0.2, 2, shadeFor(hx('#b98550')))
  box(px, X0 + 1.68, Y0 + 1.46, 16, 0.14, 0.1, 1, shadeFor(hx('#e8c27a')))
  box(px, X0 + 2.1, Y0 + 1.42, 14, 0.12, 0.12, 5, shadeFor(hx('#9fd3f0')))
}

/**
 * A foosball table: a green field with its lines, three rods across it with a small team on each (red and blue), the handles at the ends, a ball.
 * `frame` moves the rods a little (a game goes on); a still frame is a table seen at rest.
 */
export function foosTable(px, X0, Y0, frame) {
  const top = 12
  const x0 = X0 + 0.85
  const y0 = Y0 + 1.1
  box(px, x0 + 0.1, y0 + 0.08, 0, 0.12, 0.12, top - 1, shadeFor(PAL.leg))
  box(px, x0 + 1.5, y0 + 0.08, 0, 0.12, 0.12, top - 1, shadeFor(PAL.leg))
  box(px, x0 + 0.1, y0 + 0.6, 0, 0.12, 0.12, top - 1, shadeFor(PAL.leg))
  box(px, x0 + 1.5, y0 + 0.6, 0, 0.12, 0.12, top - 1, shadeFor(PAL.leg))
  box(px, x0, y0, top - 3, 1.7, 0.8, 3, { t: hx('#3f8a52'), l: PAL.wood, r: PAL.woodD, hi: hx('#9bd3a6') })
  // the lines of the field
  const L = hx('#e8efe9')
  px.line(px.P(x0 + 0.85, y0 + 0.04, top), px.P(x0 + 0.85, y0 + 0.76, top), L)
  px.line(px.P(x0 + 0.06, y0 + 0.04, top), px.P(x0 + 1.64, y0 + 0.04, top), L)
  px.line(px.P(x0 + 0.06, y0 + 0.76, top), px.P(x0 + 1.64, y0 + 0.76, top), L)
  // rods with their players: a rod runs along y; handles stick out at both ends
  const push = [0, 0.05, 0, -0.05][frame % 4]
  ;[0.3, 0.85, 1.4].forEach((rx, i) => {
    const sh = i === 1 ? push : -push
    px.line(px.P(x0 + rx, y0 - 0.1 + sh, top + 2), px.P(x0 + rx, y0 + 0.9 + sh, top + 2), E(hx('#cfd6df')))
    box(px, x0 + rx - 0.04, y0 - 0.14 + sh, top + 1, 0.08, 0.06, 3, shadeFor(hx('#23262f')))
    box(px, x0 + rx - 0.04, y0 + 0.88 + sh, top + 1, 0.08, 0.06, 3, shadeFor(hx('#23262f')))
    for (const [ry, c] of [[0.16, hx('#d9534f')], [0.5, hx('#4d8cff')]]) box(px, x0 + rx - 0.05, y0 + ry + sh, top, 0.1, 0.12, 4, shadeFor(c))
  })
  px.put(...px.P(x0 + 0.85 + (frame % 4 < 2 ? 0.08 : -0.1), y0 + 0.4, top + 1).map(Math.round), E(hx('#ffffff')), true)
}

/** A board game on a low table: a checked board, a few pieces, two dice. */
export function boardGame(px, X0, Y0) {
  box(px, X0 + 1.1, Y0 + 0.45, 0, 1.2, 0.55, 6, wood())
  const bx = X0 + 1.4
  const by = Y0 + 0.52
  box(px, bx, by, 6, 0.7, 0.42, 0.6, { t: hx('#e9dfc8'), l: hx('#b8aa8a'), r: hx('#9a8d70') })
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) box(px, bx + 0.02 + i * 0.11, by + 0.02 + j * 0.1, 6.6, 0.1, 0.09, 0, { t: hx('#7a5a3a'), l: hx('#7a5a3a'), r: hx('#7a5a3a') })
  for (const [x, y, c] of [[0.1, 0.12, '#d9534f'], [0.32, 0.22, '#d9534f'], [0.54, 0.12, '#4d8cff'], [0.2, 0.3, '#4d8cff']]) box(px, bx + x, by + y, 6.6, 0.07, 0.07, 2, shadeFor(hx(c)))
  box(px, X0 + 2.05, Y0 + 0.62, 6, 0.09, 0.09, 1, shadeFor(hx('#f2efe9')))
  box(px, X0 + 2.15, Y0 + 0.7, 6, 0.09, 0.09, 1, shadeFor(hx('#f2efe9')))
}

/**
 * A tea and coffee bar: a counter, a kettle that steams, a row of mugs, a jar of biscuits. No coffee machine: the kitchenette's is a piece of the
 * game when it is a trophy, and this corner is only a place to stand with a cup.
 */
export function teaBar(px, X0, Y0, frame, steam) {
  box(px, X0 + 0.6, Y0 + 0.3, 0, 2.4, 0.55, 15, { t: PAL.counterT, l: PAL.cab, r: PAL.cabD, hi: hx('#ffffff') })
  // the kettle
  box(px, X0 + 0.85, Y0 + 0.4, 15, 0.3, 0.26, 6, { t: hx('#f4f1ea'), l: hx('#cfd6df'), r: hx('#aab3bd'), hi: hx('#ffffff') })
  box(px, X0 + 0.7, Y0 + 0.5, 19, 0.15, 0.06, 1, shadeFor(hx('#cfd6df')))
  box(px, X0 + 0.92, Y0 + 0.43, 21, 0.16, 0.2, 1, shadeFor(hx('#23262f')))
  // mugs of different colours
  ;[['#e76f51', 1.45], ['#4d8cff', 1.72], ['#f2efe9', 1.99], ['#7bc47f', 2.26]].forEach(([c, x]) => box(px, X0 + x, Y0 + 0.5, 15, 0.14, 0.14, 3, shadeFor(hx(c))))
  // a jar of biscuits
  box(px, X0 + 2.62, Y0 + 0.45, 15, 0.2, 0.2, 5, { t: hx('#e8c27a'), l: hx('#d9a84f'), r: hx('#b98a3c'), hi: hx('#fff3c9') })
  steam(px, X0 + 1.0, Y0 + 0.53, 22, frame)
}


/** A meeting table for four: a long top, a laptop and a sheet of paper at each place, a flask of water, and a flip chart on its easel at the end. */
export function conferenceTable(px, X0, Y0, frame) {
  const top = 13
  const x0 = X0 + 0.75
  const y0 = Y0 + 1.0
  for (const [lx, ly] of [[0.08, 0.08], [1.64, 0.08], [0.08, 0.84], [1.64, 0.84]]) box(px, x0 + lx, y0 + ly, 0, 0.08, 0.08, top - 2, shadeFor(PAL.leg))
  box(px, x0, y0, top - 2, 1.8, 1.0, 2, { t: PAL.deskT, l: PAL.deskL, r: PAL.deskR, hi: hx('#ffffff') })
  const laptop = (x, y, open) => {
    box(px, x, y, top, 0.34, 0.24, 0.8, shadeFor(hx('#cfd6df')))
    if (open) box(px, x + 0.02, y + (open > 0 ? 0 : 0.2), top + 0.8, 0.3, 0.05, 5, { t: PAL.bezel, l: hx('#bfe4ff'), r: PAL.bezel })
  }
  laptop(x0 + 0.25, y0 + 0.1, 1)
  laptop(x0 + 1.1, y0 + 0.1, 1)
  laptop(x0 + 0.25, y0 + 0.66, -1)
  laptop(x0 + 1.1, y0 + 0.66, -1)
  box(px, x0 + 0.72, y0 + 0.4, top, 0.28, 0.2, 0.4, shadeFor(hx('#f4f1ea')))
  box(px, x0 + 0.84, y0 + 0.44, top, 0.1, 0.1, 4, shadeFor(hx('#9fd3f0')))
  px.put(...px.P(x0 + 0.45, y0 + 0.45, top + 1).map(Math.round), E(frame % 8 < 4 ? hx('#5cd68a') : hx('#2f6f4a')), true)
  // the flip chart: two legs, a white sheet with a few lines and a chart that grows
  const ex = X0 + 3.0
  const ey = Y0 + 0.9
  box(px, ex, ey + 0.05, 0, 0.06, 0.06, 26, shadeFor(PAL.leg))
  box(px, ex, ey + 1.0, 0, 0.06, 0.06, 26, shadeFor(PAL.leg))
  box(px, ex, ey, 14, 0.1, 1.1, 16, { t: hx('#e9edf1'), l: hx('#f7f9fb'), r: hx('#c3cbd3') })
  for (let i = 0; i < 4; i++) box(px, ex + 0.1, ey + 0.12 + i * 0.22, 14 + 4 + (i % 3) * 3, 0.02, 0.1, 0.8 + (i % 2) * 2 + Math.floor(frame / 4) % 3, shadeFor(i % 2 ? hx('#4d8cff') : hx('#d9534f')))
}

/** A fridge: a tall white box with two doors, a handle on each and a magnet. */
export function fridge(px, X0, Y0) {
  box(px, X0, Y0, 0, 0.8, 0.7, 42, { t: hx('#f4f1ea'), l: hx('#e3e9ee'), r: hx('#b9c3cd'), hi: hx('#ffffff') })
  box(px, X0 + 0.05, Y0 + 0.7, 28, 0.7, 0.04, 1, shadeFor(hx('#9aa5b0')))   // the seam between its two doors
  box(px, X0 + 0.66, Y0 + 0.7, 30, 0.05, 0.05, 7, shadeFor(hx('#8a95a0')))
  box(px, X0 + 0.66, Y0 + 0.7, 14, 0.05, 0.05, 10, shadeFor(hx('#8a95a0')))
  box(px, X0 + 0.2, Y0 + 0.7, 36, 0.12, 0.04, 2, shadeFor(hx('#e76f51')))
}

/**
 * The screen of tvCorner seen from behind, for the large office, where the bots sit on its far side and face the camera: a low cabinet, the back of the set (a dark
 * housing with its vents and a small light), a speaker at each end, and the console and its pads on the floor between the set and the sofas. The picture faces
 * the bots, so the camera sees none of it; by night the floor before the set glows with it. Kept low (the bots' heads stay above it).
 */
export function tvBack(px, X0, Y0, frame, night) {
  box(px, X0 + 0.75, Y0 + 1.75, 0, 1.9, 0.45, 8, wood())
  const sx0 = X0 + 1.05
  box(px, sx0 - 0.06, Y0 + 1.82, 8, 1.42, 0.1, 11, { t: PAL.bezel, l: mulc(PAL.bezel, 1.5), r: PAL.bezel })
  box(px, sx0 + 0.25, Y0 + 1.92, 8, 0.8, 0.1, 8, { t: mulc(PAL.bezel, 1.3), l: mulc(PAL.bezel, 1.9), r: mulc(PAL.bezel, 1.1) })   // the bulge of the housing
  for (let i = 0; i < 3; i++) box(px, sx0 + 0.35 + i * 0.22, Y0 + 2.02, 11 + i % 2, 0.12, 0.02, 1, shadeFor(PAL.bezel))   // vents
  px.put(...px.P(sx0 + 1.1, Y0 + 1.93, 10).map(Math.round), E(night || frame % 4 < 2 ? hx('#5cd68a') : hx('#2f6f4a')), true)
  box(px, X0 + 0.8, Y0 + 1.82, 8, 0.22, 0.3, 6, { t: PAL.rackT, l: PAL.rack, r: mulc(PAL.rack, 0.8) })
  box(px, X0 + 2.4, Y0 + 1.82, 8, 0.22, 0.3, 6, { t: PAL.rackT, l: PAL.rack, r: mulc(PAL.rack, 0.8) })
  box(px, X0 + 1.55, Y0 + 1.3, 0, 0.5, 0.26, 2, { t: hx('#e9edf1'), l: hx('#c3cbd3'), r: hx('#9aa5b0') })
  box(px, X0 + 1.15, Y0 + 1.5, 0, 0.2, 0.14, 1, { t: hx('#2c3040'), l: hx('#23262f'), r: hx('#1b1d25') })
  box(px, X0 + 2.0, Y0 + 1.55, 0, 0.2, 0.14, 1, { t: hx('#4a2c3a'), l: hx('#3a2230'), r: hx('#2b1a24') })
  if (night) {
    px.poly([px.P(X0 + 0.5, Y0 + 1.0, 0), px.P(X0 + 2.9, Y0 + 1.0, 0), px.P(X0 + 2.7, Y0 + 1.7, 0), px.P(X0 + 0.7, Y0 + 1.7, 0)], (x, y) => { px.mix(Math.floor(x), Math.floor(y), [120, 170, 255], 0.13); return null })
  }
}

/**
 * A piece of the low partition wall between two zones of the large office (src/scene/zones.js partitionsOf): the walls' own build at half their height, a
 * baseboard, the wainscot band, the rail, a band of plaster and the light cap. The face toward +x is the lit one (as the left wall), the one toward +y the shaded one
 * (as the back wall). `w`: { x, y, w, d } in tiles, as partitionsOf lists it.
 */
export function partitionWall(px, w) {
  const band = (z, h, l, r, t = l) => box(px, w.x, w.y, z, w.w, w.d, h, { l, r, t })
  band(0, 2, mulc(PAL.base, 0.9), PAL.base)
  band(2, 18, PAL.wainB, PAL.wainL)
  band(20, 2, mulc(PAL.rail, 0.94), PAL.rail)
  band(22, 6, PAL.wallB, PAL.wallL)
  box(px, w.x - 0.02, w.y - 0.02, 28, w.w + 0.04, w.d + 0.04, PART_H - 28, { l: mulc(PAL.cap, 0.92), r: PAL.cap, t: PAL.cap })
}
