import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { stripComments } from '../../dev/check.mjs'
import { PRODUCTS_ROUTE } from '../../src/constants.js'
import {
  DEVICES, PRODUCTS_FAST_MS, PRODUCTS_OPEN_MS, PRODUCTS_SLOW_MS, cardActions, dayOf, deviceScale, frameUrl, githubUrl, isActive, localUrl, productsOn, productsPollMs,
  productsStatus, testElsewhere, testView, toProducts, updateBlocked, versionOutdated
} from '../../src/core/products.js'
import { messages } from '../../src/i18n/index.js'
import { PRODUCTS_CSS } from '../../src/ui/productStyles.js'

const src = f => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

const raw = (over = {}) => ({
  slug: 'calculadora', name: 'Calculadora', kind: 'app', platforms: ['web'], status: 'active', commit: '5f3e555', commitDate: '2026-12-30T10:00:00Z',
  repoUrl: 'https://github.com/a/b', canOpen: true, canDesktop: false, canTest: true, whyNot: null, copy: { exists: true, outdated: false, sizeMb: 210 },
  run: { state: 'stopped' }, desktop: { state: 'stopped' }, test: { state: 'never', problems: [] }, ...over
})
const one = over => toProducts({ ok: true, products: [raw(over)] }).products[0]

test('the page is offered only when the agent half announces the products read', () => {
  assert.equal(productsOn({ present: true, reads: ['products'] }), true)
  assert.equal(productsOn({ present: true, reads: ['factory'] }), false)
  assert.equal(productsOn(undefined), false)
})

test('only a factory server on loopback, ports 47100 to 47199, is opened or framed', () => {
  assert.equal(localUrl('http://127.0.0.1:47100/'), 'http://127.0.0.1:47100/')
  assert.equal(localUrl('http://127.0.0.1:47199/'), 'http://127.0.0.1:47199/')
  for (const bad of ['http://127.0.0.1:47200/', 'http://127.0.0.1:4710/', 'http://localhost:47100/', 'https://127.0.0.1:47100/', 'http://127.0.0.1:47100/x',
    'http://127.0.0.1:47100', 'http://x@127.0.0.1:47100/', 'http://127.0.0.1:47100/\n', 'javascript:alert(1)', null]) assert.equal(localUrl(bad), null, String(bad))
  assert.equal(githubUrl('https://github.com/a/b'), 'https://github.com/a/b')
  for (const bad of ['http://github.com/a/b', 'https://github.com.evil.test/a/b', 'https://u:p@github.com/a/b', 'https://github.com/a']) assert.equal(githubUrl(bad), null, bad)
  assert.equal(one({ run: { state: 'running', url: 'http://evil.test/' } }).run.url, null)
})

test('the frame is never mounted on the app\'s own origin', () => {
  assert.equal(frameUrl('http://127.0.0.1:47100/', 'file://'), 'http://127.0.0.1:47100/')
  assert.equal(frameUrl('http://127.0.0.1:47100/', 'http://127.0.0.1:9119'), 'http://127.0.0.1:47100/')
  assert.equal(frameUrl('http://127.0.0.1:47100/', 'http://127.0.0.1:47100'), null)
  assert.equal(frameUrl('http://evil.test/', 'file://'), null)
})

