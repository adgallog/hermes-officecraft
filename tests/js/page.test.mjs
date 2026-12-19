import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DRAWER_BELOW, bannerOf, bodyOf, drawerKeyCloses, pageModel, partialSources, partialView, soberOf, staleOf } from '../../src/core/page.js'
import { toHistory, toPartial } from '../../src/core/history.js'
import { messages } from '../../src/i18n/index.js'
import { readFileSync } from 'node:fs'
import { taskTag } from '../../src/core/hud.js'
import { labelOf } from '../../src/scene/labels.js'
import { PAGE_CSS } from '../../src/ui/pageStyles.js'

// ===== page =====
{
// The page's decisions as pure functions (src/core/page.js), tested by value under node.
// One discreet `role="status"` banner when /live keeps failing (errorUpdatedAt > dataUpdatedAt) and when a source is partial.
const OFFICE = { mode: 'full', agents: [], boards: [], ops: null }
const HIST = { ok: true, profiles: {}, boards: [] }

/* ---------- soberOf ---------- */
test('soberOf: the game shows only when it is on AND /history answered AND the office is complete', () => {
  assert.equal(soberOf(true, HIST, OFFICE), false)
  assert.equal(soberOf(false, HIST, OFFICE), true, 'game off')
  assert.equal(soberOf(true, null, OFFICE), true, 'no /history')
  assert.equal(soberOf(true, { ok: false }, OFFICE), true, 'history failed')
  assert.equal(soberOf(true, HIST, { ...OFFICE, mode: 'roster' }), true, 'roster-only office')
  assert.equal(soberOf(true, undefined, OFFICE), true)
})

test('drawerKeyCloses: only Escape, only while a narrow drawer is open', () => {
  assert.equal(drawerKeyCloses({ narrow: true, drawerOpen: true }, { key: 'Escape' }), true)
  assert.equal(drawerKeyCloses({ narrow: true, drawerOpen: true }, { key: 'Enter' }), false)
  assert.equal(drawerKeyCloses({ narrow: true, drawerOpen: false }, { key: 'Escape' }), false)
  assert.equal(drawerKeyCloses({ narrow: false, drawerOpen: true }, { key: 'Escape' }), false)
})

/* ---------- bodyOf / pageModel ---------- */
const base = { width: 1200, roster: { isLoading: false, isError: false, hasData: true }, deskCount: 3, gameOn: true, history: HIST, office: OFFICE, live: { data: { ok: true }, dataUpdatedAt: 1000, errorUpdatedAt: 0 } }
test('bodyOf: loading, unreachable (no reading at all), empty, office — a failure after a good read keeps the office', () => {
  assert.equal(bodyOf({ isLoading: true, isError: false, hasData: false, deskCount: 0 }), 'loading')
  assert.equal(bodyOf({ isLoading: true, isError: false, hasData: true, deskCount: 2 }), 'office', 'refetching with data is not loading')
  assert.equal(bodyOf({ isLoading: false, isError: true, hasData: false, deskCount: 0 }), 'unreachable')
  assert.equal(bodyOf({ isLoading: false, isError: true, hasData: true, deskCount: 2 }), 'office', 'an error after a good read keeps the office')
  assert.equal(bodyOf({ isLoading: false, isError: false, hasData: true, deskCount: 0 }), 'empty')
  assert.equal(bodyOf({ isLoading: false, isError: false, hasData: true, deskCount: 5 }), 'office')
})
test('pageModel: narrow up to NARROW_AT (DRAWER_BELOW is the first wide width), nothing narrow before the first measure', () => {
  assert.equal(DRAWER_BELOW, 701, 'the narrow layout goes up to 700 px of pane (NARROW_AT + 1)')
  assert.equal(pageModel(base).narrow, false)
  assert.equal(pageModel({ ...base, width: 700 }).narrow, true)
  assert.equal(pageModel({ ...base, width: 701 }).narrow, false)
  assert.equal(pageModel({ ...base, width: 0 }).narrow, false)
  for (const gone of ['panelOpen', 'autoFolded', 'listBeside']) assert.equal(gone in pageModel(base), false, `${gone}: the panel is a page of its own`)
})
test('pageModel: sober, game bar and body are decided together', () => {
  const m = pageModel(base)
  assert.deepEqual([m.sober, m.showGameBar, m.body], [false, true, 'office'])
  const sober = pageModel({ ...base, gameOn: false })
  assert.deepEqual([sober.sober, sober.showGameBar], [true, false])
  assert.equal(pageModel({ ...base, deskCount: 0 }).showGameBar, false, 'no desk, no game bar')
})

/* ---------- staleness ---------- */
test('staleOf: stale once a failure is newer than the last good reading, and only if there is a reading', () => {
  assert.equal(staleOf({ dataUpdatedAt: 1000, errorUpdatedAt: 2000 }), 1000, 'the banner says the time of the data')
  assert.equal(staleOf({ dataUpdatedAt: 2000, errorUpdatedAt: 1000 }), null, 'a later good reading clears it')
  assert.equal(staleOf({ dataUpdatedAt: 1000, errorUpdatedAt: 1000 }), null, 'strictly newer')
  assert.equal(staleOf({ dataUpdatedAt: 0, errorUpdatedAt: 5000 }), null, 'never read: nothing to call stale')
  assert.equal(staleOf({}), null)
  assert.equal(staleOf(null), null)
})

/* ---------- partial ---------- */
test('toPartial: the form of « partial » in the data contract — closed reasons, bounded, no text of an exception', () => {
  assert.deepEqual(toPartial([{ source: 'kanban:alpha', reason: 'locked' }, { source: 'profiles', reason: 'unreadable' }]), [{ source: 'kanban:alpha', reason: 'locked' }, { source: 'profiles', reason: 'unreadable' }])
  assert.deepEqual(toPartial([{ source: 'cron', reason: 'Traceback: /home/x/secret.db is not a database' }]), [{ source: 'cron', reason: 'unreadable' }], 'a reason outside the list is not repeated')
  assert.deepEqual(toPartial([{ source: '/home/x/secret.db', reason: 'missing' }, { source: '', reason: 'missing' }, null, 'x', { reason: 'missing' }]), [], 'a source that is not a name of the contract is dropped')
  assert.deepEqual(toPartial([{ source: 'ops', reason: 'missing' }, { source: 'ops', reason: 'missing' }]), [{ source: 'ops', reason: 'missing' }], 'no duplicate')
  assert.equal(toPartial(Array.from({ length: 100 }, (_, i) => ({ source: `kanban:b${i}`, reason: 'schema' }))).length, 60)
  assert.equal(toPartial(undefined), null, 'absent (older agent): no field, no chip')
  assert.equal(toPartial('x'), null)
  assert.deepEqual(toPartial([]), [])
})
test('toHistory keeps `partial` when the agent serves it, and has no such key when it does not', () => {
  const body = { ok: true, profiles: [], boards: [] }
  assert.equal('partial' in toHistory(body), false)
  assert.deepEqual(toHistory({ ...body, partial: [{ source: 'sessions:bot', reason: 'locked' }] }).partial, [{ source: 'sessions:bot', reason: 'locked' }])
})
test('partialSources: /live and /history are merged, one entry per source, sorted; absent field = nothing', () => {
  assert.deepEqual(partialSources(null, null), [])
  assert.deepEqual(partialSources({ ok: true }, { ok: true }), [])
  const live = { ok: true, partial: [{ source: 'kanban:beta', reason: 'locked' }] }
  const history = { ok: true, partial: [{ source: 'kanban:beta', reason: 'locked' }, { source: 'cron', reason: 'unreadable' }] }
  assert.deepEqual(partialSources(live, history).map(p => p.source), ['cron', 'kanban:beta'])
})
test('partialView: a source is split into its kind and name; an unknown kind is said as « a source »; a long list is cut', () => {
  const v = partialView([{ source: 'kanban:alpha', reason: 'locked' }, { source: 'gateway', reason: 'missing' }, { source: 'weird:thing', reason: 'schema' }], 5)
  assert.deepEqual(v.labels, [{ kind: 'kanban', name: 'alpha' }, { kind: 'gateway', name: '' }, { kind: 'unknown', name: '' }])
  assert.equal(v.more, 0)
  const many = partialView(Array.from({ length: 9 }, (_, i) => ({ source: `kanban:b${i}`, reason: 'locked' })), 4)
  assert.deepEqual([many.labels.length, many.more], [4, 5])
})

/* ---------- the banner ---------- */
test('bannerOf: one banner for both causes, none when everything is fine', () => {
  assert.equal(bannerOf({ live: { data: { ok: true }, dataUpdatedAt: 5, errorUpdatedAt: 0 }, history: HIST }), null)
  assert.deepEqual(bannerOf({ live: { data: { ok: true }, dataUpdatedAt: 5, errorUpdatedAt: 9 }, history: HIST }), { staleMs: 5, partial: { labels: [], more: 0 } })
  const both = bannerOf({ live: { data: { ok: true, partial: [{ source: 'ops', reason: 'unreadable' }] }, dataUpdatedAt: 5, errorUpdatedAt: 9 }, history: HIST })
  assert.deepEqual([both.staleMs, both.partial.labels.length], [5, 1])
  const partialOnly = bannerOf({ live: { data: { ok: true }, dataUpdatedAt: 5, errorUpdatedAt: 0 }, history: { ...HIST, partial: [{ source: 'profiles', reason: 'unreadable' }] } })
  assert.deepEqual([partialOnly.staleMs, partialOnly.partial.labels[0].kind], [null, 'profiles'])
  assert.equal(pageModel({ ...base, live: { data: { ok: true }, dataUpdatedAt: 5, errorUpdatedAt: 9 } }).banner.staleMs, 5)
  assert.equal(pageModel(base).banner, null)
})
test('the banner sentences exist in EN, FR, ES and carry the time / the sources', () => {
  for (const lang of ['en', 'fr', 'es']) {
    const b = messages[lang].banner
    assert.match(b.stale('14:32'), /14:32/, lang)
    assert.match(b.partial('x, y'), /x, y/, lang)
    for (const kind of ['kanban', 'profiles', 'sessions', 'gateway', 'ops', 'cron', 'unknown']) {
      assert.ok(typeof (typeof b.source[kind] === 'function' ? b.source[kind]('n') : b.source[kind]) === 'string', `${lang} ${kind}`)
    }
    assert.match(b.more(3), /3/)
  }
  assert.equal(messages.fr.banner.stale('14:32'), 'Données de 14:32 : l’actualisation échoue.')
})
}

