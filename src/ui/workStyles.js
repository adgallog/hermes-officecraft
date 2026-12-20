/**
 * The « En curso » page: the tab per agent, the header of the card, the time bar, the big « right now » line, the timeline and the lists of files and
 * commits. Theme variables only (no literal colour). 4 px grid: paddings, gaps, margins and control heights are multiples of 4 (hairlines excepted).
 */
import { CARD, COOL, EDGE } from './tokens.js'

const T2 = 'var(--ui-text-secondary)'
const T3 = 'color-mix(in oklab, var(--ui-text-secondary) 55%, var(--ui-text-tertiary))'
const ORANGE = 'var(--ui-orange, var(--ui-accent))'
const GREEN = 'var(--ui-green, var(--ui-accent))'
const RED = 'var(--ui-red, var(--destructive, var(--ui-orange)))'
const ink = hue => `color-mix(in oklab, ${hue} 55%, var(--foreground))`

export const WORK_CSS = `
.oc-wk{flex:1 1 auto}
.oc-wk .fine,.ux .fine.oc-wk-read{font-size:12px;color:${T3}}
.oc-wk .note{margin:0 0 12px;color:${T2}}
.oc-wk-tab{gap:8px;height:44px;padding:0 12px}
.oc-wk-tab .oc-portrait{width:24px;height:auto;border:0;image-rendering:pixelated}
.oc-wk-tab[data-working] .nm{color:var(--foreground)}
.oc-wk-dot{background:${GREEN};animation-name:ux-pulse-green}
@keyframes ux-pulse-green{0%{box-shadow:0 0 0 0 color-mix(in oklab, ${GREEN} 55%, transparent)}70%{box-shadow:0 0 0 7px transparent}100%{box-shadow:0 0 0 0 transparent}}
.oc-wk-body{display:flex;flex-direction:column;gap:16px}
.oc-wk-head h2{margin:0 0 8px;font-size:17px;line-height:24px;font-weight:700;overflow-wrap:anywhere}
.oc-wk-chips{display:flex;flex-wrap:wrap;gap:8px}
.oc-wk-chip{padding:0 12px;border-radius:12px;font-size:12px;line-height:24px;color:${T2};background:color-mix(in oklab, var(--foreground) 7%, transparent)}
.oc-wk-chip[data-chip="stage"]{color:${ink('var(--ui-accent)')};background:color-mix(in oklab, var(--ui-accent) 16%, ${CARD})}
.oc-wk-chip[data-chip="slice"]{color:${ink(COOL)};background:color-mix(in oklab, ${COOL} 16%, ${CARD})}
.oc-wk-time{display:flex;flex-wrap:wrap;align-items:center;gap:12px;--tone:${GREEN}}
.oc-wk-time[data-warn]{--tone:${ORANGE}}
.oc-wk-bar{flex:1 1 160px;height:12px;border-radius:6px;overflow:hidden;background:color-mix(in oklab, var(--foreground) 10%, transparent)}
.oc-wk-bar i{display:block;height:100%;border-radius:6px;background:var(--tone);transition:width .6s linear}
.oc-wk-time .lb{font-size:13px;font-weight:600;color:${ink('var(--tone)')}}
.oc-wk h3{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;font-weight:600}
.oc-wk h3 .n{font-size:11.5px;font-weight:400;color:${T3}}
.oc-wk-now{padding:16px;border:1px solid ${EDGE};border-radius:12px;background:color-mix(in oklab, ${GREEN} 6%, ${CARD});box-shadow:inset 4px 0 0 ${GREEN}}
.oc-wk-now .big{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:12px;align-items:center;margin:0;font-size:15px;line-height:24px}
.oc-wk-now .big .tx{overflow-wrap:anywhere}
.oc-wk-cols{display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:16px;align-items:start}
.oc-wk-tl,.oc-wk-files,.oc-wk-commits{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.oc-wk-tl li{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:8px;align-items:center;min-height:32px;padding:4px 0;border-bottom:1px solid color-mix(in oklab, ${EDGE} 70%, transparent);font-size:12.5px}
.oc-wk .ic{display:grid;place-items:center;width:24px;height:24px;border-radius:6px;color:${T2};background:color-mix(in oklab, var(--foreground) 7%, transparent)}
.oc-wk .ic[data-step="write"]{color:${ink(GREEN)};background:color-mix(in oklab, ${GREEN} 16%, ${CARD})}
.oc-wk .ic[data-step="terminal"]{color:${ink('var(--ui-accent)')};background:color-mix(in oklab, var(--ui-accent) 16%, ${CARD})}
.oc-wk .ic[data-step="message"]{color:${ink(ORANGE)};background:color-mix(in oklab, ${ORANGE} 16%, ${CARD})}
.oc-wk .tx{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.oc-wk-tl .tx{white-space:normal;overflow-wrap:anywhere}
.oc-wk time{font-size:11.5px;color:${T3};white-space:nowrap}
.oc-wk-side{display:flex;flex-direction:column;gap:16px;min-width:0}
.oc-wk-files li,.oc-wk-commits li{display:grid;grid-template-columns:24px minmax(0,1fr);gap:8px;align-items:center;min-height:28px;font-size:12px}
.oc-wk-commits li{grid-template-columns:64px minmax(0,1fr) auto}
.oc-wk-files .st{display:grid;place-items:center;width:20px;height:20px;border-radius:4px;font-size:11px;background:color-mix(in oklab, var(--foreground) 8%, transparent)}
.oc-wk-files .st[data-st="A"],.oc-wk-files .st[data-st="?"]{color:${ink(GREEN)};background:color-mix(in oklab, ${GREEN} 18%, ${CARD})}
.oc-wk-files .st[data-st="M"]{color:${ink(ORANGE)};background:color-mix(in oklab, ${ORANGE} 18%, ${CARD})}
.oc-wk-files .st[data-st="D"],.oc-wk-files .st[data-st="U"]{color:${ink(RED)};background:color-mix(in oklab, ${RED} 16%, ${CARD})}
.oc-wk-commits code{font-size:11.5px;color:${T2}}
.oc-wk-copy{display:flex;align-items:center;gap:8px}
.oc-wk-rest{align-items:flex-start;gap:8px;padding:24px 0}
.oc-wk-rest h2{margin:0;font-size:17px}
.oc-wk-rest p{margin:0}
.oc-wk .oc-wk-read{margin:16px 0 0}
@container uxp (max-width: 640px){
  .oc-wk-cols{grid-template-columns:minmax(0,1fr)}
}
@media (prefers-reduced-motion: reduce){
  .oc-wk-bar i{transition:none}
  .oc-wk-dot{animation:none}
}
`
