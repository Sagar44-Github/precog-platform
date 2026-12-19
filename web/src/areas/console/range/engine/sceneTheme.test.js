// Scene theme: one object per theme; light must drop additive glow and bloom, dark must keep them.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { glowBlending, sceneTheme, setGlowBlending } from './sceneTheme.js'

const colors = (light) => ({ light, conduit: new THREE.Color(0.1, 0.4, 0.8), outline: new THREE.Color(0.05, 0.05, 0.08) })

test('dark scene theme keeps the glow look', () => {
  const t = sceneTheme(colors(false), { glow: 1 })
  assert.equal(t.glow, true)
  assert.equal(t.blending, THREE.AdditiveBlending)
  assert.equal(t.bloom, true)
  assert.equal(t.toneMapping, THREE.ACESFilmicToneMapping)
  assert.equal(t.outline, null)
  assert.ok(t.host.emissive > 0)
})

test('light scene theme uses normal blending, no bloom, matte hosts and outlines', () => {
  const t = sceneTheme(colors(true), { glow: 0, fog: 0.35, exposure: 1 })
  assert.equal(t.glow, false)
  assert.equal(t.blending, THREE.NormalBlending)
  assert.equal(t.bloom, false)
  assert.equal(t.toneMapping, THREE.NeutralToneMapping)
  assert.equal(t.host.emissive, 0)
  assert.ok(t.host.metalness < 0.2)
  assert.ok(t.outline.isColor)
  assert.equal(t.fogScale, 0.35)
  // State colours are used as they are (no brightening toward white on a light page).
  assert.deepEqual([t.gain.compromised, t.gain.contained, t.gain.shadowed], [1, 1, 1])
})

test('tokens win over the theme flag, and missing tokens fall back by theme', () => {
  assert.equal(sceneTheme(colors(true), { glow: 1 }).glow, true)
  assert.equal(sceneTheme(colors(true)).glow, false)
  assert.equal(sceneTheme(colors(false)).exposure, 1.05)
})

test('light selection and hover move toward the accent instead of toward white', () => {
  const t = sceneTheme(colors(true), { glow: 0 })
  const base = new THREE.Color(0.2, 0.2, 0.2)
  const sel = t.selected(base.clone())
  assert.ok(sel.b > base.b && sel.r < 0.2 + 1e-9)
})

test('glow blending switch is shared by the shader factories', () => {
  setGlowBlending(THREE.NormalBlending)
  assert.equal(glowBlending(), THREE.NormalBlending)
  setGlowBlending(THREE.AdditiveBlending)
  assert.equal(glowBlending(), THREE.AdditiveBlending)
})
