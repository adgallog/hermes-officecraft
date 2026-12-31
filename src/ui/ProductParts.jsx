import { STEPS } from '../core/products.js'

/** The real steps of a preparation: the one in course named, the earlier ones filled. */
export function Progress({ run, t }) {
  const at = STEPS.indexOf(run.step)
  return (
    <div className="oc-pr-box" data-pr-progress={run.step ?? ''}>
      <p className="oc-pr-now" role="status"><span className="oc-pr-spin" aria-hidden="true" />{t(`ux.products.step.${at < 0 ? 'wait' : run.step}`)}</p>
      <ol className="oc-pr-steps" aria-hidden="true">
        {STEPS.map((step, i) => <li key={step} data-step={i < at ? 'done' : i === at ? 'now' : 'todo'} />)}
      </ol>
    </div>
  )
}

export function Problem({ title, text }) {
  return (
    <div className="oc-pr-box" data-tone="bad" role="alert">
      <p><b>{title}</b></p>
      {text ? <p>{text}</p> : null}
    </div>
  )
}
