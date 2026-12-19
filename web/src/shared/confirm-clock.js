// The confirm window belongs to the backend. Every pending containment action carries expires_at, and each reply
// carries server_time. The client turns the two into a deadline on its own clock, NTP style: the server clock's offset
// is measured against the midpoint of the request, so neither clock skew nor symmetric network delay shifts the
// countdown, and a request answered with an older action (a duplicate proposal, a restored checkpoint) keeps the time
// it really has left. Without an expires_at there is no countdown at all; the UI never invents one.

/** The client-clock deadline (ms) for a pending action, or null when the backend did not report one. */
export function confirmDeadline(action, { sentAt, receivedAt } = {}) {
  const expires = Date.parse(action?.expires_at ?? '')
  if (!Number.isFinite(expires)) return null
  const server = Date.parse(action?.server_time ?? '')
  if (!Number.isFinite(server) || !Number.isFinite(receivedAt)) return expires
  const midpoint = Number.isFinite(sentAt) && sentAt <= receivedAt ? (sentAt + receivedAt) / 2 : receivedAt
  return expires - (server - midpoint)
}

/** Whole seconds left until a deadline (rounded up, never negative), or null without a deadline. */
export function secondsUntil(deadline, now = Date.now()) {
  if (!Number.isFinite(deadline)) return null
  return Math.max(0, Math.ceil((deadline - now) / 1000))
}

/** Run an async call and note when it was sent and answered, for confirmDeadline. */
export async function timedCall(call, clock = Date.now) {
  const sentAt = clock()
  const value = await call()
  return { value, sentAt, receivedAt: clock() }
}

/** True when a cancel failed because the action is no longer pending (already expired, executed or cancelled). */
export function isGoneError(error) {
  return Boolean(error) && (error.status === 404 || error.code === 'not_pending' || error.code === 'not_found')
}

/** The pending action that blocks every other proposal (the backend allows one at a time), or null. */
export function blockingPendingAction(actions, ownActionId = null) {
  if (!Array.isArray(actions)) return null
  return actions.find((action) => action?.status === 'pending_confirmation' && action.action_id !== ownActionId) || null
}

/** Tooltip and note text for controls disabled by a pending action elsewhere. */
export function pendingBlockReason(name) {
  return `A response for ${name || 'another host'} is waiting for confirmation. The simulation allows one pending request at a time: confirm or cancel it first.`
}
