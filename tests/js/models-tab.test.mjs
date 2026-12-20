import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { stripComments } from '../../dev/check.mjs'
import {
  NO_FILTER, bucketOf, barSegments, clockText, coarseText, expiredKeys, filterModels, groupByProvider, highlight, isProblem, localShare, modelsOn, percent,
  quotaNotes, remainingMs, remainingText, ringFraction, rolesOf, shareLevel, sortAgents, summarize, toModelsView, toneOf, visibleAgents
} from '../../src/core/modelsTab.js'
import { MODELS_TAB, TABS, isTab, tabsFor } from '../../src/core/tabs.js'
import { messages } from '../../src/i18n/index.js'
import { MODELS_CSS } from '../../src/ui/modelsStyles.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const NOW = Date.UTC(2026, 11, 20, 13, 0, 0)
const iso = ms => new Date(ms).toISOString()
const model = (id, status, over = {}) => ({ id, provider: id.split(':')[0], label: id.split(/[/:]/).filter(x => x !== 'free').pop(), roles: ['coding'], status, reason: 'x', until: null, today_ok: 1, today_fail: 0, ...over })
const raw = {
  ok: true, configured: true, generated_at: iso(NOW), router: { up: true, url: 'http://127.0.0.1:8800' }, window_hours: 24,
  providers: [
    { id: 'openrouter', local: false, limits: { rpm: 20, rpd: 1000 }, used_today: 37, resets_at: iso(NOW + 11 * 3600_000), status: 'available', until: null },
    { id: 'nvidia', local: false, limits: { rpm: 40, rpd: null }, used_today: 3, resets_at: null, status: 'available', until: null },
    { id: 'ollama', local: true, limits: { rpm: null, rpd: null }, used_today: 0, resets_at: null, status: 'available', until: null }
  ],
  models: [
    model('openrouter:a/alpha:free', 'available', { roles: ['coding', 'review'], free: true, context: 262144, tools: true }),
    model('openrouter:b/beta:free', 'busy', { until: iso(NOW + 20_000), roles: ['review'] }),
    model('nvidia:n/gamma', 'exhausted', { until: iso(NOW + 3600_000) }),
    model('nvidia:n/delta', 'degraded', { until: iso(NOW + 1800_000) }),
    model('groq:eps', 'no_key'),
    model('ollama:local1', 'local', { roles: ['coding', 'review'] }),
    { id: '', status: 'available' }
  ],
  agents: [
    { name: 'mole', animal: 'Mole', role: 'coding', current_model: 'openrouter:a/alpha:free', last_ok_at: iso(NOW - 60_000), ollama_share: 0.25, window: [{ model: 'openrouter:a/alpha:free', ok: 6, fail: 1 }, { model: 'ollama:local1', ok: 2, fail: 0 }] },
    { name: 'owl', role: 'review', current_model: 'ollama:local1', window: [{ model: 'ollama:local1', ok: 4, fail: 0 }] },
    { name: 'peacock', role: 'writing', current_model: 'nvidia:n/gamma', window: [] }
  ]
}
const view = toModelsView(raw)

test('the tab is offered only when the agent half announces the models read', () => {
  assert.equal(modelsOn({ present: true, reads: ['live', 'models'] }), true)
  assert.equal(modelsOn({ present: true, reads: ['live'] }), false)
  assert.equal(modelsOn({ present: false, reads: ['models'] }), false)
  assert.equal(modelsOn(undefined), false)
})

test('the models tab comes after the factory and the designs', () => {
  assert.deepEqual([...tabsFor(false, false, false)], [...TABS])
  assert.deepEqual([...tabsFor(true, true, true)], [...TABS, 'factory', 'designs', MODELS_TAB])
  assert.deepEqual([...tabsFor(false, false, true)], [...TABS, MODELS_TAB])
  assert.ok(isTab('models') && !isTab('model'))
  assert.match(src('src/ui/SidePanel.jsx'), /tabsFor\(Boolean\(factory\), Boolean\(designs\), Boolean\(models\)\)/)
  assert.match(src('src/ui/PanelPage.jsx'), /modelsOn\(health\.data\)/)
  assert.match(src('src/ui/PanelPage.jsx'), /enabled: hasModels && tab === 'models'/, 'nothing is read unless the tab is shown')
})

