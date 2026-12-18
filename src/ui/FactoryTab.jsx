import { useMemo, useState } from 'react'

import { COLUMNS, canPick, failsOf, firstDir, flagsOf, sortAgents, span } from '../core/factory.js'
import { Icon } from './icons.jsx'
import { ProjectChip } from './ProjectChip.jsx'

/** Header of a sortable column: a button, `aria-sort` on the cell, the arrow only on the column in use. */
function Head({ col, sort, onSort, t }) {
  const on = sort.key === col.key
  return (
    <th scope="col" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} data-col={col.key}>
      <button type="button" className="ux-lnk" data-sort-col={col.key} title={t(`ux.fab.colTip.${col.key}`)} onClick={() => onSort(col.key)}>
        {t(`ux.fab.col.${col.key}`)}{on ? <Icon name="down" size={12} /> : null}
      </button>
    </th>
  )
}

function Section({ id, title, count, empty, children, t }) {
  return (
    <section className="ux-fab-s" data-fab-section={id} aria-labelledby={`oc-fab-${id}`}>
      <h3 id={`oc-fab-${id}`}>{title}{count ? <span className="n ux-mono">{count}</span> : null}</h3>
      {count ? children : <p className="ux-empty fine" data-fab-empty={id}>{empty}</p>}
    </section>
  )
}

/** One line of a list: when, who, what. All text is the factory's / the board's own: drawn as text, never a link. */
function Line({ atMs, product, agent, label, title, t }) {
  return (
    <li>
      <time className="ux-mono" title={atMs ? t.ago(atMs) : undefined}>{atMs ? t.ago(atMs) : '—'}</time>
      <span className="pj">{product ? <ProjectChip slug={product} /> : null}</span>
      <span className="tx"><b>{label}</b>{agent ? <span className="who"> · {agent}</span> : null}{title ? <span className="ttl" title={title}> · {title}</span> : null}</span>
    </li>
  )
}

/**
 * The « Fábrica » tab: how the software factory's agents are doing, read-only. The scorecard (sortable), what went well, what went badly,
 * what repeats and what could not be done, with a filter by product. The numbers are the factory's own (`factory scorecard`); this page adds
 * none. A row of the table selects that agent in the office when it has a desk there.
 */
