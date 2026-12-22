// What the guided tour says at each of its six steps, and which real values it shows. Pure; unit tested.
import { shortHex } from './logic.js'

const stage = (trace, id) => trace?.stages?.find((s) => s.id === id)?.values || {}
const pairs = (hex, n) => (String(hex || '').match(/../g) || []).slice(0, n)
const letter = (hex) => { const code = parseInt(hex, 16); return code >= 33 && code < 127 ? String.fromCharCode(code) : code === 32 ? 'space' : `byte ${hex}` }

/** The byte the tour's attacker changes, and the same bit counted the way the tamper call counts them. */
export function alteredByte(trace, shown = 32) {
  const count = Math.min(shown, (trace?.ciphertext?.length || 0) / 2)
  const index = Math.min(11, Math.max(0, count - 1))
  return { index, bit: index * 8 + 7 }
}

/** The first byte of the message, worked out in full: 'M' (4d) with 69 gives 24. */
export function firstByte(trace) {
  const block = trace?.aes?.blocks?.[0]
  if (!block) return null
  const [plain] = pairs(block.plaintext, 1)
  const [key] = pairs(block.keystream, 1)
  const [out] = pairs(block.ciphertext, 1)
  return `${letter(plain)} (${plain}) \u2295 ${key} = ${out}`
}

export const TOUR_STEPS = [
  {
    id: 'exchange', name: 'Agree', title: 'Agree on a secret', method: 'X25519 key exchange',
    text: 'Alice and Bob each keep one number secret and publish a second number made from it. Each mixes their own secret with the other\u2019s public number, and both end up with the same result.',
    why: 'The listener sees both public numbers. Working back to a secret from them would take longer than anyone has.',
    facts: (t) => [
      ['Alice\u2019s public number', shortHex(stage(t, 'keygen').attacker_public, 16), true],
      ['Bob\u2019s public number', shortHex(stage(t, 'keygen').target_public, 16), true],
      ['Shared secret, as a fingerprint', stage(t, 'exchange').shared_secret_fingerprint, true],
      ['Same on both sides', stage(t, 'exchange').both_sides_equal ? 'Yes' : null],
    ],
  },
  {
    id: 'derive', name: 'Make the key', title: 'Turn the secret into a key', method: 'HKDF with SHA-256',
    text: 'The shared secret is a point on a curve, not an even mix of bits. Hashing it together with the session name gives a clean 256-bit key, and a different one for every session.',
    why: 'The key itself never leaves the server. This page only shows its fingerprint, the first 8 bytes of its hash.',
    facts: (t) => [
      ['Session name (salt)', stage(t, 'hkdf').salt, true],
      ['Purpose (info)', stage(t, 'hkdf').info, true],
      ['Key, as a fingerprint', stage(t, 'hkdf').key_fingerprint, true],
      ['Key length', '256 bits'],
    ],
  },
  {
    id: 'scramble', name: 'Scramble', title: 'Scramble the message', method: 'AES-256 in counter mode',
    text: 'AES turns the key and a counter into a stream of bytes that looks random. Each byte of the message is combined with one byte of the stream. Combining it with the same byte again brings the message back.',
    why: 'The counter starts from a number used once, the nonce. Using a nonce twice breaks everything; see Attacks.',
    facts: (t) => [
      ['Number used once (nonce)', t.nonce, true],
      ['First counter block', t.aes?.blocks?.[0]?.counter_block, true],
      ['First byte, worked out', firstByte(t), true],
      ['Blocks of 16 bytes', t.aes?.total_blocks],
    ],
  },
  {
    id: 'seal', name: 'Seal', title: 'Seal it with a tag', method: 'GHASH, the authentication part of GCM',
    text: 'A second calculation runs over the scrambled bytes and the label, and ends in a 16-byte tag. Only someone with the key can make a tag that fits.',
    why: 'The label travels in plain sight so the network can deliver the parcel, but the tag covers it too: nobody can change it unnoticed.',
    facts: (t) => [
      ['Label, readable but protected', t.aad, true],
      ['Tag', t.tag, true],
      ['Blocks that went into the tag', t.aes?.ghash?.length],
    ],
  },
  {
    id: 'send', name: 'Send', title: 'Send it', method: 'Nonce, scrambled bytes and tag',
    text: 'The listener can copy every byte that passes. Without the key it is noise: no letters, no words, no pattern to work with.',
    why: 'What still shows is that a message was sent, when, and how long it is. Hiding that is what the Stego Lab is for.',
    facts: (t) => [
      ['What the listener copies', shortHex(t.ciphertext, 32), true],
      ['Size on the cable', `${t.plaintext_bytes} bytes of message + 12 nonce + 16 tag`],
      ['Randomness before and after', `${t.entropy.plaintext.toFixed(2)} to ${t.entropy.ciphertext.toFixed(2)} bits per byte`],
    ],
  },
  {
    id: 'open', name: 'Check and open', title: 'Check, then open', method: 'Tag first, message second',
    text: 'Bob works out the tag for himself from the bytes that arrived. Only when it matches the tag that came with them does he unscramble the message.',
    why: 'Checking first means a changed message is thrown away before a single letter of it is used.',
    facts: () => [],
  },
]

/** The facts of the last step, from the real decrypt call or the real tamper call. */
export function openFacts({ decrypted, tampered }) {
  if (tampered) {
    return [
      ['Tag Bob works out', tampered.tag_check?.expected, true],
      ['Tag that arrived', tampered.tag_check?.received, true],
      ['Bits that differ', `${tampered.tag_check?.differing_bits} of 128, from one changed bit`],
      ['Answer from the library', tampered.library_error],
    ]
  }
  if (!decrypted) return []
  return [
    ['Tag Bob works out', decrypted.trace?.expected_tag, true],
    ['Tag that arrived', decrypted.trace?.received_tag, true],
    ['Message', decrypted.plaintext],
  ]
}