test('toModelsView cleans the answer and keeps « not configured » and « failed » apart', () => {
  assert.deepEqual([toModelsView({ ok: true, configured: false }).ok, toModelsView({ ok: true, configured: false }).configured], [true, false])
  assert.deepEqual(toModelsView({ ok: false, configured: true, reason: 'OperationalError' }), { ok: false, configured: true, reason: 'OperationalError' })
  assert.equal(toModelsView(null).ok, false)
  assert.equal(view.ok && view.routerUp, true)
  assert.equal(view.models.length, 6, 'a model with no id is dropped')
  const a = view.models[0]
  assert.deepEqual([a.tone, a.untilMs, a.context, a.free, a.tools, a.vision], ['ok', null, 262144, true, true, null])
  assert.equal(view.models[1].untilMs, NOW + 20_000)
  assert.equal(toModelsView({ ...raw, models: [model('x:y', 'weird')] }).models[0].status, 'down', 'a status the page does not know is « no data », never « available »')
  assert.equal(view.providers[0].resetsAtMs, NOW + 11 * 3600_000)
  assert.equal(toModelsView({ ...raw, router: { up: false } }).routerUp, false)
})

test('statuses: colour tones, the four buckets and what counts as a problem', () => {
  assert.deepEqual(['available', 'local', 'busy', 'cooling', 'exhausted', 'degraded', 'no_key', 'disabled', 'down'].map(toneOf), ['ok', 'ok', 'warn', 'warn', 'bad', 'deg', 'off', 'off', 'off'])
  assert.deepEqual(['available', 'local', 'busy', 'cooling', 'exhausted', 'degraded', 'disabled', 'down', 'no_key'].map(bucketOf), ['available', 'available', 'busy', 'busy', 'exhausted', 'down', 'down', 'down', 'off'])
  assert.deepEqual(['available', 'busy', 'exhausted', 'degraded', 'no_key'].map(isProblem), [false, true, true, true, false], 'no key is not a fault')
  assert.deepEqual(summarize(view.models), { available: 2, busy: 1, exhausted: 1, down: 1, off: 1 })
})

test('grouping by provider keeps the providers\' order, drops empty ones and appends unknown ones', () => {
  const g = groupByProvider(view.models, view.providers)
  assert.deepEqual(g.map(x => [x.id, x.label, x.models.length]), [['openrouter', 'OpenRouter', 2], ['nvidia', 'NVIDIA', 2], ['ollama', 'Local', 1], ['groq', 'Groq', 1]])
  assert.equal(g[0].provider.rpd, 1000)
  assert.equal(g[3].provider, null)
})

test('filters: role, status bucket and « only problems » combine', () => {
  const ids = f => filterModels(view.models, { ...NO_FILTER, ...f }).map(m => m.label)
  assert.equal(ids({}).length, 6)
  assert.deepEqual(ids({ role: 'review' }), ['alpha', 'beta', 'local1'])
  assert.deepEqual(ids({ bucket: 'exhausted' }), ['gamma'])
  assert.deepEqual(ids({ problems: true }), ['beta', 'gamma', 'delta'])
  assert.deepEqual(ids({ problems: true, role: 'review' }), ['beta'])
  assert.deepEqual(rolesOf(view.models, view.agents), ['coding', 'review', 'writing'])
  const byId = new Map(view.models.map(m => [m.id, m]))
  const names = f => visibleAgents(view.agents, byId, { ...NO_FILTER, ...f }).map(a => a.name)
  assert.deepEqual(names({}), ['mole', 'owl', 'peacock'])
  assert.deepEqual(names({ role: 'review' }), ['owl'])
  assert.deepEqual(names({ problems: true }), ['mole', 'peacock'], 'mole had a failure, peacock\'s model is out of quota')
  assert.deepEqual(names({ bucket: 'exhausted' }), ['peacock'])
  assert.deepEqual(sortAgents(view.agents).map(a => a.name), ['mole', 'owl', 'peacock'], 'most work first, then by name')
})

test('highlighting: a model picks the agents that used it, an agent picks its models, nothing picked dims nothing', () => {
  const off = highlight(null, view.agents)
  assert.equal(off.on, false)
  const m = highlight({ kind: 'model', id: 'ollama:local1' }, view.agents)
  assert.deepEqual([m.on, [...m.agents].sort(), [...m.models]], [true, ['mole', 'owl'], ['ollama:local1']])
  const unused = highlight({ kind: 'model', id: 'nvidia:n/gamma' }, view.agents)
  assert.deepEqual([...unused.agents], ['peacock'], 'its current model counts as used')
  const a = highlight({ kind: 'agent', id: 'mole' }, view.agents)
  assert.deepEqual([[...a.agents], [...a.models].sort()], [['mole'], ['ollama:local1', 'openrouter:a/alpha:free']])
  assert.deepEqual([...highlight({ kind: 'agent', id: 'ghost' }, view.agents).models], [])
})