// ===== page =====
{
// Defects seen in the real webapp and by mutation, each guarded here.
const NOW = 1_800_000_000_000

// the code of the card that went silent is guarded too
test('a silent agent\'s label says its name and the code of the card that went silent', () => {
  const quiet = { state: 'stale', name: 'qa', silentMs: 3_600_000, running: [{ title: 'TEST5 — matrix', startedMs: NOW - 7_200_000 }] }
  assert.deepEqual(labelOf(quiet, taskTag(quiet, NOW)), { name: 'qa', code: 'TEST5' })
  const bare = { state: 'stale', name: 'qa', silentMs: 3_600_000, running: [] }
  assert.deepEqual(labelOf(bare, taskTag(bare, NOW)), { name: 'qa', code: '' })
})

// the real webapp, host sidebar open: header 732 px (1024 window) and 988 px (1280 window); the full badge (level bar, trophies, streak) needed 764 and 1007 px, the gear was cut.
// The streak used to leave first; now the badge is ONE compact segment under 1500 px of pane (the streak, the level name and the bar exist only in the wide badge).
test('the streak, the level bar and the captions exist only in the wide badge (from 1500 px); under it the badge is one compact segment', async () => {
  const { PAGE_CSS } = await import('../../src/ui/pageStyles.js')
  const hdr = readFileSync(new URL('../../src/ui/PageHeader.jsx', import.meta.url), 'utf8')
  assert.match(hdr, /className="ux-gs wide" data-game data-streak=\{streak\}/)
  assert.match(hdr, /className="ux-gs lvl wide"/)
  assert.match(hdr, /className="ux-gs wide" data-game data-trophy-count/)
  assert.match(hdr, /className="ux-gs cmp" data-game data-badge-compact/)
  assert.match(PAGE_CSS, /\.ux-gs\.wide\{display:none\}/, 'folded by default')
  const wide = PAGE_CSS.match(/@container ux \(min-width: 1500px\)\{([\s\S]*?)\n\}/)[1]
  assert.match(wide, /\.ux-gs\.cmp\{display:none\}/)
  assert.match(wide, /\.ux-gs\.wide\{display:inline-flex\}/)
  assert.ok(!/ux-gs\[data-streak\]/.test(PAGE_CSS), 'no container rule is needed to fold the streak any more')
})

// AX tree of the real webapp: under 1180 px of pane the word « All » is hidden by the container query, the button kept no name
test('the « All » filter of the dock keeps an accessible name when its word is folded', () => {
  const dock = readFileSync(new URL('../../src/ui/ProjectDock.jsx', import.meta.url), 'utf8')
  assert.match(dock, /className="ux-pj all"[^>]*aria-label=\{t\('ux\.dock\.all'\)\}/)
})
}

