import { useEffect, useMemo, useRef, useState } from 'react'

import {
  NO_FILTER, barSegments, clockText, coarseText, expiredKeys, filterModels, filtering, groupByProvider, highlight, localShare, percent,
  providerLabel, quotaNotes, remainingMs, remainingText, ringFraction, rolesOf, shareLevel, sortAgents, summarize, toneOf, visibleAgents, BUCKETS
} from '../core/modelsTab.js'
import { toSceneModel } from '../scene/index.js'
import { Icon } from './icons.jsx'
import { Portrait } from './Portrait.jsx'

const provOf = id => id.split(':', 1)[0]

/** The page's clock, once a second while the tab is shown: every countdown reads it, none fetches. */
function useNow(stepMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs)
    return () => clearInterval(id)
  }, [stepMs])
  return now
}

/** A role's word (the router's own name when the page has no word for it). */
function useRoleName(t) {
  return role => {
    const key = `ux.mod.role.${role}`
    const word = t(key)
    return word === key ? role : word
  }
}

const unitsOf = t => ({ d: t('ux.mod.unit.d'), h: t('ux.mod.unit.h'), min: t('ux.mod.unit.min'), s: t('ux.mod.unit.s') })
const dayWords = t => ({ today: t('ux.mod.day.today'), tomorrow: t('ux.mod.day.tomorrow') })

/**
 * The countdown of a model: a ring that empties and « vuelve en 04:37 ». It ticks from the page's clock (`nowMs`); at 0 it says « disponible de nuevo »
 * (the tab reads again by itself). A screen reader gets the time rounded to the minute, never a new text every second.
 */
function Countdown({ untilMs, nowMs, status, renew = false, fetching = false, t }) {
  const left = remainingMs(untilMs, nowMs)
  if (left == null) return null
  // ran out: the tab is reading again (« comprobando… »); if the answer has not changed it says « pendiente », never « available again » by itself
  if (left <= 0) return <span className="oc-cd done" data-cd={fetching ? 'checking' : 'pending'}>{fetching ? t('ux.mod.checking') : t('ux.mod.pending')}</span>
  const u = unitsOf(t)
  const text = remainingText(left, u)
  const when = (renew ? t('ux.mod.renews', text) : t('ux.mod.backIn', text))
  const frac = ringFraction(status, untilMs, nowMs)
  return (
    <span className="oc-cd" data-cd={status} role="timer" aria-live="off" aria-label={renew ? t('ux.mod.renews', coarseText(left, u)) : t('ux.mod.countdownLabel', coarseText(left, u))} title={clockText(untilMs, nowMs, dayWords(t))}>
      <span className="ring" style={{ '--p': `${Math.round(frac * 360)}deg` }} aria-hidden="true" />
      <span className="tx ux-mono" aria-hidden="true">{when}</span>
    </span>
  )
}

function Chips({ roles, roleName }) {
  return roles.length ? <span className="oc-md-roles">{roles.map(r => <span key={r} className="oc-chip-role">{roleName(r)}</span>)}</span> : null
}

function tipOf(m, t) {
  const lines = [`${t(`ux.mod.status.${m.status}`)}${m.reason ? `: ${m.reason}` : ''}`]
  if (m.lastError) lines.push(t('ux.mod.tip.lastError', m.lastError))
  lines.push(m.lastOkMs ? t('ux.mod.tip.lastOk', t.ago(m.lastOkMs)) : t('ux.mod.tip.never'))
  if (m.context) lines.push(t('ux.mod.tip.context', new Intl.NumberFormat(t.lang).format(m.context)))
  if (m.tools) lines.push(t('ux.mod.tip.tools'))
  if (m.vision) lines.push(t('ux.mod.tip.vision'))
  if (m.free) lines.push(t('ux.mod.tip.free'))
  return lines.join('\n')
}

