import { EmptyState, host, useValue } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ROUTE } from '../constants.js'
import { bodyOf } from '../core/page.js'
import { isSort } from '../core/decisions.js'
import { focusSelector } from '../core/orderflow.js'
import { onPanelRequest, requestReplay, takePanelRequest } from '../core/handoff.js'
import { summarizeOffice } from '../core/office.js'
import { topStats } from '../core/panel.js'
import { nightSummary, nightWindow } from '../core/replay.js'
import { isTab } from '../core/tabs.js'
import { designsOn } from '../core/designs.js'
import { factoryOn } from '../core/factory.js'
import { modelsOn } from '../core/modelsTab.js'
import { gateCount, ownerOn } from '../core/owner.js'
import { $motionPref, $nightPref } from '../data/prefs.js'
import { useDesigns } from '../data/designs.js'
import { useFactory } from '../data/factory.js'
import { useModelsView } from '../data/modelsTab.js'
import { useOwnerDecisions, useOwnerDigest, useOwnerIdeas } from '../data/owner.js'
import { useReplay } from '../data/replay.js'
import { EmptyOffice } from './EmptyOffice.jsx'
import { HireDialog, hireProfiles } from './HireDialog.jsx'
import { OrderBar } from './Orders.jsx'
import { OWNER_CSS } from './ownerStyles.js'
import { PageHeader } from './PageHeader.jsx'
import { MODELS_CSS } from './modelsStyles.js'
import { PAGE_CSS } from './pageStyles.js'
import { PANEL_CSS } from './panelStyles.js'
import { ProfileNotice } from './ProfileNotice.jsx'
import { ProjectColors, useProjectColors } from './ProjectChip.jsx'
import { REPLAY_CSS } from './replayStyles.js'
import { SidePanel } from './SidePanel.jsx'
import { canOpenKanban, canOpenSession, openDeskSession, openKanban } from './openSession.js'
import * as s from './styles.js'
import { useOfficeData } from './useOfficeData.js'
import { useT } from './useT.js'

/**
 * The panel page: what used to sit beside the office, at the page's full width. Decisions, Team, Projects, Log, and Factory, Designs and Models
 * while a factory is configured. It reads through the same hooks as the office page (useOfficeData), so both share one cache. The office
 * page opens it on a tab, with an agent selected, through src/core/handoff.js.
 */