// ===== page =====
{
// Bugs reproduced in the real webapp, each kept as a test that fails without its fix.
//    (1)  1024 px window, panel open, an agent selected: the stage is 390 px wide (the scene falls back to the list) but the dock only wraps
//         under 700 px of PAGE width. The selected-agent bar (313 px, never shrinks) took the row and squeezed the project chips to
//         45 px: every project name was clipped to nothing (measured: name width 0 on all, `scrollWidth > clientWidth`). With 30 agents
//         and 8 boards the bar also sat on top of a chip. The dock now wraps by itself, whatever the page width.
/** The declarations of the FIRST top-level rule of `selector` (the base rule, not the ones inside a container query). */
const base = selector => {
  const re = new RegExp(`(?:^|\\n)${selector.replace(/[.[\]]/g, '\\$&')}\\{([^}]*)\\}`)
  const m = PAGE_CSS.match(re)
  assert.ok(m, `a base rule for ${selector}`)
  return m[1]
}

// The dock used to wrap (the selected-agent block took a second row and the room above lost 40 px at the click). It is now one row of a
// fixed height whatever the selection: the chips scroll, the selection is a block that never wraps.
test('the dock has a fixed height and never wraps: selecting an agent cannot move the room', () => {
  const dock = base('.ux-dock')
  assert.match(dock, /flex-wrap:nowrap/, 'one row')
  assert.match(dock, /height:48px/, 'a fixed height (a 32 px button + 2 x 8 px of padding; the rule is an inset shadow)')
  const chips = base('.ux-dk-l')
  assert.match(chips, /flex:1 1 0/, 'the chips take what the selection leaves')
  assert.match(chips, /flex-wrap:nowrap;[^}]*overflow-x:auto/, 'and scroll when they are too many')
  assert.match(base('.ux-pj'), /flex:0 0 auto/, 'a chip never shrinks (its name is cut by nothing: the row scrolls)')
  assert.match(base('.ux-sel'), /flex-wrap:nowrap/, 'the selection block stays on the row')
  assert.match(PAGE_CSS, /\.ux-dk-l\[data-compact\] \.ux-pj \.n\{display:none\}/, 'the count goes first')
  assert.match(PAGE_CSS, /\.ux-dk-l\[data-over\]\{[^}]*mask-image/, 'then the row scrolls and fades')
  const narrow = PAGE_CSS.match(/@container ux \(max-width: 700px\)\{([\s\S]*?)\n\}/)[1]
  assert.match(narrow, /\.ux-dock\{[^}]*height:80px/, 'a narrow pane: two rows of 28 px, always')
})