function ModelCard({ m, nowMs, fetching, selected, dim, onSelect, roleName, t }) {
  return (
    <button type="button" className="oc-md" data-model={m.id} data-tone={m.tone} data-status={m.status} data-dim={dim ? '' : undefined} aria-pressed={selected} title={tipOf(m, t)} onClick={() => onSelect(m.id)}>
      <span className="oc-md-top">
        <span className="oc-md-dot" aria-hidden="true" />
        <span className="oc-md-name">{m.label}</span>
        {m.free ? <span className="oc-md-free">{t('ux.mod.free')}</span> : null}
      </span>
      <span className="oc-md-st">{t(`ux.mod.status.${m.status}`)}</span>
      <Chips roles={m.roles} roleName={roleName} />
      <span className="oc-md-today ux-mono">{t('ux.mod.today', m.todayOk, m.todayFail)}</span>
      <Countdown untilMs={m.untilMs} nowMs={nowMs} status={m.status} renew={m.status === 'exhausted'} fetching={fetching} t={t} />
    </button>
  )
}

function ProviderHead({ group, nowMs, fetching, t }) {
  const p = group.provider
  return (
    <h3 className="oc-pv-h" data-tone={p ? toneOf(p.status) : 'off'}>
      <span className="oc-md-dot" aria-hidden="true" />
      <span className="nm">{t('ux.mod.provider', group.label, group.models.length)}</span>
      {p ? <span className="ux-mono n">{p.rpd ? t('ux.mod.used', p.usedToday, p.rpd) : p.local ? '' : t('ux.mod.usedNoLimit', p.usedToday)}</span> : null}
      {p && p.rpd ? <span className="oc-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (p.usedToday / p.rpd) * 100)}%` }} /></span> : null}
      {p && p.status === 'exhausted' ? <Countdown untilMs={p.untilMs ?? p.resetsAtMs} nowMs={nowMs} status="exhausted" renew fetching={fetching} t={t} /> : null}
    </h3>
  )
}

function AgentRow({ a, byId, localOf, selected, dim, onAgent, onModel, picked, nowMs, scene, roleName, t }) {
  const cur = a.currentModel ? byId.get(a.currentModel) : null
  const segs = barSegments(a.window)
  const share = localShare(a.window, id => localOf(provOf(id)))
  const level = shareLevel(share)
  const label = id => byId.get(id)?.label ?? id
  const summary = a.window.filter(w => w.ok > 0).map(w => t('ux.mod.agent.segment', label(w.model), w.ok)).concat(segs.some(s => s.kind === 'fail') ? [t('ux.mod.agent.failSegment', segs.find(s => s.kind === 'fail').n)] : []).join(', ')
  return (
    <li className="oc-ag" data-agent={a.name} data-dim={dim ? '' : undefined} data-sel={selected ? '' : undefined}>
      <span className="pt">{scene ? <Portrait agent={scene} /> : null}</span>
      <button type="button" className="oc-ag-name" aria-pressed={selected} title={t('ux.mod.agent.pick', a.name)} onClick={() => onAgent(a.name)}>
        <b>{a.name}</b>{a.role ? <span className="role">{roleName(a.role)}</span> : null}
      </button>
      {cur ? (
        <button type="button" className="oc-ag-cur" data-tone={cur.tone} aria-pressed={picked === cur.id} title={tipOf(cur, t)} onClick={() => onModel(cur.id)}>
          <span className="oc-md-dot" aria-hidden="true" />
          <span className="nm">{cur.label}</span>
          <span className="now">{t('ux.mod.agent.now')}</span>
        </button>
      ) : <span className="oc-ag-cur none">{a.currentModel ? label(a.currentModel) : t('ux.mod.agent.none')}</span>}
      {segs.length ? (
        <span className="oc-bar" role="img" aria-label={`${t('ux.mod.agent.bar')}: ${summary}`}>
          {segs.map((s, i) => (
            <span key={s.model ?? 'fail'} className="seg" data-kind={s.kind} data-prov={s.model ? provOf(s.model) : undefined} style={{ flexGrow: s.pct }} title={s.kind === 'fail' ? t('ux.mod.agent.failSegment', s.n) : t('ux.mod.agent.segment', label(s.model), s.n)} data-i={i} />
          ))}
        </span>
      ) : <span className="oc-bar empty">{t('ux.mod.agent.idle')}</span>}
      {segs.length ? <span className="oc-share ux-mono" data-level={level} title={level === 'warn' ? t('ux.mod.agent.shareWarn', percent(share)) : undefined}>{level === 'warn' ? <Icon name="warn" size={12} /> : null}{t('ux.mod.agent.share', percent(share))}</span> : <span />}
    </li>
  )
}

/**
 * The « Modelos » tab: which models the factory's agents use, which are available, which ran out of quota and a live countdown to the next quota.
 * Read-only; the numbers are the router's own (`GET /models`). A model card or an agent row highlights what goes with it; the big numbers filter.
 */
export function ModelsTab({ models: view, sceneBy = null, t }) {
  const q = view.query
  const data = q.data ?? null
  const nowMs = useNow()
  const [filter, setFilter] = useState(NO_FILTER)
  const [sel, setSel] = useState(null)
  const roleName = useRoleName(t)
  const seen = useRef(new Set())
  // a countdown that ran out: read again, once for each (the page does not wait for the next poll)
  useEffect(() => {
    if (!data?.configured) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return   // nobody sees it: the next tick after the window is back reads
    const keys = expiredKeys([...data.models, ...data.providers], nowMs, seen.current)
    if (!keys.length) return
    if (seen.current.size > 400) seen.current.clear()
    for (const k of keys) seen.current.add(k)
    q.refetch()
  }, [nowMs, data, q])
  const models = data?.models ?? []
  const providers = data?.providers ?? []
  const byId = useMemo(() => new Map(models.map(m => [m.id, m])), [models])
  const localIds = useMemo(() => new Set(providers.filter(p => p.local).map(p => p.id)), [providers])
  const shown = useMemo(() => filterModels(models, filter), [models, filter])
  const groups = useMemo(() => groupByProvider(shown, providers), [shown, providers])
  const counts = useMemo(() => summarize(models), [models])
  const roles = useMemo(() => rolesOf(models, data?.agents ?? []), [models, data])
  const agents = useMemo(() => sortAgents(visibleAgents(data?.agents ?? [], byId, filter)), [data, byId, filter])
  const hl = useMemo(() => highlight(sel, data?.agents ?? []), [sel, data])
  const scenes = useMemo(() => {
    const rest = agents.filter(a => !sceneBy?.has(a.name)).map(a => ({ name: a.name, state: 'idle' }))
    return new Map([...(sceneBy ? agents.filter(a => sceneBy.has(a.name)).map(a => [a.name, sceneBy.get(a.name)]) : []), ...toSceneModel({ agents: rest }, {}).agents.map(a => [a.name, a])])
  }, [agents, sceneBy])
  const toggle = (kind, id) => setSel(s => (s && s.kind === kind && s.id === id ? null : { kind, id }))
  const setRole = role => setFilter(f => ({ ...f, role: f.role === role ? 'all' : role }))
  const setBucket = bucket => setFilter(f => ({ ...f, bucket: f.bucket === bucket ? 'all' : bucket }))
  const notes = quotaNotes(providers)
  const live = Boolean(data?.configured)
  const down = live && !data.routerUp
  const soft = data && (data.stale || q.isError)
  return (
    <section data-models aria-label={t('ux.mod.region')} aria-busy={q.isLoading ? 'true' : undefined}>
      <div className="ux-pbar" role="group" aria-label={t('ux.mod.filter.label')}>
        <span className="ux-seg" role="group" aria-label={t('ux.mod.filter.role')}>
          <button type="button" aria-pressed={filter.role === 'all'} data-mod-role="" onClick={() => setFilter(f => ({ ...f, role: 'all' }))}>{t('ux.mod.filter.all')}</button>
          {roles.map(r => <button key={r} type="button" aria-pressed={filter.role === r} data-mod-role={r} onClick={() => setRole(r)}>{roleName(r)}</button>)}
        </span>
        <button type="button" className="ux-b sm oc-prob" aria-pressed={filter.problems} data-mod-problems onClick={() => setFilter(f => ({ ...f, problems: !f.problems }))}>
          <Icon name="warn" size={14} />{t('ux.mod.filter.problems')}
        </button>
        {filtering(filter) ? <button type="button" className="ux-lnk" data-mod-clear onClick={() => { setFilter(NO_FILTER); setSel(null) }}>{t('ux.mod.filter.clear')}</button> : null}
        <span className="grow" />
        {q.dataUpdatedAt ? <span className="fine" data-mod-read>{t('ux.mod.updated', t.ago(q.dataUpdatedAt))}</span> : null}
        <button type="button" className="ux-b sm ico" data-mod-refresh aria-label={t('ux.mod.refresh')} disabled={q.isFetching} onClick={() => q.refetch()}>
          <Icon name="replay" size={14} />
        </button>
      </div>
      {q.isError && !data ? <p className="ux-empty" role="alert" data-mod-error>{t('ux.mod.error')}</p> : null}
      {q.isLoading ? <p className="ux-empty fine">{t('ux.mod.loading')}</p> : null}
      {soft ? <p className="note fine" data-mod-stale>{t('ux.mod.stale')}</p> : null}
      {down ? (
        <div className="oc-down" role="alert" data-mod-down>
          <Icon name="crit" size={16} /><div><b>{t('ux.mod.routerDown')}</b><p>{t('ux.mod.routerDownHint')}</p></div>
        </div>
      ) : null}
      {data && !data.configured ? <p className="ux-empty" data-mod-nofactory>{t('ux.mod.noFactory')}</p> : null}
      {live ? (
        <>
          <div className="oc-sum" role="group" aria-label={t('ux.mod.filter.status')}>
            {BUCKETS.map(b => (
              <button key={b} type="button" className="oc-big" data-bucket={b} data-zero={counts[b] ? undefined : ''} aria-pressed={filter.bucket === b} title={t(`ux.mod.sumTip.${b}`)} onClick={() => setBucket(b)}>
                <span className="n ux-mono">{counts[b]}</span>
                <span className="l">{t(`ux.mod.sum.${b}`)}</span>
              </button>
            ))}
          </div>
          <ul className="oc-notes fine" aria-label={t('ux.mod.sum.label')}>
            {notes.map(n => (
              <li key={n.id} data-quota={n.id} data-full={n.full ? '' : undefined}>
                <b>{n.full ? t('ux.mod.quotaFull', n.label) : t('ux.mod.quota', n.label, `${n.used} / ${n.limit}`)}</b>
                {n.resetsAtMs ? <> · <span className="ux-mono" title={clockText(n.resetsAtMs, nowMs, dayWords(t))}>{t('ux.mod.renews', remainingText(remainingMs(n.resetsAtMs, nowMs), unitsOf(t)) || '0 s')}</span></> : null}
              </li>
            ))}
            {counts.off ? <li data-quota="off">{t('ux.mod.off', counts.off)}</li> : null}
          </ul>
          {!models.length ? <p className="ux-empty" data-mod-empty>{t('ux.mod.empty')}</p> : (
            <>
              <h2 className="oc-sec">{t('ux.mod.group.models')}</h2>
              <p className="fine oc-hint">{t('ux.mod.group.hint')}</p>
              {groups.map(g => (
                <section key={g.id} className="oc-pv" data-provider={g.id} aria-label={providerLabel(g.id)}>
                  <ProviderHead group={g} nowMs={nowMs} fetching={q.isFetching} t={t} />
                  <div className="oc-grid">
                    {g.models.map(m => <ModelCard key={m.id} m={m} nowMs={nowMs} fetching={q.isFetching} selected={sel?.kind === 'model' && sel.id === m.id} dim={hl.on && !hl.models.has(m.id)} onSelect={id => toggle('model', id)} roleName={roleName} t={t} />)}
                  </div>
                </section>
              ))}
              {!groups.length ? <p className="ux-empty fine">{t('ux.mod.empty')}</p> : null}
              {data.agents.length ? (
                <>
                  <h2 className="oc-sec">{t('ux.mod.group.agents')}</h2>
                  <ul className="oc-ags" data-mod-agents>
                    {agents.map(a => (
                      <AgentRow key={a.name} a={a} byId={byId} localOf={id => localIds.has(id)} selected={sel?.kind === 'agent' && sel.id === a.name} picked={sel?.kind === 'model' ? sel.id : null}
                        dim={hl.on && !hl.agents.has(a.name)} onAgent={name => toggle('agent', name)} onModel={id => toggle('model', id)} nowMs={nowMs} scene={scenes.get(a.name) ?? null} roleName={roleName} t={t} />
                    ))}
                  </ul>
                </>
              ) : null}
            </>
          )}
        </>
      ) : null}
    </section>
  )
}
