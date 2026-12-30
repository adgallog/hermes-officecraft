import { useEffect, useId, useRef, useState } from 'react'

import { DEVICES, DIGEST_GROUPS, IDEA_MAX, OPTION_KEYS, optionOrder, ordersDecision, placeJobs, shotCount, shownDecisions } from '../core/owner.js'
import { isBusy } from '../core/orders.js'
import { useOwnerImage } from '../data/owner.js'
import { Dlg, DlgIcon } from './DialogKit.jsx'
import { useVisible } from './DesignMockups.jsx'
import { escapeCloses } from './dialogKeys.js'
import { OrderSlot, reasonText } from './Orders.jsx'

/*
 * The owner's panel inside the Decisions tab: what needs a decision, what happened, the projects (pause / resume) and the ideas. Every text
 * that came from the factory (an agent may have written it) is a text node: never markup, never a link, never a button.
 * `owner` = { decisions, digest, ideas, ctx, onDesigns } (React Query results).
 */

const optionWords = (option, t) => {
  const key = OPTION_KEYS[option.id]
  const label = key ? t(`own.opt.${key}`) : option.label
  // the factory's effect is Spanish; the other languages have their own words for the options they know. What accepting a failed quality
  // check means depends on why it failed (a secret: revoke the key first), so that one is always the factory's
  const effect = !key || key === 'quality' || t.lang === 'es' ? option.effect : t(`own.eff.${key}`)
  return { label, effect }
}

function OrderButton({ verb, label, orders, onClick, className = '', ...attrs }) {
  const busy = isBusy(orders.state)
  return (
    <button type="button" className={`ux-b sm ${className}`.trim()} data-order={verb} aria-disabled={busy ? true : undefined} onClick={onClick} {...attrs}>
      {label}
    </button>
  )
}

/** Loading, an unavailable factory (said in words, not as an error code) and a factory that is off. `true` in `children` = there is data. */
function ReadState({ query, t, children, name }) {
  const data = query.data
  if (!data) {
    return query.isError
      ? <p className="note" role="alert" data-own-error={name}>{t('own.unavailable.failed')}</p>
      : <p className="fine" role="status" data-own-loading={name}>{t('own.loading')}</p>
  }
  if (!data.configured) return null
  if (!data.ok) return <p className="note" role="alert" data-own-error={data.reason}>{t(`own.unavailable.${data.reason}`)}</p>
  return (
    <>
      {query.isError ? <p className="fine" data-own-stale={name}>{t('own.stale')}</p> : null}
      {data.partial ? <p className="fine" data-own-partial={name}>{t('own.partial')}</p> : null}
      {children(data)}
    </>
  )
}

/** ONE picture, read when it comes near the screen. */
function Thumb({ ctx, src, alt, onOpen, t }) {
  const ref = useRef(null)
  const visible = useVisible(ref)
  const q = useOwnerImage(ctx, src, visible)
  return (
    <button ref={ref} type="button" className="oc-thumb" data-shot={src} aria-label={t('own.shots.open', alt)} onClick={onOpen}>
      {q.data ? <img src={q.data.dataUrl} alt={alt} /> : <span className="wait">{q.isError ? t('own.shots.error') : ''}</span>}
    </button>
  )
}

