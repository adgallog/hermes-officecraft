import { useEffect, useMemo, useRef, useState } from 'react'

import { addFeedback, defaultProduct, filterMockups, gateItem, gatePanel, platformCounts, startFilter } from '../core/designs.js'
import { COMMENT_MAX } from '../core/orders.js'
import { gateOrder, gateRead } from '../core/owner.js'
import { AssetsGrid, DocsViewer } from './DesignDocs.jsx'
import { MockupCard, MockupViewer } from './DesignMockups.jsx'
import { Detail } from './FactoryRows.jsx'
import { CardOrders } from './Orders.jsx'

function Section({ id, title, count, empty, children }) {
  return (
    <section className="ux-fab-s" data-des-section={id} aria-labelledby={`oc-des-${id}`}>
      <h3 id={`oc-des-${id}`}>{title}{count ? <span className="n ux-mono">{count}</span> : null}</h3>
      {count || !empty ? children : <p className="ux-empty fine" data-des-empty={id}>{empty}</p>}
    </section>
  )
}

/**
 * The design gate of the product, at the top. While it is `ready` the owner answers here with the SAME orders as in the Decisions tab
 * (`approve_gate` / `reject_gate`: confirmation, the 6 s window to cancel, a required reason); in any other state the panel says where the gate is
 * and offers nothing. Under the reason box: how to cancel the whole project, and a chip that adds a frequent request to the reason.
 */
export function GatePanel({ gate, decisions = null, orders, writes: offered, t }) {
  const { phase, actions } = gatePanel(gate, offered)
  const ref = useRef(null)
  const o = orders?.state.order
  // what is being answered changed under the owner's eyes: the answer is closed and said so (the server refuses it anyway)
  const current = gate && o?.rev ? gateRead(decisions, o.board, o.task).decision : null
  const stale = Boolean(current && current.rev !== o.rev && ['draft', 'confirm', 'counting'].includes(orders.state.phase))
  useEffect(() => { if (stale) orders.act('changed') }, [stale]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!gate) return <p className="fine oc-ds-nogate" data-design-gate="none">{t('ux.des.gate.none')}</p>
  // a gate is answered only with what the panel read of it (its warning, its `rev`)
  const read = gateRead(decisions, gate.board, gate.id)
  const { item, writes } = gateOrder(gateItem(gate), read, offered)
  const mine = Boolean(o && o.board === item.board && o.task === item.id)
  const drafting = mine && o.verb === 'reject_gate' && orders.state.phase === 'draft'
  const insert = line => {
    orders.setText(addFeedback(orders.state.order?.text, line, COMMENT_MAX))
    setTimeout(() => ref.current?.querySelector('textarea')?.focus(), 0)
  }
  return (
    <section className={`oc-ds-gate ${phase}`} data-design-gate={phase} ref={ref} aria-label={t('ux.des.gate.title')}>
      <p className="hd"><b>{t('ux.des.gate.title')}</b><span className="st" data-design-gate-state>{t(`ux.des.gate.${phase}`, gate.status)}</span></p>
      {phase === 'ready' ? <Detail item={item} t={t} /> : null}
      {phase === 'ready' && !actions.length ? <p className="fine" data-design-gate-off>{t('ux.des.gate.off')}</p> : null}
      {phase === 'ready' && item.warning ? <p className="oc-warnline" data-warning>{item.warning}</p> : null}
      {phase === 'ready' && actions.length && read.state !== 'legacy' && read.state !== 'ready' ? <p className="fine" data-gate-read={read.state}>{t(`own.gateRead.${read.state}`)}</p> : null}
      {orders ? <CardOrders item={item} orders={orders} writes={phase === 'ready' ? writes : []} t={t} /> : null}
      {drafting ? (
        <div className="oc-ds-hint" data-reject-hint>
          <p className="fine">{t('ux.des.gate.cancelHint')}</p>
          <button type="button" className="ux-b sm" data-feedback-chip="desktop" title={t('ux.des.gate.chipTip')} onClick={() => insert(t('ux.des.gate.chipDesktop'))}>{t('ux.des.gate.chipDesktop')}</button>
        </div>
      ) : null}
    </section>
  )
}

/**
 * The « Diseños » tab: the designs the factory's design stage produced, to look at and approve. A product selector (the one whose design gate
 * waits for you first), the gate panel, the live mockups with a platform switch and a large view, the gallery and wireframes, the pictures and the
 * documents (the tokens as swatches). Read-only apart from the gate's two orders, which are the Decisions tab's own. `designs` = `{ query, slug, onSlug, ctx }`.
 */
