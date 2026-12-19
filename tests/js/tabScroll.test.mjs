import assert from 'node:assert/strict'
import { test } from 'node:test'

import { tabScrollTarget } from '../../src/core/tabScroll.js'

test('a tab already in view leaves the scroll alone', () => {
  assert.equal(tabScrollTarget(0, 300, 50, 40, 120, 16), 50)
})

test('a tab clipped on the left scrolls back, leaving the pad', () => {
  assert.equal(tabScrollTarget(100, 400, 80, 90, 170, 16), 80 + (90 - 100 - 16))
})

test('a tab clipped on the right scrolls forward, leaving the pad', () => {
  assert.equal(tabScrollTarget(0, 300, 0, 250, 340, 16), 56)
})

test('a tab inside the pad band still moves', () => {
  assert.equal(tabScrollTarget(0, 300, 20, 8, 80, 16), 12)
})
