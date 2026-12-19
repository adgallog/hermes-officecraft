import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

import { stripComments } from '../../dev/check.mjs'
import {
  CANCEL_PHRASE, IMAGE_URL, PREVIEW_CSP, VIEWPORT, addFeedback, colorValue, defaultProduct, designGateCount, designsOn, filterMockups, frameProps, gateItem, gatePanel, gatePhase,
  isTokensFile, mdBlocks, mdInline, neighbour, parseTokensCss, parseTokensJson, platformCounts, previewDoc, scaleFor, startFilter, toDesignFile, toDesigns
} from '../../src/core/designs.js'
import { BAR, DESIGNS_TAB, FACTORY_TAB, TABS, barFor, isTab, tabsFor } from '../../src/core/tabs.js'
import { messages } from '../../src/i18n/index.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const file = (path, extra = {}) => ({ path, name: path.split('/').pop(), size: 100, mtime: 1_800_000_000, ...extra })
const raw = {
  ok: true,
  configured: true,
  at: 1_800_000_000,
  products: [
    {
      slug: 'cae-la-noche', name: 'Cae la Noche', board: 'cae-la-noche', status: 'active', platforms: ['desktop', 'tv'], truncated: false,
      gate: { id: 't_ad47983f', board: 'cae-la-noche', name: 'design', status: 'ready', ready: true, wait: false, rejected: false, body: 'The design\n\n\n\nsee design/index.html', cut: false, comments: [{ author: 'parrot', body: 'ready', at: 1_800_000_000 }] },
      files: {
        mockups: [file('design/mockups/home-mobile.html', { screen: 'home', platform: 'mobile' }), file('design/mockups/home-desktop.html', { screen: 'home', platform: 'desktop' }), file('design/mockups/settings-desktop.html', { screen: 'settings', platform: 'desktop' }), file('design/mockups/odd.html', { screen: 'odd', platform: null })],
        gallery: [file('design/index.html')],
        wireframes: [file('design/wireframes.html')],
        assets: [file('design/tray/tray-idle.svg'), file('../etc/passwd'), file('/abs/x.svg'), file('design/../../x.svg'), file('design\\x.svg'), file('src/x.svg')],
        docs: [file('docs/design/FLOWS.md'), file('docs/design/tokens.css')]
      }
    },
    { slug: 'contador-agua', name: 'Contador', board: 'contador-agua', status: 'cancelled', platforms: [], gate: { id: 't_1', board: 'contador-agua', status: 'blocked', ready: false, body: 'must not show' }, files: { mockups: [], gallery: [], wireframes: [file('design/wireframes.html')], assets: [], docs: [] } }
  ]
}

test('the tab is offered only when the agent half announces the designs read', () => {
  assert.equal(designsOn({ present: true, reads: ['live', 'factory', 'designs'] }), true)
  assert.equal(designsOn({ present: true, reads: ['live', 'factory'] }), false)
  assert.equal(designsOn({ present: false, reads: ['designs'] }), false)
  assert.equal(designsOn(undefined), false)
  assert.deepEqual([...tabsFor(false, false)], [...TABS])
  assert.deepEqual([...tabsFor(true, true)], [...TABS, FACTORY_TAB, DESIGNS_TAB], 'next to the factory tab')
  assert.deepEqual([...barFor(true, true)], [...BAR, FACTORY_TAB, DESIGNS_TAB])
  assert.deepEqual([...barFor(false, false)], [...BAR])
  assert.ok(isTab('designs') && !isTab('nope'))
})

