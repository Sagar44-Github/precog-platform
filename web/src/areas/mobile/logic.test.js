import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HOST_STATE, accuracyText, attackPath, availableContainmentModes,
  confirmContainmentAction, containReducer, filterAlerts, forecastRows, formatTime,
  highAlertCount, hostName, hostStateMeta, initialContain, latestEngagement, mitreUrl,
  containmentTargetKey, outcomeText, pendingContainmentAction, percent, proposeContainmentAction, selectContainmentTarget, severityMeta,
  sliderComplete, threatLevel,
} from './logic.js'

const hosts = (states) => ['host-a', 'host-b', 'server-b'].map((id, i) => ({
  host_id: id,
  name: ['Workstation A', 'Workstation B', 'Web Server B'][i],
  zone: 'user',
  state: states[i] || 'normal',
}))
const world = (over = {}) => ({
  graph: { hosts: hosts(over.states || []), edges: [], compromised_path: over.path || [] },
  alerts: over.alerts || [],
  forecast: over.forecast || null,
  metrics: over.metrics || null,
})
const forecast = {
  forecast_id: 'fc-1',
  status: 'pending',
  targets: [{ rank: 1, host_id: 'server-b', confidence: 0.74 }, { rank: 2, host_id: 'host-b', confidence: 0.15 }],
  technique_hint: null,
  outcome: null,
}

test('HOST_STATE includes shadowed with label, icon, and --state-shadowed CSS variable', () => {
  assert.equal(HOST_STATE.shadowed.word, 'Shadowed')
  assert.equal(HOST_STATE.shadowed.icon, '◈')
  assert.equal(HOST_STATE.shadowed.color, 'var(--state-shadowed)')
  assert.deepEqual(hostStateMeta('shadowed'), HOST_STATE.shadowed)
})

test('threat level: calm, watching, under attack, shadowed, contained', () => {
  assert.equal(threatLevel(world()).word, 'Calm')
  assert.equal(threatLevel(world({ alerts: [{}] })).word, 'Watching')
  assert.equal(threatLevel(world({ states: ['compromised'], alerts: [{}] })).word, 'Under attack')
  assert.equal(threatLevel(world({ states: ['normal', 'normal', 'shadowed'] })).word, 'Shadowed')
  assert.equal(threatLevel(world({ states: ['normal', 'normal', 'shadowed'] })).color, 'var(--state-shadowed)')
  assert.equal(threatLevel(world({ states: ['normal', 'normal', 'contained'] })).word, 'Contained')
})

test('threat-level ordering: Under attack > Shadowed > Contained', () => {
  assert.equal(threatLevel(world({ states: ['compromised', 'shadowed', 'contained'] })).key, 'attack')
  assert.equal(threatLevel(world({ states: ['compromised', 'shadowed'] })).key, 'attack')
  assert.equal(threatLevel(world({ states: ['normal', 'shadowed', 'contained'] })).key, 'shadowed')
  assert.equal(threatLevel(world({ states: ['normal', 'normal', 'contained'] })).key, 'contained')
})

test('threat caption lists compromised, shadowed hosts and the pending forecast', () => {
  const level = threatLevel(world({ states: ['compromised', 'shadowed'], forecast }))
  assert.equal(level.caption, '1 host compromised, 1 host shadowed, 1 forecast pending')
  assert.equal(threatLevel(world({ states: ['normal', 'shadowed'] })).caption, '1 host shadowed')
  assert.equal(threatLevel(world()).caption, 'No alerts yet')
})

test('threat level is null before the first reply', () => {
  assert.equal(threatLevel(null), null)
})

test('host names come from the graph and unknown ids are kept', () => {
  assert.equal(hostName(world(), 'server-b'), 'Web Server B')
  assert.equal(hostName(world(), 'ghost'), 'ghost')
  assert.equal(hostName(null, 'x'), 'x')
})