test('the local share of an agent and its warning above 20 %', () => {
  const isLocal = id => id.startsWith('ollama:')
  assert.equal(localShare(view.agents[0].window, isLocal), 0.25)
  assert.equal(localShare([], isLocal), 0)
  assert.equal(localShare([{ model: 'ollama:x', ok: 0, fail: 5 }], isLocal), 0, 'failures are not work')
  assert.deepEqual([0, 0.2, 0.21, 1].map(shareLevel), ['ok', 'ok', 'warn', 'warn'])
  assert.equal(percent(1 / 3), 33)
})

test('the stacked bar: ok segments then one for the failures, adding up to 100 %', () => {
  const segs = barSegments(view.agents[0].window)
  assert.deepEqual(segs.map(s => [s.kind, s.n]), [['ok', 6], ['ok', 2], ['fail', 1]])
  assert.ok(Math.abs(segs.reduce((n, s) => n + s.pct, 0) - 100) < 1e-9)
  assert.deepEqual(barSegments([]), [])
  assert.deepEqual(barSegments([{ model: 'a', ok: 0, fail: 0 }]), [])
})

test('the countdown text: seconds, minutes and seconds, hours and minutes, days', () => {
  assert.equal(remainingText(45_000), '45 s')
  assert.equal(remainingText(60_000), '1 min')
  assert.equal(remainingText(277_000), '4 min 37 s')
  assert.equal(remainingText(3_600_000), '1 h')
  assert.equal(remainingText((6 * 3600 + 12 * 60) * 1000), '6 h 12 min')
  assert.equal(remainingText((27 * 3600) * 1000), '1 d 3 h')
  assert.equal(remainingText(48 * 3600_000), '2 d')
  assert.equal(remainingText(500), '1 s', 'a started second counts as one')
  assert.equal(remainingText(0), '')
  assert.equal(remainingText(-5), '')
  assert.equal(remainingText(null), '')
  assert.equal(remainingText(90_000, { d: 'j', h: 'h', min: 'min', s: 's' }), '1 min 30 s')
  assert.equal(remainingText((25 * 3600) * 1000, { d: 'j', h: 'h', min: 'min', s: 's' }), '1 j 1 h')
})

test('the screen reader\'s text changes once a minute, not every second', () => {
  assert.equal(coarseText(277_000), coarseText(281_000), '4 min 37 s and 4 min 41 s both say 5 min')
  assert.equal(coarseText(277_000), '5 min')
  assert.equal(coarseText(30_000), '30 s')
  assert.equal(coarseText(0), '')
})

test('the clock text: today, tomorrow, or the date', () => {
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime()
  const words = { today: 'hoy', tomorrow: 'mañana' }
  assert.equal(clockText(at(20, 19), at(20, 13), words), 'hoy 19:00')
  assert.equal(clockText(at(21, 0), at(20, 13), words), 'mañana 00:00')
  assert.equal(clockText(at(21, 19, 5), at(20, 23, 59), words), 'mañana 19:05')
  assert.equal(clockText(at(23, 8), at(20, 13), words), '23/12 08:00')
  assert.equal(clockText(null, at(20, 13), words), '')
})

test('remaining time and the ring', () => {
  assert.equal(remainingMs(NOW + 5000, NOW), 5000)
  assert.equal(remainingMs(NOW - 5000, NOW), 0)
  assert.equal(remainingMs(null, NOW), null)
  assert.equal(ringFraction('busy', NOW + 30_000, NOW), 0.5)
  assert.equal(ringFraction('busy', NOW + 90_000, NOW), 1, 'never beyond a full ring')
  assert.equal(ringFraction('exhausted', NOW + 12 * 3600_000, NOW), 0.5)
  assert.equal(ringFraction('degraded', NOW + 900_000, NOW), 0.5)
  assert.equal(ringFraction('busy', null, NOW), 0)
})

test('a countdown that ran out asks for a new read once', () => {
  const items = [...view.models, ...view.providers]
  assert.deepEqual(expiredKeys(items, NOW), [], 'nothing has run out yet')
  const seen = new Set()
  const later = expiredKeys(items, NOW + 30_000, seen)
  assert.deepEqual(later, [`openrouter:b/beta:free@${NOW + 20_000}`])
  for (const k of later) seen.add(k)
  assert.deepEqual(expiredKeys(items, NOW + 31_000, seen), [], 'asked once for each')
})

