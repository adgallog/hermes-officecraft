import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dockBoards } from '../../src/core/dock.js'

const b = (slug, total) => ({ slug, done: 0, total })

test('dockBoards drops boards with no cards', () => {
  assert.deepEqual(dockBoards([b('a', 8), b('gone', 0), b('c', 10)]).map(x => x.slug), ['a', 'c'])
})

test('dockBoards keeps everything when all boards are empty', () => {
  const all = [b('x', 0), b('y', 0)]
  assert.deepEqual(dockBoards(all), all)
  assert.deepEqual(dockBoards([]), [])
})
