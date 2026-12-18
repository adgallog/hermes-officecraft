// The profile pictures of tools/animal-avatars.mjs: 256 x 256 opaque PNGs of the head of each animal, deterministic, kept unless --force.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { SIZE, main, renderAvatar } from '../../tools/animal-avatars.mjs'
import { packOf, writePack } from '../../tools/animal-packs.mjs'
import { AVATAR_BG, SPECIES } from '../../tools/animal-species.mjs'
import { decodePng, encodePng } from '../../tools/animal-png.mjs'

const PROFILES = Object.keys(SPECIES)
const quiet = fn => { const log = console.log; console.log = () => {}; try { return fn() } finally { console.log = log } }

/** A sprites root with every pack and a Hermes home (`<home>/profiles/<name>`; `default` is the home itself). */
function world(only = PROFILES) {
  const root = mkdtempSync(join(tmpdir(), 'avatars-'))
  const sprites = join(root, 'sprites')
  const profiles = join(root, 'home', 'profiles')
  for (const n of only) { writePack(sprites, packOf(n)); if (n !== 'default') mkdirSync(join(profiles, n), { recursive: true }) }
  return { root, sprites, profiles, home: join(root, 'home') }
}
const avatarOf = (w, n) => join(n === 'default' ? w.home : join(w.profiles, n), 'assets', 'avatar.png')

test('every species has a background colour, and no avatar is the colour of the fur', () => {
  for (const n of PROFILES) {
    assert.match(AVATAR_BG[n], /^#[0-9a-f]{6}$/, n)
    const f = SPECIES[n].fur[0]
    const bg = [1, 3, 5].map(i => parseInt(AVATAR_BG[n].slice(i, i + 2), 16))
    assert.ok(Math.hypot(...bg.map((v, i) => v - f[i])) > 60, `${n}: the background is too close to the fur`)
  }
})

test('the 14 avatars are valid 256 x 256 opaque PNGs under the limit of Hermes, with the head in them', () => {
  const w = world()
  try {
    quiet(() => main([w.sprites, w.profiles]))
    for (const n of PROFILES) {
      const file = avatarOf(w, n)
      assert.ok(existsSync(file), n)
      const buf = readFileSync(file)
      assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      assert.ok(buf.length < 2000000)
      const im = decodePng(buf)
      assert.equal(im.w, SIZE); assert.equal(im.h, SIZE)
      const bg = [1, 3, 5].map(i => parseInt(AVATAR_BG[n].slice(i, i + 2), 16))
      let animal = 0
      for (let i = 0; i < SIZE * SIZE; i++) {
        assert.equal(im.data[i * 4 + 3], 255, `${n}: a transparent pixel`)
        if (im.data[i * 4] !== bg[0] || im.data[i * 4 + 1] !== bg[1] || im.data[i * 4 + 2] !== bg[2]) animal++
      }
      assert.ok(animal > SIZE * SIZE * 0.2, `${n}: the head is missing (${animal} px)`)
      assert.ok(animal < SIZE * SIZE * 0.95, `${n}: no background left`)
      // crisp: the picture is made of blocks of 10 x 10 (nearest neighbour), no colour is invented
      const seen = new Set()
      for (let i = 0; i < SIZE * SIZE; i++) seen.add(im.data[i * 4] << 16 | im.data[i * 4 + 1] << 8 | im.data[i * 4 + 2])
      assert.ok(seen.size < 40, `${n}: ${seen.size} colours: smoothed?`)
    }
    assert.ok(statSync(join(w.home, 'assets')).isDirectory(), 'default goes to HERMES_HOME itself')
    assert.ok(!existsSync(join(w.profiles, 'default')))
  } finally { rmSync(w.root, { recursive: true, force: true }) }
})

test('two runs write the same bytes, and the render is deterministic', () => {
  const w = world(['default', 'owl'])
  try {
    quiet(() => main([w.sprites, w.profiles]))
    const first = readFileSync(avatarOf(w, 'owl'))
    quiet(() => main([w.sprites, w.profiles, '--force']))
    assert.ok(first.equals(readFileSync(avatarOf(w, 'owl'))))
    const strip = decodePng(readFileSync(join(w.sprites, 'owl', 'idle_front.png')))
    assert.ok(Buffer.from(renderAvatar('owl', strip, AVATAR_BG.owl).rgba).equals(Buffer.from(renderAvatar('owl', strip, AVATAR_BG.owl).rgba)))
  } finally { rmSync(w.root, { recursive: true, force: true }) }
})

test('an existing avatar is kept unless --force; a pack without profile is skipped; --only limits', () => {
  const w = world(['owl', 'jaguar'])
  try {
    rmSync(join(w.profiles, 'jaguar'), { recursive: true })
    const mine = join(w.profiles, 'owl', 'assets', 'avatar.png')
    mkdirSync(join(w.profiles, 'owl', 'assets'))
    writeFileSync(mine, encodePng(1, 1, new Uint8ClampedArray([1, 2, 3, 255])))
    const r = quiet(() => main([w.sprites, w.profiles]))
    assert.equal(r.find(x => x.name === 'owl').status, 'kept')
    assert.equal(r.find(x => x.name === 'jaguar').status, 'no-profile')
    assert.equal(decodePng(readFileSync(mine)).w, 1)
    assert.ok(!existsSync(join(w.profiles, 'jaguar')))
    quiet(() => main([w.sprites, w.profiles, '--only', 'owl', '--force']))
    assert.equal(decodePng(readFileSync(mine)).w, SIZE)
  } finally { rmSync(w.root, { recursive: true, force: true }) }
})
