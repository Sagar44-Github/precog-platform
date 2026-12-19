import test from 'node:test'
import assert from 'node:assert/strict'
import { actionToCancelOnReset, availableHostActions, channelFeedMode, channelFeedUrl, chooseReplayScenario, CONTAIN_COPY, containReducer, createChannelFeedPoller, createSessionEngagementPoller, deriveEngagementView, executeConfirmStep, executeProposeStep, formatAlertTechnique, formatDuration, formatTime, initialChannelFeed, initialContain, isEngagementActive, mergeChannelFeed, replayButtons, replayWord, resolveForecastOutcome, sceneSummary, summarizeAuditVerify, containmentTargetForecastId, didReplayReset, replaySnapshot, shouldResetContainFlow, threatLevel, timelineMarks } from './logic.js'

const host = (id, name, state = 'normal') => ({ host_id: id, name, zone: 'user', state })
const world = (states, over = {}) => ({ graph: { hosts: states.map((s, i) => host('h' + i, 'Host ' + i, s)) }, alerts: over.alerts || [], forecast: over.forecast || null })

test('threat level enforces Under attack > Shadowed > Contained priority', () => {
  assert.equal(threatLevel(world(['normal'])).word, 'Calm')
  assert.equal(threatLevel(world(['normal'], { alerts: [{}] })).word, 'Watching')
  assert.equal(threatLevel(world(['compromised', 'shadowed', 'contained'])).word, 'Under attack')
  assert.equal(threatLevel(world(['normal', 'shadowed', 'contained'])).word, 'Shadowed')
  assert.equal(threatLevel(world(['contained'])).word, 'Contained')
  assert.equal(threatLevel(null), null)
})

test('replay words and which buttons work in each state', () => {
  assert.equal(replayWord({ state: 'waiting_for_decision' }), 'Waiting for your decision')
  assert.equal(replayWord(null), 'Idle')
  assert.deepEqual(replayButtons({ state: 'idle' }), { start: true, pause: false, resume: false, restart: false })
  assert.deepEqual(replayButtons({ state: 'running' }), { start: false, pause: true, resume: false, restart: true })
  assert.deepEqual(replayButtons({ state: 'paused' }), { start: false, pause: false, resume: true, restart: true })
  assert.deepEqual(replayButtons({ state: 'waiting_for_decision' }), { start: false, pause: false, resume: true, restart: true })
  assert.deepEqual(replayButtons({ state: 'finished' }), { start: true, pause: false, resume: false, restart: true })
})

test('scenario selection follows the active workspace library without assuming Golden Path exists', () => {
  const scenarios = [{ scenario_id: 'campaign-preview' }, { scenario_id: 'quiet-scan' }]
  assert.equal(chooseReplayScenario(scenarios), 'campaign-preview')
  assert.equal(chooseReplayScenario(scenarios, 'missing-scenario'), 'campaign-preview')
  assert.equal(chooseReplayScenario(scenarios, 'quiet-scan'), 'quiet-scan')
  assert.equal(chooseReplayScenario(scenarios, 'quiet-scan', 'campaign-preview'), 'campaign-preview')
  assert.equal(chooseReplayScenario([]), '')
})

test('the scene summary lists compromised, shadowed, contained and the forecast', () => {
  const s = world(['compromised', 'normal', 'contained'], { forecast: { status: 'pending', targets: [{ host_id: 'h1', confidence: 0.74 }] } })
  assert.equal(sceneSummary(s), '3 hosts. 1 compromised: Host 0. 1 contained: Host 2. 1 forecast: Host 1 74 %.')
  const withShadowed = world(['compromised', 'shadowed', 'contained'])
  assert.equal(sceneSummary(withShadowed), '3 hosts. 1 compromised: Host 0. 1 shadowed: Host 1. 1 contained: Host 2.')
  assert.equal(sceneSummary(null), 'No data yet.')
})

test('timeline marks run from the oldest alert (0) to the newest (1)', () => {
  const marks = timelineMarks([{ event_id: 'a', severity: 'HIGH', ts: '2026-10-03T10:00:00Z' }, { event_id: 'b', severity: 'LOW', ts: '2026-10-03T10:00:10Z' }, { event_id: 'c', severity: 'HIGH', ts: '2026-10-03T10:00:05Z' }])
  assert.deepEqual(marks.map((m) => m.position), [0, 1, 0.5])
  assert.deepEqual(timelineMarks([]), [])
  assert.equal(timelineMarks([{ event_id: 'a', severity: 'HIGH', ts: '2026-10-03T10:00:00Z' }])[0].position, 1)
})

test('times are HH:MM:SS and NIDS times count as UTC', () => {
  assert.equal(formatTime('2026-10-03 10:00:01', 'UTC'), '10:00:01')
  assert.equal(formatTime('', 'UTC'), '')
})

