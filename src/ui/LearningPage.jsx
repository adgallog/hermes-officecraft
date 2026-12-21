import { EmptyState } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { shouldRecheckHealth } from '../core/health.js'
import {
  ALL_TAB, TEXT_MAX, cleanText, commandBody, failedFor, groupLessons, learningOn, learningStatus, pendingView, pickTab, proposedCount, tabNames, tilesOf
} from '../core/learning.js'
import { tabScrollTarget } from '../core/tabScroll.js'
import { tabForKey } from '../core/tabs.js'
import { sendCommand, useLearning } from '../data/learning.js'
import { toSceneModel } from '../scene/index.js'
import { Icon } from './icons.jsx'
import { LEARNING_CSS } from './learningStyles.js'
import { PageHeader } from './PageHeader.jsx'
import { PAGE_CSS } from './pageStyles.js'
import { PANEL_CSS } from './panelStyles.js'
import { Portrait } from './Portrait.jsx'
import { ProfileNotice } from './ProfileNotice.jsx'
import * as s from './styles.js'
import { useOfficeData } from './useOfficeData.js'
import { useT } from './useT.js'

/** An attribute selector value for a tab name: a name is the roster's, but it is never trusted inside a selector. */
const esc = v => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'))
const ERRORS = ['rate_limited', 'queue_full', 'text', 'agent', 'stage', 'id', 'write_failed', 'unreachable', 'not_configured']
const ARROW = { up: '↑', down: '↓', flat: '→' }

function useNow(stepMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs)
    return () => clearInterval(id)
  }, [stepMs])
  return now
}

function Tiles({ info, t }) {
  if (!info) return <p className="fine" data-ln-noscore>{t('ux.learn.noScore')}</p>
  const fmt = n => new Intl.NumberFormat(t.lang, { maximumFractionDigits: 1 }).format(n)
  return (
    <ul className="oc-ln-tiles" data-ln-tiles aria-label={t('ux.learn.tiles')}>
      {info.tiles.map(x => (
        <li key={x.key} data-tile={x.key} data-tone={x.trend?.tone}>
          <span className="lb">{t(`ux.learn.tile.${x.key}`)}</span>
          <b className="ux-mono">{fmt(x.value)}{x.key === 'avgMinutes' ? <small> {t('ux.learn.tile.min')}</small> : null}</b>
          {x.trend ? (
            <span className="tr" title={t('ux.learn.tile.vs', fmt(x.now), fmt(x.before))}>
              <span aria-hidden="true">{ARROW[x.trend.dir]}</span>
              <span>{t(`ux.learn.trend.${x.trend.tone}`, fmt(Math.abs(x.trend.delta)))}</span>
            </span>
          ) : <span className="tr" aria-hidden="true">&nbsp;</span>}
        </li>
      ))}
      <li data-tile="lessonsActive"><span className="lb">{t('ux.learn.tile.lessonsActive')}</span><b className="ux-mono">{fmt(info.lessonsActive)}</b><span className="tr" aria-hidden="true">&nbsp;</span></li>
      <li data-tile="recurrences" data-tone={info.recurrences ? 'bad' : undefined}><span className="lb">{t('ux.learn.tile.recurrences')}</span><b className="ux-mono">{fmt(info.recurrences)}</b><span className="tr" aria-hidden="true">&nbsp;</span></li>
    </ul>
  )
}

