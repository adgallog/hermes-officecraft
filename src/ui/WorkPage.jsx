import { EmptyState } from '@hermes/plugin-sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { coarseText, remainingText } from '../core/modelsTab.js'
import { tabScrollTarget } from '../core/tabScroll.js'
import { tabForKey } from '../core/tabs.js'
import { shouldRecheckHealth } from '../core/health.js'
import { nowStep, pickTab, stepKind, timeUsed, workOn, workStatus } from '../core/work.js'
import { useWork } from '../data/work.js'
import { toSceneModel } from '../scene/index.js'
import { Icon } from './icons.jsx'
import { PageHeader } from './PageHeader.jsx'
import { PAGE_CSS } from './pageStyles.js'
import { PANEL_CSS } from './panelStyles.js'
import { Portrait } from './Portrait.jsx'
import { ProfileNotice } from './ProfileNotice.jsx'
import * as s from './styles.js'
import { useOfficeData } from './useOfficeData.js'
import { useT } from './useT.js'
import { WORK_CSS } from './workStyles.js'

const STEP_ICON = { write: 'edit', terminal: 'terminal', read: 'eye', search: 'search', message: 'msg', thinking: 'spark', tool: 'gear' }

function useNow(stepMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs)
    return () => clearInterval(id)
  }, [stepMs])
  return now
}

/** An attribute selector value for an agent name: a name is the roster's, but it is never trusted inside a selector. */
const esc = v => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'))

const unitsOf = t => ({ d: t('ux.mod.unit.d'), h: t('ux.mod.unit.h'), min: t('ux.mod.unit.min'), s: t('ux.mod.unit.s') })

function Step({ step, t }) {
  const kind = stepKind(step)
  const text = step.summary || (step.kind === 'thinking' ? t('ux.work.thought') : '')
  return (
    <>
      <span className="ic" data-step={kind} title={t(`ux.work.kind.${kind}`)}><Icon name={STEP_ICON[kind]} size={14} /></span>
      <span className="tx" title={text}>{text}</span>
      <time className="ux-mono" title={step.atMs ? new Date(step.atMs).toLocaleTimeString(t.lang) : undefined}>{step.atMs ? t.ago(step.atMs) : ''}</time>
    </>
  )
}

function CopyPath({ path, t }) {
  const [state, setState] = useState(null)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(path)
      setState('copied')
    } catch {
      setState('copyFail')
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState(null), 2500)
  }
  return (
    <span className="oc-wk-copy">
      <button type="button" className="ux-b sm" data-wk-copy onClick={copy}><Icon name="copy" size={14} />{t('ux.work.copy')}</button>
      <span className="fine" role="status">{state ? t(`ux.work.${state}`) : ''}</span>
    </span>
  )
}