test('the console containment flow: propose, confirm, done; cancel; expiry; errors', () => {
  const t0 = Date.parse('2026-12-19T10:00:00.000Z')
  const action = { action_id: 'a', expires_at: '2026-12-19T10:01:00.000Z', server_time: '2026-12-19T10:00:00.000Z' }
  let s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action, sentAt: t0, receivedAt: t0 })
  assert.equal(s.step, 'confirming')
  assert.equal(s.secondsLeft, 60)
  const cancelling = containReducer(s, { type: 'cancel' })
  assert.equal(cancelling.step, 'cancelling')
  assert.equal(containReducer(cancelling, { type: 'cancelled' }).step, 'idle')
  const done = containReducer(containReducer(s, { type: 'confirm' }), { type: 'confirmed', action: { action_id: 'a' } })
  assert.equal(done.step, 'done')
  s = containReducer(s, { type: 'tick', now: t0 + 60_000 })
  assert.equal(s.step, 'expired')
  assert.equal(s.message, 'This request expired. Try again.')
  assert.equal(containReducer(initialContain, { type: 'error', message: 'No' }).message, 'No')
  assert.equal(containReducer(initialContain, { type: 'confirm' }).step, 'idle')
})

test('the countdown follows the backend deadline, not a fresh local timer', () => {
  const t0 = Date.parse('2026-12-19T10:00:00.000Z')
  // A duplicate proposal answers with the existing action: 18 s were already used, 42 s are left.
  const old = { action_id: 'a', expires_at: '2026-12-19T10:00:42.000Z', server_time: '2026-12-19T10:00:00.000Z' }
  let s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: old, sentAt: t0, receivedAt: t0 })
  assert.equal(s.secondsLeft, 42)
  // The client clock is 5 minutes fast and the request took 800 ms each way: still 42 s, measured from the midpoint.
  const skew = 300_000
  s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: old, sentAt: t0 + skew - 800, receivedAt: t0 + skew + 800 })
  assert.equal(s.secondsLeft, 42)
  s = containReducer(s, { type: 'tick', now: t0 + skew + 41_500 })
  assert.equal(s.secondsLeft, 1)
  assert.equal(containReducer(s, { type: 'tick', now: t0 + skew + 42_000 }).step, 'expired')
  // An action whose time is already up opens as expired, never with a new window.
  const gone = containReducer(containReducer(initialContain, { type: 'tap' }), {
    type: 'proposed', action: { ...old, server_time: '2026-12-19T10:00:42.000Z' }, sentAt: t0, receivedAt: t0,
  })
  assert.equal(gone.step, 'expired')
  // No expires_at from the server: no invented countdown, the backend's own expiry is awaited instead.
  const unknown = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: { action_id: 'b' } })
  assert.equal(unknown.secondsLeft, null)
  assert.equal(containReducer(unknown, { type: 'tick', now: t0 + 10 ** 9 }), unknown)
})

test('a failed cancel keeps the dialog open with the error; an already-gone request closes with a message', () => {
  const s = containReducer(containReducer(initialContain, { type: 'tap' }), { type: 'proposed', action: { action_id: 'a' } })
  const cancelling = containReducer(s, { type: 'cancel' })
  const failed = containReducer(cancelling, { type: 'cancelFailed', message: 'Could not cancel: Network error' })
  assert.equal(failed.step, 'confirming')
  assert.equal(failed.action.action_id, 'a')
  assert.equal(failed.message, 'Could not cancel: Network error')
  const gone = containReducer(cancelling, { type: 'cancelFailed', gone: true, message: 'Could not cancel: This request is already expired.' })
  assert.equal(gone.step, 'error')
  assert.equal(gone.action, null)
  assert.equal(containReducer(s, { type: 'cancelled' }), s)
})

test('an automatic reset cancels the dropped request on the backend only when it is still pending there', () => {
  const confirming = { ...initialContain, step: 'confirming', action: { action_id: 'act-7' } }
  assert.equal(actionToCancelOnReset(confirming), 'act-7')
  assert.equal(actionToCancelOnReset(confirming, { stateActions: [{ action_id: 'act-7', status: 'pending_confirmation' }] }), 'act-7')
  assert.equal(actionToCancelOnReset(confirming, { stateActions: [{ action_id: 'act-7', status: 'expired' }] }), null)
  assert.equal(actionToCancelOnReset(confirming, { replayReset: true }), null)
  assert.equal(actionToCancelOnReset({ ...confirming, step: 'sending' }), null)
  assert.equal(actionToCancelOnReset({ ...confirming, step: 'cancelling' }), null)
  assert.equal(actionToCancelOnReset({ ...initialContain, step: 'proposing' }), null)
  assert.equal(actionToCancelOnReset(null), null)
})

