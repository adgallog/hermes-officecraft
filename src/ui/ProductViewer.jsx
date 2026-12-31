import { useEffect, useRef, useState } from 'react'

import { BEZEL, DEVICES, deviceScale, frameUrl, updateBlocked, versionOutdated } from '../core/products.js'
import { Icon } from './icons.jsx'
import { Problem, Progress } from './ProductParts.jsx'

const appOrigin = () => (typeof window !== 'undefined' ? window.location.origin : '')

/** The box the device frame has to fit in, followed as the pane is resized. */
function useBox(ref) {
  const [box, setBox] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver !== 'function') return undefined
    const seen = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }))
    seen.observe(el)
    return () => seen.disconnect()
  }, [ref])
  return box
}

/**
 * One open product inside the page. The iframe is ours, not the SDK's `SandboxedFrame`, which refuses storage to `http:` pages, and the factory's
 * apps need it. `allow-scripts` with `allow-same-origin` is safe ONLY because the address is another origin than the app's (`frameUrl` refuses it
 * otherwise): the product keeps its own storage and cannot reach this window. No `allow` attribute, so no camera, microphone or the like.
 * Changing device only restyles the boxes around the iframe: it is not mounted again, so what is being done in the product stays.
 */
export function ProductViewer({ p, device, onDevice, onBack, onBrowser, onClose, onOpenAgain, onUpdate, onDesktop, busy, notice, t }) {
  const [reload, setReload] = useState(0)
  const stage = useRef(null)
  const back = useRef(null)
  const box = useBox(stage)
  useEffect(() => { back.current?.focus() }, [])
  const src = p.run.state === 'running' ? frameUrl(p.run.url, appOrigin()) : null
  const d = DEVICES[device]
  const k = deviceScale(device, box.w, box.h)
  const outer = d ? { width: (d.w + BEZEL * 2) * k, height: (d.h + BEZEL * 2) * k } : undefined
  const inner = d ? { width: d.w + BEZEL * 2, height: d.h + BEZEL * 2, transform: `scale(${k})` } : undefined
  const desktopish = p.canDesktop || p.platforms.includes('desktop')
  return (
    <section className="oc-pr-view" aria-label={t('ux.products.viewer', p.name)} data-pr-viewer={p.slug} onKeyDown={e => { if (e.key === 'Escape') onBack() }}>
      <div className="oc-pr-bar">
        <button ref={back} type="button" className="oc-pr-btn" data-pr-act="back" onClick={onBack}><Icon name="back" size={14} /> {t('ux.products.back')}</button>
        <h2>{p.name}</h2>
        <div className="oc-pr-devices" role="group" aria-label={t('ux.products.devices')}>
          {Object.keys(DEVICES).map(key => (
            <button key={key} type="button" className="oc-pr-btn" data-pr-device={key} aria-pressed={device === key} onClick={() => onDevice(key)}>{t(`ux.products.device.${key}`)}</button>
          ))}
        </div>
        <button type="button" className="oc-pr-btn" data-pr-act="reload" disabled={!src} title={t('ux.products.reload')} onClick={() => setReload(n => n + 1)}>
          <Icon name="reload" size={14} /><span className="lb">{t('ux.products.reload')}</span>
        </button>
        <button type="button" className="oc-pr-btn" data-pr-act="browser" disabled={!src} title={t('ux.products.browserHint')} onClick={onBrowser}>
          <Icon name="ext" size={14} /><span className="lb">{t('ux.products.action.browser')}</span>
        </button>
        <button type="button" className="oc-pr-btn" data-pr-act="close" disabled={busy} title={t('ux.products.action.close')} onClick={onClose}>
          <Icon name="x" size={14} /><span className="lb">{t('ux.products.action.close')}</span>
        </button>
      </div>
      {versionOutdated(p) ? (
        <div className="oc-pr-note" role="status" data-pr-outdated>
          <span>{t('ux.products.outdated')}</span>
          <button type="button" className="oc-pr-btn" data-pr-act="update" disabled={busy || updateBlocked(p)} onClick={onUpdate}>{t('ux.products.update')}</button>
          {updateBlocked(p) ? <span data-pr-locked>{t('ux.products.updateBlocked')}</span> : null}
        </div>
      ) : null}
      {desktopish ? (
        <div className="oc-pr-note" data-pr-desktopnote>
          <span>{t('ux.products.desktopNote')}</span>
          {p.canDesktop && p.desktop.state !== 'running' && p.desktop.state !== 'building'
            ? <button type="button" className="oc-pr-btn" data-pr-act="desktop" disabled={busy} onClick={onDesktop}>{t('ux.products.action.desktop')}</button>
            : null}
          {p.desktop.state === 'building' ? <span role="status">{t('ux.products.desktop.building')}</span> : null}
          {p.desktop.state === 'running' ? <span role="status">{t('ux.products.desktop.running')}</span> : null}
        </div>
      ) : null}
      {notice}
      <div className="oc-pr-stage" ref={stage} data-device={device}>
        {src ? (
          <div className="oc-pr-dev" style={outer}>
            <div className="oc-pr-bezel" style={inner}>
              <iframe key={reload} src={src} title={p.name} sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-popups" referrerPolicy="no-referrer" />
            </div>
          </div>
        ) : (
          <div className="oc-pr-gone" role="status" data-pr-gone>
            {p.run.state === 'preparing' ? <Progress run={p.run} t={t} /> : (
              <>
                {p.run.state === 'failed' ? <Problem title={t('ux.products.failed')} text={p.run.error} /> : <p>{t(p.run.state === 'running' ? 'ux.products.badUrl' : 'ux.products.closed')}</p>}
                <button type="button" className="oc-pr-btn" data-primary data-pr-act="open" disabled={busy} onClick={onOpenAgain}>{t('ux.products.openAgain')}</button>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
