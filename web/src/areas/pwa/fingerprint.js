// The fingerprint of the installed app: a passkey (WebAuthn). The phone makes a key that only opens with the fingerprint or
// the screen lock; the server checks what it signs (lead-core/backend/addons/phone/passkeys.py). This file keeps only the
// server's receipt for that key. The fingerprint itself never leaves the phone's own chip.
import { ApiError, api } from '../../shared/api.js'
import { confirmWithFingerprint, inAndroidApp } from '../mobile/nativeApp.js'
import { fromB64, toB64 } from './base64.js'

const KEY = 'precog-passkey'
const WAIT_MS = 60000

/** { id, receipt, username } of this phone's passkey, or null. */
export function held() {
  try { const found = JSON.parse(window.localStorage.getItem(KEY) || 'null'); return found?.receipt ? found : null } catch { return null }
}
const keep = (value) => { if (value) window.localStorage.setItem(KEY, JSON.stringify(value)); else window.localStorage.removeItem(KEY) }

/** Whether this browser can ask for a fingerprint, face or screen lock on this address. */
export async function canUse(win = window) {
  if (inAndroidApp() || !win.isSecureContext || !win.PublicKeyCredential) return false
  if (/^[\d.]+$|:/.test(win.location.hostname)) return false // passkeys belong to a name, never to a number
  return win.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false)
}

const refused = () => new ApiError(0, 'fingerprint_refused', 'Nothing was sent: the fingerprint was not given.')

async function sign(challenge, host) {
  const mine = held()
  let answer
  try {
    answer = await navigator.credentials.get({ publicKey: {
      challenge, rpId: host, timeout: WAIT_MS, userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: fromB64(mine.id), transports: ['internal'] }],
    } })
  } catch { throw refused() }
  const { clientDataJSON, authenticatorData, signature } = answer.response
  return { receipt: mine.receipt, id: mine.id, client_data: toB64(clientDataJSON), auth_data: toB64(authenticatorData), signature: toB64(signature) }
}

export async function setUp() {
  const ask = await api.passkeyOptions('register')
  let made
  try {
    made = await navigator.credentials.create({ publicKey: {
      challenge: fromB64(ask.challenge), rp: { id: ask.host, name: 'Precog SOC' }, timeout: WAIT_MS, attestation: 'none',
      user: { id: fromB64(ask.user.id), name: ask.user.name, displayName: ask.user.name },
      pubKeyCredParams: ask.algorithms.map((alg) => ({ type: 'public-key', alg })),
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    } })
  } catch { throw refused() }
  const { response } = made
  const id = toB64(made.rawId)
  const { receipt } = await api.passkeyRegister({
    id, client_data: toB64(response.clientDataJSON), auth_data: toB64(response.getAuthenticatorData()), public_key: toB64(response.getPublicKey()), alg: response.getPublicKeyAlgorithm(),
  })
  keep({ id, receipt, username: ask.user.name })
}

export async function signIn() {
  const ask = await api.passkeyOptions('login')
  const answer = await sign(fromB64(ask.challenge), ask.host)
  try { return await api.passkeyLogin(answer) } catch (error) {
    if (error.code === 'fingerprint_refused') keep(null) // the server no longer takes this key: the password is needed once
    throw error
  }
}

export async function switchOff() {
  const ask = await api.passkeyOptions('off')
  await api.passkeyOff(await sign(fromB64(ask.challenge), ask.host))
  keep(null)
}

/**
 * Asks for the owner's fingerprint before a defence is carried out. reference is the action's own one-time token or id, and
 * the passkey signs exactly that. Resolves the fields to send along ({} where no fingerprint is set up), or null when refused.
 */
export async function ownerProof(reference, title, text) {
  if (inAndroidApp()) return await confirmWithFingerprint(title, text) ? {} : null
  if (!held()) return {}
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`precog-confirm:${reference}`))
  try { return { passkey: await sign(new Uint8Array(challenge), window.location.hostname) } } catch { return null }
}

/** The same for pages that show a refusal as an error message. */
export async function provenBy(reference) {
  const proof = await ownerProof(reference, 'Confirm this defence?', 'Simulated: nothing on a real network changes.')
  if (!proof) throw refused()
  return proof
}
