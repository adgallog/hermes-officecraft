/**
 * The « Aprendizaje » page: the tab per agent, the scorecard tiles, the owner's box, the lessons and their actions. Theme variables only (no literal
 * colour). 4 px grid: paddings, gaps, margins and control heights are multiples of 4 (hairlines excepted).
 */
import { CARD, COOL, EDGE } from './tokens.js'

const T2 = 'var(--ui-text-secondary)'
const T3 = 'color-mix(in oklab, var(--ui-text-secondary) 55%, var(--ui-text-tertiary))'
const ORANGE = 'var(--ui-orange, var(--ui-accent))'
const GREEN = 'var(--ui-green, var(--ui-accent))'
const RED = 'var(--ui-red, var(--destructive, var(--ui-orange)))'
const ink = hue => `color-mix(in oklab, ${hue} 55%, var(--foreground))`

export const LEARNING_CSS = `
.oc-ln{flex:1 1 auto}
.oc-ln .fine{font-size:12px;color:${T3}}
.oc-ln .note{margin:0 0 12px;color:${T2}}
.oc-ln-tab{gap:8px;height:44px;padding:0 12px}
.oc-ln-tab .oc-portrait{width:24px;height:auto;border:0;image-rendering:pixelated}
.oc-ln-n{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 4px;border-radius:10px;font-size:11px;font-weight:700;color:${ink(ORANGE)};background:color-mix(in oklab, ${ORANGE} 20%, ${CARD})}
.oc-ln-body{display:flex;flex-direction:column;gap:16px}
.oc-ln-body>p{margin:0}
.oc-ln h3,.oc-ln-hist summary{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:13px;font-weight:600}
.oc-ln-hist summary{cursor:pointer;margin:0}
.oc-ln h3 .n,.oc-ln-hist summary .n{font-size:11.5px;font-weight:400;color:${T3}}
.oc-ln-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(136px,1fr));gap:8px;margin:0;padding:0;list-style:none}
.oc-ln-tiles li{display:flex;flex-direction:column;gap:4px;padding:12px;border:1px solid ${EDGE};border-radius:12px;background:${CARD}}
.oc-ln-tiles .lb{font-size:11.5px;color:${T2}}
.oc-ln-tiles b{font-size:20px;line-height:24px;font-weight:700}
.oc-ln-tiles b small{font-size:11px;font-weight:400;color:${T3}}
.oc-ln-tiles .tr{display:flex;align-items:center;gap:4px;min-height:16px;font-size:11.5px;color:${T3}}
.oc-ln-tiles li[data-tone="good"] .tr{color:${ink(GREEN)}}
.oc-ln-tiles li[data-tone="good"]{box-shadow:inset 0 -3px 0 ${GREEN}}
.oc-ln-tiles li[data-tone="bad"] .tr{color:${ink(RED)}}
.oc-ln-tiles li[data-tone="bad"]{box-shadow:inset 0 -3px 0 ${RED}}
.oc-ln-list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.oc-ln-lesson{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid ${EDGE};border-radius:12px;background:${CARD}}
.oc-ln-lesson[data-kind="proposed"]{box-shadow:inset 4px 0 0 ${ORANGE}}
.oc-ln-lesson[data-kind="owner"]{box-shadow:inset 4px 0 0 ${COOL}}
.oc-ln-lesson[data-pending]{opacity:.7;border-style:dashed}
.oc-ln-lesson .tx{margin:0;font-size:13.5px;line-height:20px;overflow-wrap:anywhere}
.oc-ln-lesson .meta{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.oc-ln-lesson .acts{display:flex;flex-wrap:wrap;gap:8px}
.oc-ln-badge{padding:0 8px;border-radius:12px;font-size:11.5px;line-height:20px;color:${T2};background:color-mix(in oklab, var(--foreground) 7%, transparent)}
.oc-ln-badge[data-origin="retro"]{color:${ink(COOL)};background:color-mix(in oklab, ${COOL} 16%, ${CARD})}
.oc-ln-badge[data-origin="agent"]{color:${ink('var(--ui-accent)')};background:color-mix(in oklab, var(--ui-accent) 16%, ${CARD})}
.oc-ln-badge[data-origin="owner"]{color:${ink(ORANGE)};background:color-mix(in oklab, ${ORANGE} 16%, ${CARD})}
.oc-ln-badge[data-warn]{color:${ink(RED)};background:color-mix(in oklab, ${RED} 16%, ${CARD});font-weight:600}
.oc-ln-badge[data-wait]{color:${ink(ORANGE)};background:color-mix(in oklab, ${ORANGE} 16%, ${CARD});font-weight:600}
.oc-ln .oc-btn[disabled]{opacity:.5;cursor:default}
.oc-ln .oc-btn-quiet{border-color:${EDGE}}
.oc-ln .oc-btn-danger{border-color:${RED};color:${ink(RED)}}
.oc-ln-add,.oc-ln-edit{display:flex;flex-direction:column;gap:8px}
.oc-ln-add textarea,.oc-ln-edit textarea{display:block;width:100%;min-height:64px;max-height:220px;padding:8px;font:inherit;color:var(--foreground);background:${CARD};border:1px solid var(--ui-stroke-secondary);border-radius:6px;resize:vertical;box-sizing:border-box}
.oc-ln-add .row,.oc-ln-edit .row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.oc-ln-add .row .fine,.oc-ln-edit .row .fine{margin-right:auto}
.oc-ln-note{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0;padding:8px 12px;border:1px solid ${RED};border-radius:8px;color:${ink(RED)}}
.oc-ln-failed{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.oc-ln-failed li{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 12px;border:1px solid ${RED};border-radius:8px;font-size:12.5px}
.oc-ln-failed li .fine{flex:1 1 160px}
.oc-ln-hist{padding:8px 0}
.oc-ln-hist .oc-ln-list{margin-top:8px}
.oc-ln .oc-ln-read{margin:16px 0 0}
@media (prefers-reduced-motion: reduce){
  .oc-ln-lesson{transition:none}
}
`
