// Two details seen live in Hermes: text boxes that vanish in the dark theme, and the way back to the home profile.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { HOME_PROFILE, goHome } from '../../src/core/health.js'
import { messages } from '../../src/i18n/index.js'

const src = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('the idea box and the typed word have a border, a background, padding, a text colour and a focus ring from the theme', () => {
  const css = src('src/ui/ownerStyles.js')
  const rule = css.match(/\n\.oc-idea-new textarea,\.oc-strong input\{([^\n]*)\}\n/)?.[1] ?? ''
  for (const part of ['border:1px solid var(--ui-stroke-secondary)', 'background:${CARD}', 'padding:8px', 'color:var(--foreground)']) assert.ok(rule.includes(part), part)
  assert.match(css, /\.oc-idea-new textarea:focus-visible,\.oc-strong input:focus-visible\{outline:2px solid var\(--ui-accent\)/)
})

test('back to the home profile: the app is asked for a chat on it, which activates it', async () => {
  const asked = []
  const host = { newChat: async profile => { asked.push(profile) } }
  const ctx = { runAction: async () => { throw new Error('not needed') } }
  assert.equal(await goHome(host, ctx), 'switched')
  assert.deepEqual(asked, [HOME_PROFILE])
  assert.equal(HOME_PROFILE, 'jaguar')
})

test('back to the home profile: an app that cannot (or fails) opens Agents and the page says the exact steps', async () => {
  const ran = []
  const ctx = { runAction: async id => { ran.push(id); return { ok: true } } }
  assert.equal(await goHome({}, ctx), 'opened')
  assert.equal(await goHome({ newChat: async () => { throw new Error('no') } }, ctx), 'opened')
  assert.deepEqual(ran, ['nav.profiles', 'nav.profiles'])
  assert.equal(await goHome({}, {}), 'refused')
  assert.equal(await goHome({}, { runAction: () => ({ ok: false }) }), 'refused')
  for (const [lang, steps] of [['es', 'Agentes → jaguar → Chatear con el agente'], ['en', 'Agents → jaguar → Chat with agent'], ['fr', 'Agents → jaguar → Discuter avec l’agent']]) {
    for (const k of ['hint', 'fallback']) assert.ok(messages[lang].profile[k]('Jaguar').includes(steps), `${lang} ${k}`)
  }
  assert.match(src('src/ui/ProfileNotice.jsx'), /goHome\(host, ctx\)/)
})