function Editor({ lesson, stages, approve, busy, onSave, onCancel, t }) {
  const [text, setText] = useState(lesson.text)
  const [stage, setStage] = useState(lesson.stage ?? '')
  const ok = cleanText(text) !== null
  return (
    <form className="oc-ln-edit" data-ln-editor onSubmit={e => { e.preventDefault(); if (ok && !busy) onSave({ text, stage: stage || undefined }) }}>
      <textarea rows={3} value={text} maxLength={TEXT_MAX} aria-label={t('ux.learn.owner.label')} onChange={e => setText(e.target.value)} autoFocus />
      <div className="row">
        <select value={stage} aria-label={t('ux.learn.owner.stage')} onChange={e => setStage(e.target.value)}>
          <option value="">{t('ux.learn.owner.anyStage')}</option>
          {stages.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        <span className="fine ux-mono" aria-live="off">{t('ux.learn.owner.count', [...text].length, TEXT_MAX)}</span>
        <button type="submit" className="oc-btn" aria-disabled={!ok || busy} disabled={!ok || busy}>{approve ? t('ux.learn.action.saveApprove') : t('ux.learn.action.save')}</button>
        <button type="button" className="oc-btn oc-btn-quiet" onClick={onCancel}>{t('ux.learn.action.cancel')}</button>
      </div>
    </form>
  )
}

function Lesson({ l, kind, waiting, stages, editing, onEdit, onStopEdit, run, t }) {
  const [sure, setSure] = useState(false)
  const busy = Boolean(waiting?.length)
  const act = (op, label, extra = '') => <button type="button" className={`oc-btn ${extra}`.trim()} data-ln-act={op} disabled={busy} aria-disabled={busy} onClick={() => run(op, { id: l.id })}>{label}</button>
  return (
    <li className="oc-ln-lesson" data-lesson={l.id} data-kind={kind} data-pending={busy ? '' : undefined}>
      <p className="tx">{l.text}</p>
      <div className="meta">
        <span className="oc-ln-badge" data-origin={l.origin}>{t(`ux.learn.origin.${l.origin}`)}</span>
        {l.stage ? <span className="oc-ln-badge" data-stage="">{l.stage}</span> : null}
        {l.sourceKind || l.sourceRef ? <span className="fine" title={t('ux.learn.source')}>{[l.sourceKind, l.sourceRef].filter(Boolean).join(' · ')}</span> : null}
        {l.updatedMs ? <time className="fine ux-mono" title={new Date(l.updatedMs).toLocaleString(t.lang)}>{t.ago(l.updatedMs)}</time> : null}
        {kind === 'active' || kind === 'owner' ? <span className="fine">{t('ux.learn.applied', l.applied)}</span> : null}
        {(kind === 'active' || kind === 'owner') && l.recurrences > 0 ? <span className="oc-ln-badge" data-warn="" title={t('ux.learn.recurredHint')}>{t('ux.learn.recurred', l.recurrences)}</span> : null}
        {busy ? <span className="oc-ln-badge" data-wait="" role="status">{t('ux.learn.pending')} · {waiting.map(op => t(`ux.learn.pendingOp.${op}`)).join(', ')}</span> : null}
      </div>
      {editing ? (
        <Editor lesson={l} stages={stages} approve={kind === 'proposed'} busy={busy} t={t} onCancel={onStopEdit}
          onSave={({ text, stage }) => { onStopEdit(); run('edit', { id: l.id, text, stage }, kind === 'proposed' ? { then: 'approve' } : undefined) }} />
      ) : (
        <div className="acts">
          {kind === 'proposed' ? <>{act('approve', t('ux.learn.action.approve'))}{act('reject', t('ux.learn.action.reject'))}</> : null}
          {kind === 'active' ? <>{act('retire', t('ux.learn.action.retire'))}{act('pin', t('ux.learn.action.pin'))}</> : null}
          {kind === 'owner' ? <>{act('unpin', t('ux.learn.action.unpin'))}</> : null}
          {kind === 'history' ? act('reactivate', t('ux.learn.action.reactivate')) : null}
          {kind !== 'history' ? <button type="button" className="oc-btn" data-ln-act="edit" disabled={busy} aria-disabled={busy} onClick={onEdit}>{kind === 'proposed' ? t('ux.learn.action.editApprove') : t('ux.learn.action.edit')}</button> : null}
          {kind === 'owner' ? (
            <button type="button" className="oc-btn oc-btn-danger" data-ln-act="delete" disabled={busy} aria-disabled={busy}
              onClick={() => { if (sure) { setSure(false); run('delete', { id: l.id }) } else setSure(true) }} onBlur={() => setSure(false)}>
              {sure ? t('ux.learn.action.deleteSure') : t('ux.learn.action.delete')}
            </button>
          ) : null}
        </div>
      )}
    </li>
  )
}

function Section({ id, title, count, children, none }) {
  return (
    <section className="oc-ln-sec" aria-labelledby={`oc-ln-h-${id}`} data-ln-sec={id}>
      <h3 id={`oc-ln-h-${id}`}>{title}<span className="n ux-mono">{count || ''}</span></h3>
      {count ? children : <p className="fine">{none}</p>}
    </section>
  )
}

function Agent({ view, agent, pend, run, notice, onDismiss, onDismissNotice, t }) {
  const groups = useMemo(() => groupLessons(view, agent), [view, agent])
  const info = useMemo(() => tilesOf(view, agent), [view, agent])
  const [editing, setEditing] = useState(null)
  const [draft, setDraft] = useState('')
  const [stage, setStage] = useState('')
  const failed = failedFor(pend.failed, view, agent)
  const adds = pend.adds.filter(c => c.agent === agent)
  const ok = cleanText(draft) !== null
  const add = async e => {
    e.preventDefault()
    if (!ok) return
    const sent = await run('add', { agent, text: draft, stage: stage || undefined })
    if (sent) { setDraft(''); setStage('') }
  }
  const row = (l, kind) => <Lesson key={l.id} l={l} kind={kind} waiting={pend.ids.get(l.id)} stages={view.stages} editing={editing === l.id} onEdit={() => setEditing(l.id)} onStopEdit={() => setEditing(null)} run={run} t={t} />
  return (
    <div className="oc-ln-body">
      {agent === ALL_TAB ? <p className="fine">{t('ux.learn.allHint')}</p> : null}
      {info || agent !== ALL_TAB ? <Tiles info={info} t={t} /> : null}
      {notice ? <p className="oc-ln-note" role="alert" data-ln-notice>{t(`ux.learn.err.${ERRORS.includes(notice) ? notice : 'failed'}`)} <button type="button" className="oc-btn oc-btn-quiet" onClick={onDismissNotice}>{t('ux.learn.failed.dismiss')}</button></p> : null}
      {failed.length ? (
        <ul className="oc-ln-failed" data-ln-failed aria-label={t('ux.learn.failed.title')}>
          {failed.map(c => (
            <li key={c.file}>
              <span><b>{t(`ux.learn.pendingOp.${c.op}`)}</b>{c.text ? `: ${c.text}` : ''}</span>
              <span className="fine">{c.error ?? t('ux.learn.failed.noReason')}</span>
              <button type="button" className="oc-btn oc-btn-quiet" onClick={() => onDismiss(c.file)}>{t('ux.learn.failed.dismiss')}</button>
            </li>
          ))}
        </ul>
      ) : null}
      <Section id="owner" title={t('ux.learn.owner.title')} count={groups.owner.length + adds.length} none={t('ux.learn.owner.none')}>
        <ul className="oc-ln-list" data-ln-owner>
          {adds.map(c => <li key={c.file} className="oc-ln-lesson" data-pending="" data-kind="owner"><p className="tx">{c.text}</p><div className="meta"><span className="oc-ln-badge" data-wait="" role="status">{t('ux.learn.pending')} · {t('ux.learn.pendingOp.add')}</span></div></li>)}
          {groups.owner.map(l => row(l, 'owner'))}
        </ul>
      </Section>
      <form className="oc-ln-add" data-ln-add onSubmit={add}>
        <label className="fine" htmlFor="oc-ln-new">{t('ux.learn.owner.label')}</label>
        <textarea id="oc-ln-new" rows={2} value={draft} maxLength={TEXT_MAX} placeholder={t('ux.learn.owner.placeholder')} onChange={e => setDraft(e.target.value)} />
        <div className="row">
          <select value={stage} aria-label={t('ux.learn.owner.stage')} onChange={e => setStage(e.target.value)}>
            <option value="">{t('ux.learn.owner.anyStage')}</option>
            {view.stages.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
          <span className="fine ux-mono">{t('ux.learn.owner.count', [...draft].length, TEXT_MAX)}</span>
          <button type="submit" className="oc-btn" data-ln-add-go disabled={!ok} aria-disabled={!ok}><Icon name="plus" size={14} /> {t('ux.learn.owner.add')}</button>
        </div>
      </form>
      <Section id="proposed" title={t('ux.learn.proposed.title')} count={groups.proposed.length} none={t('ux.learn.proposed.none')}>
        <ul className="oc-ln-list" data-ln-proposed>{groups.proposed.map(l => row(l, 'proposed'))}</ul>
      </Section>
      <Section id="active" title={t('ux.learn.active.title')} count={groups.active.length} none={t('ux.learn.active.none')}>
        <ul className="oc-ln-list" data-ln-active>{groups.active.map(l => row(l, 'active'))}</ul>
      </Section>
      <details className="oc-ln-hist" data-ln-history>
        <summary>{t('ux.learn.history.title')}<span className="n ux-mono">{groups.history.length || ''}</span></summary>
        {groups.history.length ? <ul className="oc-ln-list">{groups.history.map(l => row(l, 'history'))}</ul> : <p className="fine">{t('ux.learn.history.none')}</p>}
      </details>
    </div>
  )
}

/**
 * The « Aprendizaje » page: the owner's control panel for how each factory agent learns. One tab per agent (and one for the whole factory): the scorecard
 * with its trends, the owner's own instructions, the lessons proposed for review, the active ones and the history. Every change is a command the factory
 * applies by itself within seconds (`POST /learning/command`); until the read shows it, the lesson says « pendiente ».
 */
export function LearningPage({ ctx }) {
  const t = useT()
  const { health, liveOffice: office, profiles, liveNow: nowOffice } = useOfficeData(ctx)
  const query = useLearning(ctx, { enabled: learningOn(health.data) })
  const data = query.data ?? null
  const nowMs = useNow()
  const recheckAt = useRef(0)
  useEffect(() => {
    const now = Date.now()
    if (!shouldRecheckHealth(health.data, query.error, recheckAt.current, now)) return
    recheckAt.current = now
    health.refetch()
  }, [query.errorUpdatedAt])   // eslint-disable-line react-hooks/exhaustive-deps
  const [chosen, setChosen] = useState(null)
  const [sent, setSent] = useState([])
  const [dismissed, setDismissed] = useState([])
  const [notice, setNotice] = useState(null)
  const names = useMemo(() => (data ? tabNames(data) : [ALL_TAB]), [data])
  const tab = pickTab(names, chosen)
  const rowRef = useRef(null)
  const agents = data?.roster ?? []
  const sceneBy = useMemo(() => new Map(toSceneModel(office, { nowMs: nowOffice, profiles }).agents.map(a => [a.name, a])), [office, profiles, nowOffice])
  const minimal = useMemo(() => new Map(toSceneModel({ agents: agents.filter(a => !sceneBy.has(a.name)).map(a => ({ name: a.name, state: 'idle' })) }, {}).agents.map(a => [a.name, a])), [agents, sceneBy])
  const sceneOf = name => sceneBy.get(name) ?? minimal.get(name) ?? null
  const pend = useMemo(() => (data ? pendingView(sent, data, nowMs, dismissed) : null), [sent, data, nowMs, dismissed])
  useEffect(() => { if (pend && pend.sent.length !== sent.length) setSent(pend.sent) }, [pend])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const row = rowRef.current
    const el = row?.querySelector(`[data-ln-tab="${esc(tab ?? '')}"]`)
    if (!row || !el) return
    const r = row.getBoundingClientRect(), e = el.getBoundingClientRect()
    const to = tabScrollTarget(r.left, r.right, row.scrollLeft, e.left, e.right, 16)
    if (to !== row.scrollLeft) row.scrollLeft = to
  }, [tab])
  const onKey = useCallback(e => {
    const next = tabForKey(names, tab, e.key)
    if (!next) return
    e.preventDefault()
    setChosen(next)
    requestAnimationFrame(() => e.currentTarget?.querySelector(`[data-ln-tab="${esc(next)}"]`)?.focus())
  }, [names, tab])
  // one command; `then` = a second one on the same lesson right after (edit and approve). -> true when the factory's folder took it.
  const run = useCallback(async (op, fields, opts) => {
    const body = commandBody(op, fields)
    if (!body) { setNotice('text'); return false }
    const res = await sendCommand(ctx, body)
    if (!res.ok) { setNotice(res.reason); return false }
    setNotice(null)
    let entries = [{ file: res.file, op, id: body.id ?? null, agent: body.agent ?? null, text: body.text ?? null, atMs: Date.now() }]
    if (opts?.then) {
      const second = await sendCommand(ctx, commandBody(opts.then, { id: body.id }))
      if (second.ok) entries = [...entries, { file: second.file, op: opts.then, id: body.id, agent: null, text: null, atMs: Date.now() }]
      else setNotice(second.reason)
    }
    setSent(list => [...list, ...entries])
    query.refetch()
    return true
  }, [ctx, query.refetch])   // eslint-disable-line react-hooks/exhaustive-deps
  const status = learningStatus({ health: health.data, error: query.error, data })
  let body
  if (status === 'wrong_profile') {
    body = null
  } else if (status === 'unreachable') {
    body = <EmptyState title={t('unreachableTitle')} description={t('unreachableBody')} />
  } else if (status === 'restart') {
    body = <p className="ux-empty" role="status" data-ln-restart>{t('ux.learn.restart')}</p>
  } else if (status === 'nofactory') {
    body = <p className="ux-empty" data-ln-nofactory>{t('ux.learn.noFactory')}</p>
  } else if (status === 'nodata') {
    body = <p className="ux-empty" role="status" data-ln-nodata>{t('ux.learn.noData')}</p>
  } else if (status === 'error') {
    body = <p className="ux-empty" role="alert" data-ln-error>{t('ux.learn.error')}</p>
  } else if (status === 'loading') {
    body = <p className="ux-empty fine" role="status">{t('ux.learn.loading')}</p>
  } else {
    body = (
      <aside className="ux-panel oc-ln" aria-label={t('ux.learn.region')} data-learning>
        <div className="ux-tabs" ref={rowRef} role="tablist" aria-label={t('ux.learn.tabs')} onKeyDown={onKey}>
          {names.map(name => {
            const n = proposedCount(data, name)
            const who = name === ALL_TAB ? null : sceneOf(name)
            return (
              <button key={name} type="button" role="tab" id={`oc-ln-tab-${name === ALL_TAB ? 'all' : name}`} data-ln-tab={name} aria-selected={tab === name} aria-controls="oc-ln-panel"
                tabIndex={tab === name ? 0 : -1} className="ux-tab oc-ln-tab" onClick={() => setChosen(name)}>
                {name === ALL_TAB ? <Icon name="layers" size={18} /> : who ? <Portrait agent={who} /> : null}
                <span className="nm">{name === ALL_TAB ? t('ux.learn.all') : name}</span>
                {n ? <><span className="oc-ln-n ux-mono" data-ln-n aria-hidden="true">{n}</span><span className="ux-vh">{t('ux.learn.proposedN', n)}</span></> : null}
              </button>
            )
          })}
        </div>
        <div className="ux-pbody" id="oc-ln-panel" role="tabpanel" aria-labelledby={`oc-ln-tab-${tab === ALL_TAB ? 'all' : tab}`} tabIndex={0}>
          {query.isError ? <p className="note fine" data-ln-stale>{t('ux.learn.stale')}</p> : null}
          <Agent key={tab} view={data} agent={tab} pend={pend} run={run} notice={notice} t={t}
            onDismiss={file => setDismissed(d => [...d, file])} onDismissNotice={() => setNotice(null)} />
          {query.dataUpdatedAt ? <p className="fine oc-ln-read" data-ln-read>{t('ux.learn.read', t.ago(query.dataUpdatedAt))}</p> : null}
        </div>
      </aside>
    )
  }
  return (
    <div className="ux" style={s.page} lang={t.lang}>
      <style>{PANEL_CSS + PAGE_CSS + LEARNING_CSS}</style>
      <PageHeader t={t} title={t('navLearn')} counts={{ total: 0, working: 0 }} />
      {health.data?.reason === 'wrong_profile' ? <ProfileNotice ctx={ctx} t={t} /> : null}
      {body}
    </div>
  )
}