test('fitDockRow: the counts go first, then the row scrolls and fades; a row that fits again gets its counts back', async () => {
  const { fitDockRow } = await import('../../src/core/dock.js')
  // a fake row: `full` px of content with the counts, `compact` px without them, `room` px of room
  const row = (full, compact, room) => {
    const attrs = new Set()
    return { attrs, clientWidth: room, get scrollWidth() { return attrs.has('data-compact') ? compact : full }, setAttribute: k => attrs.add(k), removeAttribute: k => attrs.delete(k) }
  }
  const a = row(400, 300, 500)
  assert.equal(fitDockRow(a), 'full'); assert.deepEqual([...a.attrs], [])
  const b = row(600, 450, 500)
  assert.equal(fitDockRow(b), 'compact'); assert.deepEqual([...b.attrs], ['data-compact'])
  const c = row(900, 700, 500)
  assert.equal(fitDockRow(c), 'over'); assert.deepEqual([...c.attrs].sort(), ['data-compact', 'data-over'])
  c.clientWidth = 1000   // the selection left the row (panel shown again): measured anew, the counts come back
  assert.equal(fitDockRow(c), 'full'); assert.deepEqual([...c.attrs], [])
  assert.equal(fitDockRow(row(501, 300, 500)), 'full', '1 px of rounding is not an overflow')
  assert.match(readFileSync(new URL('../../src/ui/ProjectDock.jsx', import.meta.url), 'utf8'), /fitDockRow\(el\)/, 'the dock uses it')
})

