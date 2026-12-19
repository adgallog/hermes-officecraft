import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { decisionRows, factoryRows } from '../../src/core/decisions.js'
import { buildOffice } from '../../src/core/office.js'
import { factoryCount, factoryItems, inboxItems, topStats } from '../../src/core/panel.js'
import { ORDERS, WRITE_VERBS, initialOrderState, offeredWrites, orderBody, orderReducer, reasonOf } from '../../src/core/orders.js'
import { messages } from '../../src/i18n/index.js'

const NOW = 1_800_000_000_000
const GATE = '✋ plan gate: owner approves (Done) or rejects (Blocked + comment)'
const gate = (id, status, over = {}) => ({ id, title: GATE, status, assignee: null, createdAt: NOW / 1000 - 5000, gate: { name: 'plan', body: 'See docs/PRD.md\r\n\r\n\r\n\r\nline <b>two</b>', comments: [{ author: 'jaguar', body: 'note', at: NOW / 1000 }] }, ...over })
const live = {
  ok: true,
  boards: [
    { slug: 'contador-agua', tasks: [
      gate('t_aaaaaaa1', 'ready'),
      gate('t_aaaaaaa2', 'todo', { title: GATE.replace('plan', 'design'), gate: { name: 'design', wait: true } }),
      gate('t_aaaaaaa3', 'ready', { assignee: 'shark' }),                       // assigned: never a gate
      { id: 't_aaaaaaa4', title: '⚙ checkpoint · plan (factory: do not move)', status: 'ready', assignee: null },   // a checkpoint carries no `gate`
      gate('t_aaaaaaa5', 'blocked'),                                             // answered already
      gate('t_aaaaaaa6', 'ready', { gate: { name: '../evil', body: 'x' } })      // a name of another shape
    ] },
    { slug: 'factory', tasks: [
      { id: 't_bbbbbbb1', title: '⚠ contador-agua: the design stage crashed', status: 'triage', assignee: null, createdAt: NOW / 1000 - 100, alert: true, alertBody: 'details here' },
      { id: 't_bbbbbbb2', title: '⚠ other', status: 'triage', assignee: null, alert: true, acked: true },
      { id: 't_bbbbbbb3', title: '⚠ done one', status: 'done', assignee: null, alert: true }
    ] }
  ]
}
const office = buildOffice([], live, NOW)

test('only an unassigned `ready` gate is actionable; a gate in todo is announced, never counted', () => {
  const b = office.boards.find(x => x.slug === 'contador-agua')
  assert.deepEqual(b.gates.map(t => t.id), ['t_aaaaaaa1'])
  assert.deepEqual(b.nextGates.map(t => t.id), ['t_aaaaaaa2'])
  assert.equal(factoryCount(b), 1)
})

test('an alert is offered until it is done or acknowledged', () => {
  const b = office.boards.find(x => x.slug === 'factory')
  assert.deepEqual(b.alerts.map(t => t.id), ['t_bbbbbbb1'])
  assert.equal(b.alerts[0].alertBody, 'details here')
})

test('the decisions counter holds the gates and the alerts', () => {
  assert.equal(topStats(office).decisions, 3)   // the blocked (rejected) gate + the ready gate + the unread alert
})

test('factory items name the board, the gate and what it holds, as plain text', () => {
  const [g, a] = factoryItems(office)
  assert.equal(g.kind, 'gate')
  assert.equal(g.board, 'contador-agua')
  assert.equal(g.name, 'plan')
  assert.equal(g.code, 'plan gate')
  assert.equal(g.body, 'See docs/PRD.md\n\nline <b>two</b>')
  assert.deepEqual(g.comments.map(c => [c.author, c.body]), [['jaguar', 'note']])
  assert.equal(a.kind, 'alert')
  assert.equal(a.title, 'contador-agua: the design stage crashed')
})

test('decision rows carry the factory rows, undated for a gate', () => {
  const rows = [...decisionRows({ approvals: [], cards: [] }, office), ...factoryRows(factoryItems(office))]
  assert.deepEqual(rows.map(r => [r.kind, r.board, r.sinceMs != null]), [['gate', 'contador-agua', false], ['alert', 'factory', true]])
  assert.equal(rows[0].key, 'gate/contador-agua/t_aaaaaaa1')
})

test('the new verbs are announced by the backend only', () => {
  for (const v of ['approve_gate', 'reject_gate', 'ack_alert']) assert.ok(WRITE_VERBS.includes(v))
  assert.deepEqual(offeredWrites({ present: true, capabilities: ['unblock', 'approve_gate'] }), ['unblock', 'approve_gate'])
  assert.deepEqual(offeredWrites({ present: true, capabilities: ['unblock'] }), ['unblock'])
})

const target = verb => ({ id: '11111111-1111-4111-8111-111111111111', verb, board: 'contador-agua', task: 't_aaaaaaa1', code: 'plan gate' })

