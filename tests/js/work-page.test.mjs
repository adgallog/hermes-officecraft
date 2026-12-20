import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { stripComments } from '../../dev/check.mjs'
import { WRONG_PROFILE_RETRY_MS, healthPollMs } from '../../src/core/health.js'
import { WARN_LEFT_MS, nowStep, orderAgents, pickTab, stepKind, timeUsed, toWork, workOn, workStatus } from '../../src/core/work.js'
import { messages } from '../../src/i18n/index.js'
import { WORK_ROUTE, PANEL_ROUTE } from '../../src/constants.js'
import { WORK_CSS } from '../../src/ui/workStyles.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const NOW = Date.UTC(2026, 11, 20, 13, 0, 0)
const iso = ms => new Date(ms).toISOString()
const card = over => ({ board: 'cae', task_id: 't_1', title: 'backend 2/5: Audio', stage: 'backend', slice: { index: 2, count: 5, title: 'Audio' }, started_at: iso(NOW - 600_000), max_runtime_s: 9000, model: 'openrouter:z-ai/glm-5.3:free', model_label: 'glm-5.3', ...over })
const raw = {
  ok: true, configured: true, generated_at: iso(NOW),
  agents: [
    { name: 'owl', role: 'research', working: false, card: null, worktree: null, activity: [], last_done: { title: 'old thing', finished_at: iso(NOW - 3600_000) } },
    { name: 'mole', animal: 'Mole', role: 'coding', working: true, card: card(),
      worktree: { path: 'E:/f/wt', branch: 'wt/t_1', changed: [{ path: 'a.rs', status: 'M' }, { path: 'b.rs', status: 'Z' }, { path: '', status: 'A' }], commits: [{ sha: 'abc12345', message: 'add b', at: iso(NOW - 60_000) }], last_write_at: iso(NOW) },
      activity: [{ at: iso(NOW - 40_000), kind: 'thinking', tool: null, summary: '' }, { at: iso(NOW - 50_000), kind: 'tool', tool: 'write_file', summary: 'write_file src/a.rs' }, { at: iso(NOW - 60_000), kind: 'bogus', summary: 'x' }],
      last_done: null },
    { name: 'ghost', working: true, card: null, activity: [] },
    { working: true }
  ]
}
const view = toWork(raw)

test('the page is offered only when the agent half announces the work read', () => {
  assert.equal(workOn({ present: true, reads: ['live', 'work'] }), true)
  assert.equal(workOn({ present: true, reads: ['live'] }), false)
  assert.equal(workOn({ present: false, reads: ['work'] }), false)
  assert.equal(workOn(undefined), false)
})

test('toWork cleans the answer; « no factory » and « failed » are answers with empty lists', () => {
  const off = toWork({ ok: true, configured: false })
  assert.deepEqual([off.ok, off.configured, off.agents], [true, false, []])
  assert.deepEqual(toWork({ ok: false, configured: true, reason: 'OperationalError' }), { ok: false, configured: true, reason: 'OperationalError' })
  assert.equal(toWork(null).ok, false)
  assert.deepEqual(view.agents.map(a => a.name), ['mole', 'ghost', 'owl'], 'a nameless agent is dropped; working first, then by name')
  const mole = view.agents[0]
  assert.equal(mole.working, true)
  assert.equal(mole.card.startedMs, NOW - 600_000)
  assert.deepEqual(mole.card.slice, { index: 2, count: 5, title: 'Audio' })
  assert.deepEqual(mole.worktree.changed.map(f => [f.path, f.status]), [['a.rs', 'M'], ['b.rs', 'M']], 'an unknown letter is a modification, a nameless file is dropped')
  assert.equal(mole.worktree.commits[0].atMs, NOW - 60_000)
  assert.equal(mole.activity[2].kind, 'tool', 'an unknown kind is a tool step')
  assert.equal(view.agents[1].working, false, 'working without a card is not working')
})

