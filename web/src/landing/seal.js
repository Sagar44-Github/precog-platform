// Real encryption for the landing page's "Try it": the browser's own AES-256-GCM (Web Crypto), the same cipher the
// platform's channel uses. The key stays inside the browser and is never shown, only its fingerprint.
const NONCE = 12
const TAG = 16
const text = new TextEncoder()

export const canSeal = () => Boolean(globalThis.crypto?.subtle)
export const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

/** A fresh random key and the first 16 hex digits of its SHA-256. */
export async function newKey() {
  const raw = crypto.getRandomValues(new Uint8Array(32))
  const print = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', raw))).slice(0, 16)
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
  raw.fill(0)
  return { key, print }
}

/** { nonce, body, tag }: what travels over the network. */
export async function seal(key, message) {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE))
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, text.encode(message)))
  return { nonce, body: out.slice(0, -TAG), tag: out.slice(-TAG) }
}

/** The message, or null when the tag does not match: then nothing is given out at all. */
export async function open(key, { nonce, body, tag }) {
  const all = new Uint8Array(body.length + tag.length)
  all.set(body)
  all.set(tag, body.length)
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, all))
  } catch { return null }
}

/** The same frame with one bit of the locked message turned over on the way. */
export function flipBit(frame, at) {
  const body = frame.body.slice()
  if (body.length) body[at % body.length] ^= 1
  return { ...frame, body }
}
