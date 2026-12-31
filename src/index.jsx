/**
 * Officecraft — desktop half. Built by `npm --prefix dev run build` into desktop/plugin.js.
 * Runs in Hermes Desktop and in the browser Webapp (`hermes webapp`).
 */
import { PALETTE_AREA, ROUTES_AREA, SIDEBAR_NAV_AREA, STATUSBAR_AREAS, host } from '@hermes/plugin-sdk'

import { LEARN_ROUTE, PANEL_ROUTE, PLUGIN_ID, PRODUCTS_ROUTE, ROUTE, WORK_ROUTE } from './constants.js'
import { resolveLocale } from './core/locale.js'
import { productsOn } from './core/products.js'
import { translate } from './core/translate.js'
import { initApprovals } from './data/approvals.js'
import { initLlm } from './data/llm.js'
import { initNotify } from './data/notify.js'
import { $languagePref, initPrefs } from './data/prefs.js'
import { messages } from './i18n/index.js'
import { LearningPage } from './ui/LearningPage.jsx'
import { OfficePage } from './ui/OfficePage.jsx'
import { PanelPage } from './ui/PanelPage.jsx'
import { ProductsPage } from './ui/ProductsPage.jsx'
import { SettingsPage } from './ui/SettingsPage.jsx'
import { StatusChip } from './ui/StatusChip.jsx'
import { WorkPage } from './ui/WorkPage.jsx'
import { systemLocales } from './ui/useT.js'

/** Outside React the app locale is read from <html lang>, which the app keeps in sync. */
const appLocale = () => (typeof document !== 'undefined' ? document.documentElement.lang : undefined)
const currentLang = () => resolveLocale($languagePref.get(), appLocale(), systemLocales())
/** How often the menu asks again for a backend that serves the products. */
const MENU_RETRY_MS = 60_000

