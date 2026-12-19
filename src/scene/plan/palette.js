/* The plan office's colours: the only place where the top-down art writes literal colours (src/scene/palette.js has the isometric ones). */
import { hx } from '../color.js'

const L = list => list.map(hx)

export const PLAN = {
  ground: hx('#0f1626'),
  // walls: a dark navy body, a steel-blue edge on the top, a face a little darker, a near-black line at the foot
  wallTop: hx('#2e3f66'),
  wallEdge: hx('#6f8fc4'),
  wallFace: hx('#1e2b49'),
  wallFoot: hx('#0a0f1d'),
  wallSide: hx('#141d35'),
  // glass
  glassDay: hx('#bdeefa'),
  glassDayD: hx('#8fd3e6'),
  glint: hx('#ffffff'),
  mullion: hx('#2a3a5e'),
  glassNight: hx('#15354f'),
  glassNightD: hx('#0e2339'),
  glassWarm: hx('#c79a5d'),
  glassMoon: hx('#6fa6c8'),
  // floors
  wood: L(['#dcab67', '#d3a15c', '#e3b36f']),
  woodSeam: hx('#a97a40'),
  walnut: L(['#76503a', '#6b4733', '#7e5841']),
  walnutSeam: hx('#4a2d20'),
  carpet: L(['#6f84a3', '#7b90ad']),
  carpetTeal: L(['#4d8f93', '#58999c']),
  checkA: hx('#f1e8d2'),
  checkB: hx('#a8c4a1'),
  tile: L(['#ebe8de', '#e3e0d5']),
  grout: hx('#bcb8a9'),
  stone: L(['#d3cbbb', '#c6bdac', '#dad3c4']),
  stoneSeam: hx('#a39a89'),
  doorFloor: hx('#e0d7c4'),
  doorEdge: hx('#8c8576'),
  // furniture
  line: hx('#1b2030'),
  oak: hx('#e1c48c'),
  oakD: hx('#b98d55'),
  wood2: hx('#a2724a'),
  charcoal: hx('#2b303b'),
  monBack: hx('#3a414f'),
  slate: hx('#4a5470'),
  slateD: hx('#343c54'),
  cream: hx('#f2ede0'),
  steel: hx('#aeb8c8'),
  steelD: hx('#7d889c'),
  white: hx('#fbfbf8'),
  ledGreen: hx('#4be38a'),
  ledAmber: hx('#ffb347'),
  ledBlue: hx('#7cc8ff'),
  ledRed: hx('#ff5a4a'),
  ledOff: hx('#3a4150'),
  note: { todo: hx('#ffd75e'), run: hx('#7fc1ff'), blocked: hx('#ff7a5c'), done: hx('#8bd98f') },
  pot: hx('#c4683f'),
  leaf: L(['#3f9d58', '#2f7e47', '#62bd77']),
  // sofas and rugs, by name
  tone: {
    teal: hx('#2d8f8a'), mustard: hx('#d9a53a'), indigo: hx('#4b57a8'), sage: hx('#6f9a74'), slate: hx('#56688a'), plum: hx('#7a4f86'), wine: hx('#86343f'), sand: hx('#d9c9a6')
  },
  rugEdge: hx('#14202c'),
  tv: hx('#1a1d25'),
  green: hx('#2e8052'),
  greenD: hx('#1f5e3b'),
  foam: hx('#e8edf2'),
  wcDoor: hx('#c79a64'),
  steam: hx('#ffffff'),
  exit: hx('#58e08a'),
  bean: L(['#d9644c', '#e0a33a', '#4f7cc9', '#8b62c9', '#45a37a'])
}

/** Ambient light of the night: the same blue dusk as the isometric offices. */
export const PLAN_NIGHT_AMBIENT = Object.freeze([0.27, 0.3, 0.47])
export const PLAN_DAY_AMBIENT = Object.freeze([1, 0.99, 0.965])
/** The wash of the project filter (src/scene/draw.js WASH, the same). */
export const PLAN_WASH = { day: [238, 240, 244], night: [16, 18, 26] }
export const PLAN_WASH_ALPHA = 0.6
