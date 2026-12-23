import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanCode, place, storyOf, times, verdictOf, waitFor } from './logic.js'

const options = [{ id: 'a', name: 'Mail Server' }, { id: 'b', name: 'Laptop 3' }]
const round = (result) => ({ question: { options }, result: { goal: false, ...result } })

test('codes are read the way people type them', () => {
  assert.equal(cleanCode(' ab-c d2x '), 'ABCD2')
  assert.equal(cleanCode(undefined), '')
})

test('places and numbers in words', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 60].map(place), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '60th'])
  assert.deepEqual([times(1, 'vote'), times(0, 'vote')], ['1 vote', '0 votes'])
})

test('what happened in a round', () => {
  assert.equal(storyOf(round({ move: 'a', protected: 'a', blocked: true })), 'The attacker tried Mail Server. You had cut it off.')
  assert.equal(storyOf(round({ move: 'a', protected: 'b', blocked: false })), 'You protected Laptop 3, but the attacker took Mail Server.')
  assert.equal(storyOf(round({ move: 'a', protected: null, blocked: false })), 'Nobody voted. The attacker took Mail Server.')
})

test('the end compares the class with Precog', () => {
  assert.deepEqual([[3, 2], [2, 2], [1, 2]].map(([together, precog]) => verdictOf({ together, precog })), ['The class beat Precog', 'A draw between the class and Precog', 'Precog beat the class'])
})

test('phones ask seldom, and right after the vote closes; a class never asks in one moment', () => {
  assert.equal(waitFor({ phase: 'lobby' }, { host: true }), 1000)
  assert.equal(waitFor({ phase: 'vote', ends_in_ms: 20000 }, { luck: 0 }), 2500)
  assert.equal(waitFor({ phase: 'vote', ends_in_ms: 300 }, { luck: 0 }), 1200)
  assert.ok(waitFor({ phase: 'result' }, { luck: 1 }) > waitFor({ phase: 'result' }, { luck: 0 }))
  assert.equal(waitFor(null, { luck: 0 }), 10000)
})
