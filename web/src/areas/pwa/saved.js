// What the phone keeps for when there is no connection: who was signed in and the last data it showed. Read-only: nothing
// can be changed offline, and the server checks the sign-in again as soon as it can be reached. Signing out deletes both.
const STATE = 'precog-phone-last'
const USER = 'precog-phone-user'
const EVERY_MS = 5000
let last = 0

const store = () => { try { return window.localStorage } catch { return null } }
function read(key) { try { return JSON.parse(store()?.getItem(key) || 'null') } catch { return null } }
function write(key, value) { try { store()?.setItem(key, JSON.stringify(value)) } catch { /* full or blocked: then there is nothing to show offline */ } }

export function keepState(state, now = Date.now()) {
  if (!state || now - last < EVERY_MS) return false
  last = now
  write(STATE, { at: now, state: { ...state, alerts: (state.alerts || []).slice(0, 50) } })
  return true
}
/** { at, state } or null. */
export const savedState = () => { const found = read(STATE); return found?.state && found.at ? found : null }

export const keepUser = ({ username, role }) => write(USER, { username, role })
export const savedUser = () => { const found = read(USER); return found?.username ? found : null }

export function forget() {
  last = 0
  for (const key of [STATE, USER]) { try { store()?.removeItem(key) } catch { /* storage is blocked, so it is empty */ } }
}
