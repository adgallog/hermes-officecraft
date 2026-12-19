/**
 * What one page asks of the other. The office and the panel are two pages of the app (one unmounts when the other opens), so the ask
 * travels in module memory: written by the page that leaves, taken once by the page that arrives. Pure: no SDK, no DOM.
 *
 *  - `requestPanel({ tab, agent })`: open the panel on that tab, with that agent selected (both optional).
 *  - `requestReplay(group)`: open the office in the replay of the night, on that group of facts (null = the whole night).
 */
let panel = null
let replay = null
const listeners = new Set()

export function requestPanel({ tab = null, agent = null } = {}) {
  panel = { tab, agent }
  for (const fn of listeners) fn()
}

/** The pending panel request, once: a second call finds nothing. */
export function takePanelRequest() {
  const out = panel
  panel = null
  return out
}

/** A panel that is already on screen hears a request as it is made. -> unsubscribe. */
export function onPanelRequest(fn) {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export function requestReplay(group = null) {
  replay = { group }
}

/** The pending replay request, once. */
export function takeReplayRequest() {
  const out = replay
  replay = null
  return out
}
