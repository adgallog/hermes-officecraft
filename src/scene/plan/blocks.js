/* The blocks of the plan office: a corner of a room each (a sofa with its table, a bar, a meeting table...), in tiles from the block's top-left corner.
   A SPOT is where a bot sits or stands (its kind is one of wander.ACTIVITY's, so the activities, the poses and the sprite actions of a pack work as they do in the
   isometric office). A PIECE is a box of furniture seen from above (`h` px tall); its depth, for the painter, is its front edge, or `depth` (a seat that a bot sits ON is
   drawn before the bot: its depth is just under the spot's y). layer: 'under' = before the bots of its block, 'over' = after, 'flat' = on the floor (a rug: no obstacle). */
const sit = (kind, dx, dy, z = 7) => ({ kind, dx, dy, z, seat: 'sit', facing: 'front' })
const stand = (kind, dx, dy) => ({ kind, dx, dy, z: 9, seat: 'stand', facing: 'front' })
const pc = (kind, x, y, w, d, h, layer = 'over', extra = {}) => ({ kind, x, y, w, d, h, layer, ...extra })

/** A sofa for three along the north of a block (x0..x0+3.4): its back, the cushions the bots sit on, the two arms. `y`: top of the back. */
const sofaPieces = (x, y, hue) => [
  pc('sofaBack', x, y, 3.4, 0.5, 20, 'under', { data: { hue } }),
  pc('sofaSeat', x + 0.3, y + 0.5, 2.8, 0.9, 7, 'under', { depth: y + 1.0, data: { hue } }),
  pc('sofaArm', x, y + 0.5, 0.3, 0.9, 12, 'over', { data: { hue } }),
  pc('sofaArm', x + 3.1, y + 0.5, 0.3, 0.9, 12, 'over', { data: { hue } })
]
const SOFA_SPOTS = (dy, kind = 'sofa') => [1.07, 2.0, 2.93].map(dx => sit(kind, dx, dy, 6))

export const PLAN_BLOCKS = Object.freeze({
  // the common room: two sofas facing each other over a table (the one in the south is seen from behind), then bean bags and a shelf
  sofaP: { w: 4, d: 4.2, zone: 'rest', spots: SOFA_SPOTS(1.2), pieces: [
    pc('rug', 0.2, 0.1, 3.6, 3.9, 0, 'flat', { data: { tone: 'teal' } }),
    ...sofaPieces(0.3, 0.15, 'teal'),
    pc('coffeeTable', 1.1, 2.2, 1.8, 0.8, 8),
    pc('sofaBackView', 0.5, 3.3, 3.0, 0.8, 14, 'over', { data: { hue: 'mustard' } })
  ] },
  beanP: { w: 4, d: 3, zone: 'rest', spots: [0.9, 2.0, 3.1].map(dx => sit('bean', dx, 1.55, 5)), pieces: [
    pc('rug', 0.2, 0.1, 3.6, 2.8, 0, 'flat', { data: { tone: 'sage' } }),
    pc('shelf', 0.4, 0.2, 3.2, 0.5, 26, 'over'),
    ...[0.9, 2.0, 3.1].map((dx, i) => pc('beanBag', dx - 0.38, 1.1, 0.76, 0.7, 5, 'under', { depth: 1.5, data: { i } }))
  ] },
  coffeeP: { w: 4, d: 3, zone: 'cafe', spots: [1.4, 2.6].map(dx => stand('coffee', dx, 1.75)), pieces: [
    pc('counter', 0.4, 0.2, 3.2, 0.7, 14, 'over', { data: { machine: true } })
  ] },
  roundTableP: { w: 4, d: 3.5, zone: 'cafe', spots: [sit('table', 2.0, 0.9), sit('table', 0.6, 1.75), sit('table', 3.4, 1.75)], pieces: [
    pc('chair', 1.6, 0.45, 0.8, 0.8, 8, 'under', { depth: 0.85 }),
    pc('chair', 0.2, 1.3, 0.75, 0.8, 8, 'under', { depth: 1.7 }),
    pc('chair', 3.05, 1.3, 0.75, 0.8, 8, 'under', { depth: 1.7 }),
    pc('roundTable', 1.0, 1.4, 2.0, 1.4, 9),
    pc('chairBackView', 1.6, 2.95, 0.8, 0.5, 15)
  ] },
  meetP: { w: 5, d: 3.5, zone: 'meet', spots: [sit('meet', 1.55, 0.85), sit('meet', 2.5, 0.85), sit('meet', 3.45, 0.85), sit('meet', 0.45, 1.95), sit('meet', 4.55, 1.95)], pieces: [
    pc('rug', 0.1, 0.1, 4.8, 3.3, 0, 'flat', { data: { tone: 'slate' } }),
    ...[1.55, 2.5, 3.45].map(dx => pc('chair', dx - 0.38, 0.3, 0.76, 0.8, 8, 'under', { depth: 0.8 })),
    pc('chair', 0.1, 1.5, 0.7, 0.8, 8, 'under', { depth: 1.9 }),
    pc('chair', 4.2, 1.5, 0.7, 0.8, 8, 'under', { depth: 1.9 }),
    pc('longTable', 0.9, 1.3, 3.2, 1.3, 9),
    ...[1.5, 2.5, 3.5].map(dx => pc('chairBackView', dx - 0.4, 2.8, 0.8, 0.5, 15))
  ] },
  libP: { w: 4.5, d: 3, zone: 'lib', spots: [1.0, 2.25, 3.5].map(dx => sit('lib', dx, 1.75)), pieces: [
    pc('rug', 0.2, 0.1, 4.1, 2.8, 0, 'flat', { data: { tone: 'plum' } }),
    pc('bookshelf', 0.3, 0.2, 3.9, 0.55, 30, 'over'),
    ...[1.0, 2.25, 3.5].map(dx => pc('armchair', dx - 0.45, 1.2, 0.9, 0.8, 11, 'under', { depth: 1.7 }))
  ] },
  tvP: { w: 4, d: 3.5, zone: 'games', pocket: [0.4, 2.0, 3.2, 0.8], spots: SOFA_SPOTS(1.2, 'console'), pieces: [
    pc('rug', 0.2, 0.1, 3.6, 3.2, 0, 'flat', { data: { tone: 'indigo' } }),
    ...sofaPieces(0.3, 0.15, 'indigo'),
    pc('tvBack', 0.9, 2.9, 2.2, 0.45, 22, 'over')
  ] },
  foosP: { w: 4, d: 3, zone: 'games', spots: [1.5, 2.5].map(dx => stand('foosball', dx, 0.75)), pieces: [
    pc('foosTable', 0.7, 1.05, 2.6, 1.2, 11, 'over')
  ] }
})

/** The blocks of each zone, in the order they are added (the cycle starts again when it ends). */
export const PLAN_ZONE_CYCLE = Object.freeze({
  rest: Object.freeze(['sofaP', 'beanP']),
  cafe: Object.freeze(['coffeeP', 'roundTableP', 'roundTableP']),
  meet: Object.freeze(['meetP']),
  lib: Object.freeze(['libP']),
  games: Object.freeze(['tvP', 'foosP'])
})

export const planBlockKind = (zone, k) => PLAN_ZONE_CYCLE[zone][k % PLAN_ZONE_CYCLE[zone].length]
export const planSpotsOf = kinds => kinds.reduce((s, k) => s + PLAN_BLOCKS[k].spots.length, 0)
