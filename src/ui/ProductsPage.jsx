import { EmptyState } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useRef, useState } from 'react'

import { shouldRecheckHealth } from '../core/health.js'
import { cardActions, dayOf, isActive, productsOn, productsStatus, testElsewhere, testView, updateBlocked, versionOutdated } from '../core/products.js'
import { openOutside, sendProductAction, useProducts } from '../data/products.js'
import { useBackendHealth } from '../data/queries.js'
import { Icon } from './icons.jsx'
import { PageHeader } from './PageHeader.jsx'
import { PAGE_CSS } from './pageStyles.js'
import { PANEL_CSS } from './panelStyles.js'
import { Problem, Progress } from './ProductParts.jsx'
import { PRODUCTS_CSS } from './productStyles.js'
import { ProductViewer } from './ProductViewer.jsx'
import { ProfileNotice } from './ProfileNotice.jsx'
import * as s from './styles.js'
import { useT } from './useT.js'

const KINDS = ['app', 'game', 'data', 'video']
const PLATFORMS = ['web', 'desktop', 'vertical', 'horizontal']
const STATUSES = ['active', 'paused', 'cancelled', 'done']
const REASONS = ['busy', 'unknown_product', 'factory_missing', 'missing', 'version', 'timeout', 'failed', 'bad_output', 'unreachable']
const ICON = { open: 'play', browser: 'ext', close: 'x', test: 'check', 'test-stop': 'x', desktop: 'terminal', 'desktop-stop': 'x', github: 'ext' }
/** A start that leaves the product stopped this long after it was asked is given up on (the page stops waiting for it). */
const INTENT_MS = 20_000

