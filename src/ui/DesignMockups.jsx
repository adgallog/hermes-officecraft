import { useEffect, useRef, useState } from 'react'

import { CARD_WIDTH, ZOOMS, frameProps, neighbour, scaleFor, viewportOf } from '../core/designs.js'
import { useDesignFile } from '../data/designs.js'
import { Dlg, DlgIcon, Seg } from './DialogKit.jsx'
import { escapeCloses } from './dialogKeys.js'

/** True once the element has come near the screen (or at once where there is no IntersectionObserver): a card reads its file only then. */
export function useVisible(ref) {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (seen || !ref.current) return undefined
    const watcher = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) { setSeen(true); watcher.disconnect() } }, { rootMargin: '240px' })
    watcher.observe(ref.current)
    return () => watcher.disconnect()
  }, [seen, ref])
  return seen
}

/** True while the element is near the screen (it goes back to false when it leaves): a frame is mounted only then, so dozens of 1280 x 800 pages do not all stay alive. */
export function useInView(ref) {
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !ref.current) return undefined
    const watcher = new IntersectionObserver(entries => { for (const e of entries) setInView(e.isIntersecting) }, { rootMargin: '240px' })
    watcher.observe(ref.current)
    return () => watcher.disconnect()
  }, [ref])
  return inView
}

/**
 * ONE mockup drawn as a live page: an `<iframe>` whose `sandbox` is the empty string (no scripts, no same-origin, no forms, no popups; see
 * `frameProps` in src/core/designs.js), sized to the viewport of its platform and scaled down to `width` CSS px. A mobile page sits in a phone
 * frame, a desktop page in a window with its title bar. The page is the factory's bot's: it is never put in this document, only in the frame.
 */
export function MockupFrame({ html, platform, width, title }) {
  const vp = viewportOf(platform)
  const scale = scaleFor(platform, width)
  const desktop = platform !== 'mobile'
  return (
    <span className={`oc-ds-dev ${desktop ? 'win' : 'phone'}`} data-platform={desktop ? 'desktop' : 'mobile'} style={{ width: `${width}px` }}>
      {desktop ? <span className="oc-ds-bar" aria-hidden="true"><i /><i /><i /></span> : null}
      <span className="oc-ds-vp" style={{ width: `${width}px`, height: `${Math.round(vp.h * scale)}px` }}>
        {html == null ? <span className="oc-ds-wait" aria-hidden="true" /> : <iframe {...frameProps(html, platform, scale, title)} data-mockup-frame />}
      </span>
    </span>
  )
}

const labelOf = (file, t) => `${file.screen || file.name}${file.platform ? ` · ${t(`ux.des.platform.${file.platform}`)}` : ''}`

/** A card of the gallery: the live preview, the screen and its platform, and a button over it that opens the large view. */
export function MockupCard({ ctx, slug, file, onOpen, t }) {
  const ref = useRef(null)
  const visible = useVisible(ref)
  const inView = useInView(ref)
  const q = useDesignFile(ctx, slug, file, visible)
  const platform = file.platform ?? 'desktop'
  const width = CARD_WIDTH[platform]
  const label = labelOf(file, t)
  return (
    <li className="oc-ds-card" ref={ref} data-mockup={file.path} data-platform={file.platform ?? 'none'}>
      <span className="oc-ds-stage">
        {inView && q.data?.kind === 'text' ? <MockupFrame html={q.data.text} platform={platform} width={width} title={label} /> : <MockupFrame html={null} platform={platform} width={width} title={label} />}
        <button type="button" className="oc-ds-hit" data-mockup-open={file.path} aria-label={t('ux.des.open', label)} onClick={() => onOpen(file)} />
      </span>
      <span className="cap"><b>{file.screen || file.name}</b>{file.platform ? <span className="oc-ds-pl">{t(`ux.des.platform.${file.platform}`)}</span> : null}</span>
      {q.isError ? <span className="fine" role="alert">{t('ux.des.fileError')}</span> : null}
    </li>
  )
}

/**
 * The large view of a mockup (a window): the page at 50 / 75 / 100 %, previous / next (arrows too), the zoom as a group of buttons.
 * `list` = the files being walked through (the gallery as filtered), `index` = the one shown.
 */
export function MockupViewer({ ctx, slug, list, index, onIndex, onClose, t }) {
  const [zoom, setZoom] = useState(75)
  const file = list[index] ?? null
  const q = useDesignFile(ctx, slug, file, Boolean(file))
  const move = dir => onIndex(neighbour(list.length, index, dir))
  const onKeyDown = e => {
    if (escapeCloses(e)) { e.preventDefault(); e.stopPropagation(); onClose(); return }
    if (e.target?.closest?.('textarea,input')) return
    if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1) } else if (e.key === 'ArrowRight') { e.preventDefault(); move(1) }
  }
  if (!file) return null
  const platform = file.platform ?? 'desktop'
  const vp = viewportOf(platform)
  const width = Math.round((vp.w * zoom) / 100)
  const label = labelOf(file, t)
  return (
    <Dlg open onClose={onClose} title={label} icon="spark" size="l" className="oc-ds-dlg" still backdrop focus="[data-viewer-close]" closeProps={{ 'data-viewer-close': '' }} onKeyDown={onKeyDown} data-design-viewer
      start={<span className="fine" data-viewer-count>{t('ux.des.viewer.count', index + 1, list.length)}</span>}
      actions={(
        <>
          <button type="button" className="oc-btn" data-viewer-prev disabled={list.length < 2} onClick={() => move(-1)}><DlgIcon id="prev" size={14} />{t('ux.des.viewer.prev')}</button>
          <button type="button" className="oc-btn" data-viewer-next disabled={list.length < 2} onClick={() => move(1)}>{t('ux.des.viewer.next')}<DlgIcon id="next" size={14} /></button>
        </>
      )}>
      <div className="oc-ds-tools">
        <Seg label={t('ux.des.viewer.zoom')} items={ZOOMS.map(z => [String(z), `${z}%`])} value={String(zoom)} onPick={v => setZoom(Number(v))} attr="data-viewer-zoom" />
        <span className="fine">{vp.w}×{vp.h}</span>
      </div>
      <div className="oc-ds-scroll" data-viewer-scroll tabIndex={0} aria-label={label}>
        {q.isError ? <p className="fine" role="alert">{t('ux.des.fileError')}</p> : <MockupFrame html={q.data?.kind === 'text' ? q.data.text : null} platform={platform} width={width} title={label} />}
      </div>
    </Dlg>
  )
}