export function DesignsTab({ designs, decisions = null, orders, writes, t }) {
  const q = designs.query
  const data = q.data ?? null
  const products = data?.products ?? []
  const product = products.find(p => p.slug === designs.slug) ?? defaultProduct(products)
  const slug = product?.slug ?? null
  const [filters, setFilters] = useState({})
  const [viewer, setViewer] = useState(null)   // { group, path }
  const filter = (slug && filters[slug]) || startFilter(product)
  const mockups = useMemo(() => filterMockups(product?.files.mockups ?? [], filter), [product, filter])
  const counts = useMemo(() => platformCounts(product?.files.mockups ?? []), [product])
  // a rejection or an approval that went through: read the gate again now, not at the next poll
  const outcome = orders?.state.outcome
  const refetch = q.refetch
  useEffect(() => { if (outcome?.ok && /_gate$/.test(outcome.verb ?? '')) refetch() }, [outcome]) // eslint-disable-line react-hooks/exhaustive-deps
  // the viewer walks through the list it was opened from
  const viewerList = viewer ? (viewer.group === 'mockups' ? mockups : product?.files[viewer.group] ?? []) : []
  const viewerIndex = viewer ? viewerList.findIndex(f => f.path === viewer.path) : -1
  const open = group => file => setViewer({ group, path: file.path })
  const ctx = designs.ctx
  return (
    <section data-designs aria-label={t('ux.tab.designs')} aria-busy={q.isLoading ? 'true' : undefined}>
      <div className="ux-pbar">
        <span className="ux-seg" role="group" aria-label={t('ux.des.products')}>
          {products.map(p => (
            <button key={p.slug} type="button" aria-pressed={product?.slug === p.slug} data-des-product={p.slug} title={p.name} onClick={() => designs.onSlug(p.slug)}>
              {p.slug}{p.gate?.ready ? <span className="ux-n warn" aria-label={t('ux.des.gate.ready')}>!</span> : null}
            </button>
          ))}
        </span>
        <span className="grow" />
        {data?.atMs ? <span className="fine" data-des-read>{t('ux.des.read', t.ago(data.atMs))}</span> : null}
      </div>
      {q.isError && !data ? <p className="ux-empty" role="alert" data-des-error>{t('ux.des.error')}</p> : null}
      {q.isLoading ? <p className="ux-empty fine">{t('ux.des.loading')}</p> : null}
      {q.isError && data ? <p className="note fine" data-des-stale>{t('ux.des.stale')}</p> : null}
      {data && !product ? <p className="ux-empty" data-des-empty="all">{t('ux.des.empty')}</p> : null}
      {product ? (
        <>
          <GatePanel gate={product.gate} decisions={decisions} orders={orders} writes={writes} t={t} />
          {product.truncated ? <p className="note fine">{t('ux.des.truncated')}</p> : null}
          <Section id="mockups" title={t('ux.des.mockups')} count={product.files.mockups.length} empty={t('ux.des.emptyMockups')}>
            <div className="ux-pbar">
              <span className="ux-seg" role="group" aria-label={t('ux.des.platforms')}>
                {['mobile', 'desktop', 'all'].map(k => (
                  <button key={k} type="button" aria-pressed={filter === k} data-des-filter={k} onClick={() => setFilters(f => ({ ...f, [slug]: k }))}>{t(`ux.des.platform.${k}`)} <span className="ux-mono">{counts[k]}</span></button>
                ))}
              </span>
            </div>
            {mockups.length ? (
              <ul className="oc-ds-grid" data-mockups>
                {mockups.map(f => <MockupCard key={f.path} ctx={ctx} slug={slug} file={f} onOpen={open('mockups')} t={t} />)}
              </ul>
            ) : <p className="ux-empty fine" data-des-empty="filter">{t('ux.des.emptyFilter')}</p>}
          </Section>
          {product.files.gallery.length || product.files.wireframes.length ? (
            <Section id="pages" title={t('ux.des.pages')} count={product.files.gallery.length + product.files.wireframes.length}>
              <ul className="oc-ds-grid" data-pages>
                {product.files.gallery.map(f => <MockupCard key={f.path} ctx={ctx} slug={slug} file={{ ...f, screen: t('ux.des.gallery') }} onOpen={open('gallery')} t={t} />)}
                {product.files.wireframes.map(f => <MockupCard key={f.path} ctx={ctx} slug={slug} file={f} onOpen={open('wireframes')} t={t} />)}
              </ul>
            </Section>
          ) : null}
          <Section id="assets" title={t('ux.des.assets')} count={product.files.assets.length} empty={t('ux.des.emptyAssets')}>
            <AssetsGrid ctx={ctx} slug={slug} files={product.files.assets} t={t} />
          </Section>
          <Section id="docs" title={t('ux.des.docs')} count={product.files.docs.length} empty={t('ux.des.emptyDocs')}>
            <DocsViewer ctx={ctx} slug={slug} files={product.files.docs} t={t} />
          </Section>
        </>
      ) : null}
      {viewer && viewerIndex >= 0 ? (
        <MockupViewer ctx={ctx} slug={slug} list={viewerList} index={viewerIndex} onIndex={i => setViewer({ group: viewer.group, path: viewerList[i].path })} onClose={() => setViewer(null)} t={t} />
      ) : null}
    </section>
  )
}
