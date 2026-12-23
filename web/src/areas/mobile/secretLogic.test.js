import test from 'node:test'
import assert from 'node:assert/strict'
import { bytesOf, fitted, OUTCOMES, WAYS } from './secretLogic.js'

test('a photo is made smaller, never larger, and keeps its shape', () => {
  assert.deepEqual(fitted(4032, 3024), [1400, 1050])
  assert.deepEqual(fitted(3024, 4032), [1050, 1400])
  assert.deepEqual(fitted(800, 600), [800, 600])
  assert.deepEqual(fitted(20000, 3), [1400, 1])
})

test('the message is measured in bytes, as the server does', () => {
  assert.equal(bytesOf('abc'), 3)
  assert.equal(bytesOf('Jörg'), 5)
})

test('every answer of the server has words (addons/phone/secret_photo.py)', () => {
  assert.deepEqual(Object.keys(OUTCOMES).sort(), ['caught', 'false_alarm', 'fooled', 'right', 'unsure'])
  assert.deepEqual(WAYS.map(([id]) => id).sort(), ['disguised', 'easy', 'none', 'tough'])
})