test('availableHostActions enforces valid actions per host state', () => {
  assert.deepEqual(availableHostActions({ state: 'normal' }), ['shadow', 'contain'])
  assert.deepEqual(availableHostActions({ state: 'compromised' }), ['shadow', 'contain'])
  assert.deepEqual(availableHostActions({ state: 'compromised' }, { includeContain: false }), ['shadow'])
  assert.deepEqual(availableHostActions({ state: 'shadowed' }), ['cut'])
  assert.deepEqual(availableHostActions({ state: 'contained' }), [])
  assert.deepEqual(availableHostActions(null), [])
})

test('containReducer prevents duplicate submissions while proposing, confirming, or sending', () => {
  const proposing = containReducer(initialContain, { type: 'tap', mode: 'shadow', targetHostId: 'server-b', forecastId: 'fc-1' })
  assert.equal(proposing.step, 'proposing')
  assert.equal(proposing.mode, 'shadow')
  assert.equal(containReducer(proposing, { type: 'tap', mode: 'cut', targetHostId: 'server-b' }).mode, 'shadow')

  const confirming = containReducer(proposing, { type: 'proposed', action: { action_id: 'act-1', mode: 'shadow', confirm_token: 'tok-xyz' } })
  assert.equal(confirming.step, 'confirming')
  assert.equal(containReducer(confirming, { type: 'tap', mode: 'contain' }).step, 'confirming')

  const sending = containReducer(confirming, { type: 'confirm' })
  assert.equal(sending.step, 'sending')
  assert.equal(containReducer(sending, { type: 'confirm' }).step, 'sending')
  assert.equal(containReducer(sending, { type: 'cancel' }).step, 'sending')
  assert.equal(containReducer(sending, { type: 'cancelled' }).step, 'sending')
})

test('containReducer syncs targetHostId and forecastId from proposed server action', () => {
  const proposing = containReducer(initialContain, { type: 'tap', mode: 'shadow', targetHostId: 'server-b', forecastId: 'fc-000001' })
  assert.equal(proposing.forecastId, 'fc-000001')

  const confirming = containReducer(proposing, {
    type: 'proposed',
    action: { action_id: 'act-9', target_host: 'server-b', forecast_id: 'fc-000002', mode: 'shadow', confirm_token: 'tok-9' },
  })
  assert.equal(confirming.forecastId, 'fc-000002')
  assert.equal(confirming.targetHostId, 'server-b')

  const manualCut = containReducer(
    containReducer(initialContain, { type: 'tap', mode: 'cut', targetHostId: 'server-b', forecastId: null }),
    { type: 'proposed', action: { action_id: 'act-10', target_host: 'server-b', forecast_id: null, mode: 'cut', confirm_token: 'tok-10' } },
  )
  assert.equal(manualCut.forecastId, null)
})

test('containmentTargetForecastId associates pending forecasts only with matching target hosts', () => {
  const pendingForecast = { forecast_id: 'fc-000001', status: 'pending', targets: [{ rank: 1, host_id: 'server-b', confidence: 0.74 }] }
  assert.equal(containmentTargetForecastId(pendingForecast, 'server-b'), 'fc-000001')
  assert.equal(containmentTargetForecastId(pendingForecast, 'host-b'), null)
  assert.equal(containmentTargetForecastId({ ...pendingForecast, status: 'hit' }, 'server-b'), null)
  assert.equal(containmentTargetForecastId(null, 'server-b'), null)
})

