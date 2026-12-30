import { useEffect, useMemo, useRef } from 'react'

import { designGateCount } from '../core/designs.js'
import { tabScrollTarget } from '../core/tabScroll.js'
import { tabForKey, tabsFor } from '../core/tabs.js'
import { toSceneModel } from '../scene/index.js'
import { AgentTab } from './AgentTab.jsx'
import { DecisionsTab } from './DecisionsTab.jsx'
import { DesignsTab } from './DesignsTab.jsx'
import { FactoryTab } from './FactoryTab.jsx'
import { Icon } from './icons.jsx'
import { JournalTab } from './JournalTab.jsx'
import { ModelsTab } from './ModelsTab.jsx'
import { ProjectsTab } from './ProjectsTab.jsx'
import { useT } from './useT.js'

const ICON = { decisions: 'inbox', agent: 'users', projects: 'folder', journal: 'list', factory: 'layers', designs: 'spark', models: 'usage' }

/**
 * The panel page's body: four tabs — Decisions (first), Agent, Projects, Journal — and a fifth to a seventh, Factory, Designs and Models, while a software factory
 * is configured. The tab list is on top (WAI-ARIA tabs: arrows, Home, End; it scrolls sideways when the labels do not fit). Only the body scrolls. The
 * decisions are grouped by project and drawn as cards (src/ui/DecisionsTab.jsx).
 */