export function FactoryTab({ factory, office, nowMs, onPick, t }) {
  const q = factory.query
  const data = q.data ?? null
  const [sort, setSort] = useState({ key: 'agent', dir: 'asc' })
  const onSort = key => setSort(s => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: firstDir(key) }))
  const rows = useMemo(() => sortAgents(data?.agents ?? [], sort.key, sort.dir), [data, sort])
  const product = factory.product
  const kinds = k => t(`ux.fab.kind.${k}`)
  return (
    <section data-factory aria-label={t('ux.tab.factory')} aria-busy={q.isLoading ? 'true' : undefined}>
      <div className="ux-pbar">
        <span className="ux-seg" role="group" aria-label={t('ux.fab.filter')}>
          <button type="button" aria-pressed={!product} data-fab-product="" onClick={() => factory.onProduct(null)}>{t('ux.fab.all')}</button>
          {(data?.products ?? []).map(p => <button key={p.slug} type="button" aria-pressed={product === p.slug} data-fab-product={p.slug} title={p.name} onClick={() => factory.onProduct(p.slug)}>{p.slug}</button>)}
        </span>
        <span className="grow" />
        {data?.atMs ? <span className="fine" data-fab-read>{t('ux.fab.read', t.ago(data.atMs))}</span> : null}
      </div>
      {q.isError && !data ? <p className="ux-empty" role="alert" data-fab-error>{t('ux.fab.error')}</p> : null}
      {q.isLoading ? <p className="ux-empty fine">{t('ux.fab.loading')}</p> : null}
      {data?.stale || (q.isError && data) ? <p className="note fine" data-fab-stale>{t('ux.fab.stale')}</p> : null}
      {data ? (
        <>
          <Section id="agents" title={t('ux.fab.agents')} count={rows.length} empty={t('ux.fab.emptyAgents')} t={t}>
            <div className="ux-ftw">
              <table className="ux-ftab" data-fab-table>
                <thead><tr>{COLUMNS.map(c => <Head key={c.key} col={c} sort={sort} onSort={onSort} t={t} />)}<th scope="col">{t('ux.fab.col.flags')}</th></tr></thead>
                <tbody>
                  {rows.map(a => {
                    const pick = onPick && canPick(a.agent, office)
                    const flags = flagsOf(a)
                    return (
                      <tr key={a.agent} data-agent={a.agent}>
                        <th scope="row">{pick ? <button type="button" className="ux-lnk" data-fab-pick={a.agent} onClick={() => onPick(a.agent)}>{a.agent}</button> : a.agent}</th>
                        <td className="ux-mono" title={t('ux.fab.doneOf', a.done, a.cards)}>{a.done}/{a.cards}</td>
                        <td className="ux-mono">{a.runs}</td>
                        <td className="ux-mono">{a.retries}</td>
                        <td className="ux-mono" title={t('ux.fab.failsTip', a.crashes, a.protocol)}>{failsOf(a)}</td>
                        <td className="ux-mono">{a.blocks}</td>
                        <td className="ux-mono">{a.givenUp}</td>
                        <td className="ux-mono" title={Object.entries(a.strikes).map(([k, v]) => `${k} ${v}`).join(', ') || undefined}>{a.strikeTotal}</td>
                        <td className="ux-mono">{span(a.medianS) ?? '—'}</td>
                        <td>{flags.map(f => <span key={f} className="ux-fflag" data-flag={f}>{t(`ux.fab.flag.${f}`)}</span>)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Section>
          <Section id="wins" title={t('ux.fab.wins')} count={data.wins.length} empty={t('ux.fab.emptyWins')} t={t}>
            <ul className="ux-fl" data-fab-list="wins">{data.wins.map((w, i) => <Line key={`${w.board}/${w.task}/${i}`} atMs={w.atMs} product={w.product} agent={w.agent} label={t('ux.fab.winLine')} title={w.title} t={t} />)}</ul>
          </Section>
          <Section id="failures" title={t('ux.fab.failures')} count={data.failures.length} empty={t('ux.fab.emptyFailures')} t={t}>
            <ul className="ux-fl" data-fab-list="failures">{data.failures.map((f, i) => <Line key={`${f.kind}/${f.board}/${f.task}/${i}`} atMs={f.atMs} product={f.product} agent={f.agent} label={kinds(f.kind)} title={f.title} t={t} />)}</ul>
          </Section>
          <Section id="repeats" title={t('ux.fab.repeats')} count={data.repeats.length} empty={t('ux.fab.emptyRepeats')} t={t}>
            <ul className="ux-fl" data-fab-list="repeats">
              {data.repeats.map((r, i) => (
                <li key={`${r.kind}/${r.agent}/${r.label}/${i}`}>
                  <time className="ux-mono">×{r.count}</time>
                  <span className="pj">{r.products.length === 1 ? <ProjectChip slug={r.products[0]} /> : null}</span>
                  <span className="tx"><b>{kinds(r.kind)}</b>{r.agent ? <span className="who"> · {r.agent}</span> : null}{r.label ? <span className="ttl" title={r.label}> · {r.label}</span> : null}{r.lastMs ? <span className="who"> · {t('ux.fab.last', t.ago(r.lastMs))}</span> : null}</span>
                </li>
              ))}
            </ul>
          </Section>
          <Section id="undone" title={t('ux.fab.undone')} count={data.undone.length} empty={t('ux.fab.emptyUndone')} t={t}>
            <ul className="ux-fl" data-fab-list="undone">{data.undone.map((u, i) => <Line key={`${u.kind}/${u.board}/${u.task}/${i}`} atMs={u.atMs} product={u.product} agent={u.agent} label={t(`ux.fab.undoneKind.${u.kind}`)} title={u.title} t={t} />)}</ul>
          </Section>
        </>
      ) : null}
    </section>
  )
}
