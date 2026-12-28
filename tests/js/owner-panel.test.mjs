import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { gateCount, optionOrder, ordersDecision, ownerOn, toDecisions, toDigest, toIdeas, toImage, withoutCovered } from '../../src/core/owner.js'
import { ORDERS, REASONS, initialOrderState, orderBody, orderReducer, readAnswer, toJournal } from '../../src/core/orders.js'
import { messages } from '../../src/i18n/index.js'

const src = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

const gate = {
  board: 'mi-app', card: 't_0a1b2c3d', type: 'gate', gate: 'design', product: 'mi-app', productName: 'Mi app', since: 100,
  title: 'Aprobar el diseño', question: '¿Apruebas el diseño?', detail: '<img src=x onerror=alert(1)>', warning: 'Aviso',
  options: [{ id: 'approve', label: 'Aprobar', effect: 'e1' }, { id: 'reject', label: 'Rechazar', effect: 'e2', needsText: true }, { id: 'cancel', label: 'Cancelar', effect: 'e3' }],
  files: { designShots: { phone: ['products/mi-app/design/a.png', 'products/mi-app/../x.png', 'C:\\x.png'], pc: [] } }
}
const block = { ...gate, card: 't_11111111', type: 'block', gate: null, paused: true, detailAuthor: 'factory', warning: null, options: [{ id: 'retry', label: 'Reintentar', effect: 'e' }] }
const answer = decisions => ({ ok: true, configured: true, running: false, decisions })

test('the panel is offered only when /health announces the read', () => {
  assert.equal(ownerOn({ present: true, reads: ['panel'] }), true)
  assert.equal(ownerOn({ present: true, reads: ['live'] }), false)
  assert.equal(ownerOn(undefined), false)
})

test('decisions: cleaned, the agent is the default author, no screenshot outside the two folders', () => {
  const data = toDecisions(answer([gate, block, { ...gate, board: '../x' }, { ...gate, card: 'rm -rf' }]))
  assert.equal(data.ok, true)
  assert.equal(data.running, false)
  assert.deepEqual(data.decisions.map(d => d.id), ['mi-app/t_0a1b2c3d', 'mi-app/t_11111111'])
  const [d, b] = data.decisions
  assert.equal(d.byAgent, true)
  assert.equal(b.byAgent, false)
  assert.equal(d.detail, '<img src=x onerror=alert(1)>', 'kept as text: the component draws it in a text node')
  assert.deepEqual(d.shots.design.phone, ['products/mi-app/design/a.png'])
  assert.equal(toDecisions({ ok: false, configured: true, reason: 'version' }).reason, 'version')
  assert.equal(gateCount(data), 1, 'gates only, never a paused product')
})

test('options: a gate approves and rejects with its own orders; the rest is decide; cancelling is the strong one', () => {
  const [d, b] = toDecisions(answer([gate, block])).decisions
  const [approve, reject, cancel] = d.options.map(o => optionOrder(d, o, { label: o.label, effect: o.effect }))
  assert.equal(approve.verb, 'approve_gate')
  assert.equal(reject.verb, 'reject_gate')
  assert.equal(cancel.verb, 'decide')
  assert.deepEqual([cancel.fields.option, cancel.fields.strong, cancel.fields.warning], ['cancel', true, 'Aviso'])
  const retry = optionOrder(b, b.options[0], { label: 'R', effect: 'e' })
  assert.deepEqual([retry.verb, retry.fields.option, retry.fields.strong], ['decide', 'retry', undefined])
  assert.equal(ordersDecision({ board: 'mi-app', task: 't_0a1b2c3d' }, d), true)
  assert.equal(ordersDecision({ board: 'mi-app', task: 't_0a1b2c3d' }, b), false)
})

test('a card the panel asks about is not drawn a second time', () => {
  const { decisions } = toDecisions(answer([gate]))
  const rows = [{ card: { board: 'mi-app', id: 't_0a1b2c3d' } }, { factory: { board: 'mi-app', id: 't_22222222' } }, { kind: 'approval' }]
  assert.deepEqual(withoutCovered(rows, decisions), rows.slice(1))
  assert.equal(withoutCovered(rows, null), rows)
})