test('the free tier note', () => {
  assert.deepEqual(quotaNotes(view.providers), [{ id: 'openrouter', label: 'OpenRouter', used: 37, limit: 1000, resetsAtMs: NOW + 11 * 3600_000, full: false }])
  assert.equal(quotaNotes([{ ...view.providers[0], usedToday: 1000 }])[0].full, true)
})

test('the three languages carry the tab\'s words, with the same shape', () => {
  for (const code of ['es', 'en', 'fr']) {
    const m = messages[code].ux.mod
    assert.ok(messages[code].ux.tab.models)
    for (const s of ['available', 'local', 'busy', 'cooling', 'exhausted', 'degraded', 'no_key', 'disabled', 'down']) assert.ok(m.status[s], `${code} status ${s}`)
    for (const u of ['d', 'h', 'min', 's']) assert.ok(m.unit[u])
    assert.match(m.today(24, 3), /24 ✓.*3 ✗/)
    assert.match(m.backIn('4 min 37 s'), /4 min 37 s/)
  }
  assert.equal(messages.es.ux.mod.routerDown, 'El router de la Fábrica no responde')
  assert.match(messages.es.ux.mod.quota('OpenRouter', '37 / 1000'), /OpenRouter gratis: 37 \/ 1000 hoy/)
})

test('the stylesheet: theme variables only, a status colour per tone, the grid of 4 px', () => {
  assert.deepEqual(stripComments(MODELS_CSS).match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? [], [])
  for (const tone of ['ok', 'warn', 'bad', 'deg', 'off']) assert.match(MODELS_CSS, new RegExp(`data-tone="${tone}"\\]\\{--tone:`))
  const off = []
  for (const m of MODELS_CSS.matchAll(/(?:^|[;{])\s*(?:margin|padding|gap|row-gap|column-gap|min-height|height)\s*:\s*([^;}]+)/g)) {
    for (const v of m[1].matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
      const n = Math.abs(Number(v[1]))
      if (n > 2 && n % 4 !== 0) off.push(`${m[0].trim()} -> ${v[0]}`)
    }
  }
  assert.deepEqual(off, [], 'every spacing is a multiple of 4 px (hairlines excepted)')
})

test('the tab\'s buttons and countdowns are announced properly', () => {
  const ui = src('src/ui/ModelsTab.jsx')
  assert.match(ui, /aria-pressed=\{filter\.problems\}/)
  assert.match(ui, /aria-pressed=\{filter\.bucket === b\}/)
  assert.match(ui, /role="timer" aria-live="off" aria-label=/, 'the countdown is not announced each second')
  assert.match(ui, /<button type="button" className="oc-md"/)
  assert.doesNotMatch(src('src/ui/ModelsTab.jsx'), /\bfetch\(|setInterval\([^)]*refetch/, 'the clock ticks, the data does not')
})

test('« no factory » is an answer with empty lists, never a missing field the tab would trip on', () => {
  const off = toModelsView({ ok: true, configured: false })
  assert.deepEqual([off.ok, off.configured, off.routerUp, off.providers, off.models, off.agents], [true, false, false, [], [], []])
  assert.deepEqual(summarize(off.models), { available: 0, busy: 0, exhausted: 0, down: 0, off: 0 })
  const ui = src('src/ui/ModelsTab.jsx')
  assert.match(ui, /if \(!data\?\.configured\) return/, 'the expiry effect does nothing without a factory')
  assert.match(ui, /const down = live && !data\.routerUp/, 'no router-down banner for « no factory »')
  assert.match(ui, /data-mod-nofactory/)
  for (const code of ['es', 'en', 'fr']) assert.ok(messages[code].ux.mod.noFactory)
})

test('a hidden window does not read again; a countdown at 0 says it is checking, then pending', () => {
  const ui = src('src/ui/ModelsTab.jsx')
  assert.match(ui, /document\.visibilityState === 'hidden'\) return/)
  assert.match(ui, /fetching \? t\('ux\.mod\.checking'\) : t\('ux\.mod\.pending'\)/)
  assert.doesNotMatch(ui, /ux\.mod\.again/, 'it never claims « available again » by itself')
  for (const code of ['es', 'en', 'fr']) assert.ok(messages[code].ux.mod.checking && messages[code].ux.mod.pending)
})
