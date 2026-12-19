import { useQueryClient, useValue } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { commandDefs } from '../core/achievements.js'
import { computeGame, keepSeenWhilePartial } from '../core/game.js'
import { gameInputsKey } from '../core/gamekey.js'
import { shouldRecheckHealth } from '../core/health.js'
import { sceneProfiles } from '../core/history.js'
import { llmView, withModelRoles } from '../core/llm.js'
import { withWorkerModels } from '../core/models.js'
import { buildOffice } from '../core/office.js'
import { JOURNAL_FETCH, journalServed, offeredWrites } from '../core/orders.js'
import { partialSources, soberOf } from '../core/page.js'
import { livePollMs } from '../core/replay.js'
import { withNonEmptySessions } from '../core/roster.js'
import { recallSelection, rememberSelection, rememberedSelection } from '../core/uistate.js'
import { useApprovals } from '../data/approvals.js'
import { forgetDraft, useLlm } from '../data/llm.js'
import { JOURNAL_POLL_MS, useOrderJournal, useOrders } from '../data/orders.js'
import { $gameMode, readSeen } from '../data/prefs.js'
import { useSprites } from '../data/sprites.js'
import { HISTORY_POLL_MS, PAGE_POLL_MS, useBackendHealth, useHistory, useLive, useRoster } from '../data/queries.js'
import { reviseDraftToForget } from '../core/reviseDraft.js'
import { usePageClock } from './usePageClock.js'

/**
 * What the office page and the panel page both read: the roster, /health, /live, /history, the orders and their journal, the approvals,
 * the office built from them, the game and the profiles (outfits) the cards draw. One query per source with the same keys on both pages,
 * so the React Query cache is shared and a page opened after the other starts from what the first one read.
 * `replayOn` (office page only): while a past moment is shown nothing is polled and no order is accepted.
 */
export function useOfficeData(ctx, { replayOn = false } = {}) {
  const roster = useRoster(livePollMs(replayOn, PAGE_POLL_MS))
  const health = useBackendHealth(ctx)
  const reads = health.data?.reads ?? []
  const live = useLive(ctx, reads.includes('live'), livePollMs(replayOn, PAGE_POLL_MS))
  // health cached as present, then the user switched profile: /live fails like a wrong profile -> ask /health again (src/core/health.js)
  const recheckAt = useRef(0)
  useEffect(() => {
    const now = Date.now()
    if (!shouldRecheckHealth(health.data, live.error, recheckAt.current, now)) return
    recheckAt.current = now
    health.refetch()
  }, [live.errorUpdatedAt])   // eslint-disable-line react-hooks/exhaustive-deps
  useSprites(ctx, reads.includes('sprites'))   // custom sprite packs (docs/SPRITES.md): read by both pages, drawn by the cards and the scene
  const history = useHistory(ctx, reads.includes('history'), livePollMs(replayOn, HISTORY_POLL_MS))
  // the LLM functions' state (switches, month's spend, fiches), read from the agent half: never a model call; once on mount, then once a minute at most
  const llmQuery = useLlm({ enabled: reads.includes('llm'), poll: !replayOn })
  // the decision box. Orders exist only when the agent half announces them (/health capabilities); the journal only when it serves it.
  const served = journalServed(health.data)
  const orders = useOrders(ctx, { audit: served, replay: replayOn })   // no order on the past (the reducer refuses every request while `replay`)
  // an applied revision ends the kept draft of that bot even when the Agent tab was unmounted during the 6 s window
  const draftClient = useQueryClient()
  const outcome = orders.state.outcome
  useEffect(() => {
    const id = reviseDraftToForget(outcome, llmQuery.data?.pending?.revise)
    if (id) forgetDraft('revise', id, draftClient)
  }, [outcome])   // eslint-disable-line react-hooks/exhaustive-deps
  const writes = useMemo(() => offeredWrites(health.data), [health.data])
  // Hermes approvals (events + reads of `approval.pending`), answered through the same order machine
  const approvals = useApprovals()
  const orderJournal = useOrderJournal(ctx, served, livePollMs(replayOn, JOURNAL_POLL_MS))
  const gameOn = useValue($gameMode)
  // the selection lives in a module memory (leaving the page unmounts this tree, coming back finds it again)
  const [selected, setSelectedState] = useState(() => rememberedSelection())
  const setSelected = useCallback(name => { setSelectedState(rememberSelection(name)) }, [])
  const desks = roster.data?.desks ?? []
  // an agent that no longer exists is forgotten (only judged once the roster answered with someone: an empty read knows nothing)
  useEffect(() => {
    if (!desks.length) return
    const kept = recallSelection(desks.map(d => d.name))
    if (kept !== selected) setSelectedState(kept)
  }, [desks, selected])
  const clock = usePageClock()   // the page clock moves by the minute and at the day/night switch, not only when a read changes
  const { office: liveOffice, nowMs: liveNow } = useMemo(() => {
    const now = Date.now()
    const built = buildOffice(desks, live.data ?? null, now)
    // what /history says the worker session really ran with, next to the card's pinned model
    return { office: { ...built, agents: withNonEmptySessions(withWorkerModels(built.agents, history.data ?? null), history.data ?? null) }, nowMs: now }
  }, [desks, live.data, history.data, clock])
  // skill objects and diploma come from /history; absent or failed -> {} (outfits from name + roster description only)
  const factProfiles = useMemo(() => sceneProfiles(history.data ?? null, liveOffice.agents, liveNow), [history.data, liveOffice.agents, liveNow])
  // game layer: recomputed from the real history on every read; sober mode (game off) computes and shows nothing,
  // and so does a page whose /history or /live has not answered (no agent half, first read pending): nothing invented
  const sober = soberOf(gameOn, history.data ?? null, liveOffice)
  // « Command »: the three achievements of the orders, read from the audit journal (none while the journal is not served or not read)
  const command = useMemo(() => commandDefs(orderJournal.data ?? null, JOURNAL_FETCH), [orderJournal.data])
  // a trophy already seen does not vanish while a source is unreadable (« to be re-checked » until the whole reading is back)
  const unreadable = !history.data?.ok || partialSources(live.data ?? null, history.data ?? null).length > 0
  // the game is recomputed when what it reads changes (src/core/gamekey.js), not at every /live read: the body carries a timestamp and the
  // heartbeats move, so the office object is new each time while the game stays the same (40 000 events cost ~90 ms a read, 720 reads an hour)
  const gameKey = useMemo(() => gameInputsKey(liveOffice, liveNow, history.data ?? null), [liveOffice, liveNow, history.data])
  const game = useMemo(() => keepSeenWhilePartial(computeGame(history.data ?? null, liveOffice, liveNow, { sober }, command), readSeen(), unreadable), [history.data, gameKey, sober, command, unreadable])   // eslint-disable-line react-hooks/exhaustive-deps
  // what the model chose (fiches kept by the agent half), drawn by the engine only while its function is ON, and never in sober
  // mode (« nothing LLM shown »). A role picked by hand still wins over the model's (wardrobe roleOf); the game never sees these roles.
  const llmState = llmQuery.data ?? null
  const roleView = useMemo(() => llmView(llmState, sober), [llmState, sober])   // src/core/llm.js: one decision, tested by value
  const profiles = useMemo(() => withModelRoles(factProfiles, roleView.roles), [factProfiles, roleView])
  return {
    roster, health, reads, live, history, llmState, served, orders, writes, approvals, orderJournal, desks,
    selected, setSelected, liveOffice, liveNow, sober, game, profiles, clock
  }
}