test('forecast rows have names and whole percentages', () => {
  assert.deepEqual(forecastRows(world({ forecast })), [
    { rank: 1, hostId: 'server-b', name: 'Web Server B', percent: 74 },
    { rank: 2, hostId: 'host-b', name: 'Workstation B', percent: 15 },
  ])
  assert.deepEqual(forecastRows(world()), [])
  assert.deepEqual(forecastRows(world({ forecast: { ...forecast, status: 'hit' } })), [])
  assert.equal(percent(0.075), 8)
})

test('severity words and icons', () => {
  assert.equal(severityMeta('HIGH').word, 'High')
  assert.equal(severityMeta('MEDIUM').icon, '◆')
  assert.equal(severityMeta('WEIRD').word, 'Unrated')
})

test('times are shown as HH:MM:SS and NIDS times count as UTC', () => {
  assert.equal(formatTime('2026-10-03T10:00:01Z', 'UTC'), '10:00:01')
  assert.equal(formatTime('2026-10-03 10:00:01', 'UTC'), '10:00:01')
  assert.equal(formatTime('', 'UTC'), '')
  assert.equal(formatTime('nonsense', 'UTC'), 'nonsense')
})

test('technique links use a slash for sub-techniques', () => {
  assert.equal(mitreUrl('T1110'), 'https://attack.mitre.org/techniques/T1110/')
  assert.equal(mitreUrl('T1021.004'), 'https://attack.mitre.org/techniques/T1021/004/')
  assert.equal(mitreUrl(null), null)
})

test('alert filter and the high-alert count', () => {
  const alerts = [{ severity: 'HIGH' }, { severity: 'LOW' }, { severity: 'HIGH' }]
  assert.equal(filterAlerts(alerts, 'ALL').length, 3)
  assert.equal(filterAlerts(alerts, 'HIGH').length, 2)
  assert.equal(highAlertCount(alerts), 2)
})

test('attack path ends with the top predicted host', () => {
  const path = attackPath(world({ path: ['host-a'], forecast }))
  assert.deepEqual(path.steps, [{ hostId: 'host-a', name: 'Workstation A' }])
  assert.deepEqual(path.next, { hostId: 'server-b', name: 'Web Server B', percent: 74 })
  assert.equal(attackPath(world()).next, null)
})

test('outcome wording: shadowed decoy, blocked hit, hit, miss, and nothing while pending', () => {
  const w = world()
  const shadowedHit = { status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: true, shadowed: true } }
  assert.deepEqual(outcomeText(shadowedHit, w), {
    tone: 'shadowed',
    text: 'Precog was right. The attacker was redirected to a decoy at Web Server B.',
  })
  const hit = { status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: true, shadowed: false } }
  assert.deepEqual(outcomeText(hit, w), { tone: 'contained', text: 'Precog was right. The move toward Web Server B was blocked.' })
  assert.equal(outcomeText({ ...hit, outcome: { ...hit.outcome, blocked: false } }, w).tone, 'happened')
  const miss = { status: 'miss', outcome: { attempted_host: 'host-b', rank_hit: null, blocked: false } }
  assert.deepEqual(outcomeText(miss, w), { tone: 'muted', text: 'Precog missed. The attacker went to Workstation B instead.' })
  assert.deepEqual(outcomeText({ ...miss, outcome: { ...miss.outcome, shadowed: true } }, w), {
    tone: 'muted',
    text: 'Precog missed, though the attacker was redirected to a decoy at Workstation B.',
  })
  assert.equal(outcomeText(forecast, w), null)
})

test('accuracy text', () => {
  assert.equal(accuracyText(null), 'No forecasts resolved yet')
  assert.equal(accuracyText({ forecasts_resolved: 0 }), 'No forecasts resolved yet')
  assert.equal(accuracyText({ forecasts_resolved: 4, hits: 3, hit_rate: 0.75 }), '3 / 4 (75 %)')
})