test('didReplayReset and shouldResetContainFlow close stale confirmation modals when host becomes ineligible or replay resets', () => {
  const activeSnap = replaySnapshot({ replay: { state: 'waiting_for_decision', scenario_id: 'golden-path-shadow' }, channel: { session_id: 'ses-1' } })
  assert.equal(didReplayReset(activeSnap, { replay: { state: 'running', scenario_id: 'golden-path-shadow' }, channel: { session_id: 'ses-1' } }), false)
  assert.equal(didReplayReset(activeSnap, { replay: { state: 'idle', scenario_id: null }, channel: { session_id: null } }), true)
  assert.equal(didReplayReset(activeSnap, { replay: { state: 'running', scenario_id: 'golden-path' }, channel: { session_id: 'ses-1' } }), true)
  assert.equal(didReplayReset(activeSnap, { replay: { state: 'running', scenario_id: 'golden-path-shadow' }, channel: { session_id: 'ses-2' } }), true)
  assert.equal(didReplayReset(replaySnapshot({ replay: { state: 'idle' } }), { replay: { state: 'idle' } }), false)

  const confirmingShadow = {
    ...initialContain,
    step: 'confirming',
    mode: 'shadow',
    targetHostId: 'server-b',
    forecastId: 'fc-000001',
    action: { action_id: 'act-1', target_host: 'server-b', mode: 'shadow' },
  }

  // Host transitions normal -> compromised: shadow is still eligible, so modal remains open
  assert.equal(shouldResetContainFlow(confirmingShadow, {
    allowed: true,
    targetHost: { host_id: 'server-b', state: 'compromised' },
    resolvedHostId: 'server-b',
    availableActions: ['shadow', 'contain'],
  }), false)

  // Host becomes shadowed while confirming shadow: no longer eligible for shadow -> reset modal
  assert.equal(shouldResetContainFlow(confirmingShadow, {
    allowed: true,
    targetHost: { host_id: 'server-b', state: 'shadowed' },
    resolvedHostId: 'server-b',
    availableActions: ['cut'],
  }), true)

  // Host becomes contained -> reset modal
  assert.equal(shouldResetContainFlow(confirmingShadow, {
    allowed: true,
    targetHost: { host_id: 'server-b', state: 'contained' },
    resolvedHostId: 'server-b',
    availableActions: [],
  }), true)

  // Target switches or clears -> reset modal
  assert.equal(shouldResetContainFlow(confirmingShadow, {
    allowed: true,
    targetHost: { host_id: 'host-b', state: 'normal' },
    resolvedHostId: 'host-b',
    availableActions: ['shadow', 'contain'],
  }), true)

  // Replay resets while dialog open -> reset modal
  assert.equal(shouldResetContainFlow(confirmingShadow, {
    allowed: true,
    targetHost: { host_id: 'server-b', state: 'normal' },
    resolvedHostId: 'server-b',
    availableActions: ['shadow', 'contain'],
    replayReset: true,
  }), true)

  // Backend action marked expired/cancelled -> reset modal
  assert.equal(shouldResetContainFlow(confirmingShadow, {
    allowed: true,
    targetHost: { host_id: 'server-b', state: 'normal' },
    resolvedHostId: 'server-b',
    availableActions: ['shadow', 'contain'],
    stateActions: [{ action_id: 'act-1', status: 'expired' }],
  }), true)

  // Terminal states reset when target or replay changes
  const doneFlow = { ...initialContain, step: 'done', targetHostId: 'server-b' }
  assert.equal(shouldResetContainFlow(doneFlow, { targetChanged: false, replayReset: false }), false)
  assert.equal(shouldResetContainFlow(doneFlow, { targetChanged: true, replayReset: false }), true)
})

test('propose and confirm steps pass mode and preserve confirm_token verbatim, and surface errors', async () => {
  const calls = []
  const transport = {
    proposeContainment: async (targetHost, forecastId, requestedBy, mode) => {
      calls.push(['propose', targetHost, forecastId, requestedBy, mode])
      return { action_id: 'act-000042', mode, confirm_token: 'Signed.Token==123/abc' }
    },
    confirmContainment: async (actionId, confirmToken) => {
      calls.push(['confirm', actionId, confirmToken])
      return { action_id: actionId, mode: 'shadow', status: 'executed' }
    },
  }
  const action = await executeProposeStep(transport, { targetHostId: 'server-b', forecastId: 'fc-1', requestedBy: 'console', mode: 'shadow' })
  assert.equal(calls.length, 1)
  assert.deepEqual(calls[0], ['propose', 'server-b', 'fc-1', 'console', 'shadow'])
  await executeConfirmStep(transport, action)
  assert.deepEqual(calls[1], ['confirm', 'act-000042', 'Signed.Token==123/abc'])

  assert.match(CONTAIN_COPY.shadow.body, /connection remains open and is redirected to a decoy/i)
  assert.match(CONTAIN_COPY.cut.body, /connection is closed and the simulated host becomes contained/i)

  const failingTransport = {
    proposeContainment: async () => { throw new Error('Server rejected transition') },
    confirmContainment: async () => { throw new Error('Token invalid or expired') },
  }
  await assert.rejects(() => executeProposeStep(failingTransport, { targetHostId: 'server-b', mode: 'shadow' }), /Server rejected transition/)
  await assert.rejects(() => executeConfirmStep(failingTransport, action), /Token invalid or expired/)
})

const makeChannelEvent = (num, overrides = {}) => ({
  event_id: `ch-${String(num).padStart(6, '0')}`,
  ts: `2026-12-01T09:30:0${num % 10}Z`,
  session_id: 'ses-000001',
  host: 'server-b',
  direction: 'attacker_to_target',
  route: 'real',
  seq: num,
  kind: 'command',
  text: `cmd-${num}`,
  ciphertext_len: 16,
  entropy: 4.1,
  file: null,
  ...overrides,
})

