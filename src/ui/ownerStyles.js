/** Styles of the owner's panel (src/ui/OwnerPanel.jsx). Theme variables only. Shaped for a pane that may be 320 px wide. */
import { CARD, EDGE } from './tokens.js'

const SOFT = 'color-mix(in oklab, var(--ui-text-secondary) 60%, var(--ui-text-tertiary))'
const ORANGE = 'var(--ui-orange, var(--ui-accent))'
const RED = 'var(--ui-red, var(--destructive, var(--ui-orange)))'

export const OWNER_CSS = `
.oc-own{display:flex;flex-direction:column;gap:20px;margin:0 0 20px}
.oc-own h3{margin:0 0 8px;font-size:13px;font-weight:600}
.oc-own h4{margin:0;font-size:12px;font-weight:600}
.oc-own .fine{margin:0;font-size:12px;color:${SOFT}}
.oc-own ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.oc-own .note{margin:0 0 8px;padding:8px 12px;border:1px solid ${ORANGE};border-radius:8px;font-size:12.5px}
.oc-dec{display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px;border:1px solid ${EDGE};border-radius:12px;background:${CARD};overflow-wrap:anywhere}
.oc-dec .top{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;font-size:12px;color:${SOFT}}
.oc-dec .q{margin:0;font-size:15px;font-weight:600;line-height:1.35}
.oc-badge{display:inline-block;padding:0 8px;border:1px solid ${ORANGE};border-radius:999px;font-size:11px;font-weight:600;color:var(--foreground)}
.oc-quote{margin:0;padding:6px 10px;border-left:3px solid ${EDGE};font:inherit;font-size:12.5px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere;max-height:12em;overflow:auto}
.oc-effects{font-size:12.5px;line-height:1.45}
.oc-effects b{font-weight:600}
.oc-warnline{margin:0;padding:8px 10px;border:1px solid ${ORANGE};border-left-width:4px;border-radius:6px;font-size:12.5px;font-weight:600;color:var(--foreground);overflow-wrap:anywhere}
.oc-shots{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;margin-top:6px}
.oc-shots .dev{display:flex;flex-direction:column;gap:4px;min-width:0}
.oc-shots .dev.phone{flex:0 0 88px}
.oc-shots .dev.tablet{flex:0 1 150px}
.oc-shots .dev.pc{flex:1 1 130px;max-width:300px}
.oc-thumb{position:relative;display:block;width:100%;height:170px;padding:0;border:1px solid ${EDGE};border-radius:8px;background:transparent;overflow:hidden;cursor:zoom-in}
.oc-thumb img{display:block;width:100%;height:100%;object-fit:cover;object-position:top left}
.oc-thumb .wait{display:block}
.oc-thumb:focus-visible,.oc-dec summary:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}
.oc-big{display:block;max-width:100%;height:auto;margin:0 auto}
.oc-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.oc-dec details{font-size:12px}
.oc-dec summary{cursor:pointer;font-weight:600}
.oc-dec details > ul,.oc-dec details > p{margin-top:6px}
.oc-dec .oc-more{align-self:flex-start}
.oc-dec .oc-quote{max-height:6em}
.oc-dec .oc-opts{gap:8px}
.oc-opts li{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center}
.oc-opts li .ux-b{flex:0 0 auto;min-width:170px;justify-content:center}
.oc-opts li .oc-effects{flex:1 1 190px;min-width:0;color:${SOFT}}
.oc-opts .danger{border-color:${RED}}
.oc-strong{display:flex;flex-direction:column;gap:4px}
.oc-strong input{min-height:28px}
.oc-counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.oc-counts > div{display:flex;flex-direction:column;gap:4px;min-width:0;padding:8px 10px;border:1px solid ${EDGE};border-radius:8px;font-size:12px;overflow-wrap:anywhere}
.oc-counts b{font-size:18px;font-variant-numeric:tabular-nums}
.oc-proj{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border:1px solid ${EDGE};border-radius:10px;overflow-wrap:anywhere}
.oc-proj .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.oc-proj .row .ux-b{margin-left:auto}
.oc-idea-new{display:flex;flex-direction:column;gap:6px;margin-bottom:12px}
.oc-idea-new textarea{width:100%;box-sizing:border-box;resize:vertical}
.oc-idea-new textarea,.oc-strong input{box-sizing:border-box;padding:8px;font:inherit;color:var(--foreground);background:${CARD};border:1px solid var(--ui-stroke-secondary);border-radius:6px}
.oc-idea-new textarea:focus-visible,.oc-strong input:focus-visible{outline:2px solid var(--ui-accent);outline-offset:2px}
.oc-idea-new .ux-b{align-self:flex-start}
`
