// The Stego Lab page: sizes, bits, words and the numbers "How it works" shows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { answerText, bitsOf, changeText, csv, latexTable, LEVELS, looksText, METHOD_NAMES, METHOD_NOTES, needsPassword, packedSize, percent, spotIn, TESTS } from './logic.js'
import { FIRST_PIXEL, FIRST_VALUE, HOW_STEPS, letterRows, SPOTS, WAYS } from './howSteps.js'

test('the packed size follows the envelope: nothing for bare text, a name and a lock cost bytes', () => {
  assert.equal(packedSize(38), 38)
  assert.equal(packedSize(38, 'a.txt'), 6 + 5 + 38)
  assert.equal(packedSize(38, null, 'lighthouse'), 6 + 38 + 44)
  assert.equal(packedSize(10, 'ü'.repeat(200)), 6 + 120 + 10, 'long names are cut at 120 bytes')
})

test('shares and changes read well at every size', () => {
  assert.deepEqual([0, 0.00001, 0.0042, 0.042, 0.42].map(percent), ['0%', 'under 0.01%', '0.42%', '4.2%', '42%'])
  assert.equal(changeText({ changed_values: 0 }, 9), 'Nothing changed.')
  assert.equal(changeText({ changed_values: 1200, largest_change: 1 }, 30000), '1,200 of 30,000 colour values changed, each by 1.')
  assert.match(changeText({ changed_values: 5, largest_change: 9 }, 30), /each by at most 9/)
  assert.deepEqual([null, 60, 36, 20].map(looksText).map((t) => t.slice(0, 12)), ['The pictures', 'The two pict', 'You have to ', 'The differen'])
})

test('every method has a name, a note and a longer text; only the scattered ones need a password', () => {
  assert.deepEqual(Object.keys(METHOD_NAMES), Object.keys(METHOD_NOTES))
  assert.deepEqual(WAYS.map((w) => w.id), Object.keys(METHOD_NAMES))
  assert.deepEqual(Object.keys(METHOD_NAMES).filter(needsPassword), ['scatter', 'gentle'])
  for (const w of WAYS) assert.ok(w.text.length > 40 && w.but.length > 20, w.id)
})

test('each detector answer says what it found; every level has a word and an icon', () => {
  for (const t of TESTS) assert.ok(t.name && t.text.length > 40, t.id)
  for (const l of Object.values(LEVELS)) assert.ok(l.word && l.glyph)
  assert.match(answerText('past', { level: 'none' }), /no JPEG past/)
  assert.equal(answerText('pairs', { level: 'found', score: 1 }), 'score 1.00 of 1')
  assert.equal(answerText('reading', { level: 'found', kind: 'marker', bytes: 89, locked: true }), 'a locked message of 89 bytes')
  assert.equal(answerText('reading', { level: 'found', kind: 'file', what: 'a ZIP file' }), 'looks like a ZIP file')
  assert.equal(answerText('rs', { level: 'found', filled: 0.5 }), 'about 50% filled')
  assert.equal(answerText('rs', { level: 'clear', filled: 0 }), '')
})

test('exports quote what needs it', () => {
  assert.equal(csv([['a', 'b'], ['x,y', 'say "hi"']]), 'a,b\n"x,y","say ""hi"""')
  assert.match(latexTable(['part_1', '%'], [[1, '5%']], 'A & B'), /part\\_1 & \\% \\\\[\s\S]*1 & 5\\% \\\\[\s\S]*A \\& B/)
})

test('the magnifier never leaves the picture', () => {
  assert.deepEqual(spotIn(50, 40, 100, 80), { x: 50, y: 40, left: 42, top: 32 })
  assert.deepEqual(spotIn(-5, 999, 100, 80), { x: 0, y: 79, left: 0, top: 64 })
})

test('how it works: the first letter sits in the last bits of eight numbers', () => {
  const code = 'M'.charCodeAt(0)
  const before = Array.from({ length: 48 }, (_, i) => 100 + i)
  const after = [...before]
  bitsOf(code).split('').forEach((bit, i) => { const at = (FIRST_PIXEL - 16) * 3 + FIRST_VALUE + i; after[at] = (before[at] & 254) | Number(bit) })
  const rows = letterRows({ x: 16, before, after }, code)
  assert.equal(FIRST_PIXEL * 3 + FIRST_VALUE, 64, 'four marker bytes and four length bytes come first')
  assert.equal(rows.length, 9)
  assert.deepEqual([rows[0].pixel, rows[0].colour, rows[0].bit], [21, 'Red', null])
  assert.equal(rows.slice(1).map((r) => r.after & 1).join(''), bitsOf(code))
  const item = { width: 100, height: 80, secret: { bytes: 5 }, quality: { changed_values: 20, changed_share: 0.0008, largest_change: 1, psnr: 80 } }
  for (const step of HOW_STEPS) {
    assert.ok(step.title && step.text.length > 40 && step.why.length > 40, step.id)
    for (const [term, value] of step.facts({ item, spot: SPOTS.tower, rows, letter: 'M', code })) assert.ok(term && value, `${step.id}: ${term}`)
  }
})