export function SidePanel({
  office, history, profiles, selected, nowMs, onOpen, canOpen, game = null, readMs = null, tab: tabAsked, onTab, headRef,
  orders = null, writes = [], openCard = null, journal = { served: false }, approvals = [], answer = null, night = null,
  project = null, onProject, sort, onSort, jfilter, onJfilter, decisions = null, onModelFollowUp, onPick, bots = null, factory = null, designs = null, models = null, owner = null
}) {
  const t = useT()
  const TABS = tabsFor(Boolean(factory), Boolean(designs), Boolean(models))   // the factory's and the designs' tabs only while a factory is configured
  const designCount = designs ? designGateCount(office) : 0   // design gates waiting for the owner (from /live)
  const tab = TABS.includes(tabAsked) ? tabAsked : 'decisions'
  const tabsRef = useRef(null)
  // the row scrolls sideways when the labels do not fit: keep the active tab in view (only that row moves, never the page)
  useEffect(() => {
    const row = tabsRef.current
    const el = row?.querySelector(`[data-tab="${tab}"]`)
    if (!row || !el) return
    const r = row.getBoundingClientRect(), e = el.getBoundingClientRect()
    const to = tabScrollTarget(r.left, r.right, row.scrollLeft, e.left, e.right, 16)
    if (to === row.scrollLeft) return
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!calm && typeof row.scrollTo === 'function') row.scrollTo({ left: to, behavior: 'smooth' })
    else row.scrollLeft = to
  }, [tab, TABS.length])
  // fade the edge(s) with more tabs behind them, and let the wheel move the row when it overflows
  useEffect(() => {
    const row = tabsRef.current
    if (!row) return
    const mark = () => {
      const max = row.scrollWidth - row.clientWidth
      row.toggleAttribute('data-more-left', max > 1 && row.scrollLeft > 1)
      row.toggleAttribute('data-more-right', max > 1 && row.scrollLeft < max - 1)
    }
    const wheel = e => {
      if (row.scrollWidth <= row.clientWidth + 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      row.scrollLeft += e.deltaY
    }
    mark()
    row.addEventListener('scroll', mark, { passive: true })
    row.addEventListener('wheel', wheel, { passive: false })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : null
    ro?.observe(row)
    return () => {
      row.removeEventListener('scroll', mark)
      row.removeEventListener('wheel', wheel)
      ro?.disconnect()
    }
  }, [TABS.length, designCount])
  const agent = office.agents.find(a => a.name === selected) ?? null
  const sceneBy = useMemo(() => new Map(toSceneModel(office, { nowMs, profiles }).agents.map(a => [a.name, a])), [office, profiles, nowMs])
  const sceneAgent = agent ? sceneBy.get(agent.name) ?? null : null
  // the grade of the selected agent, as text (game layer; sober or no game -> null and the sheet shows no row)
  const g = agent && game && !game.sober ? game.grades[agent.name] : null
  const grade = g ? [t('game.gradeLine', t(`game.grade.${g.id}`), g.runs), g.next != null ? t('game.gradeNext', g.next) : ''].filter(Boolean).join(' · ') : null
  const onKey = e => {
    const next = tabForKey(TABS, tab, e.key)
    if (!next) return
    e.preventDefault()
    onTab(next)
    const list = e.currentTarget   // read now: React clears it once the handler returns
    requestAnimationFrame(() => list?.querySelector(`[data-tab="${next}"]`)?.focus())
  }
  let body
  if (tab === 'agent') {
    body = (
      <AgentTab
        office={office} agent={agent} sceneAgent={sceneAgent} sceneBy={sceneBy} history={history} nowMs={nowMs} onOpen={onOpen} canOpen={canOpen}
        grade={grade} project={project} onPick={onPick} onDecide={slug => { onProject(slug); onTab('decisions') }} openKanban={openCard?.kanban ?? null}
        bots={bots} orders={answer} t={t}
      />
    )
  } else if (tab === 'projects') {
    body = <ProjectsTab office={office} project={project} onProject={onProject} onDecide={slug => { onProject(slug); onTab('decisions') }} openKanban={openCard?.kanban ?? null} t={t} />
  } else if (tab === 'factory') {
    body = <FactoryTab factory={factory} office={office} nowMs={nowMs} onPick={onPick} t={t} />
  } else if (tab === 'designs') {
    body = <DesignsTab designs={designs} decisions={owner?.decisions ?? null} orders={orders} writes={writes} t={t} />
  } else if (tab === 'models') {
    body = <ModelsTab models={models} sceneBy={sceneBy} t={t} />
  } else if (tab === 'journal') {
    body = <JournalTab history={history} office={office} game={game} journal={journal} night={night} project={project} filter={jfilter} onFilter={onJfilter} nowMs={nowMs} readMs={readMs} t={t} />
  } else {
    body = (
      <DecisionsTab
        office={office} history={history} orders={orders} writes={writes} openCard={openCard} approvals={approvals} answer={answer} nowMs={nowMs}
        project={project} onProject={onProject} sort={sort} onSort={onSort} sceneBy={sceneBy} onModelFollowUp={onModelFollowUp} t={t}
        owner={owner ? { ...owner, onDesigns: designs ? slug => { if (slug) designs.onSlug(slug); onTab('designs') } : null } : null}
      />
    )
  }
  return (
    <aside id="oc-panel" className="ux-panel" aria-label={t('panel.region')} data-panel data-tab={tab}>
      <h2 ref={headRef} tabIndex={-1} className="ux-vh">{t('panel.title')}</h2>
      <div className="ux-tabs" ref={tabsRef} role="tablist" aria-label={t('panel.title')} onKeyDown={onKey}>
        {TABS.map(k => (
          <button key={k} type="button" role="tab" id={`oc-tab-${k}`} data-tab={k} aria-selected={tab === k} aria-controls="oc-tabpanel" tabIndex={tab === k ? 0 : -1} className="ux-tab" onClick={() => onTab(k)}>
            <Icon name={ICON[k]} size={14} />{t(`ux.tab.${k}`)}
            {k === 'decisions' && decisions ? <span className="ux-n warn" aria-label={String(decisions)}>{decisions}</span> : null}
            {k === 'designs' && designCount ? <span className="ux-n warn" aria-label={String(designCount)} data-designs-badge>{designCount}</span> : null}
          </button>
        ))}
      </div>
      <div className="ux-pbody" id="oc-tabpanel" role="tabpanel" aria-labelledby={`oc-tab-${tab}`} tabIndex={0}>
        {body}
      </div>
    </aside>
  )
}

// the portrait moved to its own file (every card draws it); HireDialog still imports it from here
export { Portrait } from './Portrait.jsx'
