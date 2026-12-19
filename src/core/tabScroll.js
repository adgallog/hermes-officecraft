/**
 * Where the tab row must scroll so the active tab is fully visible, `pad` px clear of each edge (the fade of the row covers the edges).
 * All positions are viewport coordinates (getBoundingClientRect); `scrollLeft` is the row's current one. Returns the new scrollLeft
 * (the same one when the tab is already in view).
 */
export function tabScrollTarget(rowLeft, rowRight, scrollLeft, tabLeft, tabRight, pad = 16) {
  if (tabLeft < rowLeft + pad) return scrollLeft + (tabLeft - rowLeft - pad)
  if (tabRight > rowRight - pad) return scrollLeft + (tabRight - rowRight + pad)
  return scrollLeft
}