test('channelFeedUrl, channelFeedMode, and mergeChannelFeed advance cursors without duplicating events', () => {
  assert.equal(channelFeedUrl(0), '/api/x/channel/feed?since=0')
  assert.equal(channelFeedUrl(12), '/api/x/channel/feed?since=12')
  assert.equal(channelFeedUrl(-5), '/api/x/channel/feed?since=0')

  assert.equal(channelFeedMode({ channel: { state: 'open' }, replay: { state: 'running' } }), 'active')
  assert.equal(channelFeedMode({ channel: { state: 'shadowed' }, replay: { state: 'waiting_for_decision' } }), 'active')
  assert.equal(channelFeedMode({ channel: { state: 'cut' }, replay: { state: 'running' } }), 'cut')
  assert.equal(channelFeedMode({ channel: { state: 'open' }, replay: { state: 'finished' } }), 'ended')
  assert.equal(channelFeedMode({ channel: { state: 'none' }, replay: { state: 'idle' } }), 'idle')

  const e1 = makeChannelEvent(1, { kind: 'opened', text: 'Channel opened' })
  const e2 = makeChannelEvent(2, { route: 'decoy', kind: 'shadowed', text: 'Redirected to decoy' })
  const first = mergeChannelFeed(initialChannelFeed, { events: [e1], last_id: 1 })
  assert.equal(first.events.length, 1)
  assert.equal(first.lastId, 1)

  // Duplicate e1 in a subsequent response is ignored; e2 is appended and lastId advances
  const second = mergeChannelFeed(first, { events: [e1, e2], last_id: 2 })
  assert.equal(second.events.length, 2)
  assert.deepEqual(second.events.map((e) => e.event_id), ['ch-000001', 'ch-000002'])
  assert.equal(second.lastId, 2)

  // Reset when last_id rewinds (e.g. replay restart)
  const reset = mergeChannelFeed(second, { events: [], last_id: 0 })
  assert.equal(reset.events.length, 0)
  assert.equal(reset.lastId, 0)
})

test('createChannelFeedPoller polls incrementally, stops after cut, handles errors, and cleans up timers', async () => {
  const scheduled = []
  let nextTimerId = 1
  const setTimeoutFn = (fn) => {
    const id = nextTimerId++
    const entry = { id, cleared: false, fired: false }
    entry.fn = async () => { entry.fired = true; return fn() }
    scheduled.push(entry)
    return id
  }
  const pendingTimers = () => scheduled.filter((t) => !t.cleared && !t.fired)
  const clearTimeoutFn = (id) => {
    const entry = scheduled.find((item) => item.id === id)
    if (entry) entry.cleared = true
  }

  const sinceCalls = []
  let failNext = false
  const replies = [
    { events: [makeChannelEvent(1, { kind: 'opened', text: 'Channel opened' })], last_id: 1 },
    { events: [makeChannelEvent(2, { kind: 'shadowed', route: 'decoy', text: 'Switched to decoy' })], last_id: 2 },
    { events: [makeChannelEvent(3, { kind: 'cut', route: 'decoy', text: 'Channel cut' })], last_id: 3 },
  ]
  const snapshots = []
  const poller = createChannelFeedPoller({
    fetchFeed: async (since) => {
      sinceCalls.push(since)
      if (failNext) {
        failNext = false
        throw new Error('Channel endpoint unavailable')
      }
      return replies.shift() || { events: [], last_id: since }
    },
    intervalMs: 1500,
    setTimeoutFn,
    clearTimeoutFn,
    onChange: (next) => snapshots.push(next),
  })

  // Active channel fetches since=0 and schedules a single timer
  poller.sync({ channel: { state: 'open', session_id: 'ses-1' }, replay: { state: 'running' } })
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(sinceCalls, [0])
  assert.equal(poller.getState().events.length, 1)
  assert.equal(poller.getState().lastId, 1)
  assert.equal(pendingTimers().length, 1)

  // Duplicate sync calls while timer pending do NOT spawn extra timers
  poller.sync({ channel: { state: 'shadowed', session_id: 'ses-1' }, replay: { state: 'running' } })
  assert.equal(pendingTimers().length, 1)

  // Firing timer polls with since=1 (no duplicate old event)
  await scheduled[0].fn()
  assert.deepEqual(sinceCalls, [0, 1])
  assert.equal(poller.getState().events.length, 2)
  assert.equal(poller.getState().lastId, 2)
  assert.equal(pendingTimers().length, 1)

  // Simulate API error on next tick
  failNext = true
  await scheduled[1].fn()
  assert.equal(poller.getState().error, 'Channel endpoint unavailable')
  assert.equal(poller.getState().disconnected, true)

  // Channel cut runs one final drain fetch to capture 'cut' lifecycle event, clears timers, and stops
  poller.sync({ channel: { state: 'cut', session_id: 'ses-1' }, replay: { state: 'running' } })
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(sinceCalls, [0, 1, 2, 2])
  assert.equal(poller.getState().error, '')
  assert.equal(poller.getState().events.length, 3)
  assert.equal(poller.getState().events[2].kind, 'cut')
  assert.equal(pendingTimers().length, 0)

  // Subsequent sync while cut never triggers more polls
  poller.sync({ channel: { state: 'cut', session_id: 'ses-1' }, replay: { state: 'running' } })
  assert.equal(sinceCalls.length, 4)

  // Dispose cleans up any active timer on unmount
  poller.sync({ channel: { state: 'open', session_id: 'ses-2' }, replay: { state: 'running' } })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(pendingTimers().length, 1)
  poller.dispose()
  assert.equal(pendingTimers().length, 0)
})

