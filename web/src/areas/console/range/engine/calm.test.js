// The calm default scene: low resting bloom, cinematic effects off unless asked for, fewer particles, quieter dark
// glow, about six labels with the important hosts always shown.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { BLOOM, DEFAULT_EFFECTS, QUALITY_ORDER, presetFor } from './quality.js'
import { sceneTheme } from './sceneTheme.js'
import { DEFAULT_BUDGET, FORCED, layoutLabels } from '../world/labelLayout.js'

test('no quality preset turns on vignette, chromatic aberration or heat; they default to off', () => {
  assert.deepEqual({ ...DEFAULT_EFFECTS }, { vignette: false, chromatic: false, heat: false })
  for (const level of QUALITY_ORDER) {
    const q = presetFor(level, 1)
    assert.equal(q.heat, false, level)
    assert.equal(q.chromatic, false, level)
  }
  assert.ok(presetFor('medium', 1).particles <= 1200)
})

test('bloom rests low and only events raise it', () => {
  assert.ok(BLOOM.strength <= 0.4)
  assert.ok(BLOOM.threshold >= 0.7)
  assert.ok(BLOOM.strength + BLOOM.eventBoost <= 1)
})

test('the dark theme glows less; light stays matte', () => {
  const dark = sceneTheme({ light: false, conduit: new THREE.Color(0.1, 0.4, 0.8) }, {})
  assert.ok(dark.host.emissive <= 0.15)
  assert.ok(dark.gain.edge <= 1.2 && dark.gain.halo <= 1.5)
  assert.ok(dark.conduitIntensity < 1)
  const light = sceneTheme({ light: true, conduit: new THREE.Color(0.1, 0.4, 0.8), outline: new THREE.Color(0, 0, 0) }, { glow: 0 })
  assert.equal(light.bloom, false)
})

test('about six labels; selected, hovered, compromised, shadowed, target and crown jewel always show, inside the view', () => {
  assert.equal(DEFAULT_BUDGET, 6)
  for (const reason of ['selected', 'hovered', 'compromised', 'shadowed', 'target', 'crown']) assert.ok(FORCED.has(reason), reason)
  const view = { width: 400, height: 300 }
  const crowd = Array.from({ length: 12 }, (_, i) => ({ key: `n${i}`, x: 200, y: 150, w: 80, h: 24, reason: 'host', order: i }))
  const must = ['compromised', 'shadowed', 'target'].map((reason, i) => ({ key: reason, x: 200 + i, y: 150, w: 80, h: 24, reason }))
  const edge = { key: 'edge', x: 2, y: 2, w: 80, h: 24, reason: 'crown' }
  const out = layoutLabels([...crowd, ...must, edge], { ...view, budget: 2 })
  for (const item of [...must, edge]) {
    const p = out.get(item.key)
    assert.equal(p.visible, true, item.key)
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + item.w <= view.width && p.y + item.h <= view.height, item.key)
  }
  assert.equal(crowd.filter((c) => out.get(c.key).visible).length, 0)
})
