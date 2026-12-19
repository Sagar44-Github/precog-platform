import test from 'node:test'
import assert from 'node:assert/strict'
import { blockingPendingAction, confirmDeadline, isGoneError, pendingBlockReason, secondsUntil, timedCall } from './confirm-clock.js'

test('confirmDeadline converts the server deadline to the client clock from the request midpoint', () => {
  const action = { expires_at: '2026-12-19T10:01:00.000Z', server_time: '2026-12-19T10:00:00.000Z' }
  const serverNow = Date.parse(action.server_time)
  assert.equal(confirmDeadline(action, { sentAt: serverNow, receivedAt: serverNow }), serverNow + 60_000)
  // client clock 2 s slow, 1 s round trip: the midpoint stands for the server instant
  assert.equal(confirmDeadline(action, { sentAt: serverNow - 2500, receivedAt: serverNow - 1500 }), serverNow - 2000 + 60_000)
  assert.equal(confirmDeadline({ expires_at: action.expires_at }), Date.parse(action.expires_at))
  assert.equal(confirmDeadline({}), null)
  assert.equal(confirmDeadline({ expires_at: 'not a time' }), null)
})

test('secondsUntil rounds up and never goes negative', () => {
  assert.equal(secondsUntil(10_000, 0), 10)
  assert.equal(secondsUntil(10_000, 9_001), 1)
  assert.equal(secondsUntil(10_000, 10_000), 0)
  assert.equal(secondsUntil(10_000, 99_000), 0)
  assert.equal(secondsUntil(null, 0), null)
})

test('timedCall records when a request went out and came back', async () => {
  let t = 100
  const result = await timedCall(async () => 'ok', () => (t += 50))
  assert.deepEqual(result, { value: 'ok', sentAt: 150, receivedAt: 200 })
})

test('the global pending lock: any pending action blocks, except the flow\'s own', () => {
  const actions = [{ action_id: 'act-1', status: 'executed' }, { action_id: 'act-2', target_host: 'host-a', status: 'pending_confirmation' }]
  assert.equal(blockingPendingAction(actions)?.action_id, 'act-2')
  assert.equal(blockingPendingAction(actions, 'act-2'), null)
  assert.equal(blockingPendingAction(null), null)
  assert.match(pendingBlockReason('Workstation A'), /Workstation A is waiting for confirmation.*one pending request at a time/)
})

test('isGoneError recognises a request that is no longer pending', () => {
  assert.equal(isGoneError({ status: 409, code: 'not_pending' }), true)
  assert.equal(isGoneError({ status: 404, code: 'not_found' }), true)
  assert.equal(isGoneError({ status: 500, code: 'internal' }), false)
  assert.equal(isGoneError(new Error('offline')), false)
})