test('formatDuration formats MM:SS and HH:MM:SS safely', () => {
  assert.equal(formatDuration(0), '00:00')
  assert.equal(formatDuration(42), '00:42')
  assert.equal(formatDuration(125), '02:05')
  assert.equal(formatDuration(3661), '01:01:01')
  assert.equal(formatDuration(-5), '00:00')
  assert.equal(formatDuration(null), '00:00')
})

test('deriveEngagementView computes elapsed duration from shadow_started_at, stops on Cut, and handles missing data', () => {
  const startIso = '2026-12-01T09:30:00Z'
  const nowMs = Date.parse('2026-12-01T09:30:42Z')
  const shadowedWorld = { version: 5, channel: { state: 'shadowed', session_id: 'ses-1', route: 'decoy' }, replay: { state: 'running' } }
  const sessionRecord = {
    session_id: 'ses-1',
    ended_at: null,
    engagement: {
      shadow_started_at: startIso,
      commands_after_shadow: 3,
      engagement_seconds: 40,
      honeytokens_taken: ['aws_decoy_key'],
    },
  }

  const runningView = deriveEngagementView(shadowedWorld, sessionRecord, nowMs)
  assert.equal(runningView.visible, true)
  assert.equal(runningView.active, true)
  assert.equal(runningView.durationSeconds, 42)
  assert.equal(runningView.headline, 'Attacker engaged for 00:42')
  assert.equal(runningView.commandsAfterShadow, 3)
  assert.deepEqual(runningView.honeytokensTaken, ['aws_decoy_key'])

  // When channel is cut, stop timer and rely on authoritative backend engagement_seconds
  const cutWorld = { version: 6, channel: { state: 'cut', session_id: 'ses-1', route: null }, replay: { state: 'running' } }
  const cutSession = { ...sessionRecord, engagement: { ...sessionRecord.engagement, engagement_seconds: 47 } }
  const cutView = deriveEngagementView(cutWorld, cutSession, nowMs + 120000)
  assert.equal(cutView.visible, true)
  assert.equal(cutView.active, false)
  assert.equal(cutView.durationSeconds, 47)
  assert.equal(cutView.headline, 'Attacker engaged for 00:47')
  assert.equal(cutView.stoppedReason, 'Channel cut')

  // Missing engagement info while shadowed does not crash
  const missingView = deriveEngagementView(shadowedWorld, { session_id: 'ses-1', engagement: null }, nowMs)
  assert.equal(missingView.visible, true)
  assert.equal(missingView.active, true)
  assert.equal(missingView.headline, 'Attacker engaged for 00:00')
  assert.equal(missingView.commandsAfterShadow, null)
  assert.equal(missingView.honeytokensTaken, null)
  assert.equal(isEngagementActive(cutWorld, cutSession), false)
})

test('createSessionEngagementPoller initializes existing shadowed sessions, stops after cut, and resets on replay restart', async () => {
  const scheduled = []
  let nextId = 1
  const setTimeoutFn = (fn) => {
    const entry = { id: nextId++, cleared: false, fired: false }
    entry.fn = async () => { entry.fired = true; return fn() }
    scheduled.push(entry)
    return entry.id
  }
  const clearTimeoutFn = (id) => {
    const entry = scheduled.find((item) => item.id === id)
    if (entry) entry.cleared = true
  }
  const pendingTimers = () => scheduled.filter((t) => !t.cleared && !t.fired)

  let fetchCount = 0
  let currentRecord = {
    session_id: 'ses-1',
    ended_at: null,
    engagement: { shadow_started_at: '2026-12-01T09:30:00Z', commands_after_shadow: 2, engagement_seconds: 25, honeytokens_taken: [] },
  }
  const poller = createSessionEngagementPoller({
    fetchSession: async () => {
      fetchCount += 1
      return currentRecord
    },
    intervalMs: 2500,
    setTimeoutFn,
    clearTimeoutFn,
  })

  // Mounting on an already-shadowed session fetches engagement data immediately
  poller.sync({ version: 10, channel: { state: 'shadowed', session_id: 'ses-1' }, replay: { state: 'running' } })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(fetchCount, 1)
  assert.equal(poller.getState().session.engagement.engagement_seconds, 25)
  assert.equal(pendingTimers().length, 1)

  // Cut stops periodic polling after a final fetch for authoritative engagement_seconds
  currentRecord = {
    ...currentRecord,
    engagement: { shadow_started_at: '2026-12-01T09:30:00Z', commands_after_shadow: 4, engagement_seconds: 42, honeytokens_taken: ['token.txt'] },
  }
  poller.sync({ version: 11, channel: { state: 'cut', session_id: 'ses-1' }, replay: { state: 'running' } })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(fetchCount, 2)
  assert.equal(poller.getState().session.engagement.engagement_seconds, 42)
  assert.equal(pendingTimers().length, 0)

  // Restarting replay back to idle resets session state cleanly
  poller.sync({ version: 12, channel: { state: 'none', session_id: null }, replay: { state: 'idle' } })
  assert.equal(poller.getState().session, null)
  assert.equal(pendingTimers().length, 0)
  poller.dispose()
})

