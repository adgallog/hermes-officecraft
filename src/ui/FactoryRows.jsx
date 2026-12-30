import { useId, useState } from 'react'

import { gateOrder, gateRead } from '../core/owner.js'
import { DecisionFrame } from './DecisionCard.jsx'
import { CardOpen, CardOrders } from './Orders.jsx'

/**
 * What the owner judges a gate or an alert by: the card's own text (the plan, the PRD, the path of a deliverable...) and, for a gate, the
 * latest comments. All of it is written by bots: drawn as plain text (never a link, never markup), folded behind a button, and it is
 * neither a `title` nor part of a button's name. Links and paths stay text: copy them, they are not opened from here.
 */
export function Detail({ item, t }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const gate = item.kind === 'gate'
  return (
    <div className="oc-fdetail" data-factory-detail>
      <button type="button" className="ux-lnk" aria-expanded={open} aria-controls={id} data-factory-toggle onClick={() => setOpen(v => !v)}>
        {open ? t('ux.dec.gateHide') : t('ux.dec.gateShow')}
      </button>
      {open ? (
        <div id={id}>
          <p className="fine oc-fh">{t(gate ? 'ux.dec.gateBody' : 'ux.dec.alertBy')}</p>
          {item.cut ? <p className="fine oc-fcut" data-factory-cut>{t('ux.dec.gateCut')}</p> : null}
          {item.body ? <pre className="oc-fbody" data-factory-body>{item.body}</pre> : <p className="fine">{t('ux.dec.gateNoBody')}</p>}
          {item.comments?.length ? (
            <>
              <p className="fine oc-fh">{t('ux.dec.gateComments')}</p>
              <ul className="oc-fcom" data-factory-comments>
                {item.comments.map((c, i) => <li key={i}><b>{c.author}</b>: <span className="oc-fbody">{c.body}</span></li>)}
              </ul>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * One gate (« Factory approval ») or one alert (« Factory alert ») of the software factory, as a decision card: the project, the gate's name,
 * what it holds, and its orders (Approve / Reject… with a required reason; « Got it » for an alert). `row.factory` = src/core/panel.js `factoryItems`.
 */
export function FactoryRow({ row, decisions = null, orders, writes, openCard, grouped, project, nowMs, targeted, t }) {
  const f = row.factory
  const gate = f.kind === 'gate'
  const age = row.sinceMs ? t('inbox.created', t.ago(row.sinceMs)) : ''
  // a gate is answered only with what the panel read of it (its warning, its `rev`)
  const read = gate ? gateRead(decisions, f.board, f.id) : { state: 'legacy' }
  const answer = gateOrder(f, read, writes)
  return (
    <DecisionFrame
      id={f.id}
      attrs={{ 'data-card': f.id, 'data-board': f.board, 'data-factory': f.kind }}
      board={f.board}
      grouped={grouped}
      filtered={Boolean(project)}
      kind={f.kind}
      code={t(gate ? 'ux.dec.gate' : 'ux.dec.alert')}
      title={gate ? `${f.name} · ${f.board}` : f.title || f.id}
      detail={<Detail item={f} t={t} />}
      sinceMs={row.sinceMs}
      ageTip={age}
      nowMs={nowMs}
      agent={null}
      whoText={gate ? t('ux.dec.gateFor', f.name) : t('ux.dec.alertBy')}
      open={<CardOpen item={f} openKanban={openCard?.kanban ?? null} t={t} />}
      target={targeted}
      t={t}
    >
      {answer.item.warning ? <p className="oc-warnline" data-warning>{answer.item.warning}</p> : null}
      {read.state !== 'legacy' && read.state !== 'ready' ? <p className="fine" data-gate-read={read.state}>{t(`own.gateRead.${read.state}`)}</p> : null}
      {orders ? <CardOrders item={answer.item} orders={orders} writes={answer.writes} t={t} /> : null}
    </DecisionFrame>
  )
}
