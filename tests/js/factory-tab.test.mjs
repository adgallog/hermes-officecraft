import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { COLUMNS, FLAG_STRIKES, canPick, factoryOn, failsOf, firstDir, flagsOf, sortAgents, span, toFactory } from '../../src/core/factory.js'
import { BAR, FACTORY_TAB, TABS, barFor, isTab, tabsFor } from '../../src/core/tabs.js'
import { messages } from '../../src/i18n/index.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const agent = (name, over = {}) => ({ agent: name, cards: 2, done: 1, runs: 3, retries: 1, crashes_timeouts: 1, protocol_violations: 0, blocks: 0, given_up: 0, median_seconds: 66, total_seconds: 100, strikes: {}, strike_total: 0, ...over })
const raw = {
  ok: true,
  configured: true,
  at: 1_800_000_000,
  product: null,
  products: [{ slug: 'contador-agua', name: 'Contador de agua', board: 'contador-agua', status: 'active' }],
  scorecard: { agents: [agent('shark'), agent('eagle', { strikes: { protocol: 1, gave_up: 1 }, strike_total: 2, given_up: 1, median_seconds: null }), agent('mole', { done: 2, protocol_violations: 2 })], flags: [] },
  wins: [{ agent: 'shark', product: 'contador-agua', board: 'contador-agua', task: 't_00000010', title: 'frontend: UI', at: 1_800_000_000, runs: 1 }],
  failures: [{ kind: 'crash', agent: 'mole', product: 'contador-agua', board: 'contador-agua', task: 't_1', title: 'backend', at: 1_799_999_000 }, { kind: 'weird', title: 'x' }],
  repeats: [{ kind: 'timeout', agent: 'eagle', label: null, count: 2, last: 1_799_999_000, products: ['contador-agua'] }],
  undone: [{ kind: 'rejected_gate', product: 'contador-agua', board: 'contador-agua', task: 't_2', title: 'design gate', agent: null, at: 1_799_990_000 }, { kind: 'nope' }],
  alerts: [{ ts: 1_799_999_500, product: 'contador-agua', message: 'qa gave up', seen: false }],
  gates: { waiting: 1, rejected: 1 }
}

test('the tab is offered only when the agent half announces the factory read', () => {
  assert.equal(factoryOn({ present: true, reads: ['live', 'factory'] }), true)
  assert.equal(factoryOn({ present: true, reads: ['live'] }), false)
  assert.equal(factoryOn({ present: false }), false)
  assert.equal(factoryOn(undefined), false)
})

test('without a factory the panel keeps its four tabs and its four bar entries; with one, a fifth after them', () => {
  assert.deepEqual([...tabsFor(false)], ['decisions', 'agent', 'projects', 'journal'])
  assert.deepEqual([...tabsFor(true)], [...TABS, FACTORY_TAB])
  assert.deepEqual([...barFor(false)], [...BAR])
  assert.deepEqual([...barFor(true)], [...BAR, 'factory'])
  assert.ok(isTab('factory') && !isTab('nope'))
})

