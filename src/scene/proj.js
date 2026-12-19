/* Projections: the one place that turns tile coordinates into art pixels. The isometric one is the original (2:1, a tile 32 x 16 px); the plan one is
   the top-down 3/4 view of the "plan" office (src/scene/plan/): a tile is T x T px, a height z lifts a point z px up the screen. */
import { TW2, projectAt } from './constants.js'

export const isoProj = (ox, oy) => ({ kind: 'iso', project: (x, y, z = 0) => projectAt(ox, oy, x, y, z), depth: (x, y) => x + y })
export const planProj = (ox, oy, T) => ({ kind: 'plan', T, ox, oy, project: (x, y, z = 0) => [ox + x * T, oy + y * T - z], depth: (x, y) => y })
/** The projection of a layout (plan or isometric). */
export const projOf = layout => (layout.plan ? planProj(layout.origin.ox, layout.origin.oy, layout.proj.T) : isoProj(layout.origin.ox, layout.origin.oy))
/** Art pixels along the x axis of one tile (half a tile in iso: its width is two of them). */
export const spanPx = layout => (layout.plan ? layout.proj.T : TW2)
