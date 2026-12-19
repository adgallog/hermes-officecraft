import { EmptyState, host, useQueryClient, useValue } from '@hermes/plugin-sdk'
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'

import { PANEL_ROUTE } from '../constants.js'
import { resolveLight } from '../core/daylight.js'
import { decorOf, unlockAnnouncement } from '../core/game.js'
import { requestPanel, takeReplayRequest } from '../core/handoff.js'
import { modelOf } from '../core/models.js'
import { summarizeOffice } from '../core/office.js'
import { focusSelector } from '../core/orderflow.js'
import { drawerKeyCloses, pageModel } from '../core/page.js'
import { trophyPayload } from '../core/notify.js'
import { llmView, manualProfiles } from '../core/llm.js'
import { relaysOfOffice } from '../core/seating.js'
import { thoughtRoles } from '../core/thoughts.js'
import { clampCursor, clockLabel, journalOf, nightSummary, nightWindow, officeAt, replayKeyExits, replayPollNeeded } from '../core/replay.js'
import { isBusy } from '../core/orders.js'
import { badgesOf, cardRef, newAttention, newBadges, newQuiet, quietNow, topStats } from '../core/panel.js'
import { formatSpan } from '../core/hud.js'
import { alertsOf } from '../core/alerts.js'
import { $gameMode, $lightPref, $motionPref, $nightPref, $officeSize, $seatChoice, readSeen, setSeatChoice, writeSeen } from '../data/prefs.js'
import { reportTrophies } from '../data/notify.js'
import { useThoughts } from '../data/thoughts.js'
import { useReplay } from '../data/replay.js'
import { LIVE_KEY, ROSTER_KEY } from '../data/queries.js'
import { AlertRail } from './AlertRail.jsx'
import { ProfileNotice } from './ProfileNotice.jsx'
import { DecorDialog } from './DecorDialog.jsx'
import { CampaignDialog } from './CampaignDialog.jsx'
import { HireDialog, hireProfiles } from './HireDialog.jsx'
import { settingsSheet } from './layout.js'
import { OfficeScene, usePageVisible } from './OfficeScene.jsx'
import { PageHeader } from './PageHeader.jsx'
import { PAGE_CSS } from './pageStyles.js'
import { ProjectColors, useProjectColors } from './ProjectChip.jsx'
import { dockBoards } from '../core/dock.js'
import { ProjectDock } from './ProjectDock.jsx'
import { OrderBar } from './Orders.jsx'
import { ReplayBar } from './ReplayBar.jsx'
import { ReplayPanel } from './ReplayPanel.jsx'
import { REPLAY_CSS } from './replayStyles.js'
import { Vitrine } from './Collection.jsx'
import { UsageDialog } from './UsageDialog.jsx'
import { USAGE_CSS } from './usageStyles.js'
import { SeatingDialog } from './SeatingDialog.jsx'
import { SettingsGear } from './SettingsGear.jsx'
import { focusBackTarget } from './targets.js'
import { EmptyOffice } from './EmptyOffice.jsx'
import { usePartialStreaks } from './usePartialStreaks.js'
import { canOpenSession, openDeskSession } from './openSession.js'
import { postcardName, savePostcard } from './postcard.js'
import { toSceneModel } from '../scene/index.js'
import { PANEL_CSS } from './panelStyles.js'
import * as s from './styles.js'
import { useOfficeData } from './useOfficeData.js'
import { useT } from './useT.js'
import { useWidth } from './useWidth.js'

/**
 * The page draws the office (isometric canvas + HUD, or the same facts as a list in a narrow pane), full width, with the project dock under
 * it. What used to sit beside it (inspector, decisions waiting, chains, journal) is the panel page (PanelPage.jsx); an agent or a counter
 * clicked here opens it, through src/core/handoff.js. The one panel left is the replay's journal of facts, while a past moment is shown.
 * One query per source (roster, /live, /history), polled by useQuery (useOfficeData); the scene only repaints what changed.
 */
