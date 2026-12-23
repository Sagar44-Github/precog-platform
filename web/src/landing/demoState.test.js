import test from 'node:test'
import assert from 'node:assert/strict'
import { DEMO_STEPS, demoState, normalizeDemoStep } from './demoState.js'

test('the story goes from a quiet network to a blocked move, one change at a time', () => {
  assert.deepEqual(DEMO_STEPS.map((s) => s.id), ['network', 'breach', 'forecast', 'response', 'result'])
  assert.deepEqual([0, 1, 2, 3, 4].map((step) => {
    const state = demoState(step)
    return [state.breached, state.forecast, state.contained]
  }), [
    [false, false, false],
    [true, false, false],
    [true, true, false],
    [true, true, true],
    [true, false, true],
  ])
  assert.ok(DEMO_STEPS.slice(1).every((s) => s.title && s.body), 'every step after the opening has its text')
})

test('step input is rounded to a valid step, and safe for invalid input', () => {
  assert.equal(normalizeDemoStep(2.2), 2)
  assert.equal(normalizeDemoStep(-1), 0)
  assert.equal(normalizeDemoStep(9), 4)
  assert.equal(normalizeDemoStep(Number.NaN), 0)
  assert.deepEqual(demoState(3), demoState(3))
})