test('availableContainmentModes enforces Shadow and Cut channel rules', () => {
  assert.deepEqual(availableContainmentModes('normal'), ['contain', 'shadow'])
  assert.deepEqual(availableContainmentModes('compromised'), ['contain', 'shadow'])
  assert.deepEqual(availableContainmentModes('shadowed'), ['cut'])
  assert.deepEqual(availableContainmentModes('contained'), [])
})

test('selectContainmentTarget picks forecast target or falls back to shadowed host', () => {
  assert.deepEqual(selectContainmentTarget(world({ states: ['normal', 'normal', 'normal'], forecast })), {
    hostId: 'server-b',
    name: 'Web Server B',
    state: 'normal',
    forecastId: 'fc-1',
  })
  assert.deepEqual(selectContainmentTarget(world({ states: ['compromised', 'normal', 'shadowed'] })), {
    hostId: 'server-b',
    name: 'Web Server B',
    state: 'shadowed',
    forecastId: null,
  })
  assert.equal(selectContainmentTarget(world()), null)
  const resolved = world({ states: ['normal', 'normal', 'normal'], forecast: { ...forecast, status: 'hit' } })
  assert.equal(selectContainmentTarget(resolved), null)
  assert.equal(selectContainmentTarget(resolved, 'server-b')?.forecastId, null)
})

test('pending containment action detection is scoped to its target, and target keys include state changes', () => {
  const action = { action_id: 'act-1', status: 'pending_confirmation', target_host: 'server-b' }
  assert.equal(pendingContainmentAction([action], 'server-b'), action)
  assert.equal(pendingContainmentAction([action], 'host-b'), null)
  assert.equal(pendingContainmentAction([{ ...action, status: 'executed' }], 'server-b'), null)
  assert.equal(pendingContainmentAction([{ ...action, target_host: null, target_hosts: ['server-b'] }], 'server-b')?.action_id, 'act-1')
  assert.equal(containmentTargetKey({ hostId: 'server-b', state: 'normal', forecastId: 'fc-1' }), 'server-b|normal|fc-1')
  assert.notEqual(
    containmentTargetKey({ hostId: 'server-b', state: 'normal', forecastId: 'fc-1' }),
    containmentTargetKey({ hostId: 'server-b', state: 'shadowed', forecastId: 'fc-1' }),
  )
})

test('the containment flow walks through its steps for shadow and cut modes', () => {
  let s = containReducer(initialContain, { type: 'tap', mode: 'shadow' })
  assert.equal(s.step, 'proposing')
  assert.equal(s.mode, 'shadow')
  s = containReducer(s, { type: 'proposed', action: { action_id: 'act-1', mode: 'shadow', confirm_token: 'tok-1' } })
  assert.equal(s.step, 'confirming')
  assert.equal(s.action.confirm_token, 'tok-1')
  s = containReducer(s, { type: 'confirm' })
  assert.equal(s.step, 'sending')
  s = containReducer(s, { type: 'confirmed', action: { action_id: 'act-1', status: 'executed', mode: 'shadow' } })
  assert.equal(s.step, 'done')

  const cutStep = containReducer(initialContain, { type: 'tap', mode: 'cut' })
  assert.equal(cutStep.mode, 'cut')
})

test('proposeContainmentAction and confirmContainmentAction enforce signed confirm_token', async () => {
  const calls = []
  const fakeClient = {
    proposeContainment: async (targetHost, forecastId, requestedBy, mode) => {
      calls.push(['propose', targetHost, forecastId, requestedBy, mode])
      return { action_id: 'act-9', target_host: targetHost, mode, confirm_token: 'signed-jwt-9' }
    },
    confirmContainment: async (actionId, confirmToken) => {
      calls.push(['confirm', actionId, confirmToken])
      return { action_id: actionId, status: 'executed', mode: 'shadow' }
    },
  }
  const proposed = await proposeContainmentAction(fakeClient, { targetHost: 'server-b', forecastId: 'fc-1', mode: 'shadow' })
  assert.equal(proposed.confirm_token, 'signed-jwt-9')
  const confirmed = await confirmContainmentAction(fakeClient, proposed)
  assert.equal(confirmed.status, 'executed')
  assert.deepEqual(calls, [
    ['propose', 'server-b', 'fc-1', 'mobile', 'shadow'],
    ['confirm', 'act-9', 'signed-jwt-9'],
  ])
  await assert.rejects(
    () => confirmContainmentAction(fakeClient, { action_id: 'act-9', confirm_token: null }),
    /Missing confirmation token/,
  )
})