export function OfficePage({ ctx }) {
  const t = useT()
  // the replay. While it shows a past moment the page's own reads (roster, /live, /history, the order journal, the fiches) are
  // not polled: nothing on screen is the present, and nothing is asked of Hermes that the replay does not need.
  const [replayOn, setReplayOn] = useState(false)
  const [replayKind, setReplayKind] = useState('night')
  const [cursor, setCursor] = useState(null)   // ms, null until the facts are read
  const [factFilter, setFactFilter] = useState({ board: null, agent: null, group: null, all: false })
  const { roster, health, reads, live, history, llmState, orders, writes, approvals, desks, selected, setSelected, liveOffice, liveNow, game, profiles, clock } = useOfficeData(ctx, { replayOn })
  const lightPref = useValue($lightPref)
  const motionPref = useValue($motionPref)
  const gameOn = useValue($gameMode)
  const [project, setProject] = useState(null)   // the project filter of the dock
  const [hireOpen, setHireOpen] = useState(false)   // the recruitment window
  const usageBtnRef = useRef(null)
  const pageRef = useRef(null)
  // where the keyboard goes when a window closes: the button that opened it if it is on screen; in a narrow pane that button is
  // hidden (or was an item of the « More » menu, gone by now), so the « More » button takes it, never <body>
  const giveFocusBack = useCallback((...selectors) => {
    setTimeout(() => {
      const root = pageRef.current
      const at = sel => { const el = root?.querySelector(sel); return { el, shown: Boolean(el && el.getClientRects().length) } }
      focusBackTarget([...selectors.map(at), at('[data-more-toggle]')])?.focus()
    }, 0)
  }, [])
  const [usageOpen, setUsageOpen] = useState(false)   // the Resources window (usage, costs, quota)
  const closeUsage = useCallback(() => { setUsageOpen(false); giveFocusBack('[data-usage-open]') }, [giveFocusBack])
  const closeHire = useCallback(() => { setHireOpen(false); giveFocusBack('[data-recruit-open]') }, [giveFocusBack])
  const [campaignOpen, setCampaignOpen] = useState(false)   // the campaign editor
  const closeCampaign = useCallback(() => { setCampaignOpen(false); giveFocusBack('[data-campaign-open]') }, [giveFocusBack])
  const [vitrineOpen, setVitrineOpen] = useState(false)   // the showcase window (level, trophies, postcard), opened by the header's badge
  const vitrineFrom = useRef(null)
  const openVitrine = useCallback(() => { vitrineFrom.current = document.activeElement; setVitrineOpen(true) }, [])
  const closeVitrine = useCallback(() => { setVitrineOpen(false); setTimeout(() => vitrineFrom.current?.focus?.(), 0) }, [])
  const [replayPanelOpen, setReplayPanelOpen] = useState(true)   // the replay's journal of facts, while a past moment is shown
  const headRef = useRef(null)
  const width = useWidth(pageRef)
  const sheet = settingsSheet(width)

  // the facts of a window (GET /replay), read once when the window is chosen; the cursor and the journal work on that answer in memory.
  const replayServed = reads.includes('replay')
  const replayTo = useRef(0)   // the end of the window on screen (the previous render's): the poll decision needs it before the new answer
  const nightPref = useValue($nightPref)
  const nightWin = useMemo(() => nightWindow(Date.now(), nightPref), [nightPref, clock])
  const replayRead = useReplay(ctx, {
    enabled: replayServed && replayOn, kind: replayKind, night: nightPref, anchor: nightWin.from,
    // the window gains facts only while it ends now, and they matter only with the cursor on the live edge (src/core/replay.js)
    poll: replayOn && replayPollNeeded({ ongoing: replayKind !== 'night' || nightWin.ongoing, cursorMs: cursor ?? Infinity, toMs: replayTo.current })
  })
  const replayData = replayOn ? replayRead.data ?? null : null
  replayTo.current = replayData?.toMs ?? 0
  // the cursor of the bar and of the banner follows the hand at once; the scene and the journal follow it at their own pace (a render that is
  // overtaken by a newer position is dropped, not finished): dragging never waits for a repaint
  const cursorNow = replayData ? clampCursor(cursor ?? replayData.toMs, replayData) : null
  const cursorLate = useDeferredValue(cursorNow)
  const cursorMs = replayData && cursorLate != null ? clampCursor(cursorLate, replayData) : cursorNow
  // the islands of the past are the islands of now (src/core/replay.js officeAt): keyed by value, a poll that moves no one does not redo the replay's office
  const homesKey = JSON.stringify(liveOffice.agents.map(a => [a.name, a.home]))
  const homes = useMemo(() => new Map(JSON.parse(homesKey)), [homesKey])
  const replayOffice = useMemo(() => (replayData && cursorMs != null ? officeAt(desks, replayData, cursorMs, homes) : null), [desks, replayData, cursorMs, homes])
  const entries = useMemo(() => (replayData ? journalOf(replayData) : []), [replayData])
  const office = replayOffice ?? liveOffice
  const nowMs = replayOffice ? cursorMs : liveNow
  const replayPanelShown = replayOn && Boolean(replayData) && replayPanelOpen   // the replay's journal of facts: beside the office, a drawer over it in a narrow pane
  // what the page decides (narrow or wide, body, sober, banner) is src/core/page.js; this component wires it
  const streaks = { live: usePartialStreaks(live.data, live.dataUpdatedAt), history: usePartialStreaks(history.data, history.dataUpdatedAt) }   // a blip is not said
  const model = pageModel({
    streaks,
    width, deskCount: desks.length, gameOn, history: history.data ?? null, office: liveOffice,
    roster: { isLoading: roster.isLoading, isError: roster.isError, hasData: Boolean(roster.data) },
    live: { data: live.data ?? null, dataUpdatedAt: live.dataUpdatedAt, errorUpdatedAt: live.errorUpdatedAt }
  })
  const { sober, narrow } = model
  const gameDecor = useMemo(() => decorOf(game), [game])
  // wall art (the real milestones of the game), seating (the real hand-offs between agents) and thought bubbles (agents at work)
  const seatChoice = useValue($seatChoice)
  const officeSize = useValue($officeSize)
  const pageVisible = usePageVisible()
  const sceneAgents = useMemo(() => toSceneModel(liveOffice, { nowMs: liveNow, profiles }).agents, [liveOffice, liveNow, profiles])
  const sceneByName = useMemo(() => new Map(sceneAgents.map(a => [a.name, a])), [sceneAgents])   // the portraits of the campaign editor
  const weights = useMemo(() => relaysOfOffice(liveOffice), [liveOffice])
  const llmShown = useMemo(() => llmView(llmState, sober, { game, office: liveOffice, nowMs: liveNow, agents: sceneAgents, seatChoice, weights, visible: pageVisible }), [llmState, sober, game, liveOffice, liveNow, sceneAgents, seatChoice, weights, pageVisible])
  const { on: llmOn, decorReady } = llmShown
  const decor = useMemo(() => ({ ...gameDecor, ...(llmShown.style ? { style: llmShown.style } : {}), ...(llmShown.posters.length ? { posters: llmShown.posters } : {}) }), [gameDecor, llmShown])
  // the bubbles' rhythm: at most one request a minute, only with someone at work, the page visible, the function on (src/core/thoughts.js)
  const workRoles = useMemo(() => thoughtRoles(sceneAgents), [sceneAgents])
  useThoughts({ ready: llmShown.thoughtsReady && !replayOn, visible: pageVisible, roles: workRoles, lang: t.lang })
  const [decorOpen, setDecorOpen] = useState(false)
  const decorFrom = useRef('[data-decor-open]')   // what opened the Decorator: its own header button, or the gear of the settings
  const closeDecor = useCallback(() => { setDecorOpen(false); giveFocusBack(decorFrom.current) }, [giveFocusBack])
  const [seatOpen, setSeatOpen] = useState(false)
  const closeSeat = useCallback(() => { setSeatOpen(false); giveFocusBack('[data-gear]') }, [giveFocusBack])   // the Seating is only opened from the settings
  const llmActions = useMemo(() => (llmOn ? {
    skip: manualProfiles(liveOffice.agents),
    onDecorate: decorReady ? () => { decorFrom.current = '[data-gear]'; setDecorOpen(true) } : null,
    onSeating: llmShown.seatingReady ? () => setSeatOpen(true) : null,
    pendingArt: llmShown.pending, artReady: llmShown.artReady
  } : null), [llmOn, liveOffice.agents, decorReady, llmShown])
  const unlockedKey = game.achievements.filter(a => a.unlocked).map(a => a.id).join(',')
  // « already seen » is kept per machine; the first launch gets ONE toast, later runs only what is new. Only once both reads
  // answered (a half-loaded history would announce a partial count and mark it seen).
  const complete = !sober && history.data?.ok === true && liveOffice.mode === 'full'
  useEffect(() => {
    if (!complete) return
    const res = unlockAnnouncement(readSeen(), game)
    writeSeen(res.next)   // written before the toast, so a second run of this effect (StrictMode, re-render) finds it seen
    reportTrophies(trophyPayload(res, game, id => t(`game.ach.${id}.name`)))   // only what was just seen unlocking, for the trophy notifications (the agent half cannot compute them)
    if (res.kind === 'first') host.notify({ kind: 'success', message: t('game.toast.first', res.ids.length) })
    else if (res.kind === 'many') host.notify({ kind: 'success', message: t('game.toast.many', res.ids.length) })   // an update unlocks many at once: ONE grouped toast
    else if (res.kind === 'new') host.notify({ kind: 'success', message: t('game.toast.new', res.ids.map(id => t(`game.ach.${id}.name`)).join(', ')) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complete, unlockedKey])
  // postcard: the drawing alone, rebuilt from drawScene by the scene (never the HUD, no text)
  const exportRef = useRef(null)
  const postcard = useCallback(() => {
    const buffer = exportRef.current?.()
    if (buffer) savePostcard(buffer, postcardName(Date.now()))
  }, [])
  const counts = summarizeOffice(office)
  const night = resolveLight(lightPref, new Date(nowMs)) === 'night'
  const picked = office.agents.find(a => a.name === selected) ?? null

  // agents whose running card sets a model other than their default; the discreet live region announces new ones
  const badges = useMemo(() => badgesOf(office.agents, new Map(office.agents.map(a => [a.name, modelOf(a)]))), [office])
  // entering « waiting for you » / « silent » is announced too (same discreet region; nothing at first sight).
  // One effect writes the region, so a badge and a state change of the same read are both said (with two writers the last one would win).
  const seenBadges = useRef(null)
  const seenStates = useRef(null)
  const seenQuiet = useRef(null)   // Map name -> Set of the silent cards already seen (announced once)
  const [announce, setAnnounce] = useState('')
  useEffect(() => {
    // moving the cursor is not news: nothing is announced while a past moment is shown, and the present starts again from nothing
    if (replayOn) { seenBadges.current = null; seenStates.current = null; seenQuiet.current = null; return }
    const fresh = newBadges(seenBadges.current, badges)
    seenBadges.current = new Set(badges.map(b => b.name))
    const entered = newAttention(seenStates.current, office.agents)
    seenStates.current = new Map(office.agents.map(a => [a.name, a.state]))
    // a card that goes silent on a bot that is not itself silent (that one is said by its state), once
    const quiet = newQuiet(seenQuiet.current, office.agents)
    seenQuiet.current = quietNow(office.agents)
    const said = [...fresh.map(b => t('badge.announce', b.label, b.code, b.card)), ...entered.map(a => t(`announce.${a.state}`, a.label || a.name)), ...quiet.map(({ agent, card }) => t('announce.quiet', agent.label || agent.name, cardRef(card), formatSpan(card.silentMs)))]
    if (said.length) setAnnounce(said.join('. '))
  }, [badges, office.agents, t, replayOn])

  // replay in, replay out. Entering needs no order in progress (an order counting down would be left half-said); leaving gives the
  // present back at once (one re-read of the roster and /live instead of waiting for the next poll) and the focus to the button.
  const queryClient = useQueryClient()
  const replayBtnRef = useRef(null)
  const busy = isBusy(orders.state)
  const enterReplay = useCallback((kind = 'night', group = null) => {
    if (busy) return
    setReplayKind(kind)
    setCursor(null)
    setFactFilter({ board: null, agent: null, group, all: false })
    setReplayPanelOpen(!narrow)   // a narrow pane opens on the scene: the drawer would cover it and take the focus from the cursor
    setReplayOn(true)
  }, [busy, narrow])
  const exitReplay = useCallback(() => {
    setReplayOn(false)
    setCursor(null)
    queryClient.refetchQueries({ queryKey: LIVE_KEY })
    queryClient.refetchQueries({ queryKey: ROSTER_KEY })
    giveFocusBack('[data-replay-open]')
  }, [queryClient, giveFocusBack])
  // the panel page asked for the replay of the night (its summary's buttons): taken once, and started when the replay is served
  const [replayAsk, setReplayAsk] = useState(null)
  useEffect(() => { const r = takeReplayRequest(); if (r) setReplayAsk(r) }, [])
  useEffect(() => {
    if (!replayAsk || !replayServed || !desks.length || busy) return   // an order in progress keeps the request pending
    setReplayAsk(null)
    enterReplay('night', replayAsk.group)
  }, [replayAsk, replayServed, desks.length, busy, enterReplay])
  const chooseWindow = useCallback(kind => { setReplayKind(kind); setCursor(null) }, [])
  // Escape leaves the replay, unless something nearer is open (the dialogs, the settings, the narrow drawer: they take Escape first)
  const dialogOpen = hireOpen || decorOpen || seatOpen || campaignOpen
  useEffect(() => {
    if (!replayOn) return undefined
    const onKey = e => {
      const settings = Boolean(document.querySelector('[data-settings-panel]'))
      if (replayKeyExits({ key: e.key, dialogOpen: dialogOpen || settings, drawerOpen: replayPanelShown, narrow, defaultPrevented: e.defaultPrevented })) exitReplay()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [replayOn, dialogOpen, replayPanelShown, narrow, exitReplay])
  // the keyboard lands on the cursor once the facts are there (arrows move it at once)
  const focused = useRef(false)
  useEffect(() => {
    if (!replayOn) { focused.current = false; return }
    if (replayData && !focused.current) {
      focused.current = true
      pageRef.current?.querySelector('[data-replay-cursor]')?.focus({ preventScroll: true })
    }
  }, [replayOn, replayData])
  // the window gained facts while the cursor sat on the live edge: it follows the edge; anywhere else it stays where it is
  const edge = useRef(null)
  useEffect(() => {
    if (!replayData) { edge.current = null; return }
    if (edge.current != null && edge.current !== replayData.toMs && cursor != null && cursor >= edge.current - 2 * 60_000) setCursor(replayData.toMs)
    edge.current = replayData.toMs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayData])

  // the counted summary of the replay's window, for its journal
  const windowSum = useMemo(() => (replayData ? nightSummary(replayData, { from: replayData.fromMs, to: replayData.toMs, ongoing: replayData.ongoing }) : null), [replayData])
  const replayCounts = useMemo(() => (replayOn && replayOffice ? summarizeOffice(replayOffice) : null), [replayOn, replayOffice])
  const replayStatus = replayRead.isError ? 'error' : !replayServed ? 'unavailable' : 'loading'
  // the moment on screen, said in the banner and again on the scene's own frame
  const replayAt = cursorNow != null ? clockLabel(cursorNow, t.lang, { day: replayData ? replayData.toMs - replayData.fromMs > 20 * 3_600_000 : false }) : '…'

  const open = name => {
    const desk = office.agents.find(a => a.name === name)
    if (desk) openDeskSession(desk)
  }
  // closing the replay's journal: the X that held the focus is about to unmount, the replay button takes it, not <body>
  const closeReplayPanel = () => { setReplayPanelOpen(false); giveFocusBack('[data-replay-facts]', '[data-replay-open]') }
  // a counter, the badge or the dock's link asks for the panel page, on a tab and with an agent (src/core/handoff.js)
  const goPanel = (tab, agent = null) => {
    requestPanel({ tab, agent })
    host.navigate(PANEL_ROUTE)
  }
  const projectColors = useProjectColors(liveOffice.boards)
  const stats = topStats(office)
  const approvalRows = replayOn ? [] : approvals.view
  // what waits for you: the blocked cards (when the agent half is there) plus the approvals Hermes asks for
  const decisionCount = stats.decisions == null ? (approvalRows.length || null) : stats.decisions + approvalRows.length
  const failingCrons = office.ops?.crons.filter(c => c.failing).length ?? 0
  const failingNames = useMemo(() => (office.ops?.crons || []).filter(c => c.failing).map(c => c.name).filter(Boolean), [office])
  const alerts = useMemo(() => (replayOn ? [] : alertsOf({
    incidentBoards: game.incidentBoards,
    incidentFails: game.openIncidents.reduce((n, i) => n + i.fails, 0),
    gatewayDown: Boolean(office.ops?.gateway?.down),
    gatewayDegraded: Boolean(office.ops?.gateway?.degraded),
    failingCrons,
    banner: model.banner,
    rosterOnly: office.mode === 'roster' && desks.length > 0 && Boolean(health.data)
  })), [replayOn, game, office, failingCrons, model.banner, desks.length, health.data])
  // an order ends (outcome shown or cancelled): the keyboard goes back to the button that launched it, else to the journal's title
  const focusAfterOrder = out => {
    // which button takes the keyboard back is decided in src/core/orderflow.js (focusSelector)
    const el = pageRef.current?.querySelector(focusSelector(out)) || headRef.current
    el?.focus()
  }

  // Hermes held a costly model for a confirmation: the follow-up order names the bot, the model and what Hermes said
  const followUpModel = out => {
    if (!out.detail?.modelHeld) return
    orders.requestRecruit({ name: out.code }, out.detail.modelHeld)
    setHireOpen(true)
  }
  const hireList = useMemo(() => hireProfiles(desks, profiles), [desks, profiles])

  // drawer: focus moves into it when it opens, Escape closes it and gives the focus back to its button
  useEffect(() => {
    if (!(narrow && replayPanelShown)) return undefined
    headRef.current?.focus()
    const onKey = e => {
      if (!drawerKeyCloses({ narrow, drawerOpen: replayPanelShown }, e)) return
      closeReplayPanel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [narrow, replayPanelShown])   // eslint-disable-line react-hooks/exhaustive-deps

  let body
  if (model.body === 'loading') {
    body = <div style={s.muted} role="status">{t('loading')}</div>
  } else if (model.body === 'unreachable') {
    // « unreachable » only when there is no reading at all; a failure after a good read keeps the office
    body = <EmptyState title={t('unreachableTitle')} description={t('unreachableBody')} />
  } else if (model.body === 'empty') {
    body = <EmptyOffice t={t} onRecruit={roster.data && !replayOn ? () => setHireOpen(true) : null} />
  } else {
    // a replay is read-only: « open the session » and « decide » act on the present, so they are off while the past is shown (loading, failed or loaded)
    const canOpen = picked && !replayOn ? canOpenSession(picked) : false
    const why = picked ? (replayOn ? t('replay.noAction') : canOpen ? t('openSession', picked.label) : t('noSession', picked.label)) : ''
    body = (
      <div className={`ux-main${replayPanelShown && !narrow ? ' withpanel' : ''}`}>
        <div className="ux-stage" data-replaying={replayOn ? '' : undefined}>
          {/* the past is marked on the scene itself (accent frame + the moment), not only in the banner above it */}
          {replayOn && replayData ? <span className="oc-rp-tag" aria-hidden="true" data-replay-tag><span className="oc-rp-dot" />{t('replay.banner', replayAt)}</span> : null}
          <OfficeScene
            office={office}
            profiles={profiles}
            onProject={setProject}
            nowMs={nowMs}
            night={night}
            selected={picked?.name ?? null}
            onSelect={setSelected}
            onOpen={open}
            badges={badges}
            motion={replayOn ? 'reduced' : motionPref}   // « without invented animation »: the replay shows a state, it does not act it out
            readMs={replayOn ? nowMs : live.dataUpdatedAt || nowMs}
            decor={decor}
            seating={llmShown.seating}
            thoughts={replayOn ? null : llmShown.thoughts}
            grades={sober ? null : game.grades}
            exportRef={exportRef}
            project={project}
            officeSize={officeSize}
          />
          {replayOn ? (
            <ReplayBar
              replay={replayData}
              status={replayStatus}
              kind={replayKind}
              onKind={chooseWindow}
              atMs={cursorNow ?? 0}
              onAt={ms => setCursor(replayData ? clampCursor(ms, replayData) : ms)}
              entries={entries}
              facts={replayData ? { open: replayPanelShown, onClick: () => setReplayPanelOpen(v => !v) } : null}
              counts={replayCounts ? { working: replayCounts.working, waiting: replayCounts.waiting, silent: replayCounts.stale } : null}
              t={t}
            >
              {replayData && !replayOffice.boards.length ? <p className="oc-rp-msg" data-replay-no-board>{t('replay.boardsAbsent')}</p> : null}
              {replayData ? replayData.boards.filter(b => b.sinceMs != null && b.sinceMs > replayData.fromMs).map(b => (
                <p key={b.slug} className="oc-rp-warn" data-replay-since={b.slug}>{t('replay.since', b.slug, clockLabel(b.sinceMs, t.lang, { day: replayData.toMs - replayData.fromMs > 20 * 3_600_000 }))}</p>
              )) : null}
            </ReplayBar>
          ) : null}
          <ProjectDock
            boards={dockBoards(office.boards)}
            project={project}
            onProject={setProject}
            picked={picked}
            sceneAgent={sceneAgents.find(a => a.name === picked?.name) ?? null}
            canOpen={canOpen}
            why={why}
            onOpen={() => open(picked.name)}
            onPanel={replayOn ? null : () => goPanel('agent', picked.name)}
            announce={announce}
            t={t}
          />
        </div>
        {replayPanelShown ? (
          <ReplayPanel
            replay={replayData}
            office={replayOffice}
            summary={windowSum}
            entries={entries}
            atMs={cursorMs}
            nowMs={nowMs}
            filter={factFilter}
            onFilter={setFactFilter}
            onAt={ms => setCursor(clampCursor(ms, replayData))}
            onShowGroup={group => setFactFilter(f => ({ ...f, group }))}
            onClose={closeReplayPanel}
            drawer={narrow}
            headRef={headRef}
            t={t}
          />
        ) : null}
        {replayOn ? null : <OrderBar orders={orders} onFocusBack={focusAfterOrder} onModelFollowUp={followUpModel} />}
      </div>
    )
  }

  const showBadge = model.showGameBar && !replayOn
  return (
    <ProjectColors value={projectColors}>
      <div className="ux" style={s.page} lang={t.lang} ref={pageRef} data-motion={motionPref}>
        <style>{PANEL_CSS + REPLAY_CSS + USAGE_CSS + PAGE_CSS}</style>
        <PageHeader
          t={t}
          counts={counts}
          decisionCount={desks.length ? decisionCount : null}
          game={showBadge ? game : null}
          onBadge={openVitrine}
          onGo={replayOn ? null : goPanel}   // leaving the office ends the replay: not from here while a past moment is shown
          replayOn={replayOn}
          replay={replayServed && desks.length > 0 ? { ref: replayBtnRef, disabled: !replayOn && busy, onClick: () => (replayOn ? exitReplay() : enterReplay()) } : null}
          usage={reads.includes('usage') && desks.length > 0 && !replayOn ? { ref: usageBtnRef, onClick: () => setUsageOpen(true) } : null}
          recruit={roster.data && !replayOn ? { onClick: () => setHireOpen(true) } : null}
          campaign={roster.data && !replayOn && writes.includes('campaign') ? { onClick: () => setCampaignOpen(true) } : null}
          decor={decorReady ? { onClick: () => { decorFrom.current = '[data-decor-open]'; setDecorOpen(true) } } : null}
          gear={<SettingsGear sheet={sheet} llm={llmActions} />}
          narrow={narrow}
        />
        {replayOn ? (
          <div className="oc-rp-banner" data-replay-banner>
            {/* waiting is not failing: while the past is read there is one mention, with its indicator; a failure says so and offers the retry */}
            {!replayData && replayStatus === 'loading' ? <span className="oc-dg-spin" aria-hidden="true" /> : <span className="oc-rp-dot" aria-hidden="true" />}
            <b data-replay-at role={!replayData ? 'status' : undefined}>{replayData ? t('replay.banner', replayAt) : replayStatus === 'loading' ? t('replay.loadingPast') : replayStatus === 'unavailable' ? t('replay.unavailable') : t('replay.error')}</b>
            <span className="oc-rp-note">{replayData ? t('replay.bannerNote') : t('replay.notLoadedNote')}</span>
            {!replayData && replayStatus === 'error' ? <button type="button" className="oc-rp-exit" data-replay-retry onClick={() => replayRead.refetch()}>{t('replay.retry')}</button> : null}
            <button type="button" className="oc-rp-exit" data-replay-exit title={t('replay.exitTip')} onClick={exitReplay}>{t('replay.exit')}</button>
          </div>
        ) : null}
        {health.data?.reason === 'wrong_profile' ? <ProfileNotice ctx={ctx} t={t} /> : null}
        <AlertRail alerts={alerts} narrow={narrow} t={t} failingNames={failingNames} />
        {body}
        {roster.data ? <HireDialog open={hireOpen} onClose={closeHire} profiles={hireList} orders={orders} onSeeBot={name => { setHireOpen(false); goPanel('agent', name) }} /> : null}
        {roster.data && writes.includes('campaign') ? <CampaignDialog open={campaignOpen} onClose={closeCampaign} desks={desks} boards={liveOffice.boards} sceneBy={sceneByName} orders={orders} writes={writes} replay={replayOn} /> : null}
        {usageOpen ? <UsageDialog open={usageOpen} onClose={closeUsage} ctx={ctx} usageServed={reads.includes('usage')} replayServed={replayServed} /> : null}
        {showBadge && vitrineOpen ? <Vitrine open={vitrineOpen} onClose={closeVitrine} game={game} office={liveOffice} readMs={live.dataUpdatedAt || nowMs} nowMs={nowMs} onPostcard={postcard} t={t} /> : null}
        {llmOn ? <DecorDialog open={decorOpen} onClose={closeDecor} /> : null}
        {llmOn ? <SeatingDialog open={seatOpen} onClose={closeSeat} weights={weights} choice={seatChoice} onChoice={setSeatChoice} /> : null}
      </div>
    </ProjectColors>
  )
}