test('the iframe: our own, with exactly the sandbox of the design, no referrer and no allow', () => {
  const ui = stripComments(src('src/ui/ProductViewer.jsx'))
  assert.match(ui, /sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups"/)
  assert.match(ui, /referrerPolicy="no-referrer"/)
  assert.doesNotMatch(ui, /\ballow=/)
  assert.match(ui, /frameUrl\(p\.run\.url, appOrigin\(\)\)/)
})

test('a failed read, no factory and an old factory are answers', () => {
  assert.deepEqual(toProducts({ ok: true, configured: false }), { ok: true, configured: false, reason: null, products: [] })
  assert.equal(toProducts({ ok: false, configured: true, reason: 'version' }).reason, 'version')
  assert.equal(toProducts(null).ok, false)
  assert.deepEqual(toProducts({ ok: true, products: [null, { slug: '../x' }] }).products, [])
})

test('what the page says', () => {
  const present = reads => ({ present: true, reads })
  assert.equal(productsStatus({ health: undefined }), 'loading')
  assert.equal(productsStatus({ health: { present: false, reason: 'wrong_profile' } }), 'wrong_profile')
  assert.equal(productsStatus({ health: present(['factory']) }), 'restart')
  assert.equal(productsStatus({ health: present(['live']) }), 'nofactory')
  assert.equal(productsStatus({ health: present(['products']) }), 'loading')
  assert.equal(productsStatus({ health: present(['products']), error: Object.assign(new Error('x'), { reason: 'version' }) }), 'unavailable')
  assert.equal(productsStatus({ health: present(['products']), error: new Error('boom'), data: { configured: true } }), 'ready', 'the last good read stays')
})

test('three rhythms: 2 s while something changes, 10 s while something is only open, else 30 s', () => {
  assert.deepEqual([PRODUCTS_FAST_MS, PRODUCTS_OPEN_MS, PRODUCTS_SLOW_MS], [2000, 10000, 30000])
  const idle = one()
  assert.equal(productsPollMs({ products: [idle] }), PRODUCTS_SLOW_MS)
  assert.equal(productsPollMs(undefined), PRODUCTS_SLOW_MS)
  assert.equal(productsPollMs({ products: [idle] }, true), PRODUCTS_FAST_MS)
  for (const over of [{ run: { state: 'preparing' } }, { desktop: { state: 'building' } }, { test: { state: 'running' } }]) {
    assert.equal(productsPollMs({ products: [one(over)] }), PRODUCTS_FAST_MS)
  }
  const open = [one({ run: { state: 'running' } }), one({ desktop: { state: 'running' } })]
  for (const p of open) {
    assert.equal(productsPollMs({ products: [p] }), PRODUCTS_OPEN_MS)
    assert.equal(isActive(p), true, 'open: its space cannot be freed')
  }
  assert.equal(productsPollMs({ products: [...open, one({ test: { state: 'running' } })] }), PRODUCTS_FAST_MS)
  assert.equal(isActive(idle), false)
  assert.match(src('src/data/products.js'), /refetchIntervalInBackground: false/)
})

test('a card offers only what can be done', () => {
  assert.deepEqual(cardActions(one()), ['open', 'browser', 'test', 'github'])
  assert.deepEqual(cardActions(one({ canDesktop: true })), ['open', 'browser', 'test', 'desktop', 'github'])
  assert.deepEqual(cardActions(one({ run: { state: 'running', url: 'http://127.0.0.1:47100/' } })), ['open', 'browser', 'close', 'test', 'github'])
  assert.deepEqual(cardActions(one({ run: { state: 'preparing' }, test: { state: 'running' }, desktop: { state: 'building' } })), ['preparing', 'close', 'test-stop', 'desktop-stop', 'github'])
  assert.deepEqual(cardActions(one({ canOpen: false, canTest: false, repoUrl: null, whyNot: 'no_code' })), [], 'no dead buttons')
})

test('the last test, an older version, and the days', () => {
  assert.equal(testView(one()).state, 'never')
  assert.equal(testView(one({ test: { state: 'passed', commit: '5f3e555' } })).old, false)
  assert.equal(testView(one({ test: { state: 'failed', commit: 'abcdef0', problems: [{ check: 'e2e', message: 'm' }] } })).old, true)
  assert.equal(versionOutdated(one({ run: { state: 'running' }, copy: { outdated: true } })), true)
  assert.equal(versionOutdated(one({ copy: { outdated: true } })), false, 'a closed one is updated when it is opened')
  const now = new Date(2026, 11, 31, 9).getTime()
  assert.equal(dayOf(new Date(2026, 11, 31, 1).getTime(), now), 'today')
  assert.equal(dayOf(new Date(2026, 11, 30, 23).getTime(), now), 'yesterday')
  assert.equal(dayOf(new Date(2026, 11, 1).getTime(), now), 'date')
  assert.equal(dayOf(null, now), null)
})

test('no update while the copy is in use, and one test at a time in all', () => {
  assert.equal(updateBlocked(one()), false, 'copy.locked absent is false')
  for (const over of [{ copy: { locked: true } }, { test: { state: 'running' } }, { desktop: { state: 'building' } }, { desktop: { state: 'running' } }]) assert.equal(updateBlocked(one(over)), true, JSON.stringify(over))
  const testing = one({ slug: 'otro', test: { state: 'running' } }), idle = one()
  assert.equal(testElsewhere([testing, idle], idle), true)
  assert.equal(testElsewhere([testing, idle], testing), false, 'its own test shows « stop »')
  assert.equal(testElsewhere([idle], idle), false)
  assert.match(src('src/ui/ProductsPage.jsx'), /disabled=\{busy \|\| updateBlocked\(p\)\}/)
  assert.match(src('src/ui/ProductViewer.jsx'), /disabled=\{busy \|\| updateBlocked\(p\)\}/)
  for (const code of ['es', 'en', 'fr']) {
    const P = messages[code].ux.products
    assert.ok(P.updateBlocked && P.browserHint && P.test.oneAtATime, code)
  }
})

test('the device frames shrink to fit and are never enlarged', () => {
  assert.deepEqual(DEVICES.phone, { w: 390, h: 844 })
  assert.deepEqual(DEVICES.tablet, { w: 768, h: 1024 })
  assert.equal(deviceScale('pc', 10, 10), 1)
  assert.equal(deviceScale('phone', 2000, 2000), 1)
  assert.equal(deviceScale('phone', 410, 432), 0.5)
  assert.equal(deviceScale('tablet', 0, 0), 1)
})

test('the page: route, menu entry always there, texts in three languages', () => {
  assert.equal(PRODUCTS_ROUTE, '/productos-officecraft')
  const idx = src('src/index.jsx')
  assert.match(idx, /path: PRODUCTS_ROUTE/)
  // in the menu with whatever profile is active, like the other pages: no condition and no /health in register
  assert.match(idx, /^        register\(\{ id: 'nav-products', area: SIDEBAR_NAV_AREA/m)
  assert.match(idx, /^          id: 'open-products',/m)
  assert.doesNotMatch(idx, /hasProducts|\/health/)
  const page = src('src/ui/ProductsPage.jsx')
  assert.match(page, /health\.data\?\.reason === 'wrong_profile' \? <ProfileNotice ctx=\{ctx\} t=\{t\} \/>/)
  assert.match(idx, /host\.navigate\(PRODUCTS_ROUTE\)/)
  for (const code of ['es', 'en', 'fr']) {
    const P = messages[code].ux.products
    assert.ok(messages[code].navProducts && messages[code].paletteProducts)
    for (const a of ['open', 'preparing', 'browser', 'close', 'test', 'test-stop', 'desktop', 'desktop-stop', 'desktop-cancel', 'github']) assert.ok(P.action[a], `${code} action.${a}`)
    for (const s of ['wait', 'copy', 'install', 'build', 'start']) assert.ok(P.step[s], `${code} step.${s}`)
    for (const w of ['no_code', 'cancelled', 'no_web', 'video', 'other']) assert.ok(P.why[w], `${code} why.${w}`)
  }
  assert.equal(messages.es.navProducts, 'Productos')
})

test('the stylesheet uses theme variables only', () => {
  assert.doesNotMatch(PRODUCTS_CSS, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i)
})
