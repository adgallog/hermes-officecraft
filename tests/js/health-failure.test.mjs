import assert from 'node:assert/strict'
import { test } from 'node:test'

import { HOME_PROFILE_LABEL, WRONG_PROFILE_RETRY_MS, healthFailure, healthPollMs, HEALTH_RETRY_MS } from '../../src/core/health.js'

const wrong = { present: false, reason: 'wrong_profile' }
const down = { present: false, reason: 'unreachable' }

test('a 404 / not found / not enabled answer means the active profile has no backend', () => {
  assert.deepEqual(healthFailure(Object.assign(new Error('x'), { status: 404 })), wrong)
  assert.deepEqual(healthFailure(new Error('404: Not Found')), wrong)
  assert.deepEqual(healthFailure(Object.assign(new Error('boom'), { body: '{"detail":"Plugin not found"}' })), wrong)
  assert.deepEqual(healthFailure(Object.assign(new Error('boom'), { body: { detail: 'Plugin not found' } })), wrong)
  assert.deepEqual(healthFailure(new Error('Plugin "officecraft" is not enabled in this profile')), wrong)
})

test('any other failure is unreachable', () => {
  assert.deepEqual(healthFailure(Object.assign(new Error('Bad Gateway'), { status: 502 })), down)
  assert.deepEqual(healthFailure(Object.assign(new Error('The operation timed out'), { name: 'AbortError' })), down)
  assert.deepEqual(healthFailure(new Error('network')), down)
  assert.deepEqual(healthFailure(undefined), down)
  assert.deepEqual(healthFailure('weird'), down)
})

test('a wrong profile is asked again every 5 s, a present backend never', () => {
  assert.equal(healthPollMs(wrong), WRONG_PROFILE_RETRY_MS)
  assert.equal(healthPollMs(down), HEALTH_RETRY_MS)
  assert.equal(healthPollMs({ present: true }), false)
  assert.equal(typeof HOME_PROFILE_LABEL, 'string')
})

test('a present backend whose /live fails like a wrong profile is re-checked, at most once per 5 s', async () => {
  const { shouldRecheckHealth } = await import('../../src/core/health.js')
  const err = new Error('404: Not Found')
  const ok = { present: true }
  assert.equal(shouldRecheckHealth(ok, err, 0, 10_000), true)
  assert.equal(shouldRecheckHealth(ok, err, 8_000, 10_000), false)
  assert.equal(shouldRecheckHealth(ok, err, 5_000, 10_000), true)
  assert.equal(shouldRecheckHealth(ok, null, 0, 10_000), false)
  assert.equal(shouldRecheckHealth(ok, new Error('network'), 0, 10_000), false)
  assert.equal(shouldRecheckHealth({ present: false }, err, 0, 10_000), false)
})
