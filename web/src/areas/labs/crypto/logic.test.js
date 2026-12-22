import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diffRuns, FILE_ATTACKS, humanBytes, humanCount, humanTime, OPERATIONS, oracleFrame, shortHex, stateMatrix, statesOf, traceSteps } from './logic.js'

const matrix = (n) => Array.from({ length: 4 }, () => [n, n, n, n])
const trace = { aes: { blocks: [{ counter_block: '000102030405060708090a0b0c0d0e0f', rounds: [
  { round: 0, stages: [{ op: 'AddRoundKey', matrix: matrix(1), state: 'aa', round_key_fingerprint: 'ff' }] },
  { round: 1, stages: ['SubBytes', 'ShiftRows', 'MixColumns', 'AddRoundKey'].map((op) => ({ op, matrix: matrix(2), state: 'bb' })) },
] }] } }

test('the AES trace becomes one ordered list of operations, each with an explanation', () => {
  const steps = traceSteps(trace)
  assert.deepEqual(steps.map((s) => s.op), ['AddRoundKey', 'SubBytes', 'ShiftRows', 'MixColumns', 'AddRoundKey'])
  assert.equal(steps[0].roundKey, 'ff')
  assert.ok(steps.every((s) => OPERATIONS[s.op].text))
  assert.equal(statesOf(trace).length, steps.length + 1)
  assert.deepEqual(traceSteps(null), [])
  assert.deepEqual(statesOf({}), [])
})

test('AES fills its state down the columns', () => {
  assert.deepEqual(stateMatrix('000102030405060708090a0b0c0d0e0f'), [[0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15]])
})

test('times and counts read like speech', () => {
  assert.equal(humanTime(0.00001), 'instantly')
  assert.equal(humanTime(0.02), '20 ms')
  assert.equal(humanTime(1), '1 second')
  assert.equal(humanTime(7200), '2 hours')
  assert.equal(humanTime(3e9), '95 years')
  assert.equal(humanTime(3.2e14), '10 million years')
  assert.equal(humanTime(1e30), 'longer than the universe has existed')
  assert.equal(humanTime(null), 'not known')
  assert.equal(humanCount(21975500000), '22 billion')
  assert.equal(humanCount(5.72), '5.7')
  assert.equal(humanCount(1437.5), '1,438')
  assert.equal(humanCount(null), 'not known')
  assert.equal(humanBytes(900), '900 B')
  assert.equal(humanBytes(5 * 1024 * 1024), '5.0 MB')
})

test('long hex is shortened in the middle and changes are marked', () => {
  assert.equal(shortHex('ab'.repeat(40)), `${'ab'.repeat(6)}\u2026${'ab'.repeat(3)}`)
  assert.equal(shortHex('abcd'), 'abcd')
  assert.deepEqual(diffRuns('PAY 01', 'PAY 99'), [{ changed: false, text: 'PAY ' }, { changed: true, text: '99' }])
})

test('the padding oracle reveals the message from its end', () => {
  const steps = [{ at: 3, char: 'd', questions: 5 }, { at: 2, char: 'c', questions: 7 }]
  assert.deepEqual(oracleFrame(steps, 3, 2), { chars: [null, null, 'c'], questions: 12 })
})

test('file attacks change exactly what they say', async () => {
  const info = { block_bytes: 4, blocks: 2, size: 8, sealed_size: 50 } // 10 bytes of header, two blocks of 20
  const bytes = Uint8Array.from({ length: 50 }, (_, i) => i)
  const file = new Blob([bytes])
  const read = async (parts) => new Uint8Array(await new Blob(parts).arrayBuffer())
  const flipped = await read(await FILE_ATTACKS.flip.make(file, info))
  assert.equal(flipped.filter((b, i) => b !== bytes[i]).length, 1)
  const swapped = await read(await FILE_ATTACKS.swap.make(file, info))
  assert.deepEqual([...swapped.slice(10, 12)], [30, 31])
  assert.deepEqual([...swapped.slice(30, 32)], [10, 11])
  assert.equal((await read(await FILE_ATTACKS.cut.make(file, info))).length, 30)
})
