import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PANEL_ROUTE, ROUTE } from '../../src/constants.js'
import { onPanelRequest, requestPanel, requestReplay, takePanelRequest, takeReplayRequest } from '../../src/core/handoff.js'
import { messages } from '../../src/i18n/index.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

test('handoff: a panel request is taken once, with its tab and agent', () => {
  assert.equal(takePanelRequest(), null)
  requestPanel({ tab: 'agent', agent: 'alice' })
  assert.deepEqual(takePanelRequest(), { tab: 'agent', agent: 'alice' })
  assert.equal(takePanelRequest(), null, 'a second take finds nothing')
  requestPanel({ tab: 'decisions' })
  assert.deepEqual(takePanelRequest(), { tab: 'decisions', agent: null })
})

test('handoff: a panel that is already on screen hears the request, and stops hearing once unsubscribed', () => {
  let heard = 0
  const off = onPanelRequest(() => { heard++ })
  requestPanel({ tab: 'projects' })
  assert.equal(heard, 1)
  assert.deepEqual(takePanelRequest(), { tab: 'projects', agent: null })
  off()
  requestPanel({ tab: 'journal' })
  assert.equal(heard, 1)
  takePanelRequest()
})

test('handoff: the replay request is taken once, and does not mix with the panel one', () => {
  assert.equal(takeReplayRequest(), null)
  requestReplay('order')
  assert.equal(takePanelRequest(), null)
  assert.deepEqual(takeReplayRequest(), { group: 'order' })
  assert.equal(takeReplayRequest(), null)
  requestReplay()
  assert.deepEqual(takeReplayRequest(), { group: null })
})

test('the plugin registers two pages with distinct ids and paths, a sidebar entry and a palette entry for the panel', () => {
  assert.notEqual(PANEL_ROUTE, ROUTE)
  const index = src('src/index.jsx')
  assert.match(index, /register\(\{ id: 'panel', area: ROUTES_AREA, data: \{ path: PANEL_ROUTE \}, render: \(\) => <PanelPage ctx=\{ctx\} \/> \}\)/)
  assert.match(index, /register\(\{ id: 'nav-panel', area: SIDEBAR_NAV_AREA, data: \{ path: PANEL_ROUTE, label: t\('navPanel'\), codicon: 'layout-panel' \} \}\)/)
  assert.match(index, /id: 'open-panel'[\s\S]*?run: \(\) => host\.navigate\(PANEL_ROUTE\)/)
  // the panel's entries are disposed with the labelled ones
  assert.match(index, /disposers = \[[\s\S]*'nav-panel'[\s\S]*'open-panel'[\s\S]*\]\n      disposeLabels = /)
  for (const code of ['en', 'es', 'fr']) assert.ok(messages[code].navPanel && messages[code].palettePanel, code)
  assert.equal(messages.es.navPanel, 'Panel')
  assert.equal(messages.fr.navPanel, 'Panneau')
})

test('both pages read through the one shared hook, and the office page no longer holds the side panel', () => {
  const office = src('src/ui/OfficePage.jsx')
  const panel = src('src/ui/PanelPage.jsx')
  assert.match(office, /useOfficeData\(ctx, \{ replayOn \}\)/)
  assert.match(panel, /useOfficeData\(ctx\)/)
  for (const gone of ['SidePanel', 'TabBar', 'data-panel-toggle', 'oc-skip', 'wideOpen', 'panelOpen']) assert.doesNotMatch(office, new RegExp(gone), gone)
  assert.match(panel, /<SidePanel[\s\S]*?tab=\{tab\}/)
  assert.match(panel, /takePanelRequest\(\)/, 'a request made before the page opened is taken on mount')
  assert.match(panel, /onPanelRequest\(/, 'and one made while it is open')
  assert.match(src('src/ui/useOfficeData.js'), /shouldRecheckHealth\(health\.data, live\.error, recheckAt\.current, now\)/, 'the health re-check runs on both pages')
})

test('the office page hands the click of an agent, the counters and the night\'s replay buttons to the panel page', () => {
  const office = src('src/ui/OfficePage.jsx')
  assert.match(office, /const goPanel = \(tab, agent = null\) => \{\s*requestPanel\(\{ tab, agent \}\)\s*host\.navigate\(PANEL_ROUTE\)/)
  assert.match(office, /onGo=\{replayOn \? null : goPanel\}/, 'the pills of the header open the panel on their tab')
  assert.match(office, /onPanel=\{replayOn \? null : \(\) => goPanel\('agent', picked\.name\)\}/, 'the selected agent\'s link: the Team tab, with that agent')
  assert.match(office, /onSelect=\{setSelected\}/, 'a click on the scene only selects: the dock shows the agent')
  const panel = src('src/ui/PanelPage.jsx')
  assert.match(panel, /requestReplay\(group\); host\.navigate\(ROUTE\)/)
  assert.match(office, /takeReplayRequest\(\)/)
})

test('restoreLeft: an order the other page left behind is said once the page is mounted, only on an idle machine', async () => {
  const { initialOrderState, orderReducer } = await import('../../src/core/orders.js')
  const { leftOutcome } = await import('../../src/core/orderflow.js')
  const outcome = leftOutcome({ verb: 'approval', code: 'x', choice: 'once' })
  const s = orderReducer(initialOrderState(), { type: 'restoreLeft', outcome })
  assert.equal(s.outcome.reason, 'left')
  assert.equal(s.phase, 'idle')
  const busy = orderReducer(initialOrderState(), { type: 'request', order: { id: 'o1', verb: 'unblock', board: 'b', task: 't', code: 'c' }, now: 1 })
  assert.equal(orderReducer(busy, { type: 'restoreLeft', outcome }), busy, 'a machine that is not idle is left alone')
  assert.equal(orderReducer(initialOrderState(), { type: 'restoreLeft', outcome: null }).outcome, null)
  const hook = readFileSync(new URL('../../src/data/orders.js', import.meta.url), 'utf8')
  assert.match(hook, /if \(now && now !== initialLeft\.current\) dispatch\(\{ type: 'restoreLeft'/)
})

test('follow-ups: sprites read by both pages, the panel route shares no prefix, the replay facts button and the replay guards', () => {
  assert.match(src('src/ui/useOfficeData.js'), /useSprites\(ctx, reads\.includes\('sprites'\)\)/)
  assert.doesNotMatch(src('src/ui/OfficePage.jsx'), /useSprites/)
  assert.ok(!PANEL_ROUTE.startsWith(ROUTE) && !ROUTE.startsWith(PANEL_ROUTE), 'neither route is a prefix of the other')
  const office = src('src/ui/OfficePage.jsx')
  assert.match(office, /setReplayPanelOpen\(!narrow\)/, 'a narrow pane enters the replay on the scene')
  assert.match(office, /giveFocusBack\('\[data-replay-facts\]', '\[data-replay-open\]'\)/)
  assert.match(office, /facts=\{replayData \? \{ open: replayPanelShown/)
  assert.match(src('src/ui/ReplayBar.jsx'), /data-replay-facts aria-expanded=\{facts\.open\}/)
  assert.match(office, /onPanel=\{replayOn \? null :/)
  assert.match(office, /onGo=\{replayOn \? null : goPanel\}/)
  assert.match(office, /const r = takeReplayRequest\(\); if \(r\) setReplayAsk\(r\)/)
  assert.match(office, /!desks\.length \|\| busy\) return/, 'a busy order keeps the request pending')
  for (const code of ['en', 'es', 'fr']) assert.ok(messages[code].replay.facts, code)
  assert.doesNotMatch(src('src/ui/pageStyles.js'), /\.ux-bar/)
})