test('timelineMarks orders alerts, shadowed, cut, and contained events strictly by backend timestamps', () => {
  const alerts = [
    { event_id: 'evt-1', severity: 'HIGH', ts: '2026-10-03T10:00:00Z' },
    { event_id: 'evt-2', severity: 'MEDIUM', ts: '2026-10-03T10:00:10Z', technique_id: 'T1027.003' },
  ]
  const actions = [
    { action_id: 'act-1', mode: 'shadow', status: 'executed', target_host: 'server-b', confirmed_at: '2026-10-03T10:00:05Z' },
    { action_id: 'act-2', mode: 'cut', status: 'executed', target_host: 'server-b', confirmed_at: '2026-10-03T10:00:20Z' },
  ]
  const channelEvents = [
    { event_id: 'ch-000001', kind: 'shadowed', host: 'server-b', ts: '2026-10-03T10:00:05Z' },
  ]
  const marks = timelineMarks(alerts, actions, channelEvents)
  assert.deepEqual(marks.map((m) => [m.id, m.kind, m.position]), [
    ['evt-1', 'alert', 0],
    ['ch-000001', 'shadowed', 0.25],
    ['evt-2', 'alert', 0.5],
    ['act-2', 'cut', 1],
  ])
})

test('formatAlertTechnique supports T1027.003 and T1048 without inventing detections for plain alerts', () => {
  assert.deepEqual(formatAlertTechnique({ technique_id: 'T1027.003', technique_name: null }), {
    id: 'T1027.003', name: 'Steganography', label: 'T1027.003 · Steganography', highlighted: true,
  })
  assert.deepEqual(formatAlertTechnique({ technique_id: 'T1048', technique_name: 'Exfiltration Over Alternative Protocol' }), {
    id: 'T1048', name: 'Exfiltration Over Alternative Protocol', label: 'T1048 · Exfiltration Over Alternative Protocol', highlighted: true,
  })
  assert.equal(formatAlertTechnique({ explanation: 'User opened image.png', technique_id: null }), null)
})

test('resolveForecastOutcome handles shadowed, cut chain_ended_early, and preserves existing outcomes', () => {
  const s = world(['compromised', 'shadowed', 'contained'])

  // Shadowed hit -> exact required decoy redirection wording
  const shadowHit = { forecast_id: 'fc-1', status: 'hit', outcome: { attempted_host: 'h1', rank_hit: 1, blocked: false, shadowed: true } }
  assert.equal(
    resolveForecastOutcome(shadowHit, s).text,
    'Precog was right. The attacker was redirected to a decoy at Host 1.',
  )
  assert.equal(resolveForecastOutcome(shadowHit, s).tone, 'shadowed')

  // Shadowed miss must NOT be marked as a forecast hit
  const shadowMiss = { forecast_id: 'fc-2', status: 'miss', outcome: { attempted_host: 'h1', rank_hit: null, blocked: false, shadowed: true } }
  const missRes = resolveForecastOutcome(shadowMiss, s)
  assert.equal(missRes.tone, 'muted')
  assert.match(missRes.text, /^Precog missed/)

  // Cut outcomes respect authoritative reeval.chain_ended_early
  const cutEnded = { forecast_id: 'fc-3', status: 'hit', outcome: { attempted_host: 'h2', rank_hit: 1, blocked: true, shadowed: false } }
  const cutTrue = resolveForecastOutcome(cutEnded, s, { mode: 'cut', chain_ended_early: true })
  assert.equal(cutTrue.chainEndedEarly, true)
  assert.equal(cutTrue.tone, 'contained')
  assert.equal(cutTrue.isCut, true)

  const cutFalse = resolveForecastOutcome(
    { forecast_id: 'fc-4', status: 'hit', outcome: { attempted_host: 'h2', rank_hit: 1, blocked: false, shadowed: false } },
    s,
    { mode: 'cut', chain_ended_early: false },
  )
  assert.equal(cutFalse.chainEndedEarly, false)
  assert.equal(cutFalse.tone, 'happened')

  // Executed cut action + blocked outcome reports channel cut without guessing chain_ended_early from non-contract fields or prose
  const stateWithCut = {
    ...s,
    actions: [{ action_id: 'act-cut', mode: 'cut', status: 'executed', forecast_id: 'fc-cut', target_host: 'h2', result: 'The attack chain ended early.' }],
  }
  const cutFromActionOnly = resolveForecastOutcome(
    { forecast_id: 'fc-cut', status: 'hit', chain_ended_early: true, outcome: { attempted_host: 'h2', rank_hit: 1, blocked: true, shadowed: false, chain_ended_early: true } },
    stateWithCut,
  )
  assert.equal(cutFromActionOnly.isCut, true)
  assert.equal(cutFromActionOnly.tone, 'contained')
  assert.equal(cutFromActionOnly.chainEndedEarly, null)
  assert.equal(cutFromActionOnly.text, 'Precog was right. The channel to Host 2 was cut and the move was blocked.')

  // Missing outcome fields degrade safely instead of rendering undefined
  assert.equal(
    resolveForecastOutcome({ forecast_id: 'fc-no-host', status: 'hit', outcome: { attempted_host: '', rank_hit: null, blocked: false, shadowed: true } }, s).text,
    'Precog was right. The attacker was redirected to a decoy at an unknown host.',
  )
  assert.equal(resolveForecastOutcome({ status: 'unknown', outcome: { attempted_host: 'h2' } }, s), null)

  // Existing hit, miss, blocked-hit, blocked-miss preserved
  assert.equal(
    resolveForecastOutcome({ status: 'hit', outcome: { attempted_host: 'h2', rank_hit: 1, blocked: true, shadowed: false } }, s).text,
    'Precog was right. The move toward Host 2 was blocked.',
  )
  assert.equal(
    resolveForecastOutcome({ status: 'hit', outcome: { attempted_host: 'h2', rank_hit: 1, blocked: false, shadowed: false } }, s).text,
    'Precog was right. The attacker reached Host 2.',
  )
  assert.equal(
    resolveForecastOutcome({ status: 'miss', outcome: { attempted_host: 'h2', rank_hit: null, blocked: false, shadowed: false } }, s).text,
    'Precog missed. The attacker went to Host 2 instead.',
  )
  assert.equal(
    resolveForecastOutcome({ status: 'miss', outcome: { attempted_host: 'h2', rank_hit: null, blocked: true, shadowed: false } }, s).text,
    'Precog missed. The move toward Host 2 was blocked.',
  )
  assert.equal(resolveForecastOutcome({ status: 'pending', outcome: null }, s), null)
})