/** The large view of the screenshots: previous / next (arrows too), Escape closes. */
function Lightbox({ ctx, shots, index, onIndex, onClose, t }) {
  const shot = shots[index]
  const q = useOwnerImage(ctx, shot?.src, Boolean(shot))
  const move = dir => onIndex((index + dir + shots.length) % shots.length)
  const onKeyDown = e => {
    if (escapeCloses(e)) { e.preventDefault(); e.stopPropagation(); onClose(); return }
    if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1) } else if (e.key === 'ArrowRight') { e.preventDefault(); move(1) }
  }
  if (!shot) return null
  return (
    <Dlg open onClose={onClose} title={shot.alt} icon="spark" size="l" still backdrop focus="[data-shot-close]" closeProps={{ 'data-shot-close': '' }} onKeyDown={onKeyDown} data-shot-viewer
      start={<span className="fine">{t('own.shots.count', index + 1, shots.length)}</span>}
      actions={(
        <>
          <button type="button" className="oc-btn" disabled={shots.length < 2} onClick={() => move(-1)}><DlgIcon id="prev" size={14} />{t('own.shots.prev')}</button>
          <button type="button" className="oc-btn" disabled={shots.length < 2} onClick={() => move(1)}>{t('own.shots.next')}<DlgIcon id="next" size={14} /></button>
        </>
      )}>
      {q.data ? <img className="oc-big" src={q.data.dataUrl} alt={shot.alt} /> : <p className="fine" role={q.isError ? 'alert' : 'status'}>{t(q.isError ? 'own.shots.error' : 'own.loading')}</p>}
    </Dlg>
  )
}

/** The screenshots of a decision: one picture per device side by side; the large view walks through all of them. */
function Shots({ ctx, decision, kind, t }) {
  const shots = decision.shots[kind]
  const [view, setView] = useState(null)
  const opener = useRef(null)
  if (!shotCount(shots)) return null
  const all = DEVICES.flatMap(device => shots[device].map((src, i) => ({ src, device, alt: t('own.shots.alt', `${t(`own.shots.${device}`)} ${i + 1}`, decision.title) })))
  const close = () => { setView(null); setTimeout(() => opener.current?.focus()) }   // back to the picture that opened it
  return (
    <div data-shots={kind}>
      <h4>{t(`own.shots.${kind}`)}</h4>
      <div className="oc-shots">
        {DEVICES.filter(d => shots[d].length).map(device => {
          const first = all.find(s => s.device === device)
          return (
            <div key={device} className={`dev ${device}`} data-device={device}>
              <span className="fine">{t(`own.shots.${device}`)} ({shots[device].length})</span>
              <Thumb ctx={ctx} src={first.src} alt={first.alt} onOpen={e => { opener.current = e.currentTarget; setView(all.indexOf(first)) }} t={t} />
            </div>
          )
        })}
      </div>
      {view != null ? <Lightbox ctx={ctx} shots={all} index={view} onIndex={setView} onClose={close} t={t} /> : null}
    </div>
  )
}

/** What a pause, a resume or a cancel running in the background is at, or why it failed. A cancel that stopped half way can be finished here. */
function Job({ job, orders, writes, nowMs, t }) {
  if (!job) return null
  const match = o => o.verb === 'cancel_product' && o.product === job.slug
  const answering = Boolean(orders?.state.order && match(orders.state.order) && orders.state.phase === 'confirm')
  const finish = () => orders.requestOwner('cancel_product', { product: job.slug, code: job.name, label: t('own.finishCancel'), heading: t('own.finishHeading', job.name), panel: true, strong: true })
  return (
    <>
      {job.running
        ? <p className="fine" role="status" data-job="running"><span className="ux-spin" aria-hidden="true" /> {t(`own.job.${job.verb}`, Math.max(0, Math.round((nowMs - (job.startedMs ?? nowMs)) / 1000)))}</p>
        : <p className="note" role="alert" data-job="failed">{t('own.job.failed', t(`orders.verb.${job.verb}`), reasonText(t, job.verb, job.reason))}</p>}
      {job.verb === 'cancel_product' && orders ? (
        <>
          {!job.running && !answering && writes.includes('cancel_product') ? (
            <div className="oc-acts">
              <OrderButton verb="cancel_product" label={t('own.finishCancel')} orders={orders} className="danger" data-board="" data-card={job.slug} onClick={finish} />
            </div>
          ) : null}
          <OrderSlot id={`cancel-${job.slug}`} orders={orders} match={match} t={t} />
        </>
      ) : null}
    </>
  )
}