test('the dock keeps its row: the selected agent is described once and links to the panel, the legend is a named button', () => {
  const dock = readFileSync(new URL('../../src/ui/ProjectDock.jsx', import.meta.url), 'utf8')
  assert.match(dock, /\{picked \? \(/, 'the block of the selected agent shows whenever an agent is selected')
  assert.match(dock, /data-selected-panel onClick=\{onPanel\}>\{t\('ux\.dock\.panel'\)\}/, 'and offers « View in Panel »')
  assert.match(dock, /\{t\('insp\.open'\)\}/, 'its button says « Open session », like the sheet')
  assert.doesNotMatch(dock, /ux\.dock\.hint/, 'no hint line that comes and goes')
  const page = readFileSync(new URL('../../src/ui/OfficePage.jsx', import.meta.url), 'utf8')
  assert.match(page, /onPanel=\{replayOn \? null : \(\) => goPanel\('agent', picked\.name\)\}/)
  const legend = readFileSync(new URL('../../src/ui/Legend.jsx', import.meta.url), 'utf8')
  assert.match(legend, /<span>\{t\('legend\.button'\)\}<\/span><\/button>/, 'the legend button carries its word')
  assert.doesNotMatch(legend, />\?<\/button>/, 'the « ? » is the sign of a field help, not of the scene')
  for (const code of ['en', 'fr', 'es']) assert.ok(messages[code].legend.button.length > 3, code)
  assert.equal(messages.fr.insp.open, 'Ouvrir la session')
})

//    (2)  Agent tab, 380 px, a board with a long name (names are never short): the row « [project] [card code] [Decide] » did not wrap and
//         its box clips (`overflow:hidden`): measured 235 px of content in 222, the « Decide » link, the ACTION of the row, was cut off.
test('the waiting-decisions row of the Agent tab never clips its « Decide » button: the text beside it gives way (project chip and title are cut with an ellipsis)', () => {
  const tab = readFileSync(new URL('../../src/ui/AgentTab.jsx', import.meta.url), 'utf8')
  assert.ok(tab.split('\n').some(l => l.includes('key={`${w.board}/${w.id}`}') && l.includes('ux-ag-wr')), 'the row of a waiting decision')
  const css = PAGE_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\.ux-ag-wr\{display:flex;[^}]*\}/)
  assert.match(css, /\.ux-ag-wr \.tx\{[^}]*flex:1 1 auto;min-width:0/, 'the text column shrinks')
  assert.match(css, /\.ux-ag-wt\{[^}]*overflow:hidden;text-overflow:ellipsis;white-space:nowrap/, 'the title is one line with an ellipsis')
  assert.match(css, /\.ux-b\{[^}]*flex:0 0 auto/, 'a button keeps its size')
})

//    (3)  Settings → General → Motion « Reduced »: the scene and the dialogs stop moving, but the page of the redesign only answered to the
//         OS `prefers-reduced-motion`. Measured in the real webapp with the setting on « Reduced »: the working-pill dot (`ux-pulse`, an
//         infinite 2 s animation) kept running, and so did every transition of the header, tabs and dock.
test('the Motion setting « Reduced » stops the animations of the page, not only the OS preference', async () => {
  const page = readFileSync(new URL('../../src/ui/OfficePage.jsx', import.meta.url), 'utf8')
  assert.match(page, /className="ux"[^>]*data-motion=\{motionPref\}/, 'the page root carries the motion preference')
  const rule = PAGE_CSS.match(/\.ux\[data-motion="reduced"\] \*[^{]*\{([^}]*)\}/)
  assert.ok(rule, 'a rule for the page under the Reduced setting')
  assert.match(rule[1], /animation:none!important/)
  assert.match(rule[1], /transition:none!important/)
})
}