test('the page draws no factory tab, reads nothing and does not send the tab to the bar unless a factory is configured', () => {
  const panel = src('src/ui/SidePanel.jsx')
  assert.match(panel, /tabsFor\(Boolean\(factory\), Boolean\(designs\)\)/)
  assert.match(panel, /TABS\.includes\(tabAsked\) \? tabAsked : 'decisions'/, 'a remembered factory tab with no factory falls back to the decisions')
  const page = src('src/ui/OfficePage.jsx')
  assert.match(page, /const factory = hasFactory \? \{/)
  assert.match(page, /enabled: hasFactory && tab === 'factory'/, 'nothing is read while the tab is not shown')
  assert.match(page, /factory=\{hasFactory\}/)
  assert.match(src('src/ui/TabBar.jsx'), /barFor\(factory, designs\)/)
})

test('toFactory: no factory, a failed read and a read are three different answers', () => {
  assert.deepEqual(toFactory({ ok: true, configured: false }), { ok: true, configured: false })
  assert.deepEqual(toFactory({ ok: false, configured: true, reason: 'timeout' }), { ok: false, configured: true, reason: 'timeout' })
  assert.equal(toFactory(null).ok, false)
  const f = toFactory(raw)
  assert.equal(f.ok && f.configured, true)
  assert.deepEqual(f.agents.map(a => a.agent), ['shark', 'eagle', 'mole'])
  assert.equal(f.agents[1].medianS, null, 'an absent figure is null, never 0')
  assert.deepEqual(f.failures.map(x => x.kind), ['crash'], 'an unknown kind is dropped')
  assert.deepEqual(f.undone.map(x => x.kind), ['rejected_gate'])
  assert.equal(f.wins[0].atMs, 1_800_000_000_000)
  assert.deepEqual(f.gates, { waiting: 1, rejected: 1 })
  assert.equal(f.alerts[0].seen, false)
})

test('toFactory cleans what a bot or a board wrote: one line, bounded', () => {
  const f = toFactory({ ...raw, wins: [{ agent: 'sh\u202eark', title: `a\nb\u0000${'x'.repeat(500)}`, at: 1 }] })
  assert.equal(f.wins[0].agent, 'shark')
  assert.ok(!/[\n\u0000\u202e]/.test(f.wins[0].title) && f.wins[0].title.length <= 200)
})

test('flags follow the factory rules: two strikes, or a card given up', () => {
  assert.equal(FLAG_STRIKES, 2)
  const [shark, eagle] = toFactory(raw).agents
  assert.deepEqual(flagsOf(shark), [])
  assert.deepEqual(flagsOf(eagle), ['strikes', 'givenUp'])
  assert.equal(failsOf(toFactory(raw).agents[2]), 3, 'failures = crashes and timeouts + protocol violations')
})

test('the table sorts by any column, a missing figure always last, ties by name', () => {
  const rows = toFactory(raw).agents
  assert.deepEqual(sortAgents(rows).map(a => a.agent), ['eagle', 'mole', 'shark'])
  assert.deepEqual(sortAgents(rows, 'done', 'desc').map(a => a.agent), ['mole', 'eagle', 'shark'])
  assert.deepEqual(sortAgents(rows, 'median', 'asc').map(a => a.agent), ['mole', 'shark', 'eagle'])
  assert.deepEqual(sortAgents(rows, 'median', 'desc').map(a => a.agent), ['mole', 'shark', 'eagle'], 'null stays last in both directions')
  assert.deepEqual(sortAgents(rows, 'strikes', 'desc')[0].agent, 'eagle')
  assert.equal(firstDir('agent'), 'asc')
  assert.equal(firstDir('runs'), 'desc')
  assert.equal(COLUMNS.length, 9)
})

test('durations and the click on an agent', () => {
  assert.equal(span(66), '1 min 06 s')
  assert.equal(span(42), '42 s')
  assert.equal(span(3725), '1 h 02')
  assert.equal(span(null), null)
  assert.equal(canPick('shark', { agents: [{ name: 'shark' }] }), true)
  assert.equal(canPick('mole', { agents: [{ name: 'shark' }] }), false)
})

test('the tab explains what will appear in each empty section, in the three languages, and names every kind', () => {
  for (const lang of ['en', 'fr', 'es']) {
    const fab = messages[lang].ux.fab
    for (const k of ['emptyAgents', 'emptyWins', 'emptyFailures', 'emptyRepeats', 'emptyUndone']) assert.ok(fab[k].length > 20, `${lang} ${k}`)
    for (const k of ['crash', 'timeout', 'protocol', 'gave_up', 'blocked', 'alert']) assert.ok(fab.kind[k], `${lang} kind ${k}`)
    for (const c of COLUMNS) assert.ok(fab.col[c.key] && fab.colTip[c.key], `${lang} col ${c.key}`)
    assert.ok(messages[lang].ux.tab.factory)
  }
  assert.equal(messages.es.ux.tab.factory, 'Fábrica')
  assert.equal(messages.es.ux.fab.wins, 'Salió bien')
})

test('a row of the table selects the agent in the office, only when it has a desk', () => {
  const tab = src('src/ui/FactoryTab.jsx')
  assert.match(tab, /const pick = onPick && canPick\(a\.agent, office\)/)
  assert.match(tab, /onClick=\{\(\) => onPick\(a\.agent\)\}/)
  assert.match(tab, /aria-sort=/, 'the sorted column says so for assistive tech')
})
