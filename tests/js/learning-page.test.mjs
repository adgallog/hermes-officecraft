import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { stripComments } from '../../dev/check.mjs'
import { WRONG_PROFILE_RETRY_MS } from '../../src/core/health.js'
import {
  ALL_TAB, LEARNING_POLL_MS, SENT_GRACE_MS, TEXT_MAX, cleanText, commandBody, failedFor, groupLessons, learningOn, learningStatus, pendingView, pickTab,
  proposedCount, proposedTotal, tabNames, tilesOf, toLearning, trendOf
} from '../../src/core/learning.js'
import { LEARN_ROUTE } from '../../src/constants.js'
import { messages } from '../../src/i18n/index.js'
import { LEARNING_CSS } from '../../src/ui/learningStyles.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const NOW = Date.UTC(2026, 11, 20, 13)
const iso = ms => new Date(ms).toISOString()
const les = (id, agent, status, over = {}) => ({ id, agent, stage: null, text: `lesson ${id}`, origin: 'retro', source_kind: 'card', source_ref: 't_1', status, pinned: 0, created_at: iso(NOW - 9e5), updated_at: iso(NOW - 6e5), applied: 3, recurrences: 0, ...over })
const raw = {
  ok: true, configured: true, has_data: true, generated_at: iso(NOW),
  roster: [{ id: 'mole', animal: 'Mole', title: 'Coder' }, { id: 'owl', animal: 'Owl', title: 'Reviewer' }, { id: '*' }, { id: 'Bad Id' }],
  stages: ['plan', 'backend', 'Not A Stage', 7],
  lessons: [
    les('L1', 'mole', 'active', { recurrences: 2, updated_at: iso(NOW - 1000) }),
    les('L2', 'mole', 'active', { pinned: 1, origin: 'owner' }),
    les('L3', 'mole', 'proposed', { origin: 'agent' }),
    les('L4', '*', 'retired'),
    les('L5', 'mole', 'rejected'),
    les('L6', 'owl', 'proposed'),
    les('L7', 'mole', 'proposed', { updated_at: iso(NOW - 10) }),
    les('bad id', 'mole', 'active'), les('L8', 'mole', 'weird'), les('L9', 'mole', 'active', { text: '   ' }), null, 'x'
  ],
  scorecard: { agents: {
    mole: { done: 12, runs: 20, timeouts: 2, scope_strikes: 1, fix_loops: 3, avg_minutes: 41.5, lessons_active: 2, lessons_proposed: 2, recurrences_total: 2,
      trend: { done: [5, 3], timeouts: [0, 2], scope_strikes: [1, 1], fix_loops: [4, 1] } },
    owl: { done: -4, trend: { done: [1] } }
  } },
  pending: [{ file: '100-aa', op: 'approve', id: 'L3' }, { file: '101-bb', op: 'explode', id: 'L3' }],
  failed: [{ file: '90-ff', op: 'edit', id: 'L2', text: 'new text', error: 'unknown lesson' }]
}
const view = toLearning(raw)

test('the page is offered only when the agent half announces the learning read', () => {
  assert.equal(learningOn({ present: true, reads: ['live', 'learning'] }), true)
  assert.equal(learningOn({ present: true, reads: ['live', 'work'] }), false)
  assert.equal(learningOn({ present: false, reads: ['learning'] }), false)
  assert.equal(learningOn(undefined), false)
  assert.equal(LEARNING_POLL_MS, 10_000)
})

