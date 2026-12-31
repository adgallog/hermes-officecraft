/**
 * The « Productos » page: the cards, the steps of a preparation and the viewer with its device frames. Theme variables only (no literal colour).
 * 4 px grid: paddings, gaps, margins and control heights are multiples of 4 (hairlines excepted).
 */
import { CARD, EDGE, ON_ACCENT, RING_FOCUS, SUNKEN } from './tokens.js'

const T2 = 'var(--ui-text-secondary)'
const T3 = 'color-mix(in oklab, var(--ui-text-secondary) 55%, var(--ui-text-tertiary))'
const ORANGE = 'var(--ui-orange, var(--ui-accent))'
const GREEN = 'var(--ui-green, var(--ui-accent))'
const RED = 'var(--ui-red, var(--destructive, var(--ui-orange)))'
const ink = hue => `color-mix(in oklab, ${hue} 55%, var(--foreground))`
const tint = hue => `color-mix(in oklab, ${hue} 16%, ${CARD})`

export const PRODUCTS_CSS = `
.oc-pr{flex:1 1 auto;min-height:0;overflow:auto;padding:4px;color:var(--foreground)}
.oc-pr p{margin:0}
.oc-pr .fine{font-size:12px;color:${T3}}
.oc-pr-intro{margin:0 0 12px!important;font-size:13px;color:${T2}}
.oc-pr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr));gap:12px;margin:0;padding:0;list-style:none}
.oc-pr-card{display:flex;flex-direction:column;gap:8px;min-width:0;padding:16px;border:1px solid ${EDGE};border-radius:12px;background:${CARD}}
.oc-pr-card[data-muted]{border-style:dashed;background:transparent}
.oc-pr-card[data-muted] h3{color:${T2}}
.oc-pr-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.oc-pr-head h3{min-width:0;margin:0;font-size:16px;line-height:24px;font-weight:700;overflow-wrap:anywhere}
.oc-pr-meta{font-size:12.5px;line-height:20px;color:${T2}}
.oc-pr-pill{flex:0 0 auto;padding:0 8px;border-radius:12px;font-size:11.5px;line-height:24px;font-weight:600;white-space:nowrap;color:${ink(GREEN)};background:${tint(GREEN)}}
.oc-pr-pill[data-tone="wait"]{color:${ink(ORANGE)};background:${tint(ORANGE)}}
.oc-pr-test{display:flex;align-items:center;gap:8px;font-size:13px;line-height:20px;color:${T2}}
.oc-pr-test[data-tone="good"]{color:${ink(GREEN)}}
.oc-pr-test[data-tone="bad"]{color:${ink(RED)}}
.oc-pr-problems summary{display:flex;align-items:center;gap:8px;min-height:24px;cursor:pointer;font-size:13px;font-weight:600;color:${ink(RED)}}
.oc-pr-problems summary:focus-visible,.oc-pr-more summary:focus-visible{${RING_FOCUS}}
.oc-pr-problems ul{display:flex;flex-direction:column;gap:4px;max-height:160px;overflow:auto;margin:8px 0 0;padding:8px 12px;border-radius:8px;background:${SUNKEN};list-style:none;font-size:12px;overflow-wrap:anywhere}
.oc-pr-box{display:flex;flex-direction:column;gap:8px;padding:8px 12px;border-radius:8px;background:${SUNKEN};font-size:12.5px;line-height:20px;overflow-wrap:anywhere}
.oc-pr-box[data-tone="bad"]{color:${ink(RED)};background:${tint(RED)}}
.oc-pr-box[data-tone="wait"]{color:var(--foreground);background:${tint(ORANGE)}}
.oc-pr-box .row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.oc-pr-box a,.oc-pr-box code{overflow-wrap:anywhere}
.oc-pr-now{display:flex;align-items:center;gap:8px}
.oc-pr-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:0;padding:0;list-style:none}
.oc-pr-steps li{height:4px;border-radius:2px;background:color-mix(in oklab, var(--foreground) 14%, transparent)}
.oc-pr-steps li[data-step="done"]{background:var(--ui-accent)}
.oc-pr-steps li[data-step="now"]{background:var(--ui-accent);animation:oc-pr-pulse 1.2s ease-in-out infinite}
.oc-pr-spin{flex:0 0 auto;width:12px;height:12px;border-radius:50%;border:2px solid color-mix(in oklab, var(--ui-accent) 28%, transparent);border-top-color:var(--ui-accent);animation:oc-pr-spin .9s linear infinite}
.oc-pr-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto;padding-top:4px}
.oc-pr-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:32px;padding:0 12px;border:1px solid ${EDGE};border-radius:6px;background:${CARD};color:var(--foreground);font:inherit;font-size:12.5px;font-weight:500;cursor:pointer}
.oc-pr-btn:hover{border-color:var(--ui-accent);background:color-mix(in oklab, var(--ui-accent) 8%, ${CARD})}
.oc-pr-btn:focus-visible{${RING_FOCUS}}
.oc-pr-btn[data-primary]{min-width:104px;border-color:var(--ui-accent);background:var(--ui-accent);color:${ON_ACCENT};font-weight:600}
.oc-pr-btn[data-primary]:hover{background:color-mix(in oklab, var(--ui-accent) 86%, var(--foreground))}
.oc-pr-btn[disabled]{opacity:.55;cursor:default}
.oc-pr-btn[aria-pressed="true"]{border-color:var(--ui-accent);background:color-mix(in oklab, var(--ui-accent) 18%, ${CARD});font-weight:600}
.oc-pr-more{font-size:12.5px}
.oc-pr-more summary{display:inline-flex;align-items:center;gap:4px;min-height:24px;cursor:pointer;color:${T3}}
.oc-pr-more .in{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
.oc-pr-view{flex:1 1 auto;display:flex;flex-direction:column;min-height:0;border:1px solid ${EDGE};border-radius:12px;overflow:hidden;background:${CARD};color:var(--foreground)}
.oc-pr-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px;border-bottom:1px solid ${EDGE}}
.oc-pr-bar h2{flex:1 1 120px;min-width:0;margin:0;font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.oc-pr-devices{display:flex;gap:4px}
.oc-pr-note{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;padding:8px 12px;border-bottom:1px solid ${EDGE};font-size:12.5px;background:${tint(ORANGE)}}
.oc-pr-stage{flex:1 1 auto;display:flex;align-items:center;justify-content:center;min-height:200px;overflow:hidden;background:${SUNKEN}}
.oc-pr-stage[data-device="tablet"],.oc-pr-stage[data-device="phone"]{padding:12px}
.oc-pr-dev{position:relative;flex:0 0 auto;width:100%;height:100%}
.oc-pr-bezel{width:100%;height:100%;transform-origin:top left}
.oc-pr-stage:not([data-device="pc"]) .oc-pr-bezel{padding:10px;border:0;border-radius:28px;background:color-mix(in oklab, var(--foreground) 38%, ${CARD})}
.oc-pr-bezel iframe{display:block;width:100%;height:100%;border:0;background:Canvas}
.oc-pr-stage:not([data-device="pc"]) .oc-pr-bezel iframe{border-radius:18px}
.oc-pr-gone{display:flex;flex-direction:column;align-items:center;gap:12px;width:min(100%,360px);padding:24px;text-align:center;font-size:13px}
.oc-pr-gone .oc-pr-box{align-self:stretch}
@keyframes oc-pr-spin{to{transform:rotate(360deg)}}
@keyframes oc-pr-pulse{50%{opacity:.35}}
@container ux (max-width: 640px){
  .oc-pr-bar .oc-pr-btn .lb{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .oc-pr-bar h2{flex-basis:100%;order:-1}
  .oc-pr-bar{gap:4px}
  .oc-pr-bar .oc-pr-btn{padding:0 8px}
}
@media (prefers-reduced-motion: reduce){
  .oc-pr-spin,.oc-pr-steps li[data-step="now"]{animation:none}
}
`