export function OwnerDecision({ decision: d, job = null, drawn = null, ctx, orders, writes, nowMs, onDesigns, t }) {
  const titleId = useId()
  const options = d.options.filter(o => writes.includes(optionOrder(d, o, {}).verb))
  const answering = Boolean(orders?.state.order && ordersDecision(orders.state.order, d) && ['draft', 'confirm'].includes(orders.state.phase))
  return (
    <li className="oc-dec" data-owner-decision={d.id} data-kind={d.type} aria-labelledby={titleId}>
      <div className="top">
        <b>{d.productName}</b><span>{d.title}</span>
        {d.sinceMs != null ? <span>{t('own.since', t.ago(d.sinceMs, nowMs))}</span> : null}
        {d.paused ? <span className="oc-badge" data-paused>{t('own.paused')}</span> : null}
      </div>
      <p className="q" id={titleId}>{d.question}</p>
      {d.warning ? <p className="oc-warnline" data-warning>{d.warning}</p> : null}
      {d.detail ? (
        <div data-detail={d.byAgent ? 'agent' : 'factory'}>
          <p className="fine">{t(d.byAgent ? 'own.agentSays' : 'own.detail')}</p>
          <pre className="oc-quote" tabIndex={0}>{d.detail}</pre>
        </div>
      ) : null}
      <Shots ctx={ctx} decision={d} kind="design" t={t} />
      <Shots ctx={ctx} decision={d} kind="app" t={t} />
      {d.features.length ? (
        <details data-features>
          <summary>{t('own.features', d.features.length)}</summary>
          <ul>
            {d.features.map((f, i) => (
              <li key={i} className="oc-effects"><b>{f.name}</b> <span className="fine">({t(f.must ? 'own.must' : 'own.later')})</span>{f.description ? <><br />{f.description}</> : null}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {d.documents.length ? (
        <details data-documents>
          <summary>{t('own.documentsTitle', d.documents.length)}</summary>
          <p className="fine">{d.documents.join(', ')}</p>
        </details>
      ) : null}
      {d.gallery && onDesigns ? <button type="button" className="ux-lnk oc-more" data-open-designs onClick={() => onDesigns(d.product)}>{t('own.seeDesigns')}</button> : null}
      <Job job={drawn} orders={orders} writes={writes} nowMs={nowMs} t={t} />
      {orders && !answering && !job?.running ? (
        <ul className="oc-opts" role="group" aria-label={t('orders.group', d.title)}>
          {options.map(o => {
            const words = optionWords(o, t)
            const { verb, fields } = optionOrder(d, o, words)
            return (
              <li key={o.id}>
                <OrderButton verb={verb} label={words.label} orders={orders} data-option={o.id} data-board={d.board} data-card={d.card}
                  className={o.id === 'cancel' ? 'danger' : o.id === 'approve' || o.id === 'accept' || o.id === 'answer' ? 'pri' : ''}
                  onClick={() => orders.requestOwner(verb, fields)} />
                <span className="oc-effects">{words.effect}</span>
              </li>
            )
          })}
        </ul>
      ) : null}
      {orders ? <OrderSlot id={d.card} orders={orders} match={o => ordersDecision(o, d)} t={t} /> : null}
    </li>
  )
}

/** « Needs your decision ». `rows` = how many other rows the tab shows below (approvals, other blocked cards): no « nothing » then. */
export function OwnerDecisions({ owner, orders, writes, nowMs, project, rows, t }) {
  // what is being answered changed under the owner's eyes: the answer is closed and said so (the server refuses it anyway)
  const order = orders?.state.order
  const current = order?.rev && owner.decisions.data?.ok ? owner.decisions.data.decisions.find(d => ordersDecision(order, d)) : null
  const stale = Boolean(current && current.rev !== order.rev && ['draft', 'confirm', 'counting'].includes(orders.state.phase))
  useEffect(() => { if (stale) orders.act('changed') }, [stale])
  const jobs = owner.digest.data?.jobs ?? []
  const shown = shownDecisions(owner.decisions.data, project)
  const { onDecision, orphans } = placeJobs(jobs, shown, owner.digest.data?.projects ?? [])
  return (
    <section data-own-decisions aria-label={t('own.need')}>
      <h3>{t('own.need')}</h3>
      {owner.decisions.data?.running === false ? <p className="note" role="status" data-factory-off>{t('own.off')}</p> : null}
      <ReadState query={owner.decisions} name="decisions" t={t}>
        {() => {
          if (!shown.length) return rows || jobs.length ? null : <p className="ux-empty" data-own-empty="decisions">{t('own.empty.decisions')}</p>
          return <ul>{shown.map(d => <OwnerDecision key={d.id} decision={d} job={jobs.find(j => j.slug === d.product)} drawn={onDecision.get(d.id) ?? null} ctx={owner.ctx} orders={orders} writes={writes} nowMs={nowMs} onDesigns={owner.onDesigns} t={t} />)}</ul>
        }}
      </ReadState>
      {orphans.length ? (
        <ul data-own-jobs>
          {orphans.map(j => (
            <li key={j.slug} className="oc-proj" data-job-row={j.slug}>
              <b>{j.name}</b>
              <Job job={j} orders={orders} writes={writes} nowMs={nowMs} t={t} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function Digest({ owner, t }) {
  return (
    <section data-own-digest aria-label={t('own.digest.title', owner.digest.data?.hours ?? 24)}>
      <h3>{t('own.digest.title', owner.digest.data?.hours ?? 24)}</h3>
      <ReadState query={owner.digest} name="digest" t={t}>
        {data => (
          <div className="oc-counts">
            {DIGEST_GROUPS.map(g => (
              <div key={g} data-digest={g}>
                <span>{t(`own.digest.${g}`)}</span>
                <b>{data.groups[g].length}</b>
                {data.groups[g].slice(0, 5).map((r, i) => <span key={i}>{r.project}: {r.text}</span>)}
                {data.groups[g].length > 5 ? <span className="fine">{t('own.more', data.groups[g].length - 5)}</span> : null}
              </div>
            ))}
          </div>
        )}
      </ReadState>
    </section>
  )
}

function Project({ project: p, job, onDecision, orders, writes, nowMs, t }) {
  const verb = p.paused ? 'resume_product' : 'pause_product'
  const match = o => o.product === p.slug && o.verb !== 'cancel_product'   // that one's place is drawn by `Job`
  const running = Boolean(job?.running)
  return (
    <li className="oc-proj" data-project={p.slug} data-paused={p.paused ? '' : undefined}>
      <div className="row">
        <b>{p.name}</b>
        {p.paused ? <span className="oc-badge">{t('own.paused')}</span> : null}
        {!running && orders && writes.includes(verb) ? (
          <OrderButton verb={verb} label={t(`orders.verb.${verb}`)} orders={orders} data-board="" data-card={p.slug} onClick={() => orders.requestOwner(verb, { product: p.slug, code: p.name })} />
        ) : null}
      </div>
      {p.paused ? <p className="fine">{[p.pausedSinceMs != null ? t('own.since', t.ago(p.pausedSinceMs, nowMs)) : '', p.pauseReason].filter(Boolean).join(' · ')}</p> : null}
      {onDecision ? null : <Job job={job} orders={orders} writes={writes} nowMs={nowMs} t={t} />}
      {orders ? <OrderSlot id={p.slug} orders={orders} match={match} t={t} /> : null}
    </li>
  )
}

function Projects({ owner, orders, writes, nowMs, project, t }) {
  const data = owner.digest.data
  if (!data?.ok || !data.configured) return null
  const { slugsOnDecision } = placeJobs(data.jobs, shownDecisions(owner.decisions.data, project), data.projects)
  return (
    <section data-own-projects aria-label={t('own.projects')}>
      <h3>{t('own.projects')}</h3>
      {data.projects.length
        ? <ul>{data.projects.map(p => <Project key={p.slug} project={p} job={data.jobs.find(j => j.slug === p.slug)} onDecision={slugsOnDecision.has(p.slug)} orders={orders} writes={writes} nowMs={nowMs} t={t} />)}</ul>
        : <p className="fine" data-own-empty="projects">{t('own.empty.projects')}</p>}
    </section>
  )
}

function Ideas({ owner, orders, writes, t }) {
  const [text, setText] = useState('')
  const id = useId()
  const canAdd = orders && writes.includes('idea_add')
  const save = e => {
    e.preventDefault()
    if (!text.trim()) return
    orders.requestOwner('idea_add', { text, code: text.trim().split('\n')[0].slice(0, 60) })
  }
  // the box empties once the idea is really saved, never before
  const out = orders?.state.outcome
  const [seen, setSeen] = useState(null)
  if (out && out !== seen) {
    setSeen(out)
    if (out.verb === 'idea_add' && out.ok) setText('')
  }
  return (
    <section data-own-ideas aria-label={t('own.ideas.title')}>
      <h3>{t('own.ideas.title')}</h3>
      <p className="fine">{t('own.ideas.hint')}</p>
      <ReadState query={owner.ideas} name="ideas" t={t}>
        {data => {
          const pending = data.ideas.filter(i => i.status === 'pending')
          const started = data.ideas.filter(i => i.status === 'started')
          return (
            <>
              {canAdd ? (
                <form className="oc-idea-new" onSubmit={save}>
                  <label htmlFor={id} className="fine">{t('own.ideas.label')}</label>
                  <textarea id={id} className="oc-text" rows={3} maxLength={IDEA_MAX} value={text} onChange={e => setText(e.target.value)} />
                  <button type="submit" className="ux-b sm pri" data-order="idea_add" aria-disabled={!text.trim() || isBusy(orders.state) ? true : undefined}>{t('own.ideas.save')}</button>
                  <OrderSlot id="idea-new" orders={orders} match={o => o.verb === 'idea_add'} t={t} />
                </form>
              ) : null}
              {pending.length ? (
                <ul>
                  {pending.map(i => (
                    <li key={i.id} className="oc-proj" data-idea={i.id}>
                      <b>{i.title}</b>
                      {i.text !== i.title ? <pre className="oc-quote">{i.text}</pre> : null}
                      {orders ? (
                        <div className="oc-acts">
                          {writes.includes('idea_start') ? <OrderButton verb="idea_start" data-board="" data-card={i.id} label={t('own.ideas.start')} orders={orders} onClick={() => orders.requestOwner('idea_start', { idea: i.id, code: i.title })} /> : null}
                          {writes.includes('idea_discard') ? <OrderButton verb="idea_discard" data-board="" data-card={i.id} label={t('own.ideas.discard')} orders={orders} className="ghost" onClick={() => orders.requestOwner('idea_discard', { idea: i.id, code: i.title })} /> : null}
                        </div>
                      ) : null}
                      {orders ? <OrderSlot id={i.id} orders={orders} match={o => o.idea === i.id} t={t} /> : null}
                    </li>
                  ))}
                </ul>
              ) : <p className="fine" data-own-empty="ideas">{t('own.empty.ideas')}</p>}
              {started.length ? <p className="fine" data-ideas-started>{t('own.ideas.started', started.map(i => i.title).join(', '))}</p> : null}
            </>
          )
        }}
      </ReadState>
    </section>
  )
}

/** Below the decisions: what happened, the projects, the ideas. */
export function OwnerSections({ owner, orders, writes, nowMs, project, t }) {
  return (
    <div className="oc-own">
      <Digest owner={owner} t={t} />
      <Projects owner={owner} orders={orders} writes={writes} nowMs={nowMs} project={project} t={t} />
      <Ideas owner={owner} orders={orders} writes={writes} t={t} />
    </div>
  )
}