test('toLearning cleans the answer; « no factory » and « failed » are answers too', () => {
  assert.deepEqual(toLearning({ ok: true, configured: false }).lessons, [])
  assert.equal(toLearning({ ok: true, configured: false }).configured, false)
  assert.deepEqual(toLearning({ ok: false, configured: true, reason: 'OperationalError' }), { ok: false, configured: true, reason: 'OperationalError' })
  assert.equal(toLearning(null).ok, false)
  assert.deepEqual(view.roster.map(a => a.name), ['mole', 'owl'], 'the whole-factory name and a bad name are not agents')
  assert.deepEqual(view.stages, ['plan', 'backend'])
  assert.deepEqual(view.lessons.map(l => l.id), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'], 'a bad id, a bad status, an empty text and junk are dropped')
  assert.equal(view.lessons[0].recurrences, 2)
  assert.equal(view.lessons[1].pinned, true)
  assert.deepEqual(view.pending.map(c => c.file), ['100-aa'], 'an unknown operation is not a command')
  assert.equal(view.failed[0].error, 'unknown lesson')
  assert.equal(view.scorecard.owl.done, 0, 'a negative count is 0')
  assert.deepEqual(view.scorecard.owl.trend, {}, 'a short trend is dropped')
  assert.equal(toLearning({ ...raw, lessons: [les('L1', 'mole', 'active', { text: 'a\u202eb\nc' })] }).lessons[0].text, 'ab c', 'a text is one line without invisible characters')
})

test('what the page says: wrong profile, unreachable, restart, no factory, no data, error, loading, ready', () => {
  const NOT_FOUND = Object.assign(new Error('404: plugin not found'), { status: 404 })
  const BOOM = Object.assign(new Error('boom'), { status: 500 })
  const present = reads => ({ present: true, reads })
  assert.equal(learningStatus({ health: undefined }), 'loading')
  assert.equal(learningStatus({ health: { present: false, reason: 'wrong_profile' } }), 'wrong_profile')
  assert.equal(learningStatus({ health: { present: false, reason: 'unreachable' } }), 'unreachable')
  assert.equal(learningStatus({ health: present(['live', 'factory', 'work']) }), 'restart', 'the backend knows the factory but not this route')
  assert.equal(learningStatus({ health: present(['live']) }), 'nofactory')
  assert.equal(learningStatus({ health: present(['learning']) }), 'loading')
  assert.equal(learningStatus({ health: present(['learning']), error: NOT_FOUND }), 'restart')
  assert.equal(learningStatus({ health: present(['learning']), error: BOOM }), 'error')
  assert.equal(learningStatus({ health: present(['learning']), error: BOOM, data: view }), 'ready', 'a later failure keeps the last good read')
  assert.equal(learningStatus({ health: present(['learning']), data: { configured: false } }), 'nofactory')
  assert.equal(learningStatus({ health: present(['learning']), data: { configured: true, hasData: false } }), 'nodata')
})

test('tabs: the whole factory first, the roster after; a chosen tab that disappears falls back', () => {
  assert.deepEqual(tabNames(view), [ALL_TAB, 'mole', 'owl'])
  assert.equal(pickTab(tabNames(view), 'owl'), 'owl')
  assert.equal(pickTab(tabNames(view), 'ghost'), ALL_TAB)
  assert.equal(pickTab(tabNames(view), null), ALL_TAB)
})

test('proposed lessons are counted per agent and in total', () => {
  assert.equal(proposedCount(view, 'mole'), 2)
  assert.equal(proposedCount(view, 'owl'), 1)
  assert.equal(proposedCount(view, ALL_TAB), 0)
  assert.equal(proposedTotal(view), 3)
})

test('the lessons of a tab fall in four groups, newest change first', () => {
  const g = groupLessons(view, 'mole')
  assert.deepEqual(g.owner.map(l => l.id), ['L2'], 'active and pinned: the owner\'s instructions')
  assert.deepEqual(g.proposed.map(l => l.id), ['L7', 'L3'])
  assert.deepEqual(g.active.map(l => l.id), ['L1'])
  assert.deepEqual(g.history.map(l => l.id), ['L5'])
  assert.deepEqual(groupLessons(view, ALL_TAB).history.map(l => l.id), ['L4'], 'the whole-factory tab holds the « * » lessons')
})

test('a trend is good or bad by the figure: more done is good, fewer timeouts are good', () => {
  assert.deepEqual(trendOf('done', [5, 3]), { dir: 'up', tone: 'good', delta: 2 })
  assert.deepEqual(trendOf('done', [1, 3]), { dir: 'down', tone: 'bad', delta: -2 })
  assert.deepEqual(trendOf('timeouts', [0, 2]), { dir: 'down', tone: 'good', delta: -2 })
  assert.deepEqual(trendOf('fix_loops', [4, 1]), { dir: 'up', tone: 'bad', delta: 3 })
  assert.deepEqual(trendOf('scope_strikes', [1, 1]), { dir: 'flat', tone: 'flat', delta: 0 })
  assert.equal(trendOf('done', undefined), null)
  assert.equal(trendOf('done', [1]), null)
})

test('the scorecard tiles carry the figures, the trends and the lesson counts', () => {
  const info = tilesOf(view, 'mole')
  assert.deepEqual(info.tiles.map(x => x.key), ['done', 'timeouts', 'scopeStrikes', 'fixLoops', 'avgMinutes'])
  assert.equal(info.tiles[0].value, 12)
  assert.equal(info.tiles[0].trend.tone, 'good')
  assert.deepEqual([info.tiles[0].now, info.tiles[0].before], [5, 3])
  assert.equal(info.tiles[3].trend.tone, 'bad')
  assert.equal(info.tiles[4].trend, null, 'the average time has no trend')
  assert.equal(info.tiles[4].value, 41.5)
  assert.equal(info.lessonsActive, 2)
  assert.equal(info.recurrences, 2)
  assert.equal(tilesOf(view, ALL_TAB), null, 'no score for the whole factory')
  const noCard = tilesOf(view, 'owl' && 'ghost')
  assert.equal(noCard, null, 'an agent with neither a score nor a lesson has nothing to show')
  assert.deepEqual(tilesOf({ ...view, scorecard: {} }, 'mole').tiles, [], 'lesson counts without a scorecard')
})

test('a command: the text is one line of 1..300 characters; the body is closed', () => {
  assert.equal(cleanText('  hi   there \n'), 'hi there')
  assert.equal(cleanText('   '), null)
  assert.equal(cleanText('x'.repeat(TEXT_MAX)).length, 300)
  assert.equal(cleanText('x'.repeat(TEXT_MAX + 1)), null)
  assert.deepEqual(commandBody('add', { agent: 'mole', text: ' Run  tests ', stage: 'backend' }), { op: 'add', agent: 'mole', stage: 'backend', text: 'Run tests' })
  assert.deepEqual(commandBody('add', { agent: '*', text: 'x' }), { op: 'add', agent: '*', text: 'x' })
  assert.equal(commandBody('add', { agent: 'mole', text: '' }), null)
  assert.equal(commandBody('add', { agent: 'Bad Agent', text: 'x' }), null)
  assert.deepEqual(commandBody('edit', { id: 'L1', text: 'new' }), { op: 'edit', id: 'L1', text: 'new' })
  assert.equal(commandBody('edit', { id: 'L1', text: ' ' }), null)
  assert.deepEqual(commandBody('approve', { id: 'L3', text: 'ignored', agent: 'mole' }), { op: 'approve', id: 'L3' })
  assert.equal(commandBody('approve', {}), null)
  assert.equal(commandBody('approve', { id: '../x' }), null)
  assert.equal(commandBody('explode', { id: 'L1' }), null)
  for (const op of ['reject', 'retire', 'reactivate', 'pin', 'unpin', 'delete']) assert.deepEqual(commandBody(op, { id: 'L1' }), { op, id: 'L1' })
})

test('pending: what the factory lists, plus what was sent a moment ago; a taken command leaves', () => {
  const sent = [
    { file: '100-aa', op: 'approve', id: 'L3', agent: null, text: null, atMs: NOW - 60_000 },          // listed by the factory
    { file: '102-cc', op: 'add', id: null, agent: 'mole', text: 'Run tests', atMs: NOW - 1000 },       // not listed yet, just sent
    { file: '103-dd', op: 'retire', id: 'L1', agent: null, text: null, atMs: NOW - SENT_GRACE_MS - 1 }, // taken by the factory meanwhile
    { file: '90-ff', op: 'edit', id: 'L2', agent: null, text: 'new text', atMs: NOW - 30_000 }          // failed
  ]
  const p = pendingView(sent, view, NOW)
  assert.deepEqual(p.sent.map(s => s.file), ['100-aa', '102-cc'])
  assert.deepEqual(p.waiting.map(c => c.file), ['100-aa', '102-cc'])
  assert.deepEqual(p.ids.get('L3'), ['approve'])
  assert.equal(p.ids.has('L1'), false)
  assert.deepEqual(p.adds.map(c => c.text), ['Run tests'])
  assert.deepEqual(p.failed.map(c => c.file), ['90-ff'])
  assert.deepEqual(pendingView(sent, view, NOW, ['90-ff']).failed, [], 'a dismissed failure stays dismissed')
  assert.deepEqual(pendingView([], view, NOW).waiting.map(c => c.file), ['100-aa'], 'a command from an earlier visit still shows as waiting')
})

test('failed commands show on the tab of their agent', () => {
  assert.deepEqual(failedFor(view.failed, view, 'mole').map(c => c.file), ['90-ff'], 'by the lesson\'s agent')
  assert.deepEqual(failedFor(view.failed, view, 'owl'), [])
  assert.deepEqual(failedFor([{ file: 'x', op: 'add', id: null, agent: null }], view, ALL_TAB).map(c => c.file), ['x'])
})

test('the page: wrong profile, restart message, polling, routes and registration', () => {
  const ui = src('src/ui/LearningPage.jsx')
  assert.match(ui, /health\.data\?\.reason === 'wrong_profile' \? <ProfileNotice ctx=\{ctx\} t=\{t\} \/>/)
  assert.match(ui, /shouldRecheckHealth\(health\.data, query\.error/)
  assert.match(ui, /data-ln-restart/)
  assert.match(ui, /data-ln-nodata/)
  assert.match(src('src/data/learning.js'), /refetchIntervalInBackground: false/)
  assert.match(src('src/data/learning.js'), /method: 'POST'/)
  assert.equal(LEARN_ROUTE, '/aprendizaje-officecraft')
  const idx = src('src/index.jsx')
  assert.match(idx, /path: LEARN_ROUTE/)
  assert.match(idx, /codicon: 'lightbulb'/)
  assert.match(idx, /host\.navigate\(LEARN_ROUTE\)/)
  assert.equal(WRONG_PROFILE_RETRY_MS, 5000)
})

test('every action of the page is one of the commands the backend accepts, and has its label in three languages', () => {
  const ui = stripComments(src('src/ui/LearningPage.jsx'))
  const used = new Set([...ui.matchAll(/(?:act|run)\('([a-z]+)'/g)].map(m => m[1]))
  assert.deepEqual([...used].sort(), ['add', 'approve', 'delete', 'edit', 'pin', 'reactivate', 'reject', 'retire', 'unpin'])
  for (const code of ['es', 'en', 'fr']) {
    const L = messages[code].ux.learn
    for (const op of used) assert.ok(L.pendingOp[op], `${code} pendingOp.${op}`)
    for (const k of ['approve', 'reject', 'edit', 'editApprove', 'retire', 'reactivate', 'pin', 'unpin', 'delete', 'deleteSure', 'save', 'saveApprove', 'cancel']) assert.ok(L.action[k], `${code} action.${k}`)
    for (const k of ['rate_limited', 'queue_full', 'text', 'agent', 'stage', 'id', 'write_failed', 'unreachable', 'not_configured', 'failed']) assert.ok(L.err[k], `${code} err.${k}`)
    for (const k of ['done', 'timeouts', 'scopeStrikes', 'fixLoops', 'avgMinutes', 'lessonsActive', 'recurrences']) assert.ok(L.tile[k], `${code} tile.${k}`)
    for (const k of ['auto', 'retro', 'agent', 'owner']) assert.ok(L.origin[k])
    assert.ok(messages[code].navLearn && messages[code].paletteLearn)
  }
  assert.equal(messages.es.ux.learn.noData, 'Aún no hay datos de aprendizaje.')
  assert.equal(messages.es.ux.learn.restart, 'La página se activa cuando Hermes reinicia su servidor (pasa solo cuando ningún agente está trabajando).')
  assert.equal(messages.es.navLearn, 'Aprendizaje')
  assert.equal(messages.en.ux.learn.recurred(1), 'repeated 1 time')
  assert.equal(messages.es.ux.learn.applied(3), 'aplicada 3 veces')
})

test('the stylesheet uses theme variables only and the 4 px grid', () => {
  assert.doesNotMatch(LEARNING_CSS, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
  assert.match(LEARNING_CSS, /\.oc-ln-badge\[data-warn\]/)
})