test('tabs: the first working agent is the default, a chosen one stays while it exists', () => {
  assert.equal(pickTab(view.agents, null), 'mole')
  assert.equal(pickTab(view.agents, 'owl'), 'owl')
  assert.equal(pickTab(view.agents, 'gone'), 'mole')
  assert.equal(pickTab([{ name: 'a', working: false }, { name: 'b', working: false }], null), 'a')
  assert.equal(pickTab([], null), null)
  assert.deepEqual(orderAgents([{ name: 'b', working: false }, { name: 'z', working: true }, { name: 'a', working: true }]).map(a => a.name), ['a', 'z', 'b'])
})

test('the time bar: used, left, warning under 20 minutes, over', () => {
  const c = view.agents[0].card
  const t = timeUsed(c, NOW)
  assert.deepEqual([t.usedMs, t.leftMs, t.warn, t.over], [600_000, 8_400_000, false, false])
  assert.ok(Math.abs(t.frac - 600 / 9000) < 1e-9)
  const late = timeUsed(c, c.startedMs + 9000_000 - WARN_LEFT_MS + 1000)
  assert.equal(late.warn, true)
  const over = timeUsed(c, c.startedMs + 9000_000 + 5)
  assert.deepEqual([over.leftMs, over.frac, over.over], [0, 1, true])
  assert.equal(timeUsed({ ...c, maxRuntimeS: null }, NOW), null)
  assert.equal(timeUsed({ ...c, startedMs: null }, NOW), null)
  assert.equal(timeUsed(null, NOW), null)
})

test('the icon of a step and the line of « right now »', () => {
  const k = (kind, tool = null) => stepKind({ kind, tool })
  assert.deepEqual([k('tool', 'write_file'), k('tool', 'patch'), k('tool', 'terminal'), k('tool', 'read_file'), k('tool', 'search_files'), k('tool', 'todo'), k('message'), k('thinking')],
    ['write', 'write', 'terminal', 'read', 'search', 'tool', 'message', 'thinking'])
  const act = view.agents[0].activity
  assert.equal(nowStep(act).summary, 'write_file src/a.rs', 'the newest step that says something')
  assert.equal(nowStep([{ kind: 'thinking', summary: '' }]).kind, 'thinking')
  assert.equal(nowStep([]), null)
})

test('the page is registered like the panel: a route, a sidebar entry and a palette entry, in three languages', () => {
  assert.equal(WORK_ROUTE, '/en-curso-officecraft')
  assert.notEqual(WORK_ROUTE, PANEL_ROUTE)
  const idx = src('src/index.jsx')
  assert.match(idx, /id: 'work', area: ROUTES_AREA, data: \{ path: WORK_ROUTE \}/)
  assert.match(idx, /id: 'nav-work', area: SIDEBAR_NAV_AREA, data: \{ path: WORK_ROUTE, label: t\('navWork'\), codicon: 'pulse' \}/)
  assert.match(idx, /host\.navigate\(WORK_ROUTE\)/)
  for (const code of ['es', 'en', 'fr']) {
    assert.ok(messages[code].navWork && messages[code].paletteWork)
    for (const l of ['A', 'M', 'D', '?']) assert.ok(messages[code].ux.work.st[l])
  }
  assert.equal(messages.es.navWork, 'En curso')
})

test('the page reads nothing without the work read, never in a hidden window, and announces its parts', () => {
  const ui = src('src/ui/WorkPage.jsx')
  assert.match(ui, /useWork\(ctx, \{ enabled: workOn\(health\.data\) \}\)/)
  assert.match(src('src/data/work.js'), /refetchIntervalInBackground: false/)
  assert.match(src('src/data/work.js'), /refetchInterval: WORK_POLL_MS/)
  assert.match(ui, /role="tablist"/)
  assert.match(ui, /aria-selected=\{tab === a\.name\}/)
  assert.match(ui, /role="timer" aria-live="off" aria-label=/, 'the countdown is not announced each second')
  assert.match(ui, /navigator\.clipboard\.writeText/)
  assert.match(ui, /data-wk-nofactory/)
  assert.match(ui, /tabScrollTarget/)
})