test('cancel returns to idle; stray events are ignored', () => {
  const s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: { action_id: 'a' } })
  assert.equal(containReducer(containReducer(s, { type: 'cancel' }), { type: 'cancelled' }).step, 'idle')
  assert.equal(containReducer(initialContain, { type: 'confirm' }).step, 'idle')
  assert.equal(containReducer(initialContain, { type: 'proposed', action: {} }).step, 'idle')
  assert.equal(containReducer(initialContain, { type: 'nonsense' }), initialContain)
})

test('the sheet counts down to the backend expires_at and then expires', () => {
  const t0 = Date.parse('2026-12-19T10:00:00.000Z')
  const action = { action_id: 'a', expires_at: '2026-12-19T10:00:45.000Z', server_time: '2026-12-19T10:00:00.000Z' }
  let s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action, sentAt: t0, receivedAt: t0 })
  assert.equal(s.step, 'confirming')
  assert.equal(s.secondsLeft, 45)
  s = containReducer(s, { type: 'tick', now: t0 + 44_100 })
  assert.equal(s.step, 'confirming')
  assert.equal(s.secondsLeft, 1)
  s = containReducer(s, { type: 'tick', now: t0 + 45_000 })
  assert.equal(s.step, 'expired')
  assert.equal(s.message, 'This request expired. Try again.')
  const noExpiry = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: { action_id: 'b' } })
  assert.equal(noExpiry.secondsLeft, null)
  assert.equal(containReducer(noExpiry, { type: 'tick', now: t0 + 10 ** 9 }).step, 'confirming')
})

test('mobile cancel waits for the backend and keeps the sheet open on a real failure', () => {
  const s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: { action_id: 'a' } })
  const cancelling = containReducer(s, { type: 'cancel' })
  assert.equal(cancelling.step, 'cancelling')
  assert.equal(containReducer(cancelling, { type: 'cancelled' }).step, 'idle')
  const failed = containReducer(cancelling, { type: 'cancelFailed', message: 'Could not cancel: offline' })
  assert.equal(failed.step, 'confirming')
  assert.equal(failed.message, 'Could not cancel: offline')
  const gone = containReducer(cancelling, { type: 'cancelFailed', gone: true, message: 'Could not cancel: This request is already expired.' })
  assert.equal(gone.step, 'error')
})

test('errors can happen at any step and a new tap starts again', () => {
  const s = containReducer(initialContain, { type: 'error', message: 'Not built' })
  assert.equal(s.step, 'error')
  assert.equal(s.message, 'Not built')
  assert.equal(containReducer(s, { type: 'tap', mode: 'shadow' }).step, 'proposing')
})

test('the slider confirms only past 80 percent', () => {
  assert.equal(sliderComplete(0.79), false)
  assert.equal(sliderComplete(0.8), true)
})

test('latestEngagement returns active telemetry or most recent session engagement', () => {
  const live = { shadow_started_at: '2026-12-01T09:30:00Z', commands_after_shadow: 2, engagement_seconds: 12.5, honeytokens_taken: ['payroll.png'] }
  assert.deepEqual(latestEngagement([], { telemetry: live }), live)
  const sessions = [
    { session_id: 'ses-1', engagement: null },
    { session_id: 'ses-2', engagement: live },
  ]
  assert.deepEqual(latestEngagement(sessions, null), live)
  assert.equal(latestEngagement([{ session_id: 'ses-1', engagement: null }], null), null)
})