test('the page draws no designs tab and reads nothing unless a factory is configured and the tab is shown', () => {
  const panel = src('src/ui/SidePanel.jsx')
  assert.match(panel, /tabsFor\(Boolean\(factory\), Boolean\(designs\)\)/)
  assert.match(panel, /tab === 'designs'/)
  const page = src('src/ui/OfficePage.jsx')
  assert.match(page, /const designs = hasDesigns \? \{/)
  assert.match(page, /enabled: hasDesigns && tab === 'designs'/, 'nothing is read while the tab is not shown')
  assert.match(page, /designs=\{hasDesigns\}/)
  assert.match(src('src/ui/TabBar.jsx'), /barFor\(factory, designs\)/)
})

test('toDesigns keeps the groups, drops platforms and paths it does not serve, and tells failures from "no factory"', () => {
  assert.deepEqual(toDesigns({ ok: true, configured: false }), { ok: true, configured: false })
  assert.deepEqual(toDesigns({ ok: false, configured: true, reason: 'OperationalError' }), { ok: false, configured: true, reason: 'OperationalError' })
  assert.equal(toDesigns(null).ok, false)
  const d = toDesigns(raw)
  const cae = d.products[0]
  assert.deepEqual(cae.platforms, ['desktop'], 'a platform that is not mobile / desktop is dropped')
  assert.deepEqual(cae.files.assets.map(f => f.path), ['design/tray/tray-idle.svg'], 'paths that climb, are absolute, use a backslash or leave design / docs/design are dropped')
  assert.equal(cae.total, 4 + 1 + 1 + 1 + 2)
  assert.equal(cae.gate.ready, true)
  assert.equal(cae.gate.body, 'The design\n\nsee design/index.html')
  assert.equal(d.products[1].gate.body, '', 'the text of a gate that is not ready is never shown')
  assert.equal(d.products[1].gate.rejected, true)
})

test('the mockups are filtered by platform and counted; the first product is the one whose gate is ready', () => {
  const d = toDesigns(raw)
  const m = d.products[0].files.mockups
  assert.deepEqual(filterMockups(m, 'mobile').map(x => x.screen), ['home'])
  assert.deepEqual(filterMockups(m, 'desktop').map(x => x.path), ['design/mockups/home-desktop.html', 'design/mockups/settings-desktop.html'])
  assert.equal(filterMockups(m, 'all').length, 4, 'a mockup with no platform shows under « all » only')
  assert.deepEqual(platformCounts(m), { mobile: 1, desktop: 2, all: 4 })
  assert.equal(startFilter(d.products[0]), 'all')
  assert.equal(startFilter({ files: { mockups: [m[1]] } }), 'desktop')
  assert.equal(startFilter({ files: { mockups: [m[0]] } }), 'mobile')
  assert.equal(defaultProduct([d.products[1], d.products[0]]).slug, 'cae-la-noche')
  assert.equal(defaultProduct([]), null)
  assert.equal(neighbour(4, 3, 1), 0)
  assert.equal(neighbour(4, 0, -1), 3)
})

test('a mockup frame is always sandbox="" (no allow-scripts, no allow-same-origin) at its platform viewport', () => {
  for (const platform of ['mobile', 'desktop', undefined, 'tv', '__proto__']) {
    for (const html of ['<p>x</p>', '<script>alert(1)</script>', '', null, undefined, '<iframe sandbox="allow-scripts allow-same-origin" srcdoc="x"></iframe>']) {
      const p = frameProps(html, platform, 0.5, 'T')
      assert.strictEqual(p.sandbox, '')
      assert.equal(typeof p.srcDoc, 'string')
      assert.equal(p.style.pointerEvents, 'none')
      assert.equal(p.referrerPolicy, 'no-referrer')
    }
  }
  assert.deepEqual([frameProps('', 'mobile', 1).width, frameProps('', 'mobile', 1).height], [390, 844])
  assert.deepEqual([frameProps('', 'desktop', 1).width, frameProps('', 'desktop', 1).height], [1280, 800])
  assert.deepEqual(VIEWPORT.mobile, { w: 390, h: 844 })
  assert.equal(scaleFor('mobile', 195), 0.5)
  assert.equal(scaleFor('desktop', 320), 0.25)
})

test('no source ever sets an iframe sandbox other than the empty one, nor puts a file in the DOM as markup', () => {
  const files = ['src/core/designs.js', ...readdirSync(new URL('../../src/ui', import.meta.url)).filter(f => /^Design.*\.jsx$/.test(f)).map(f => `src/ui/${f}`)]
  assert.ok(files.length >= 4)
  for (const f of files) {
    const code = stripComments(src(f))
    assert.doesNotMatch(code, /allow-scripts|allow-same-origin|allow-forms|allow-popups|allow-top-navigation/, f)
    assert.doesNotMatch(code, /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|eval\(|new Function/, f)
    for (const m of code.matchAll(/sandbox\s*[:=]\s*([^,}\s]+)/g)) assert.match(m[1], /^(?:''|"")$/, `${f}: sandbox must be the empty string`)
  }
  assert.match(src('src/ui/DesignMockups.jsx'), /<iframe \{\.\.\.frameProps\(/)
})

test('the preview document starts with our doctype and policy, before any markup of the file, whatever the file does', () => {
  const META = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`
  const evil = [
    '<!-- <head> --><html><head></head><body>x</body></html>',
    '<img src="http://evil.example/b"><html><head><title>t</title></head><body>x</body></html>',
    '<html><body title="<head>">x</body></html>',
    '<!doctype html><html><head><meta charset="utf-8"><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example/"></head><body>hi</body></html>',
    '\uFEFF  <!DOCTYPE html PUBLIC "x"><p>bare</p>',
    '<p>bare</p>',
    ''
  ]
  for (const html of evil) {
    const doc = previewDoc(html)
    assert.ok(doc.startsWith(`<!doctype html>${META}`), html)
    assert.equal(doc.indexOf('Content-Security-Policy'), '<!doctype html><meta http-equiv="'.length, 'nothing of the file precedes the policy')
    assert.doesNotMatch(doc.slice(`<!doctype html>${META}`.length), /<!doctype/i, 'one doctype only')
    assert.doesNotMatch(doc, /http-equiv="?refresh|<base\b/i)
  }
  assert.match(previewDoc(evil[1]), /^<!doctype html><meta[^>]*><img src="http:\/\/evil\.example\/b">/)
  assert.match(PREVIEW_CSP, /default-src 'none'/)
  assert.doesNotMatch(PREVIEW_CSP, /script-src|connect-src|http/)
  assert.equal(frameProps('<p>x</p>', 'mobile', 1).csp, PREVIEW_CSP, 'the frame carries the policy as its csp attribute too')
})

test('an SVG or a PNG is only ever a data URL for an <img>', () => {
  assert.ok(IMAGE_URL.test('data:image/svg+xml;base64,PHN2Zy8+'))
  assert.ok(IMAGE_URL.test('data:image/png;base64,iVBORw0KGgo='))
  for (const bad of ['javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'https://evil.example/x.svg', 'data:image/svg+xml;utf8,<svg onload=alert(1)>', 'data:image/svg+xml;base64,AA"onerror="x']) assert.equal(IMAGE_URL.test(bad), false, bad)
  assert.equal(toDesignFile({ ok: true, kind: 'image', dataUrl: 'javascript:alert(1)' }), null)
  assert.equal(toDesignFile({ ok: true, kind: 'image', dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' }).kind, 'image')
  assert.equal(toDesignFile({ ok: true, kind: 'text', text: '<p>x</p>' }).text, '<p>x</p>')
  assert.equal(toDesignFile({ ok: false }), null)
  const docs = src('src/ui/DesignDocs.jsx')
  assert.match(docs, /<img src=\{q\.data\.dataUrl\}/)
  assert.doesNotMatch(stripComments(docs), /<svg|<object|<embed/, 'a picture is never an inline svg, object or embed')
})

test('tokens.css becomes swatches and fonts; only plain colours are drawn', () => {
  const css = `/* --ghost: #ffffff; */
:root {
  --product-adjective: "ceremonial";
  --bg: #1A120B;               /* night */
  --surface: #241A10;
  --accent: var(--bg);
  --ink: rgb(10, 20, 30);
  --tint: hsla(120, 50%, 40%, .5);
  --evil: red; background: url(https://evil.example/x);
  --url: url("data:x");
  --short: #fff;
  --bad-hex: #12345;
  --font-display: "Cinzel", Georgia, serif;
  --font-size-base: 16px;
  --font-weight-bold: 700;
  --space-1: 4px;
}`
  const t = parseTokensCss(css)
  assert.deepEqual(t.swatches.map(s => s.name), ['bg', 'surface', 'accent', 'ink', 'tint', 'short'])
  assert.deepEqual(t.swatches.map(s => s.value), ['#1A120B', '#241A10', '#1A120B', 'rgb(10, 20, 30)', 'hsla(120, 50%, 40%, .5)', '#fff'], 'a var() is resolved one level')
  assert.deepEqual(t.fonts, [{ name: 'font-display', value: '"Cinzel", Georgia, serif' }])
  for (const bad of ['red', 'url(x)', '#12345', 'rgb(0,0,0); x', 'rgb(url(x))', '#fff" onload="x', '', null]) assert.equal(colorValue(bad), null, String(bad))
  assert.equal(colorValue(' #aBc '), '#aBc')
  assert.ok(isTokensFile('docs/design/tokens.css') && isTokensFile('docs/design/tokens.json') && !isTokensFile('docs/design/FLOWS.md'))
})

test('tokens.json becomes swatches and fonts, with its path as the name', () => {
  const json = JSON.stringify({
    name: 'x',
    color: { neutral: { bg: { value: '#1A120B', type: 'color' }, text: { value: 'rgb(1, 2, 3)', type: 'color' } }, note: { value: 'not a colour', type: 'color' } },
    typography: { fontFamily: { display: { value: '"Cinzel", Georgia, serif' }, mono: { value: ['Consolas', 'monospace'] } }, fontSize: { base: { value: '16px' } } },
    plain: { accent: '#fff' }
  })
  const t = parseTokensJson(json)
  assert.deepEqual(t.swatches.map(s => [s.name, s.value]), [['color.neutral.bg', '#1A120B'], ['color.neutral.text', 'rgb(1, 2, 3)'], ['plain.accent', '#fff']])
  assert.deepEqual(t.fonts.map(f => [f.name, f.value]), [['typography.fontFamily.display', '"Cinzel", Georgia, serif'], ['typography.fontFamily.mono', 'Consolas, monospace']])
  assert.deepEqual(parseTokensJson('not json'), { swatches: [], fonts: [] })
  assert.match(src('src/ui/DesignDocs.jsx'), /style=\{\{ background: s\.value \}\}/, 'the swatch colour comes from the data, not from the code')
})

test('Markdown is read as headings, lists, paragraphs and code: HTML stays text and a link keeps its words only', () => {
  const blocks = mdBlocks('# Flows\n\nIntro with **bold** and `code`.\n\n- one\n- two\n  - nested\n\n1. first\n2. second\n\n```\n<script>alert(1)</script>\n```\n\n<img src=x onerror=alert(1)>\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n---\n')
  assert.deepEqual(blocks.map(b => b.k), ['h', 'p', 'ul', 'ol', 'code', 'p', 'pre', 'hr'])
  assert.deepEqual(blocks[2].items.map(i => [i.text, i.depth]), [['one', 0], ['two', 0], ['nested', 1]])
  assert.equal(blocks[4].text, '<script>alert(1)</script>')
  assert.equal(blocks[5].text, '<img src=x onerror=alert(1)>', 'raw HTML is a paragraph of text')
  assert.deepEqual(mdInline('a **b** `c` [link](javascript:x) ![alt](http://x/y.png)'), [{ k: 't', text: 'a ' }, { k: 'b', text: 'b' }, { k: 't', text: ' ' }, { k: 'c', text: 'c' }, { k: 't', text: ' link alt' }])
  const md = src('src/ui/DesignDocs.jsx')
  assert.doesNotMatch(stripComments(md), /<a\b|href=/, 'the docs viewer makes no link')
})

test('the gate panel offers approve and reject only while the gate is ready', () => {
  const writes = ['approve_gate', 'reject_gate', 'comment']
  const gate = status => ({ id: 't_1', board: 'p', name: 'design', status, ready: status === 'ready', wait: status === 'todo', rejected: status === 'blocked', body: '', cut: false, comments: [] })
  assert.deepEqual(gatePanel(gate('ready'), writes), { phase: 'ready', actions: ['approve_gate', 'reject_gate'] })
  assert.deepEqual(gatePanel(gate('ready'), ['comment']).actions, [], 'an order the agent half does not offer is not drawn')
  assert.deepEqual(gatePanel(gate('ready'), ['approve_gate']).actions, ['approve_gate'])
  assert.deepEqual(gatePanel(gate('todo'), writes), { phase: 'running', actions: [] })
  assert.deepEqual(gatePanel(gate('done'), writes), { phase: 'approved', actions: [] })
  assert.deepEqual(gatePanel(gate('blocked'), writes), { phase: 'rejected', actions: [] })
  assert.deepEqual(gatePanel(gate('archived'), writes), { phase: 'unknown', actions: [] })
  assert.deepEqual(gatePanel(null, writes), { phase: 'none', actions: [] })
  assert.equal(gatePhase(undefined), 'none')
  // a gate the page was told is ready by a flag alone (not by its status) is not actionable
  assert.equal(toDesigns({ ok: true, configured: true, products: [{ slug: 'p', files: {}, gate: { id: 't_1', board: 'p', status: 'blocked', ready: true } }] }).products[0].gate.ready, false)
  assert.deepEqual(gateItem(gate('ready')), { board: 'p', id: 't_1', kind: 'gate', code: 'design gate', name: 'design', title: 'design gate', body: '', cut: false, comments: [] })
  const tab = src('src/ui/DesignsTab.jsx')
  assert.match(tab, /<CardOrders item=\{item\} orders=\{orders\} writes=\{phase === 'ready' \? writes : \[\]\}/, 'the existing order buttons, and none outside « ready »')
})

test('the reject box says how to cancel the whole project and offers a quick request that never overflows the reason', () => {
  assert.equal(CANCEL_PHRASE, 'CANCELAR PROYECTO')
  assert.equal(addFeedback('', 'Rediseña para escritorio', 100), 'Rediseña para escritorio')
  assert.equal(addFeedback('Más contraste.  ', 'Rediseña para escritorio', 100), 'Más contraste.\nRediseña para escritorio')
  assert.equal(addFeedback('Rediseña para escritorio', 'Rediseña para escritorio', 100), 'Rediseña para escritorio', 'never twice')
  assert.equal(addFeedback('x'.repeat(90), 'Rediseña para escritorio', 100), 'x'.repeat(90), 'never past the cap')
  for (const lang of ['es', 'en', 'fr']) {
    const des = messages[lang].ux.des
    assert.match(des.gate.cancelHint(CANCEL_PHRASE), /CANCELAR PROYECTO/)
    assert.match(des.gate.chipDesktop, /1280×800/)
  }
  assert.match(messages.es.ux.des.gate.cancelHint('CANCELAR PROYECTO'), /^Para cancelar el proyecto entero escribe "CANCELAR PROYECTO"$/)
  assert.equal(messages.es.ux.des.gate.chipDesktop, 'Rediseña para escritorio (ventana 1280×800)')
  const tab = src('src/ui/DesignsTab.jsx')
  assert.match(tab, /o\.verb === 'reject_gate' && orders\.state\.phase === 'draft'/, 'only while the reason is being written')
})

test('the gate says where it is when it is not ready', () => {
  const g = messages.es.ux.des.gate
  assert.equal(g.running, 'El diseño aún está en curso (Chameleon / Parrot)')
  assert.equal(g.approved, 'Aprobado')
  assert.equal(g.rejected, 'Rechazado: esperando rework')
  assert.equal(messages.es.ux.tab.designs, 'Diseños')
})

test('the tab badge counts the design gates waiting for the owner, and only those', () => {
  const t = (name, wait = false) => ({ gate: { name, wait } })
  const office = { boards: [{ gates: [t('design'), t('plan')] }, { gates: [t('design')] }, {}] }
  assert.equal(designGateCount(office), 2)
  assert.equal(designGateCount(null), 0)
  assert.match(src('src/ui/SidePanel.jsx'), /k === 'designs' && designCount/)
})