test('the stylesheet: theme variables only and the 4 px grid', () => {
  assert.deepEqual(stripComments(WORK_CSS).match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? [], [])
  const off = []
  for (const m of WORK_CSS.matchAll(/(?:^|[;{])\s*(?:margin|padding|gap|row-gap|column-gap|min-height|height)\s*:\s*([^;}]+)/g)) {
    for (const v of m[1].matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
      const n = Math.abs(Number(v[1]))
      if (n > 2 && n % 4 !== 0) off.push(`${m[0].trim()} -> ${v[0]}`)
    }
  }
  assert.deepEqual(off, [])
})

test('names never go raw into a selector', () => {
  const ui = src('src/ui/WorkPage.jsx')
  assert.doesNotMatch(ui, /data-wk-tab="\$\{(?!esc\()/, 'every agent name in a selector goes through esc()')
  assert.match(ui, /CSS\.escape/)
})

const NOT_FOUND = Object.assign(new Error('404: plugin not found'), { status: 404 })
const BOOM = Object.assign(new Error('boom'), { status: 500 })
const present = reads => ({ present: true, reads })

test('what the page says: wrong profile, unreachable, restart, no factory, error, loading, ready', () => {
  const live = { configured: true, agents: [] }
  assert.equal(workStatus({ health: undefined }), 'loading')
  assert.equal(workStatus({ health: { present: false, reason: 'wrong_profile' } }), 'wrong_profile', 'the notice with the way back')
  assert.equal(workStatus({ health: { present: false, reason: 'unreachable' } }), 'unreachable')
  assert.equal(workStatus({ health: present(['live', 'factory', 'designs', 'models']) }), 'restart', 'the backend knows the factory but not this route: the server was not restarted')
  assert.equal(workStatus({ health: present(['live']) }), 'nofactory', 'no factory configured')
  assert.equal(workStatus({ health: present(['live', 'factory', 'work']) }), 'loading')
  assert.equal(workStatus({ health: present(['work']), workError: NOT_FOUND }), 'restart', '/work 404 while /health works')
  assert.equal(workStatus({ health: present(['work']), workError: BOOM }), 'error')
  assert.equal(workStatus({ health: present(['work']), workError: BOOM, data: live }), 'ready', 'a later failure keeps the last good read')
  assert.equal(workStatus({ health: present(['work']), data: { configured: false, agents: [] } }), 'nofactory')
})

test('the page shows the profile notice, asks /health again after a wrong-profile failure, and says what to wait for', () => {
  const ui = src('src/ui/WorkPage.jsx')
  assert.match(ui, /health\.data\?\.reason === 'wrong_profile' \? <ProfileNotice ctx=\{ctx\} t=\{t\} \/>/)
  assert.match(ui, /shouldRecheckHealth\(health\.data, query\.error/)
  assert.match(ui, /data-wk-restart/)
  assert.match(src('src/ui/PanelPage.jsx'), /health\.data\?\.reason === 'wrong_profile' \? <ProfileNotice/, 'the panel page does the same')
  assert.match(src('src/ui/useOfficeData.js'), /shouldRecheckHealth\(health\.data, live\.error/, 'and so does the data both pages share')
  assert.equal(WRONG_PROFILE_RETRY_MS, 5000)
  assert.equal(healthPollMs({ present: false, reason: 'wrong_profile' }), WRONG_PROFILE_RETRY_MS, 'health is asked again every 5 s while the profile is wrong')
  assert.equal(messages.es.ux.work.restart, 'La página se activa cuando Hermes reinicia su servidor (pasa solo cuando ningún agente está trabajando).')
  for (const code of ['en', 'fr']) assert.ok(messages[code].ux.work.restart)
})

test('a capped file list says how many more there are, in all three languages', () => {
  const page = src('src/ui/WorkPage.jsx')
  assert.match(page, /w\.changedTotal > w\.changed\.length/)
  assert.match(page, /ux\.work\.filesMore/)
  assert.equal(messages.es.ux.work.filesMore(7), 'y 7 más')
  assert.equal(messages.en.ux.work.filesMore(7), 'and 7 more')
  assert.match(messages.fr.ux.work.filesMore(7), /7/)
  const view = toWork({ ok: true, configured: true, agents: [{ name: 'mole', working: true, worktree: { path: 'p', changed: [{ path: 'a', status: '?' }], changed_total: 9 } }] })
  assert.equal(view.agents[0].worktree.changedTotal, 9)
})