test('digest, ideas and pictures are cleaned; a picture is only ever a png, jpeg or webp data URL', () => {
  const digest = toDigest({ ok: true, configured: true, hours: 72, products: [{ slug: 'a', name: 'A', finished: [{ text: 'x' }], recovered: [{ text: 'y' }], stopped: [{ card: 't', text: 'z' }] }], projects: [{ slug: 'a', paused: true }, { slug: '../b' }], jobs: [{ slug: 'a', verb: 'resume_product', state: 'running', startedAt: 5 }, { slug: 'a', verb: 'rm' }] })
  assert.equal(digest.hours, 72)
  assert.deepEqual([digest.groups.finished.length, digest.groups.stopped.length, digest.projects.length, digest.jobs.length], [2, 1, 1, 1])
  const ideas = toIdeas({ ok: true, configured: true, ideas: [{ id: 'a', status: 'pending', createdAt: 1 }, { id: 'b', status: 'started', createdAt: 2 }, { id: 'c', status: 'odd' }] })
  assert.deepEqual(ideas.ideas.map(i => i.id), ['b', 'a'])
  assert.ok(toImage({ ok: true, dataUrl: 'data:image/png;base64,AAAA' }))
  for (const dataUrl of ['data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', 'https://x/a.png']) assert.equal(toImage({ ok: true, dataUrl }), null)
})

test('orders: pausing runs in the background (started), cancelling and discarding are definitive, saving an idea spends nothing', () => {
  assert.deepEqual([ORDERS.decide.risk, ORDERS.pause_product.risk, ORDERS.idea_add.risk, ORDERS.idea_start.risk], ['final', 'rev', 'safe', 'final'])
  assert.deepEqual(orderBody({ id: 'u', verb: 'pause_product', board: '', task: '', product: 'mi-app', code: 'Mi app' }), { id: 'u', verb: 'pause_product', product: 'mi-app' })
  const decide = orderBody({ id: 'u', verb: 'decide', board: 'mi-app', task: 't_0a1b2c3d', option: 'retry', needsText: false, strong: true, warning: 'w', code: 'c' })
  assert.deepEqual(decide, { id: 'u', verb: 'decide', board: 'mi-app', task: 't_0a1b2c3d', option: 'retry' })
  const started = readAnswer({ ok: true, result: 'started', before: { status: 'active' } })
  assert.deepEqual([started.ok, started.started], [true, true])
  const rows = toJournal({ ok: true, entries: [{ ts: 1, id: 'a', verb: 'pause_product', product: 'mi-app', result: 'done' }] })
  assert.equal(rows.entries[0].subject, 'mi-app')
})

test('a definitive option goes through the confirmation; nothing is sent by the click', () => {
  const [d] = toDecisions(answer([gate])).decisions
  const { verb, fields } = optionOrder(d, d.options[2], { label: 'Cancelar el producto', effect: 'e' })
  const state = orderReducer(initialOrderState(), { type: 'request', order: { board: '', task: '', ...fields, id: 'u', verb } })
  assert.equal(state.phase, 'confirm')
})

test('every verb, reason and option of the panel has words in the three languages', () => {
  for (const lang of ['es', 'en', 'fr']) {
    const m = messages[lang]
    for (const verb of ['decide', 'pause_product', 'resume_product', 'idea_add', 'idea_start', 'idea_discard']) {
      assert.ok(m.orders.verb[verb] && m.orders.effect[verb], `${lang} ${verb}`)
    }
    for (const reason of REASONS) assert.ok(m.orders.reason[reason], `${lang} ${reason}`)
    assert.deepEqual(Object.keys(m.own.opt), Object.keys(m.own.eff))
    assert.equal(m.own.cancelWord, m.own.cancelWord.toUpperCase())
  }
  assert.equal(messages.es.own.agentSays, 'Lo que dice el agente')
  assert.equal(messages.es.own.digest.title(24), 'Desde ayer')
  assert.equal(messages.es.own.digest.title(72), 'Últimas 72 horas')
})

test('what the factory wrote is never markup, a link or a button name', () => {
  const panel = src('src/ui/OwnerPanel.jsx')
  assert.doesNotMatch(panel, /dangerouslySetInnerHTML|innerHTML|href=/)
  assert.match(panel, /<pre className="oc-quote" tabIndex=\{0\}>\{d\.detail\}<\/pre>/)
  assert.match(src('src/ui/Orders.jsx'), /data-order-warning/)
})
