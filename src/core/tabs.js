/**
 * The views of the panel page, as pure data: four tabs (Decisions first), a fifth and a sixth while a software factory is configured.
 * Keyboard: the tab list follows the WAI-ARIA pattern (arrows, Home, End).
 */
export const TABS = Object.freeze(['decisions', 'agent', 'projects', 'journal'])
/** At or below this pane width (CSS px) the page drops to its narrow layout. */
export const NARROW_AT = 700

/** The factory's tab: offered only while a factory is configured (`/health` announces the `factory` read), after the four others. */
export const FACTORY_TAB = 'factory'
/** The designs' tab: offered only while a factory is configured (`/health` announces the `designs` read), right after the factory's. */
export const DESIGNS_TAB = 'designs'
/** The models' tab: offered only while a factory is configured (`/health` announces the `models` read), last. */
export const MODELS_TAB = 'models'
export const tabsFor = (factory, designs = false, models = false) => (factory || designs || models ? [...TABS, ...(factory ? [FACTORY_TAB] : []), ...(designs ? [DESIGNS_TAB] : []), ...(models ? [MODELS_TAB] : [])] : TABS)
export const isTab = v => TABS.includes(v) || v === FACTORY_TAB || v === DESIGNS_TAB || v === MODELS_TAB
export const isNarrow = width => width > 0 && width <= NARROW_AT

/** Next tab for a key on the tab list (roving focus): arrows wrap, Home / End jump; null for any other key. */
export function tabForKey(list, current, key) {
  const i = Math.max(0, list.indexOf(current))
  if (key === 'ArrowRight' || key === 'ArrowDown') return list[(i + 1) % list.length]
  if (key === 'ArrowLeft' || key === 'ArrowUp') return list[(i + list.length - 1) % list.length]
  if (key === 'Home') return list[0]
  if (key === 'End') return list[list.length - 1]
  return null
}

