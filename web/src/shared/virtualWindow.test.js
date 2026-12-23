import test from 'node:test'
import assert from 'node:assert/strict'
import { virtualWindow } from './virtualWindow.js'

test('virtual table window bounds work at the beginning, middle and end', () => {
  assert.deepEqual(virtualWindow(300, 0, 60, 300, 2), { start: 0, end: 9, offset: 0, totalHeight: 18000 })
  const middle = virtualWindow(300, 6000, 60, 300, 2)
  assert.equal(middle.start, 98)
  assert.equal(middle.end, 107)
  assert.equal(middle.offset, 5880)
  assert.equal(virtualWindow(300, 999999, 60, 300, 2).end, 300)
  assert.deepEqual(virtualWindow(10, 0, 0, 300), { start: 0, end: 0, offset: 0, totalHeight: 0 })
})
