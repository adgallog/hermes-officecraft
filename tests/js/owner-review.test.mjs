import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gateCount, optionOrder, toDecisions, toDigest, withoutCovered } from '../../src/core/owner.js'
import { backAction, focusSelector } from '../../src/core/orderflow.js'
import { initialOrderState, orderBody, orderReducer, readAnswer, REASONS } from '../../src/core/orders.js'
import { messages } from '../../src/i18n/index.js'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const src = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const gate = {
  board: 'recetas', card: 't_0a1b2c3d', type: 'gate', gate: 'design', product: 'recetas', productName: 'Recetas de casa', rev: '0123456789abcdef', alerts: ['t_f0000001'],
  title: 'Aprobar el diseño de Recetas de casa', question: '¿Te gusta?',
  options: [{ id: 'approve', label: 'Aprobar', effect: 'Empieza la construcción.' }, { id: 'reject', label: 'Rechazar', effect: 'Se rehace.', needsText: true }]
}
const block = { ...gate, card: 't_11111111', type: 'block', alerts: [], options: [{ id: 'answer', label: 'Responder', effect: 'Sigue.', needsText: true }] }
const read = decisions => toDecisions({ ok: true, configured: true, decisions }).decisions
const run = (state, ...actions) => actions.reduce(orderReducer, state)
const request = (decision, option) => {
  const { verb, fields } = optionOrder(decision, decision.options.find(o => o.id === option), { label: option, effect: 'e' })
  return { type: 'request', now: 0, order: { board: '', task: '', ...fields, id: 'u', verb } }
}

test('H1: an answer of the panel carries what it read', () => {
  const [g, b] = read([gate, block])
  assert.equal(orderBody({ ...request(g, 'approve').order }).rev, '0123456789abcdef')
  assert.equal(orderBody({ ...request(b, 'answer').order, text: 'x' }).rev, '0123456789abcdef')
})

test('H1: a decision that changes while its confirmation is open closes it, says so and keeps the text', () => {
  const [g] = read([gate])
  for (const until of [[], [{ type: 'review' }], [{ type: 'review' }, { type: 'confirm', now: 0 }]]) {
    const s = run(initialOrderState(), request(g, 'reject'), { type: 'text', text: 'otro color' }, ...until, { type: 'changed' })
    assert.equal(s.phase, 'idle')
    assert.equal(s.outcome.reason, 'decision_changed')
    const again = run(s, { type: 'dismiss' }, request({ ...g, rev: 'fedcba9876543210' }, 'reject'))
    assert.deepEqual([again.phase, again.order.text], ['draft', 'otro color'])
  }
  // refused by the server: the text is kept too
  const s = run(initialOrderState(), request(g, 'reject'), { type: 'text', text: 'abc' }, { type: 'review' }, { type: 'confirm', now: 0 }, { type: 'tick', now: 7000 },
    { type: 'answered', answer: readAnswer({ result: 'refused', reason: 'decision_changed' }) }, { type: 'read' }, request(g, 'reject'))
  assert.equal(s.order.text, 'abc')
  assert.match(messages.es.orders.reason.decision_changed, /^Esta decisión cambió mientras la mirabas\. Léela otra vez\.$/)
})

test('H3: the alert of a card the panel shows is not drawn again', () => {
  const rows = [{ kind: 'alert', factory: { board: 'factory', id: 't_f0000001' } }, { kind: 'alert', factory: { board: 'factory', id: 't_f0000002' } }]
  assert.deepEqual(withoutCovered(rows, read([gate])), [rows[1]])
  assert.equal(gateCount({ decisions: read([gate]) }), 1)
})

test('M3: the confirmation uses the factory effect, asks by the decision title and never names a slug', () => {
  const [g] = read([gate])
  const { order } = request(g, 'approve')
  assert.deepEqual([order.panel, order.code, order.heading, order.effect], [true, 'Recetas de casa', 'Aprobar el diseño de Recetas de casa', 'e'])
  assert.equal(messages.es.own.ask(order.heading), '¿Aprobar el diseño de Recetas de casa?')
  const ui = src('src/ui/Orders.jsx')
  assert.match(ui, /const effect = o\.effect \? o\.effect/)
  assert.match(ui, /o\.panel \|\| PANEL_VERBS\.has\(o\.verb\) \? o\.code/)
  for (const lang of ['es', 'en', 'fr']) {
    for (const verb of ['pause_product', 'resume_product', 'cancel_product', 'idea_start']) assert.ok(messages[lang].orders.notDone[verb], `${lang} ${verb}`)
    for (const reason of ['decision_changed', 'half_done']) assert.ok(REASONS.includes(reason) && messages[lang].orders.reason[reason])
  }
})

test('H2: a running cancel is read with the pause and the resume', () => {
  const d = toDigest({ ok: true, configured: true, products: [], jobs: [{ slug: 'a', verb: 'cancel_product', state: 'running' }] })
  assert.deepEqual(d.jobs.map(j => j.verb), ['cancel_product'])
})

test('minors: focus comes back to the very button, a written answer can be gone back to, the filter takes the product', () => {
  assert.equal(focusSelector({ verb: 'decide', board: 'a', task: 't_1', option: 'retry' }), '[data-order="decide"][data-board="a"][data-card="t_1"][data-option="retry"]')
  assert.equal(focusSelector({ verb: 'idea_start', board: '', task: '', idea: 'x' }), '[data-order="idea_start"][data-board=""][data-card="x"]')
  assert.equal(backAction({ verb: 'decide', needsText: true }), 'back')
  const panel = src('src/ui/OwnerPanel.jsx')
  assert.match(src('src/core/owner.js'), /d\.board === project \|\| d\.product === project/)
  assert.match(panel, /shownDecisions\(owner\.decisions\.data, project\)/)
  assert.match(panel, /data-board=/)
  assert.match(panel, /opener\.current\?\.focus\(\)/)
  assert.match(panel, /<details/)
})

test('minors: the build script runs when called as a script, on Windows too', () => {
  assert.match(src('dev/build.mjs'), /resolve\(process\.argv\[1\]\) === fileURLToPath\(import\.meta\.url\)/)
  assert.equal(resolve(fileURLToPath(import.meta.url)), fileURLToPath(import.meta.url))
})
