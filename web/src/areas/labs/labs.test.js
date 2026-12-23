// The lab pages use the shared tokens only, and their pure helpers do what the page says.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clamp01, mix3, pulse, seg, viewDistance } from './stage/LabScene.js'
import { alteredByte, firstByte, openFacts, TOUR_STEPS } from './crypto/steps.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const files = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : [path] })
const sources = files(here).filter((f) => /\.(jsx?|css)$/.test(f) && !/\.test\./.test(f)).map((f) => [f, readFileSync(f, 'utf8')])

test('lab files take every colour from the shared tokens', () => {
  for (const [file, text] of sources) {
    assert.doesNotMatch(text, /(?<!&)#[0-9a-f]{3,8}\b(?!-)/i, `${file} contains a colour code`)
    assert.doesNotMatch(text, /\b(rgba?|hsla?|oklch)\(/, `${file} contains a colour function`)
  }
})

test('lab styles use the type scale, the two weights and no gradients or blur', () => {
  const css = ['labs.css', 'stego/stego.css'].map((f) => readFileSync(join(here, f), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, value] of css.matchAll(/font-size:\s*([^;}]+)/g)) assert.match(value.trim(), /^(var\(--fs-[1-5]\)|0\.94em)$/, `font-size ${value}`)
  for (const [, value] of css.matchAll(/font-weight:\s*([^;}]+)/g)) assert.match(value.trim(), /^var\(--fw-[12]\)$/, `font-weight ${value}`)
  assert.doesNotMatch(css, /gradient\(|backdrop-filter|text-transform:\s*uppercase/)
})

test('stage timing: moves ease from 0 to 1, pulses return to 0, the view fits its subject', () => {
  assert.equal(seg(0.9, 1, 1), 0)
  assert.equal(seg(9, 1, 1), 1)
  assert.equal(seg(1.5, 1, 1), 0.5)
  assert.ok(Math.abs(pulse(1.5, 1, 1) - 1) < 1e-9)
  assert.ok(pulse(2.1, 1, 1) < 1e-9)
  assert.equal(clamp01(-3), 0)
  assert.deepEqual(mix3([0, 0, 0], [2, 4, 6], 0.5), [1, 2, 3])
  const wide = viewDistance({ width: 20, height: 5 }, 3)
  assert.ok(viewDistance({ width: 20, height: 5 }, 1) > wide, 'a narrow window needs more distance for the same width')
})

const hex = (n) => 'ab'.repeat(n)
const trace = {
  trace_id: 'ct-1', plaintext_bytes: 31, plaintext_hex: '4d65', ciphertext: hex(31), tag: hex(16), nonce: hex(12), aad: 'lab-1|attacker_to_target|1', entropy: { plaintext: 3.2, ciphertext: 4.8 },
  stages: [{ id: 'keygen', values: { attacker_public: hex(32), target_public: hex(32) } }, { id: 'exchange', values: { shared_secret_fingerprint: hex(8), both_sides_equal: true } }, { id: 'hkdf', values: { salt: 'lab-1', info: 'precog-channel-v1', key_fingerprint: hex(8) } }],
  aes: { total_blocks: 2, ghash: [1, 2, 3], blocks: [{ counter_block: hex(16), plaintext: '4d65', keystream: '6900', ciphertext: '2465' }] },
}

test('every tour step explains itself and shows values from the real trace', () => {
  assert.deepEqual(TOUR_STEPS.map((s) => s.name), ['Agree', 'Make the key', 'Scramble', 'Seal', 'Send', 'Check and open'])
  for (const step of TOUR_STEPS) {
    assert.ok(step.title && step.method && step.text.length > 60 && step.why.length > 40, step.id)
    for (const [term, value] of step.facts(trace)) assert.ok(term && value !== undefined && value !== null, `${step.id}: ${term}`)
  }
  assert.equal(firstByte(trace), 'M (4d) \u2295 69 = 24')
})

test('the tour never names a full key, only fingerprints', () => {
  const shown = TOUR_STEPS.flatMap((s) => s.facts(trace)).filter(([term]) => /key|secret/i.test(term) && !/length/i.test(term))
  assert.ok(shown.length >= 2)
  for (const [term] of shown) assert.match(term, /fingerprint/i)
})

test('the byte that turns red in 3D is the one the server really changed', () => {
  assert.deepEqual(alteredByte(trace), { index: 11, bit: 95 })
  assert.deepEqual(alteredByte({ ciphertext: 'abcd' }), { index: 1, bit: 15 })
  assert.deepEqual(alteredByte(null), { index: 0, bit: 7 })
  const facts = openFacts({ tampered: { tag_check: { expected: hex(16), received: hex(16), differing_bits: 70 }, library_error: 'AuthenticationError' } })
  assert.match(facts[2][1], /70 of 128/)
  assert.deepEqual(openFacts({}), [])
})
