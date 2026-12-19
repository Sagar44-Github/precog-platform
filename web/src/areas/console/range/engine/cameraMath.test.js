// Map camera maths: directions, fit, keyboard pan, rotation, dolly limits, bounds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { clampTarget, dollyOffset, fitDistance, frameBounds, groundPan, MAP_ELEVATION, polarOf, rotateOffset, viewDirection, yawOf } from './cameraMath.js'

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps
const bounds = { center: [10, 0, -5], radius: 30, minX: -20, maxX: 40, minZ: -25, maxZ: 15 }

test('map view direction is a unit vector at the map tilt', () => {
  const d = viewDirection()
  assert.ok(near(Math.hypot(...d), 1))
  assert.ok(near(90 - polarOf(d), MAP_ELEVATION, 1e-9))
  assert.ok(near(polarOf(viewDirection(90, 0)), 0, 1e-6))
})

test('fit distance grows with the city and shrinks with a wider screen', () => {
  const small = fitDistance({ width: 40, depth: 30 })
  const big = fitDistance({ width: 120, depth: 90 })
  assert.ok(big > small)
  assert.ok(fitDistance({ width: 80, depth: 30 }, { aspect: 2.4 }) < fitDistance({ width: 80, depth: 30 }, { aspect: 1.2 }))
})

test('framing looks at the city centre from the map tilt, or straight down', () => {
  const v = frameBounds(bounds)
  assert.deepEqual(v.target, [10, 0, -5])
  const offset = v.position.map((p, i) => p - v.target[i])
  assert.ok(near(90 - polarOf(offset), MAP_ELEVATION, 1e-6))
  const top = frameBounds(bounds, { elevationDeg: 90 })
  assert.ok(polarOf(top.position.map((p, i) => p - top.target[i])) < 0.1)
  assert.ok(top.position[1] > 24)
})

test('keyboard pan moves along the view on the ground', () => {
  // Camera south of the target (yaw 0): forward is -z, right is +x.
  const [fx, fz] = groundPan(0, 0, 1, 5)
  assert.ok(near(fx, 0) && near(fz, -5))
  const [rx, rz] = groundPan(0, 1, 0, 5)
  assert.ok(near(rx, 5) && near(rz, 0))
  // Rotated a quarter turn (camera east of the target): forward is -x.
  const [qx, qz] = groundPan(Math.PI / 2, 0, 1, 2)
  assert.ok(near(qx, -2) && near(qz, 0, 1e-9))
})

test('rotation keeps height and distance and changes the yaw by the angle', () => {
  const o = [3, 10, 4]
  const r = rotateOffset(o, 0.5)
  assert.ok(near(Math.hypot(...r), Math.hypot(...o)))
  assert.equal(r[1], 10)
  let dy = yawOf(r) - yawOf(o)
  if (dy > Math.PI) dy -= 2 * Math.PI
  assert.ok(near(Math.abs(dy), 0.5, 1e-9))
})

test('dolly respects the min and max distance', () => {
  assert.ok(near(Math.hypot(...dollyOffset([0, 30, 40], 0.01, 6, 400)), 6))
  assert.ok(near(Math.hypot(...dollyOffset([0, 30, 40], 100, 6, 400)), 400))
  assert.ok(near(Math.hypot(...dollyOffset([0, 30, 40], 0.5, 6, 400)), 25))
})

test('the look-at point is clamped to the city plus a margin', () => {
  assert.deepEqual(clampTarget([500, -500], bounds, 10), [50, -35])
  assert.deepEqual(clampTarget([0, 0], bounds, 10), [0, 0])
})

test('frameBounds with a top inset fits the city below the overlay', () => {
  const bounds = { center: [0, 0, 0], radius: 30, minX: -30, maxX: 30, minZ: -20, maxZ: 20 }
  const plain = frameBounds(bounds, { fovDeg: 45, aspect: 1.6 })
  const inset = frameBounds(bounds, { fovDeg: 45, aspect: 1.6, insetTop: 0.35 })
  const dist = (v) => Math.hypot(v.position[0] - v.target[0], v.position[1] - v.target[1], v.position[2] - v.target[2])
  assert.ok(dist(inset) > dist(plain) * 1.2, 'pulls back to fit the smaller free area')
  assert.ok(Math.hypot(inset.target[0], inset.target[2]) > 1, 'moves the target so the city sits lower')
  assert.equal(inset.target[1], 0)
  // The target slides away from the camera (opposite to the view direction on the ground).
  const toCam = [plain.position[0] - plain.target[0], plain.position[2] - plain.target[2]]
  assert.ok(inset.target[0] * toCam[0] + inset.target[2] * toCam[1] < 0)
  const top = frameBounds(bounds, { fovDeg: 45, aspect: 1.6, elevationDeg: 90, insetTop: 0.35 })
  assert.ok(top.target[2] < 0, 'top-down: the target moves north')
  assert.deepEqual(frameBounds(bounds, { insetTop: 0 }), frameBounds(bounds, {}))
  // The pitch (angle of the camera-to-target line) stays at the Map elevation.
  const off = [inset.position[0] - inset.target[0], inset.position[1], inset.position[2] - inset.target[2]]
  assert.ok(Math.abs((Math.atan2(off[1], Math.hypot(off[0], off[2])) * 180) / Math.PI - MAP_ELEVATION) < 0.01)
})
