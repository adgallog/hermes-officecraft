/**
 * The « Modelos » tab: the big numbers, the model cards (a stripe and a dot in the colour of the status, a ring that empties), the agents' rows with
 * their stacked bars. Theme variables only (no literal colour). 4 px grid: paddings, gaps, margins and control heights are multiples of 4 (hairlines and
 * 2 px insets excepted). The status colours are the ones the alerts use: green ok, orange waiting, red out, purple degraded, grey off.
 */
import { CARD, COOL, EDGE, RING_FOCUS, VIOLET } from './tokens.js'

const T2 = 'var(--ui-text-secondary)'
const T3 = 'color-mix(in oklab, var(--ui-text-secondary) 55%, var(--ui-text-tertiary))'
const ORANGE = 'var(--ui-orange, var(--ui-accent))'
const GREEN = 'var(--ui-green, var(--ui-accent))'
const RED = 'var(--ui-red, var(--destructive, var(--ui-orange)))'
const GREY = 'color-mix(in oklab, var(--foreground) 38%, var(--ui-bg-elevated, Canvas))'
const ink = hue => `color-mix(in oklab, ${hue} 55%, var(--foreground))`

export const MODELS_CSS = `
[data-models] [data-tone="ok"]{--tone:${GREEN}}
[data-models] [data-tone="warn"]{--tone:${ORANGE}}
[data-models] [data-tone="bad"]{--tone:${RED}}
[data-models] [data-tone="deg"]{--tone:${VIOLET}}
[data-models] [data-tone="off"]{--tone:${GREY}}
[data-models] button{font:inherit}
[data-models] button:focus-visible{${RING_FOCUS}}
[data-models] .oc-sec{margin:20px 0 4px;font-size:13px;font-weight:600}
[data-models] .oc-hint{margin:0 0 12px}
[data-models] .note{margin:0 0 12px;color:${T2}}
[data-models] .fine{font-size:12px;color:${T3}}
/* ---------- the four big numbers: they filter ---------- */
.oc-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:0 0 12px}
.oc-big{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;padding:12px;border:1px solid ${EDGE};border-radius:12px;background:${CARD};color:var(--foreground);text-align:left;cursor:pointer;box-shadow:inset 0 4px 0 var(--tone);transition:border-color .12s,transform .12s}
.oc-big[data-bucket="available"]{--tone:${GREEN}}
.oc-big[data-bucket="busy"]{--tone:${ORANGE}}
.oc-big[data-bucket="exhausted"]{--tone:${RED}}
.oc-big[data-bucket="down"]{--tone:${VIOLET}}
.oc-big:hover{border-color:var(--tone)}
.oc-big[aria-pressed="true"]{border-color:var(--tone);background:color-mix(in oklab, var(--tone) 12%, ${CARD})}
.oc-big .n{font-size:32px;line-height:36px;font-weight:700;color:${ink('var(--tone)')}}
.oc-big[data-zero] .n{color:${T3}}
.oc-big .l{font-size:12px;line-height:16px;color:${T2}}
.oc-notes{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0 0 8px;padding:0;list-style:none}
.oc-notes b{font-weight:600;color:${T2}}
.oc-notes [data-full] b{color:${ink(RED)}}
/* ---------- the groups and the cards ---------- */
.oc-pv{margin:16px 0 0}
.oc-pv-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;font-weight:600}
.oc-pv-h .n{font-size:12px;font-weight:400;color:${T3}}
.oc-meter{flex:0 0 80px;height:8px;border-radius:4px;overflow:hidden;background:color-mix(in oklab, var(--foreground) 10%, transparent)}
.oc-meter i{display:block;height:100%;background:${COOL}}
.oc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(208px,1fr));gap:8px}
.oc-md-dot{flex:0 0 auto;width:8px;height:8px;border-radius:50%;background:var(--tone)}
.oc-md{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-width:0;padding:12px 12px 12px 16px;border:1px solid ${EDGE};border-radius:12px;background:color-mix(in oklab, var(--tone) 5%, ${CARD});color:var(--foreground);text-align:left;cursor:pointer;box-shadow:inset 4px 0 0 var(--tone);transition:border-color .12s,opacity .15s,transform .12s}
.oc-md:hover{border-color:var(--tone);transform:translateY(-1px)}
.oc-md[aria-pressed="true"]{border-color:var(--tone);box-shadow:inset 4px 0 0 var(--tone),0 0 0 2px color-mix(in oklab, var(--tone) 45%, transparent)}
.oc-md[data-dim],.oc-ag[data-dim]{opacity:.35}
.oc-md-top{display:flex;align-items:center;gap:8px;max-width:100%}
.oc-md-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:600}
.oc-md-free{flex:0 0 auto;padding:0 4px;border-radius:4px;font-size:10.5px;line-height:16px;color:${T2};background:color-mix(in oklab, var(--foreground) 8%, transparent)}
.oc-md-st{font-size:12px;font-weight:600;color:${ink('var(--tone)')}}
.oc-md-roles{display:flex;flex-wrap:wrap;gap:4px}
.oc-chip-role{padding:0 8px;border-radius:8px;font-size:11px;line-height:16px;color:${T2};background:color-mix(in oklab, var(--foreground) 7%, transparent)}
.oc-md-today{font-size:11.5px;color:${T3}}
/* the countdown: a ring that empties (conic gradient, no image) and the time left, ticking from the page's clock */
.oc-cd{display:inline-flex;align-items:center;gap:8px;min-height:24px;margin-top:4px;padding:0 8px 0 4px;border-radius:12px;font-size:12px;font-weight:600;color:${ink('var(--tone, ' + ORANGE + ')')};background:color-mix(in oklab, var(--tone, ${ORANGE}) 14%, transparent)}
.oc-cd .ring{flex:0 0 auto;width:16px;height:16px;border-radius:50%;background:conic-gradient(var(--tone, ${ORANGE}) var(--p), color-mix(in oklab, var(--tone, ${ORANGE}) 22%, transparent) 0);-webkit-mask:radial-gradient(circle, transparent 4px, currentColor 5px);mask:radial-gradient(circle, transparent 4px, currentColor 5px)}
.oc-cd.done{color:${ink(GREEN)};background:color-mix(in oklab, ${GREEN} 14%, transparent);padding-left:8px}
.oc-pv-h .oc-cd{margin:0}
/* ---------- the filters ---------- */
.oc-prob[aria-pressed="true"]{border-color:${ORANGE};background:color-mix(in oklab, ${ORANGE} 16%, ${CARD})}
.oc-down{display:flex;gap:12px;align-items:flex-start;margin:0 0 12px;padding:12px;border:1px solid ${RED};border-radius:8px;background:color-mix(in oklab, ${RED} 8%, ${CARD});color:${ink(RED)}}
.oc-down p{margin:4px 0 0;font-size:12px;color:${T2}}
/* ---------- the agents ---------- */
.oc-ags{display:flex;flex-direction:column;gap:4px;margin:8px 0 0;padding:0;list-style:none}
.oc-ag{display:grid;grid-template-columns:32px minmax(0,148px) minmax(0,176px) minmax(96px,1fr) auto;gap:8px;align-items:center;min-height:44px;padding:4px 8px;border:1px solid ${EDGE};border-radius:12px;background:${CARD};transition:opacity .15s,border-color .12s}
.oc-ag[data-sel]{border-color:var(--ui-accent);box-shadow:0 0 0 2px color-mix(in oklab, var(--ui-accent) 35%, transparent)}
.oc-ag .pt{display:flex;align-items:center;justify-content:center;width:32px;height:32px}
.oc-ag .oc-portrait{width:28px;height:auto;border:0;image-rendering:pixelated}
.oc-ag-name{display:flex;flex-direction:column;align-items:flex-start;min-width:0;min-height:32px;padding:0 4px;border:0;border-radius:6px;background:none;color:var(--foreground);text-align:left;cursor:pointer}
.oc-ag-name:hover{background:color-mix(in oklab, var(--foreground) 6%, transparent)}
.oc-ag-name b{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.oc-ag-name .role{font-size:11px;color:${T3}}
.oc-ag-cur{display:inline-flex;align-items:center;gap:8px;min-width:0;max-width:100%;min-height:28px;padding:0 8px;border:1px solid color-mix(in oklab, var(--tone, ${GREY}) 55%, ${EDGE});border-radius:8px;background:color-mix(in oklab, var(--tone, ${GREY}) 16%, ${CARD});color:var(--foreground);font-size:12px;cursor:pointer;justify-self:start}
.oc-ag-cur .nm{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.oc-ag-cur .now{flex:0 0 auto;font-size:10.5px;color:${T3}}
.oc-ag-cur[aria-pressed="true"]{box-shadow:0 0 0 2px color-mix(in oklab, var(--tone) 45%, transparent)}
.oc-ag-cur.none{border-style:dashed;background:none;color:${T3};cursor:default}
.oc-bar{display:flex;gap:2px;height:12px;min-width:0;border-radius:6px;overflow:hidden;background:color-mix(in oklab, var(--foreground) 6%, transparent)}
.oc-bar.empty{height:auto;background:none;font-size:11.5px;color:${T3}}
.oc-bar .seg{flex-basis:0;min-width:4px;background:${GREY}}
.oc-bar .seg[data-prov="openrouter"]{background:var(--ui-accent)}
.oc-bar .seg[data-prov="nvidia"]{background:${COOL}}
.oc-bar .seg[data-prov="gemini"]{background:${VIOLET}}
.oc-bar .seg[data-prov="groq"]{background:${ORANGE}}
.oc-bar .seg[data-prov="ollama"]{background:${GREY}}
.oc-bar .seg[data-kind="fail"]{background:repeating-linear-gradient(135deg, ${RED} 0 3px, color-mix(in oklab, ${RED} 35%, ${CARD}) 3px 6px)}
.oc-share{display:inline-flex;align-items:center;gap:4px;padding:0 8px;border-radius:8px;font-size:11.5px;line-height:20px;color:${T2};background:color-mix(in oklab, var(--foreground) 7%, transparent)}
.oc-share[data-level="warn"]{color:${ink(ORANGE)};background:color-mix(in oklab, ${ORANGE} 20%, ${CARD});font-weight:600}
@container uxp (max-width: 560px){
  .oc-sum{grid-template-columns:repeat(2,minmax(0,1fr))}
  .oc-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr))}
  .oc-ag{grid-template-columns:32px minmax(0,1fr) auto;row-gap:4px}
  .oc-ag-cur{grid-column:2}
  .oc-bar{grid-column:2 / 4;grid-row:3}
  .oc-share{grid-column:3;grid-row:2;justify-self:end}
}
@media (pointer:coarse){
  .oc-ag-name{min-height:40px}
  .oc-ag-cur{min-height:40px}
}
@media (prefers-reduced-motion: reduce){
  .oc-md,.oc-big,.oc-ag{transition:none}
  .oc-md:hover{transform:none}
}
`
