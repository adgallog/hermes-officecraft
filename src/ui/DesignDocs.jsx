import { Fragment, useRef, useState } from 'react'

import { isTokensFile, mdBlocks, mdInline, sizeText, tokensOf } from '../core/designs.js'
import { useDesignFile } from '../data/designs.js'
import { useVisible } from './DesignMockups.jsx'

/** A picture of the assets grid. Always `<img src="data:...">`: an SVG of the factory is never inlined in this document (it could carry script). */
function Asset({ ctx, slug, file, t }) {
  const ref = useRef(null)
  const visible = useVisible(ref)
  const q = useDesignFile(ctx, slug, file, visible)
  return (
    <li className="oc-ds-asset" ref={ref} data-asset={file.path}>
      <span className="pic">
        {q.data?.kind === 'image' ? <img src={q.data.dataUrl} alt={file.name} loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : q.isError ? <span className="fine" role="alert">{t('ux.des.fileError')}</span> : <span className="oc-ds-wait" aria-hidden="true" />}
      </span>
      <span className="cap" title={file.path}>{file.name}<small>{sizeText(file.size)}</small></span>
    </li>
  )
}

export function AssetsGrid({ ctx, slug, files, t }) {
  return <ul className="oc-ds-assets" data-assets-grid>{files.map(f => <Asset key={f.path} ctx={ctx} slug={slug} file={f} t={t} />)}</ul>
}

/**
 * The tokens file as a strip: one swatch per colour custom property (name and value written under it; the colour comes from the file, validated
 * by `colorValue`, never typed in this code), and the font families. A file with no colour in it is shown as plain text.
 */
export function TokensStrip({ ctx, slug, file, t }) {
  const q = useDesignFile(ctx, slug, file, true)
  if (q.isError) return <p className="fine" role="alert">{t('ux.des.fileError')}</p>
  if (q.data?.kind !== 'text') return <p className="fine">{t('ux.des.loadingFile')}</p>
  const { swatches, fonts } = tokensOf(q.data.text, file.path.slice(file.path.lastIndexOf('.')).toLowerCase())
  if (!swatches.length && !fonts.length) return <pre className="oc-fbody" data-tokens-raw>{q.data.text.slice(0, 4000)}</pre>
  return (
    <div className="oc-ds-tokens" data-tokens={file.path}>
      <p className="fine">{t('ux.des.tokensFrom', file.name, swatches.length)}</p>
      {swatches.length ? (
        <ul className="oc-ds-sw" data-swatches>
          {swatches.map(s => (
            <li key={s.name} data-swatch={s.name}>
              <i className="chip" style={{ background: s.value }} aria-hidden="true" />
              <b>{s.name}</b>
              <code>{s.value}</code>
            </li>
          ))}
        </ul>
      ) : null}
      {fonts.length ? (
        <ul className="oc-ds-fonts" data-fonts>
          {fonts.map(f => <li key={f.name}><b>{f.name}</b><span>{f.value}</span></li>)}
        </ul>
      ) : null}
    </div>
  )
}

function Inline({ text }) {
  return mdInline(text).map((s, i) => (s.k === 'b' ? <b key={i}>{s.text}</b> : s.k === 'c' ? <code key={i}>{s.text}</code> : <Fragment key={i}>{s.text}</Fragment>))
}

/** A Markdown file as plain structure: headings, paragraphs, lists, code; no HTML is interpreted (all of it is drawn as text) and no link is made. */
export function Markdown({ text }) {
  return (
    <div className="oc-ds-md" data-markdown>
      {mdBlocks(text).map((b, i) => {
        if (b.k === 'h') { const H = `h${Math.min(6, b.level + 2)}`; return <H key={i}><Inline text={b.text} /></H> }
        if (b.k === 'hr') return <hr key={i} />
        if (b.k === 'code' || b.k === 'pre') return <pre key={i}>{b.text}</pre>
        if (b.k === 'ul' || b.k === 'ol') {
          const L = b.k
          return <L key={i}>{b.items.map((it, j) => <li key={j} style={it.depth ? { marginInlineStart: `${it.depth * 16}px` } : undefined}><Inline text={it.text} /></li>)}</L>
        }
        return <p key={i}><Inline text={b.text} /></p>
      })}
    </div>
  )
}

function DocBody({ ctx, slug, file, t }) {
  const q = useDesignFile(ctx, slug, file, true)
  if (q.isError) return <p className="fine" role="alert">{t('ux.des.fileError')}</p>
  if (q.data?.kind !== 'text') return <p className="fine">{t('ux.des.loadingFile')}</p>
  if (isTokensFile(file.path)) return <TokensStrip ctx={ctx} slug={slug} file={file} t={t} />
  if (/\.md$/i.test(file.path)) return <Markdown text={q.data.text} />
  return <pre className="oc-fbody" data-doc-text>{q.data.text}</pre>
}

/** The docs: the tokens strip first (CSS before JSON), then the list of the files; one is read at a time (Markdown as text, the rest as text). */
export function DocsViewer({ ctx, slug, files, t }) {
  const [open, setOpen] = useState(null)
  const tokens = files.find(f => /(?:^|\/)tokens\.css$/i.test(f.path)) ?? files.find(f => isTokensFile(f.path)) ?? null
  const current = files.find(f => f.path === open) ?? null
  return (
    <div className="oc-ds-docs" data-docs>
      {tokens ? <TokensStrip ctx={ctx} slug={slug} file={tokens} t={t} /> : null}
      <ul className="oc-ds-doclist">
        {files.map(f => (
          <li key={f.path}>
            <button type="button" className="ux-lnk" aria-expanded={open === f.path} data-doc-open={f.path} title={f.path} onClick={() => setOpen(open === f.path ? null : f.path)}>{f.name}</button>
            <small>{sizeText(f.size)}</small>
          </li>
        ))}
      </ul>
      {current ? <DocBody ctx={ctx} slug={slug} file={current} t={t} /> : null}
    </div>
  )
}
