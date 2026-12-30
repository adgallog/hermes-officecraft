import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gateOrder, gateRead, placeJobs, toDecisions, toDigest } from '../../src/core/owner.js'
import { ORDERS, orderBody, orderReducer, initialOrderState, targetOf, toJournal } from '../../src/core/orders.js'
import { messages } from '../../src/i18n/index.js'

const src = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const decision = { board: 'recetas', card: 't_0a1b2c3d', type: 'gate', gate: 'design', product: 'recetas', productName: 'Recetas', rev: '0123456789abcdef', warning: 'No pasó las pruebas.', options: [] }
const data = toDecisions({ ok: true, configured: true, decisions: [decision] })
const item = { board: 'recetas', id: 't_0a1b2c3d', kind: 'gate', code: 'design gate' }
const writes = ['approve_gate', 'reject_gate', 'ack_alert']

test('A1: a gate order of the designs tab says what was read, and shows the warning', () => {
  const answer = gateOrder(item, gateRead({ data }, 'recetas', 't_0a1b2c3d'), writes)
  assert.deepEqual([answer.item.rev, answer.item.warning, answer.writes], ['0123456789abcdef', 'No pasó las pruebas.', writes])
  const state = orderReducer(initialOrderState(), { type: 'request', now: 0, order: targetOf('approve_gate', answer.item, 'u') })
  assert.deepEqual([orderBody(state.order).rev, state.order.warning], ['0123456789abcdef', 'No pasó las pruebas.'])
})

test('A1: without the decision read, neither approve nor reject is offered, and the reason is said', () => {
  const other = [{ data: undefined }, { data: undefined, isError: true }, { data: toDecisions({ ok: false, reason: 'timeout' }) }, { data: toDecisions({ ok: true, configured: true, decisions: [] }) }]
  assert.deepEqual(other.map(q => gateRead(q, 'recetas', 't_0a1b2c3d').state), ['loading', 'unreadable', 'unreadable', 'unlisted'])
  for (const q of other) assert.deepEqual(gateOrder(item, gateRead(q, 'recetas', 't_0a1b2c3d'), writes).writes, ['ack_alert'])
  for (const lang of ['en', 'fr', 'es']) for (const k of ['loading', 'unreadable', 'unlisted']) assert.ok(messages[lang].own.gateRead[k], `${lang} ${k}`)
})

test('A1: a factory with no CLI, or another contract, keeps the old way', () => {
  const old = [null, { data: toDecisions({ ok: true, configured: false }) }, { data: toDecisions({ ok: false, reason: 'missing' }) }, { data: toDecisions({ ok: false, reason: 'version' }) }]
  for (const q of old) {
    const answer = gateOrder(item, gateRead(q, 'recetas', 't_0a1b2c3d'), writes)
    assert.deepEqual([answer.writes, answer.item.rev], [writes, undefined])
  }
})

test('A1: the designs tab and the factory row ask for the decision, and the page reads it on both tabs', () => {
  for (const file of ['src/ui/DesignsTab.jsx', 'src/ui/FactoryRows.jsx']) assert.match(src(file), /gateRead\(/, file)
  assert.match(src('src/ui/PanelPage.jsx'), /useOwnerDecisions\(ctx, \{ enabled: hasOwner && \(tab === 'decisions' \|\| tab === 'designs'\) \}\)/)
})

test('A2: a cancel with no decision and no project has its own row; each job is drawn once', () => {
  const jobs = [{ slug: 'recetas', verb: 'cancel_product' }, { slug: 'gone', verb: 'cancel_product' }, { slug: 'agua', verb: 'pause_product' }]
  const two = [data.decisions[0], { ...data.decisions[0], id: 'recetas/t_11111111' }]
  const places = placeJobs(jobs, two, [{ slug: 'recetas' }, { slug: 'agua' }])
  assert.deepEqual([...places.onDecision.keys()], ['recetas/t_0a1b2c3d'])
  assert.deepEqual([...places.slugsOnDecision], ['recetas'])
  assert.deepEqual(places.orphans.map(j => j.slug), ['gone'])
})

test('A2: the jobs keep their product name, also when the factory cannot be read', () => {
  const jobs = [{ slug: 'gone', name: 'Recetas de casa', verb: 'cancel_product', state: 'failed', reason: 'factory_error' }]
  for (const raw of [{ ok: true, configured: true, products: [], jobs }, { ok: false, configured: true, reason: 'timeout', jobs }]) {
    assert.deepEqual(toDigest(raw).jobs.map(j => [j.slug, j.name, j.running]), [['gone', 'Recetas de casa', false]])
  }
})

test('A2: finishing a cancel is an order of its own, journaled, asked with the typed word', () => {
  assert.equal(ORDERS.cancel_product.risk, 'final')
  const state = orderReducer(initialOrderState(), { type: 'request', now: 0, order: { id: 'u', verb: 'cancel_product', board: '', task: '', product: 'gone', strong: true } })
  assert.deepEqual([state.phase, orderBody(state.order)], ['confirm', { id: 'u', verb: 'cancel_product', product: 'gone' }])
  assert.equal(toJournal({ ok: true, entries: [{ verb: 'cancel_product', ts: 1, result: 'done', product: 'gone' }] }).entries.length, 1)
  const panel = src('src/ui/OwnerPanel.jsx')
  assert.match(panel, /requestOwner\('cancel_product', \{ product: job\.slug, [^}]*strong: true/)
  assert.match(panel, /shown\.length\) return rows \|\| jobs\.length \? null :/, 'no « nothing waits » while a job is there')
  for (const lang of ['en', 'fr', 'es']) assert.doesNotMatch(messages[lang].orders.started.decide('X'), /on the decision|sur la décision|en la decisión/, lang)
})

test('B-d: a failed job is one sentence after another, whatever the reason reads like', () => {
  for (const lang of ['en', 'fr', 'es']) {
    for (const why of [messages[lang].orders.notDone.cancel_product, messages[lang].orders.reason.factory_error, messages[lang].orders.reason.unknown_outcome]) {
      const text = messages[lang].own.job.failed(messages[lang].orders.verb.cancel_product, why)
      assert.doesNotMatch(text, /\.\.|, [A-ZÉ]|\. [a-z]/, text)
      assert.ok(text.endsWith('.'), text)
    }
  }
  assert.doesNotMatch(messages.es.own.job.failed('Cancelar el producto', messages.es.orders.reason.unknown_outcome), /no se pudo completar/)
})

test('details: no unexplained risk dot on the panel, the project name in normal letters, air under « Guardar idea »', () => {
  assert.doesNotMatch(src('src/ui/OwnerPanel.jsx'), /RiskDot/)
  assert.match(src('src/ui/Orders.jsx'), /<b className=\{o\.panel \|\| PANEL_VERBS\.has\(o\.verb\) \? undefined : 'ux-mono'\}>\{target\(o\)\}<\/b>/)
  assert.match(src('src/ui/ownerStyles.js'), /\.oc-idea-new\{[^}]*margin-bottom:12px/)
})