export function PanelPage({ ctx }) {
  const t = useT()
  const { roster, health, reads, live, history, served, orders, writes, approvals, orderJournal, desks, selected, setSelected, liveOffice: office, liveNow: nowMs, sober, game, profiles, clock } = useOfficeData(ctx)
  const motionPref = useValue($motionPref)
  const nightPref = useValue($nightPref)
  const [tab, setTabState] = useState('decisions')
  const setTab = useCallback(k => { if (isTab(k)) setTabState(k) }, [])
  // asked by the office page before it left (or by a request made while this page is open): a tab and an agent, taken once
  useEffect(() => {
    const apply = req => {
      if (!req) return
      if (req.agent) setSelected(req.agent)
      setTab(req.tab)
    }
    apply(takePanelRequest())
    return onPanelRequest(() => apply(takePanelRequest()))
  }, [setSelected, setTab])
  const hasFactory = factoryOn(health.data)
  const [factoryProduct, setFactoryProduct] = useState(null)
  const factoryQuery = useFactory(ctx, { enabled: hasFactory && tab === 'factory', product: factoryProduct })
  const factory = hasFactory ? { query: factoryQuery, product: factoryProduct, onProduct: setFactoryProduct } : null
  const hasDesigns = designsOn(health.data)
  const [designSlug, setDesignSlug] = useState(null)
  const designsQuery = useDesigns(ctx, { enabled: hasDesigns && tab === 'designs' })
  const designs = hasDesigns ? { query: designsQuery, slug: designSlug, onSlug: setDesignSlug, ctx } : null
  const hasModels = modelsOn(health.data)
  const modelsQuery = useModelsView(ctx, { enabled: hasModels && tab === 'models' })
  const modelsView = hasModels ? { query: modelsQuery } : null
  // the owner's panel of the factory, inside the decisions tab: read only while that tab is shown (the decisions also on the designs tab)
  const hasOwner = ownerOn(health.data)
  const askOwner = { enabled: hasOwner && tab === 'decisions' }
  const ownerDecisions = useOwnerDecisions(ctx, { enabled: hasOwner && (tab === 'decisions' || tab === 'designs') })   // the designs tab answers gates
  const ownerDigest = useOwnerDigest(ctx, askOwner)
  const ownerIdeas = useOwnerIdeas(ctx, askOwner)
  const owner = hasOwner ? { decisions: ownerDecisions, digest: ownerDigest, ideas: ownerIdeas, ctx } : null
  const [project, setProject] = useState(null)   // the project filter of the lists and the journal
  const [sortPref, setSortPref] = useState('project')
  const sort = isSort(sortPref) ? sortPref : 'project'
  const [jfilter, setJfilter] = useState('all')
  const [hireOpen, setHireOpen] = useState(false)   // the recruitment window, opened by a costly model's follow-up
  const pageRef = useRef(null)
  const headRef = useRef(null)
  const bots = useMemo(() => new Map(desks.map(d => [d.name, { description: d.description ?? '', cut: d.descriptionCut === true, isDefault: d.isDefault === true }])), [desks])
  // « what happened this night »: the summary heads the Log; its buttons open the office in the replay (the replay lives on that page)
  const replayServed = reads.includes('replay')
  const nightWin = useMemo(() => nightWindow(Date.now(), nightPref), [nightPref, clock])
  const nightQuery = useReplay(ctx, { enabled: replayServed, kind: 'night', night: nightPref, anchor: nightWin.from, poll: nightWin.ongoing })
  const nightData = nightQuery.data ?? null
  const nightSum = useMemo(() => (nightData ? nightSummary(nightData, { from: nightData.fromMs, to: nightData.toMs, ongoing: nightData.ongoing }) : null), [nightData])
  const nightCard = useMemo(() => {
    if (!nightSum) return null
    const toReplay = group => { requestReplay(group); host.navigate(ROUTE) }
    return { summary: nightSum, onShow: group => toReplay(group), onReplay: () => toReplay(null) }
  }, [nightSum])
  const picked = office.agents.find(a => a.name === selected) ?? null
  const open = name => {
    const desk = office.agents.find(a => a.name === name)
    if (desk) openDeskSession(desk)
  }
  const stats = topStats(office)
  const counts = summarizeOffice(office)
  // what waits for you: the blocked cards (when the agent half is there) plus the approvals Hermes asks for
  const decisionCount = stats.decisions == null ? (approvals.view.length || null) : stats.decisions + approvals.view.length + (hasOwner ? gateCount(ownerDecisions.data) : 0)
  // « open » orders of a waiting card: its worker's session (when the app has one), the kanban (no deep link to a card)
  const openCard = useMemo(() => ({
    session: card => {
      const desk = office.agents.find(a => a.name === card.assignee)
      return desk && canOpenSession(desk) ? () => openDeskSession(desk) : null
    },
    kanban: canOpenKanban() ? openKanban : null
  }), [office])
  // an order ends (outcome shown or cancelled): the keyboard goes back to the button that launched it, else to the panel's title
  const focusAfterOrder = out => {
    const el = pageRef.current?.querySelector(focusSelector(out)) || headRef.current
    el?.focus()
  }
  // Hermes held a costly model for a confirmation: the follow-up order names the bot, the model and what Hermes said
  const followUpModel = out => {
    if (!out.detail?.modelHeld) return
    orders.requestRecruit({ name: out.code }, out.detail.modelHeld)
    setHireOpen(true)
  }
  const pickAgent = name => { setSelected(name); setTab('agent') }
  const hireList = useMemo(() => hireProfiles(desks, profiles), [desks, profiles])
  const projectColors = useProjectColors(office.boards)
  const model = bodyOf({ isLoading: roster.isLoading, isError: roster.isError, hasData: Boolean(roster.data), deskCount: desks.length })
  const canOpen = picked ? canOpenSession(picked) : false
  let body
  if (model === 'loading') {
    body = <div style={s.muted} role="status">{t('loading')}</div>
  } else if (model === 'unreachable') {
    body = <EmptyState title={t('unreachableTitle')} description={t('unreachableBody')} />
  } else if (model === 'empty') {
    body = <EmptyOffice t={t} onRecruit={roster.data ? () => setHireOpen(true) : null} />
  } else {
    body = (
      <div className="ux-main">
        <SidePanel
          office={office}
          history={history.data ?? null}
          profiles={profiles}
          selected={picked?.name ?? null}
          nowMs={nowMs}
          onOpen={open}
          canOpen={canOpen}
          game={sober ? null : game}
          readMs={live.dataUpdatedAt || nowMs}
          tab={tab}
          onTab={setTab}
          headRef={headRef}
          orders={writes.length || openCard.kanban ? orders : null}
          writes={writes}
          openCard={openCard}
          journal={{ served, data: orderJournal.data ?? null, error: orderJournal.isError }}
          approvals={approvals.view}
          answer={orders}
          night={nightCard}
          project={project}
          onProject={setProject}
          sort={sort}
          onSort={setSortPref}
          jfilter={jfilter}
          onJfilter={setJfilter}
          decisions={decisionCount}
          onModelFollowUp={followUpModel}
          onPick={pickAgent}
          bots={bots}
          factory={factory}
          designs={designs}
          models={modelsView}
          owner={owner}
        />
        <OrderBar orders={orders} onFocusBack={focusAfterOrder} onModelFollowUp={followUpModel} />
      </div>
    )
  }
  return (
    <ProjectColors value={projectColors}>
      <div className="ux" style={s.page} lang={t.lang} ref={pageRef} data-motion={motionPref}>
        <style>{PANEL_CSS + REPLAY_CSS + PAGE_CSS + MODELS_CSS + OWNER_CSS}</style>
        <PageHeader t={t} title={t('navPanel')} counts={counts} decisionCount={desks.length ? decisionCount : null} onGo={setTab} />
        {health.data?.reason === 'wrong_profile' ? <ProfileNotice ctx={ctx} t={t} /> : null}
        {body}
        {roster.data ? <HireDialog open={hireOpen} onClose={() => setHireOpen(false)} profiles={hireList} orders={orders} onSeeBot={name => { setHireOpen(false); pickAgent(name) }} /> : null}
      </div>
    </ProjectColors>
  )
}