/** « hoy », « ayer » or the date, in the plugin's language. */
function dayText(ms, t) {
  const day = dayOf(ms, Date.now())
  if (day !== 'date') return t(`ux.products.day.${day}`)
  const opts = { day: 'numeric', month: 'short', ...(new Date(ms).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }
  return t('ux.products.day.on', new Intl.DateTimeFormat(t.lang, opts).format(ms))
}

function TestLine({ p, t }) {
  const v = testView(p)
  const day = v.atMs == null ? '' : dayText(v.atMs, t)
  const old = v.old ? <span className="fine"> {t('ux.products.test.old')}</span> : null
  if (v.state === 'running') return <p className="oc-pr-test" role="status" data-pr-test="running"><span className="oc-pr-spin" aria-hidden="true" />{t('ux.products.test.running')}</p>
  if (v.state === 'passed') return <p className="oc-pr-test" data-pr-test="passed" data-tone="good"><Icon name="check" size={16} /><span>{t('ux.products.test.passed', day)}{old}</span></p>
  if (v.state === 'failed' && v.problems.length) {
    return (
      <details className="oc-pr-problems" data-pr-test="failed">
        <summary><Icon name="warn" size={16} /><span>{t('ux.products.test.problems', v.problems.length, day)}{old}</span></summary>
        <ul>{v.problems.map((x, i) => <li key={i}>{x.check ? <b>{x.check}: </b> : null}{x.message}</li>)}</ul>
      </details>
    )
  }
  if (v.state === 'failed') return <p className="oc-pr-test" data-pr-test="failed" data-tone="bad"><Icon name="warn" size={16} /><span>{t('ux.products.test.failed', day)}{old}</span></p>
  if (v.state === 'error') return <p className="oc-pr-test" data-pr-test="error" data-tone="bad"><Icon name="warn" size={16} /><span>{t('ux.products.test.error')}{old}</span></p>
  return p.canTest ? <p className="oc-pr-test" data-pr-test="never"><Icon name="info" size={16} />{t('ux.products.test.never')}</p> : null
}

function Notice({ notice, onDismiss, t }) {
  if (!notice) return null
  return (
    <div className="oc-pr-box" data-tone="bad" role="alert" data-pr-notice>
      {notice.url
        ? <p>{t('ux.products.noBrowser')} <code>{notice.url}</code></p>
        : <p>{notice.message ?? t(`ux.products.err.${REASONS.includes(notice.reason) ? notice.reason : 'failed'}`)}</p>}
      <div className="row"><button type="button" className="oc-pr-btn" data-pr-act="dismiss" onClick={onDismiss}>{t('ux.products.dismiss')}</button></div>
    </div>
  )
}

function Card({ p, busy, testBusy, notice, on, onDismiss, t }) {
  const [sure, setSure] = useState(false)
  const actions = cardActions(p)
  const muted = !p.canOpen && !p.canDesktop && !p.canTest
  const meta = [
    KINDS.includes(p.kind) ? t(`ux.products.kind.${p.kind}`) : null,
    ...p.platforms.filter(x => PLATFORMS.includes(x)).map(x => t(`ux.products.platform.${x}`)),
    STATUSES.includes(p.status) ? t(`ux.products.status.${p.status}`) : null
  ].filter(Boolean)
  const active = isActive(p)
  return (
    <li className="oc-pr-card" data-product={p.slug} data-muted={muted ? '' : undefined}>
      <div className="oc-pr-head">
        <h3>{p.name}</h3>
        {p.run.state === 'running' ? <span className="oc-pr-pill">{t('ux.products.opened')}</span> : p.run.state === 'preparing' ? <span className="oc-pr-pill" data-tone="wait">{t('ux.products.opening')}</span> : null}
      </div>
      <p className="oc-pr-meta">{meta.join(' · ')}</p>
      {p.versionMs != null ? <p className="oc-pr-meta">{t('ux.products.version', dayText(p.versionMs, t))}</p> : null}
      {!p.canOpen ? <p className="oc-pr-meta" data-pr-why={p.whyNot ?? ''}>{t(`ux.products.why.${p.whyNot ?? 'other'}`)}</p> : null}
      <TestLine p={p} t={t} />
      {p.run.state === 'preparing' ? <Progress run={p.run} t={t} /> : null}
      {p.run.state === 'failed' ? <Problem title={t('ux.products.failed')} text={p.run.error} /> : null}
      {p.desktop.state === 'building' ? <div className="oc-pr-box"><p className="oc-pr-now" role="status"><span className="oc-pr-spin" aria-hidden="true" />{t('ux.products.desktop.building')}</p></div> : null}
      {p.desktop.state === 'running' ? <div className="oc-pr-box"><p role="status">{t('ux.products.desktop.running')}</p></div> : null}
      {p.desktop.state === 'failed' ? <Problem title={t('ux.products.desktop.failed')} text={p.desktop.error} /> : null}
      {versionOutdated(p) ? (
        <div className="oc-pr-box" data-tone="wait" data-pr-outdated>
          <div className="row">
            <span>{t('ux.products.outdated')}</span>
            <button type="button" className="oc-pr-btn" data-pr-act="update" disabled={busy || updateBlocked(p)} onClick={() => on('update', p)}>{t('ux.products.update')}</button>
          </div>
          {updateBlocked(p) ? <p data-pr-locked>{t('ux.products.updateBlocked')}</p> : null}
        </div>
      ) : null}
      <Notice notice={notice} onDismiss={onDismiss} t={t} />
      {actions.length ? (
        <div className="oc-pr-acts">
          {actions.map(a => (a === 'preparing'
            ? <button key={a} type="button" className="oc-pr-btn" data-primary disabled>{t('ux.products.action.preparing')}</button>
            : (
              <button key={a} type="button" className="oc-pr-btn" data-primary={a === 'open' ? '' : undefined} data-pr-act={a} disabled={busy || (a === 'test' && testBusy)}
                title={a === 'test' && testBusy ? t('ux.products.test.oneAtATime') : undefined} onClick={() => on(a, p)}>
                <Icon name={ICON[a]} size={14} />{t(`ux.products.action.${a === 'desktop-stop' && p.desktop.state === 'building' ? 'desktop-cancel' : a}`)}
              </button>
              )))}
        </div>
      ) : null}
      {p.copy.exists ? (
        <details className="oc-pr-more" onToggle={e => { if (!e.currentTarget.open) setSure(false) }}>
          <summary><Icon name="more" size={16} />{t('ux.products.more')}</summary>
          <div className="in">
            {sure ? (
              <>
                <span>{t('ux.products.free.ask')}</span>
                <button type="button" className="oc-pr-btn" data-pr-act="remove-yes" disabled={busy || active} onClick={() => { setSure(false); on('remove', p) }}>{t('ux.products.free.yes')}</button>
                <button type="button" className="oc-pr-btn" data-pr-act="remove-no" onClick={() => setSure(false)}>{t('ux.products.free.no')}</button>
              </>
            ) : (
              <>
                <button type="button" className="oc-pr-btn" data-pr-act="remove" disabled={busy || active} onClick={() => setSure(true)}>
                  <Icon name="trash" size={14} />{p.copy.sizeMb ? t('ux.products.free.button', new Intl.NumberFormat(t.lang, { maximumFractionDigits: 0 }).format(p.copy.sizeMb)) : t('ux.products.free.plain')}
                </button>
                {active ? <span className="fine">{t('ux.products.free.busy')}</span> : null}
              </>
            )}
          </div>
        </details>
      ) : null}
    </li>
  )
}

/**
 * The « Productos » page: every product of the software factory, to open inside the page or in the browser, run as a desktop program, test and close.
 * Everything goes through the factory's `showcase` commands, which work on a copy: the product itself is never touched.
 */
export function ProductsPage({ ctx }) {
  const t = useT()
  const health = useBackendHealth(ctx)
  const [intent, setIntent] = useState(null)      // « open it when it is ready »: { slug, target: 'viewer' | 'browser', sent, at }
  const [busy, setBusy] = useState({})
  const [notices, setNotices] = useState({})
  const [viewing, setViewing] = useState(null)
  const [device, setDevice] = useState('pc')
  const inFlight = useRef(new Set())
  const query = useProducts(ctx, { enabled: productsOn(health.data), waiting: Boolean(intent) || Object.keys(busy).length > 0 })
  const data = query.data ?? null
  const products = data?.products ?? []

  const recheckAt = useRef(0)
  useEffect(() => {
    const now = Date.now()
    if (!shouldRecheckHealth(health.data, query.error, recheckAt.current, now)) return
    recheckAt.current = now
    health.refetch()
  }, [query.errorUpdatedAt])   // eslint-disable-line react-hooks/exhaustive-deps

  const notify = useCallback((slug, notice) => setNotices(n => ({ ...n, [slug]: notice })), [])

  const send = useCallback(async (slug, action) => {
    if (inFlight.current.has(slug)) return false
    inFlight.current.add(slug)
    setBusy(b => ({ ...b, [slug]: true }))
    notify(slug, null)
    const res = await sendProductAction(ctx, action, slug)
    if (!res.ok) notify(slug, res)
    await query.refetch()
    inFlight.current.delete(slug)
    setBusy(({ [slug]: _done, ...rest }) => rest)
    return res.ok
  }, [ctx, query.refetch, notify])   // eslint-disable-line react-hooks/exhaustive-deps

  const show = useCallback(async (p, target) => {
    if (target === 'viewer') { setViewing(p.slug); return }
    if (!(await openOutside(ctx, p.run.url))) notify(p.slug, { url: p.run.url })
  }, [ctx, notify])

  const start = useCallback(async (slug, target) => {
    setIntent({ slug, target, sent: false, at: Date.now() })
    const ok = await send(slug, 'start')
    setIntent(i => (i?.slug !== slug ? i : ok ? { ...i, sent: true, at: Date.now() } : null))
  }, [send])

  useEffect(() => {
    if (!intent?.sent) return
    const p = products.find(x => x.slug === intent.slug)
    if (p?.run.state === 'running' && p.run.url) { setIntent(null); show(p, intent.target) }
    else if (!p || p.run.state === 'failed' || (p.run.state === 'stopped' && Date.now() - intent.at > INTENT_MS)) setIntent(null)
  }, [intent, query.dataUpdatedAt])   // eslint-disable-line react-hooks/exhaustive-deps

  const open = (p, target) => (p.run.state === 'running' && p.run.url ? show(p, target) : start(p.slug, target))
  const update = async (p, target) => { if (await send(p.slug, 'stop')) await start(p.slug, target) }
  const close = p => { setIntent(i => (i?.slug === p.slug ? null : i)); return send(p.slug, 'stop') }
  const on = (action, p) => {
    if (action === 'open') return open(p, 'viewer')
    if (action === 'browser') return open(p, 'browser')
    if (action === 'close') return close(p)
    if (action === 'update') return update(p, 'viewer')
    if (action === 'github') return openOutside(ctx, p.repoUrl).then(ok => { if (!ok) notify(p.slug, { url: p.repoUrl }) })
    return send(p.slug, action)
  }

  const viewed = viewing ? products.find(p => p.slug === viewing) ?? null : null
  const leave = () => {
    const slug = viewing
    setViewing(null)
    setIntent(i => (i?.slug === slug ? null : i))
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => document.querySelector(`[data-product="${slug}"] [data-pr-act="open"]`)?.focus())
  }

  const status = productsStatus({ health: health.data, error: query.error, data })
  let body
  if (status === 'wrong_profile') {
    body = null
  } else if (status === 'unreachable') {
    body = <EmptyState title={t('unreachableTitle')} description={t('unreachableBody')} />
  } else if (status === 'restart') {
    body = <p className="ux-empty" role="status" data-pr-status="restart">{t('ux.products.restart')}</p>
  } else if (status === 'nofactory') {
    body = <p className="ux-empty" data-pr-status="nofactory">{t('ux.products.noFactory')}</p>
  } else if (status === 'unavailable') {
    const reason = query.error?.reason
    body = <div data-pr-status="unavailable" data-reason={reason ?? ''}><EmptyState title={t('ux.products.unavailable.title')} description={t(`ux.products.unavailable.${['missing', 'version', 'timeout'].includes(reason) ? reason : 'failed'}`)} /></div>
  } else if (status === 'loading') {
    body = <p className="ux-empty fine" role="status">{t('ux.products.loading')}</p>
  } else if (viewed) {
    body = (
      <ProductViewer key={viewed.slug} p={viewed} device={device} onDevice={setDevice} t={t} busy={Boolean(busy[viewed.slug])}
        onBack={leave} onBrowser={() => show(viewed, 'browser')} onClose={() => { leave(); close(viewed) }}
        onOpenAgain={() => start(viewed.slug, 'viewer')} onUpdate={() => update(viewed, 'viewer')} onDesktop={() => send(viewed.slug, 'desktop')}
        notice={notices[viewed.slug] ? <Notice notice={notices[viewed.slug]} onDismiss={() => notify(viewed.slug, null)} t={t} /> : null} />
    )
  } else {
    body = (
      <main className="oc-pr" data-products aria-label={t('navProducts')}>
        {query.isError ? <p className="fine oc-pr-intro" role="status" data-pr-stale>{t('ux.products.stale')}</p> : null}
        {products.length ? (
          <>
            <p className="oc-pr-intro">{t('ux.products.intro')}</p>
            <ul className="oc-pr-grid">
              {products.map(p => <Card key={p.slug} p={p} busy={Boolean(busy[p.slug])} testBusy={testElsewhere(products, p)} notice={notices[p.slug]} on={on} onDismiss={() => notify(p.slug, null)} t={t} />)}
            </ul>
          </>
        ) : <p className="ux-empty" data-pr-empty>{t('ux.products.empty')}</p>}
      </main>
    )
  }
  return (
    <div className="ux" style={s.page} lang={t.lang}>
      <style>{PANEL_CSS + PAGE_CSS + PRODUCTS_CSS}</style>
      <PageHeader t={t} title={t('navProducts')} counts={{ total: 0, working: 0 }} />
      {health.data?.reason === 'wrong_profile' ? <ProfileNotice ctx={ctx} t={t} /> : null}
      {body}
    </div>
  )
}