test('summarizeAuditVerify distinguishes verified, genuine failure, and unavailable states cleanly', () => {
  const verified = summarizeAuditVerify({ ok: true, broken_index: null, entries: 14 })
  assert.equal(verified.status, 'verified')
  assert.equal(verified.ok, true)
  assert.equal(verified.title, 'Audit chain verified')
  assert.match(verified.detail, /14 entries intact/)

  const verifiedNoCount = summarizeAuditVerify({ ok: true, broken_index: null })
  assert.equal(verifiedNoCount.status, 'verified')
  assert.equal(verifiedNoCount.entries, null)
  assert.equal(verifiedNoCount.detail, 'Hash chain verified.')

  const failed = summarizeAuditVerify({ ok: false, broken_index: 5, entries: 14 })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.ok, false)
  assert.equal(failed.title, 'Audit verification failed')
  assert.match(failed.detail, /entry 5/)

  const notBuilt501 = summarizeAuditVerify(null, { status: 501, code: 'not_built', message: 'Audit verification has not been built yet.' })
  assert.equal(notBuilt501.status, 'unavailable')
  assert.equal(notBuilt501.ok, null)
  assert.equal(notBuilt501.unavailableReason, 'not_built')
  assert.match(notBuilt501.detail, /has not been built yet/)

  const transportErr = summarizeAuditVerify(null, 'Network down')
  assert.equal(transportErr.status, 'unavailable')
  assert.equal(transportErr.ok, null)
  assert.equal(transportErr.unavailableReason, 'request_failed')
  assert.equal(transportErr.detail, 'Network down')

  const malformed = summarizeAuditVerify({ entries: 4 }, '')
  assert.equal(malformed.status, 'unavailable')
  assert.equal(malformed.ok, null)
  assert.equal(malformed.unavailableReason, 'invalid_response')
})

test('matchReevaluation links a resolved forecast to the re-evaluation of its executed response', async () => {
  const { matchReevaluation } = await import('./logic.js')
  const forecast = { forecast_id: 'fc-000002', status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: true } }
  const actions = [
    { action_id: 'act-000001', status: 'executed', target_host: 'host-b', forecast_id: 'fc-000001' },
    { action_id: 'act-000002', status: 'cancelled', target_host: 'server-b', forecast_id: 'fc-000002' },
    { action_id: 'act-000003', status: 'executed', target_host: 'server-b', forecast_id: null, mode: 'cut' },
  ]
  const reevals = [{ action_id: 'act-000001', chain_ended_early: false }, { action_id: 'act-000003', chain_ended_early: true, mode: 'cut' }]
  assert.equal(matchReevaluation(reevals, forecast, actions).action_id, 'act-000003')
  assert.equal(matchReevaluation([], forecast, actions), null)
  assert.equal(matchReevaluation(reevals, null, actions), null)
  assert.equal(matchReevaluation(reevals, { forecast_id: 'fc-9', outcome: { attempted_host: 'nowhere' } }, actions), null)
})