export default {
  id: PLUGIN_ID,
  name: 'Officecraft',
  register(ctx) {
    initPrefs(ctx)
    initNotify(ctx)
    initLlm(ctx)
    initApprovals(ctx)
    // Also hand the bundles to the host registry (catalog tooling, ctx.i18n.t);
    // rendering uses useT(), which honours the per-plugin language override.
    ctx.i18n?.register?.(messages)

    const register = item => (item.area ? ctx.register(item) : () => {})

    // Static surfaces: their content re-renders through useT().
    register({ id: 'page', area: ROUTES_AREA, data: { path: ROUTE }, render: () => <OfficePage ctx={ctx} /> })
    register({ id: 'panel', area: ROUTES_AREA, data: { path: PANEL_ROUTE }, render: () => <PanelPage ctx={ctx} /> })
    register({ id: 'work', area: ROUTES_AREA, data: { path: WORK_ROUTE }, render: () => <WorkPage ctx={ctx} /> })
    register({ id: 'learn', area: ROUTES_AREA, data: { path: LEARN_ROUTE }, render: () => <LearningPage ctx={ctx} /> })
    register({ id: 'products', area: ROUTES_AREA, data: { path: PRODUCTS_ROUTE }, render: () => <ProductsPage ctx={ctx} /> })
    register({ id: 'chip', area: STATUSBAR_AREAS?.right, order: 140, render: () => <StatusChip /> })
    if (typeof ctx.registerSettingsPage === 'function') {
      ctx.registerSettingsPage({ id: 'settings', title: 'Officecraft', icon: 'organization', render: () => <SettingsPage /> })
    }

    // Labelled surfaces take plain strings: re-register them when the language changes.
    let disposeLabels = () => {}
    let labelledIn = null
    let hasProducts = false   // « Productos » is in the menu only once /health announces the read (a factory is configured)
    const relabel = () => {
      const lang = currentLang()
      const key = `${lang}:${hasProducts}`
      if (key === labelledIn) return
      labelledIn = key
      const t = key => translate(messages, lang, key)
      disposeLabels()
      const disposers = [
        register({ id: 'nav', area: SIDEBAR_NAV_AREA, data: { path: ROUTE, label: t('nav'), codicon: 'organization' } }),
        register({ id: 'nav-panel', area: SIDEBAR_NAV_AREA, data: { path: PANEL_ROUTE, label: t('navPanel'), codicon: 'layout-panel' } }),
        register({ id: 'nav-work', area: SIDEBAR_NAV_AREA, data: { path: WORK_ROUTE, label: t('navWork'), codicon: 'pulse' } }),
        register({ id: 'nav-learn', area: SIDEBAR_NAV_AREA, data: { path: LEARN_ROUTE, label: t('navLearn'), codicon: 'lightbulb' } }),
        ...(hasProducts ? [
          register({ id: 'nav-products', area: SIDEBAR_NAV_AREA, data: { path: PRODUCTS_ROUTE, label: t('navProducts'), codicon: 'package' } }),
          register({
            id: 'open-products',
            area: PALETTE_AREA,
            data: {
              id: `${PLUGIN_ID}.open-products`,
              label: t('paletteProducts'),
              keywords: ['officecraft', 'products', 'apps', 'factory', 'productos', 'fábrica', 'aplicaciones', 'juegos', 'produits'],
              run: () => host.navigate(PRODUCTS_ROUTE)
            }
          })
        ] : []),
        register({
          id: 'open',
          area: PALETTE_AREA,
          data: {
            id: `${PLUGIN_ID}.open`,
            label: t('paletteOpen'),
            keywords: ['officecraft', 'agents', 'profiles', 'office', 'desks', 'kanban', 'bureau', 'oficina', 'agentes'],
            run: () => host.navigate(ROUTE)
          }
        }),
        register({
          id: 'open-panel',
          area: PALETTE_AREA,
          data: {
            id: `${PLUGIN_ID}.open-panel`,
            label: t('palettePanel'),
            keywords: ['officecraft', 'panel', 'decisions', 'team', 'projects', 'log', 'factory', 'designs', 'decisiones', 'equipo', 'proyectos', 'panneau'],
            run: () => host.navigate(PANEL_ROUTE)
          }
        }),
        register({
          id: 'open-work',
          area: PALETTE_AREA,
          data: {
            id: `${PLUGIN_ID}.open-work`,
            label: t('paletteWork'),
            keywords: ['officecraft', 'work', 'in progress', 'agents', 'en curso', 'trabajando', 'agentes', 'en cours'],
            run: () => host.navigate(WORK_ROUTE)
          }
        }),
        register({
          id: 'open-learn',
          area: PALETTE_AREA,
          data: {
            id: `${PLUGIN_ID}.open-learn`,
            label: t('paletteLearn'),
            keywords: ['officecraft', 'learning', 'lessons', 'agents', 'aprendizaje', 'lecciones', 'agentes', 'apprentissage', 'leçons'],
            run: () => host.navigate(LEARN_ROUTE)
          }
        })
      ]
      disposeLabels = () => disposers.forEach(dispose => typeof dispose === 'function' && dispose())
    }
    relabel()

    let retry = null
    let disposed = false
    const askProducts = async () => {
      if (typeof ctx.rest !== 'function') return
      let found = false
      try { found = productsOn({ present: true, ...(await ctx.rest('/health', { timeoutMs: 10_000 })) }) } catch { /* another profile, or no agent half yet */ }
      if (disposed) return
      if (found) { hasProducts = true; relabel(); return }
      retry = setTimeout(askProducts, MENU_RETRY_MS)
      retry?.unref?.()
    }
    askProducts()

    const unlisten = $languagePref.listen(relabel)
    let observer = null
    if (typeof MutationObserver === 'function' && typeof document !== 'undefined') {
      observer = new MutationObserver(relabel)
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
    }
    ctx.onDispose?.(() => {
      disposed = true
      clearTimeout(retry)
      unlisten()
      observer?.disconnect()
      disposeLabels()
    })
  }
}