function Working({ a, nowMs, t }) {
  const c = a.card
  const time = timeUsed(c, nowMs)
  const now = nowStep(a.activity)
  const u = unitsOf(t)
  const w = a.worktree
  return (
    <div className="oc-wk-body" data-wk-working>
      <header className="oc-wk-head">
        <h2>{c.title}</h2>
        <span className="oc-wk-chips">
          {c.stage ? <span className="oc-wk-chip" data-chip="stage">{c.stage}</span> : null}
          {c.slice ? <span className="oc-wk-chip" data-chip="slice">{t('ux.work.slice', c.slice.index, c.slice.count)}{c.slice.title ? ` · ${c.slice.title}` : ''}</span> : null}
          {c.modelLabel ? <span className="oc-wk-chip" data-chip="model" title={c.model}>{t('ux.work.model')}: {c.modelLabel}</span> : null}
        </span>
      </header>
      {time ? (
        <div className="oc-wk-time" data-warn={time.warn ? '' : undefined}>
          <span className="oc-wk-bar" role="progressbar" aria-label={t('ux.work.timeLabel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(time.frac * 100)}>
            <i style={{ width: `${Math.round(time.frac * 100)}%` }} />
          </span>
          <span className="lb ux-mono" role="timer" aria-live="off" aria-label={time.over ? t('ux.work.timeOver') : t('ux.work.timeLeft', coarseText(time.leftMs, u))}>
            <span aria-hidden="true">{time.over ? t('ux.work.timeOver') : t('ux.work.timeLeft', remainingText(time.leftMs, u))}</span>
          </span>
        </div>
      ) : null}
      <section className="oc-wk-now" aria-label={t('ux.work.now')} data-wk-now>
        <h3>{t('ux.work.now')}</h3>
        {now ? <p className="big"><Step step={now} t={t} /></p> : <p className="fine">{t('ux.work.nowNone')}</p>}
      </section>
      <div className="oc-wk-cols">
        <section aria-label={t('ux.work.activity')}>
          <h3>{t('ux.work.activity')}<span className="n ux-mono">{a.activity.length || ''}</span></h3>
          {a.activity.length ? <ol className="oc-wk-tl" data-wk-activity>{a.activity.map((st, i) => <li key={`${st.atMs}-${i}`}><Step step={st} t={t} /></li>)}</ol> : <p className="fine">{t('ux.work.activityNone')}</p>}
        </section>
        <div className="oc-wk-side">
          {w ? (
            <>
              <section aria-label={t('ux.work.files')}>
                <h3>{t('ux.work.files')}<span className="n ux-mono">{(w.changedTotal || w.changed.length) || ''}</span></h3>
                {w.changed.length ? (
                  <ul className="oc-wk-files" data-wk-files>{w.changed.map(f => <li key={f.path}><b className="st ux-mono" data-st={f.status} title={t(`ux.work.st.${f.status}`)}>{f.status}</b><span className="tx" title={f.path}>{f.path}</span></li>)}</ul>
                ) : <p className="fine">{t('ux.work.filesNone')}</p>}
                {w.changedTotal > w.changed.length ? <p className="fine" data-wk-more>{t('ux.work.filesMore', w.changedTotal - w.changed.length)}</p> : null}
              </section>
              <section aria-label={t('ux.work.commits')}>
                <h3>{t('ux.work.commits')}<span className="n ux-mono">{w.commits.length || ''}</span></h3>
                {w.commits.length ? (
                  <ul className="oc-wk-commits" data-wk-commits>{w.commits.map(k => <li key={k.sha + k.message}><code className="ux-mono">{k.sha}</code><span className="tx" title={k.message}>{k.message}</span><time className="ux-mono">{k.atMs ? t.ago(k.atMs) : ''}</time></li>)}</ul>
                ) : <p className="fine">{t('ux.work.commitsNone')}</p>}
              </section>
              {w.path ? <CopyPath path={w.path} t={t} /> : null}
            </>
          ) : <p className="fine">{t('ux.work.noTree')}</p>}
        </div>
      </div>
    </div>
  )
}

function Resting({ a, t }) {
  return (
    <div className="oc-wk-body oc-wk-rest" data-wk-resting>
      <h2>{t('ux.work.resting')}</h2>
      <p>{t('ux.work.restingBody')}</p>
      <p className="fine">{a.lastDone ? t('ux.work.lastDone', a.lastDone.title, a.lastDone.finishedMs ? t.ago(a.lastDone.finishedMs) : '—') : t('ux.work.noneDone')}</p>
    </div>
  )
}

/**
 * The « En curso » page: one tab per agent of the software factory (those at work first), and in each what the agent is doing now: its card, the slice,
 * the model, the time it has left, the latest steps, the files it touched and what it saved. Read-only; the facts are the factory's own (`GET /work`).
 */
export function WorkPage({ ctx }) {
  const t = useT()
  const { health, liveOffice: office, profiles, liveNow: nowOffice } = useOfficeData(ctx)
  const query = useWork(ctx, { enabled: workOn(health.data) })
  const data = query.data ?? null
  const nowMs = useNow()
  // /work fails like a wrong profile (the user switched profile since /health was read): ask /health again, at most every WRONG_PROFILE_RETRY_MS
  const recheckAt = useRef(0)
  useEffect(() => {
    const now = Date.now()
    if (!shouldRecheckHealth(health.data, query.error, recheckAt.current, now)) return
    recheckAt.current = now
    health.refetch()
  }, [query.errorUpdatedAt])   // eslint-disable-line react-hooks/exhaustive-deps
  const [chosen, setChosen] = useState(null)
  const agents = data?.agents ?? []
  const tab = pickTab(agents, chosen)
  const rowRef = useRef(null)
  const sceneBy = useMemo(() => new Map(toSceneModel(office, { nowMs: nowOffice, profiles }).agents.map(a => [a.name, a])), [office, profiles, nowOffice])
  const minimal = useMemo(() => new Map(toSceneModel({ agents: agents.filter(a => !sceneBy.has(a.name)).map(a => ({ name: a.name, state: a.working ? 'working' : 'idle' })) }, {}).agents.map(a => [a.name, a])), [agents, sceneBy])
  const sceneOf = a => sceneBy.get(a.name) ?? minimal.get(a.name) ?? null
  useEffect(() => {
    const row = rowRef.current
    const el = row?.querySelector(`[data-wk-tab="${esc(tab ?? '')}"]`)
    if (!row || !el) return
    const r = row.getBoundingClientRect(), e = el.getBoundingClientRect()
    const to = tabScrollTarget(r.left, r.right, row.scrollLeft, e.left, e.right, 16)
    if (to !== row.scrollLeft) row.scrollLeft = to
  }, [tab])
  const onKey = useCallback(e => {
    const next = tabForKey(agents.map(a => a.name), tab, e.key)
    if (!next) return
    e.preventDefault()
    setChosen(next)
    const list = e.currentTarget
    requestAnimationFrame(() => list?.querySelector(`[data-wk-tab="${esc(next)}"]`)?.focus())
  }, [agents, tab])
  const status = workStatus({ health: health.data, workError: query.error, data })
  const picked = agents.find(a => a.name === tab) ?? null
  let body
  if (status === 'wrong_profile') {
    body = null   // the notice above says it, with the way back; the page recovers by itself once the user switches
  } else if (status === 'unreachable') {
    body = <EmptyState title={t('unreachableTitle')} description={t('unreachableBody')} />
  } else if (status === 'restart') {
    body = <p className="ux-empty" role="status" data-wk-restart>{t('ux.work.restart')}</p>
  } else if (status === 'nofactory') {
    body = <p className="ux-empty" data-wk-nofactory>{t('ux.work.noFactory')}</p>
  } else if (status === 'error') {
    body = <p className="ux-empty" role="alert" data-wk-error>{t('ux.work.error')}</p>
  } else if (status === 'loading') {
    body = <p className="ux-empty fine" role="status">{t('ux.work.loading')}</p>
  } else if (!agents.length) {
    body = <p className="ux-empty" data-wk-empty>{t('ux.work.empty')}</p>
  } else {
    body = (
      <aside className="ux-panel oc-wk" aria-label={t('ux.work.region')} data-work>
        <div className="ux-tabs" ref={rowRef} role="tablist" aria-label={t('ux.work.tabs')} onKeyDown={onKey}>
          {agents.map(a => (
            <button key={a.name} type="button" role="tab" id={`oc-wk-tab-${a.name}`} data-wk-tab={a.name} data-working={a.working ? '' : undefined} aria-selected={tab === a.name} aria-controls="oc-wk-panel"
              tabIndex={tab === a.name ? 0 : -1} className="ux-tab oc-wk-tab" onClick={() => setChosen(a.name)}>
              {sceneOf(a) ? <Portrait agent={sceneOf(a)} /> : null}
              <span className="nm">{a.name}</span>
              {a.working ? <><span className="ux-pulse oc-wk-dot" aria-hidden="true" /><span className="ux-vh">{t('ux.work.working')}</span></> : null}
            </button>
          ))}
        </div>
        <div className="ux-pbody" id="oc-wk-panel" role="tabpanel" aria-labelledby={`oc-wk-tab-${tab}`} tabIndex={0}>
          {data.stale || query.isError ? <p className="note fine" data-wk-stale>{t('ux.work.stale')}</p> : null}
          {picked?.working ? <Working a={picked} nowMs={nowMs} t={t} /> : picked ? <Resting a={picked} t={t} /> : null}
          {query.dataUpdatedAt ? <p className="fine oc-wk-read" data-wk-read>{t('ux.work.read', t.ago(query.dataUpdatedAt))}</p> : null}
        </div>
      </aside>
    )
  }
  return (
    <div className="ux" style={s.page} lang={t.lang}>
      <style>{PANEL_CSS + PAGE_CSS + WORK_CSS}</style>
      <PageHeader t={t} title={t('navWork')} counts={{ total: 0, working: 0 }} />
      {health.data?.reason === 'wrong_profile' ? <ProfileNotice ctx={ctx} t={t} /> : null}
      {body}
    </div>
  )
}
