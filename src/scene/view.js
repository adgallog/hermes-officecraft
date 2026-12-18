/* Zoom and drag of the drawn scene. Pure: no DOM, no clock. The page keeps one view { S, px, py }: S = CSS pixels per art pixel, (px, py) = where the
   art's top-left corner lies in the viewport (CSS px, 0 = the viewport's corner). The art is a W x H picture, the viewport vw x vh CSS pixels.

   Zoom stops are WHOLE device pixels per art pixel (so the pixel art never shimmers: src/scene/fit.js cropScale), from just above the scale that fits
   the viewport up to 6 CSS pixels per art pixel. The fitted view (no zoom at all) is not a stop: the page draws it as it always did. */
import { liftOf } from './fit.js'

/** The most the art is magnified (CSS px per art px). */
export const ZOOM_MAX = 6
/** Device pixels per art pixel a zoom may rest on. */
const STEPS = Object.freeze([1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32])
/** How much of the viewport (a share of it) the art may be dragged past its edge: the office is never lost from sight. */
export const PAN_SLACK = 0.25

/** The zoom stops above a fitted scale: ascending CSS scales, each a whole number of device pixels per art pixel. */
export function zoomStops(fitS, dpr = 1) {
  const d = dpr > 0 ? dpr : 1
  return STEPS.map(m => m / d).filter(S => S > fitS * 1.04 && S <= ZOOM_MAX + 1e-9)
}

/** Art pixel under a viewport point (CSS px): the transformation from the screen to the scene. */
export const screenToArt = (view, sx, sy) => [(sx - view.px) / view.S, (sy - view.py) / view.S]
/** Window point (CSS px) of an art pixel: the transformation from the scene to the screen. */
export const artToScreen = (view, ax, ay) => [view.px + ax * view.S, view.py + ay * view.S]

/** Keep the art in sight: centred on an axis where it is smaller than the viewport, else dragged at most PAN_SLACK of the viewport past its edges. Whole device pixels. */
export function clampView(view, { W, H, vw, vh, dpr = 1 }) {
  const d = dpr > 0 ? dpr : 1
  const axis = (p, art, win) => {
    if (art <= win) return (win - art) / 2
    const slack = win * PAN_SLACK
    return Math.min(slack, Math.max(win - art - slack, p))
  }
  const snap = v => Math.round(v * d) / d
  return { S: view.S, px: snap(axis(view.px, W * view.S, vw)), py: snap(axis(view.py, H * view.S, vh)) }
}

/** The view of the fitted scene (what the page shows without zoom), as a start for the first zoom: centred, the room lifted as src/scene/fit.js liftOf says. */
export function fittedView(layout, fitS, { vw, vh }) {
  return { S: fitS, px: (vw - layout.W * fitS) / 2, py: (vh - layout.H * fitS) / 2 - liftOf(layout, fitS) }
}

/** Zoom to scale `S2` keeping the art pixel under the viewport point (cx, cy) where it is. */
export function zoomAt(view, S2, cx, cy, geo) {
  const [ax, ay] = screenToArt(view, cx, cy)
  return clampView({ S: S2, px: cx - ax * S2, py: cy - ay * S2 }, geo)
}

/**
 * The stop one step in `dir` (+1 closer, -1 farther) from scale `S`: a scale, or null = back to the fitted view (farther than the first stop).
 * `fitIsScene`: the fitted view is drawn (else the first stop is the farthest there is: the page never goes back to the list by itself).
 */
export function stepStop(S, dir, stops, fitIsScene = true) {
  if (!stops.length) return null
  if (dir > 0) return stops.find(s => s > S * 1.001) ?? stops[stops.length - 1]
  const lower = [...stops].reverse().find(s => s < S * 0.999)
  return lower ?? (fitIsScene ? null : stops[0])
}

/** The viewport the canvas shows, in store pixels, for cropScale: { w, h, k, ox, oy } from a view and the device pixel ratio. */
export function cropOf(view, { vw, vh, dpr = 1 }) {
  const d = dpr > 0 ? dpr : 1
  return { w: Math.max(1, Math.round(vw * d)), h: Math.max(1, Math.round(vh * d)), k: Math.round(view.S * d), ox: Math.round(-view.px * d), oy: Math.round(-view.py * d) }
}