test('approve goes through the confirmation and the 6 s window', () => {
  let s = orderReducer(initialOrderState(), { type: 'request', order: target('approve_gate'), now: 0 })
  assert.equal(s.phase, 'confirm')
  s = orderReducer(s, { type: 'confirm', now: 0 })
  assert.equal(s.phase, 'counting')
  assert.deepEqual(orderBody(s.order), { id: s.order.id, verb: 'approve_gate', board: 'contador-agua', task: 't_aaaaaaa1' })
})

test('reject asks for a reason first and refuses an empty one', () => {
  let s = orderReducer(initialOrderState(), { type: 'request', order: target('reject_gate'), now: 0 })
  assert.equal(s.phase, 'draft')
  assert.equal(orderReducer(s, { type: 'review', now: 0 }).notice, 'empty_text')
  s = orderReducer(s, { type: 'text', text: '  needs offline mode ' })
  s = orderReducer(s, { type: 'review', now: 0 })
  assert.equal(s.phase, 'confirm')
  assert.equal(orderReducer(s, { type: 'back' }).phase, 'draft')
  s = orderReducer(s, { type: 'confirm', now: 0 })
  assert.equal(orderBody(s.order).text, '  needs offline mode ')
})

test('acknowledging an alert leaves at once, with no window', () => {
  const s = orderReducer(initialOrderState(), { type: 'request', order: target('ack_alert'), now: 0 })
  assert.equal(s.phase, 'sending')
  assert.equal(ORDERS.ack_alert.risk, 'safe')
  assert.equal(orderBody(s.order).text, undefined)
})

test('the backend refusal codes are known to the page and translated in every language', () => {
  for (const code of ['not_a_gate', 'not_ready', 'not_an_alert', 'alert_card']) {
    assert.equal(reasonOf(code), code)
    for (const lang of ['en', 'fr', 'es']) assert.ok(messages[lang].orders.reason[code], `${lang} ${code}`)
  }
})

test('a rejected gate (blocked, unassigned) is not a new decision: only a comment is offered, never an unblock', () => {
  const o = buildOffice([], { ok: true, boards: [{ slug: 'p', tasks: [gate('t_aaaaaaa5', 'blocked', { gate: { name: 'plan', rejected: true }, blockReason: 'needs offline mode' })] }] }, NOW)
  const b = o.boards[0]
  assert.deepEqual([b.gates.length, b.rejectedGates.map(t => t.id)], [0, ['t_aaaaaaa5']])
  const [item] = inboxItems(o)
  assert.equal(item.rejectedGate, true)
  assert.equal(item.reason, 'needs offline mode')
  const orders = readFileSync(new URL('../../src/ui/Orders.jsx', import.meta.url), 'utf8')
  assert.match(orders, /item\.rejectedGate \? \(writes\.includes\('comment'\) \? \['comment'\] : \[\]\)/)
  for (const lang of ['en', 'fr', 'es']) assert.ok(messages[lang].ux.dec.gateRejected && messages[lang].orders.reason.rejected_gate)
})

test('a body longer than the limit says it was cut; a real plan-sized one is served whole', () => {
  const o = buildOffice([], { ok: true, boards: [{ slug: 'p', tasks: [
    gate('t_aaaaaaa1', 'ready', { gate: { name: 'plan', body: 'x'.repeat(4497) } }),
    gate('t_aaaaaaa2', 'ready', { gate: { name: 'plan', body: 'y', cut: true } })] }] }, NOW)
  const [a, b] = factoryItems(o)
  assert.equal(a.body.length, 4497)
  assert.equal(a.cut, false)
  assert.equal(b.cut, true)
  for (const lang of ['en', 'fr', 'es']) assert.ok(messages[lang].ux.dec.gateCut)
})

test('the new failure codes are known and translated', () => {
  for (const code of ['rejected_gate', 'triaged', 'not_done']) {
    assert.equal(reasonOf(code), code)
    for (const lang of ['en', 'fr', 'es']) assert.ok(messages[lang].orders.reason[code], `${lang} ${code}`)
  }
})

test('a factory alert born blocked is one row (the alert), never also a blocked card with Desbloquear', () => {
  const blockedAlert = (id, over = {}) => ({ id, title: '⚠ contador-agua: boom', status: 'blocked', assignee: null, createdAt: NOW / 1000 - 100, alert: true, alertBody: 'x', ...over })
  const o = buildOffice([], { ok: true, boards: [{ slug: 'factory', tasks: [blockedAlert('t_ccccccc1'), blockedAlert('t_ccccccc2', { acked: true })] }] }, NOW)
  const b = o.boards[0]
  assert.deepEqual(b.alerts.map(t => t.id), ['t_ccccccc1'])
  assert.deepEqual(b.blocked, [])                                  // neither the unread nor the read one is a blocked decision
  assert.deepEqual(inboxItems(o), [])
  assert.equal(topStats(o).decisions, 1)                           // the unread alert, once
  const items = factoryItems(o)
  assert.deepEqual(items.map(i => i.kind), ['alert'])
  assert.deepEqual(items.map(i => i.id), ['t_ccccccc1'])           // the row offers `ack_alert` only (Orders.jsx: kind 'alert'), no unblock
})
