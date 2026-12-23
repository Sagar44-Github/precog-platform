import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import {
  AccuracyCounter, AlertCard, AttackPath2D, AuditVerifyCard, ConfirmationSheet, ContainFlow,
  EngagementCard, ForecastBars, OutcomeCard, SeverityBadge, StateChip, ThreatLevelCard,
} from './components.jsx'
import { TabBar } from './index.jsx'
import { HistoryScreen, HomeScreen } from './screens.jsx'
import { ToastProvider } from '../../shared/components.jsx'

const alert = {
  event_id: 'evt-000001',
  ts: '2026-10-03T10:00:01Z',
  host: 'host-a',
  severity: 'HIGH',
  explanation: 'Workstation A sent a 2500-byte TCP packet to port 22 (SSH, remote login) on Workstation B.',
  technique_id: 'T1021.004',
  technique_name: 'SSH',
  source: 'nids_detector',
  risk_score: 49.9,
  packet_id: 2,
  anomaly: false,
}
const state = {
  graph: {
    hosts: [
      { host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'compromised' },
      { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: 'normal' },
    ],
    edges: [],
    compromised_path: ['host-a'],
  },
  alerts: [alert],
  forecast: {
    forecast_id: 'fc-1',
    status: 'pending',
    targets: [{ rank: 1, host_id: 'server-b', confidence: 0.74 }],
    technique_hint: { technique_id: 'T1021', technique_name: 'Remote Services', probability: 0.41 },
    outcome: null,
  },
  metrics: { forecasts_resolved: 1, hits: 1, hit_rate: 1, calibration_bins: [] },
}
const html = (el) => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>)

test('viewer mobile access does not render a containment action', () => {
  assert.equal(html(<ContainFlow state={state} canContain={false} />), '')
})

test('severity badge shows icon and word, not colour alone', () => {
  const out = html(<SeverityBadge severity="HIGH" />)
  assert.match(out, /▲/)
  assert.match(out, /High/)
})

test('state chip shows the word, icon, and --state-shadowed for shadowed', () => {
  const shadowedChip = html(<StateChip state="shadowed" />)
  assert.match(shadowedChip, /Shadowed/)
  assert.match(shadowedChip, /◈/)
  assert.match(shadowedChip, /--state-shadowed/)
  assert.match(html(<StateChip state="compromised" />), /Compromised/)
  assert.match(html(<StateChip state="contained" />), /Contained/)
})

test('threat level card orders Under attack > Shadowed > Contained and dims when stale', () => {
  const out = html(<ThreatLevelCard state={state} stale={false} />)
  assert.match(out, /Under attack/)
  assert.match(out, /1 host compromised, 1 forecast pending/)
  assert.match(html(<ThreatLevelCard state={state} stale />), /data-stale="true"/)

  const shadowedState = {
    ...state,
    graph: {
      ...state.graph,
      hosts: [
        { host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'contained' },
        { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: 'shadowed' },
      ],
    },
  }
  const shadowedCard = html(<ThreatLevelCard state={shadowedState} stale={false} />)
  assert.match(shadowedCard, /Shadowed/)
  assert.match(shadowedCard, /--state-shadowed/)
})

test('alert card shows the explanation, the technique and the host id', () => {
  const out = html(<AlertCard alert={alert} />)
  assert.match(out, /Workstation A sent a 2500-byte/)
  assert.match(out, /SSH · T1021\.004/)
  assert.match(out, /host-a/)
})

test('a scripted alert is tagged scripted', () => {
  assert.match(html(<AlertCard alert={{ ...alert, source: 'scripted' }} />), /scripted/)
})

test('forecast bars use the word predicts, show names and percentages, and the technique line', () => {
  const out = html(<ForecastBars state={state} />)
  assert.match(out, /Precog predicts the next target/)
  assert.match(out, /Web Server B/)
  assert.match(out, /74 %/)
  assert.match(out, /Likely next technique: Remote Services/)
  assert.doesNotMatch(out, /will /)
})

test('forecast bars explain themselves when nothing is pending', () => {
  assert.match(html(<ForecastBars state={{ ...state, forecast: null }} />), /No forecast right now/)
})

test('the accuracy counter carries its honesty label', () => {
  const out = html(<AccuracyCounter metrics={state.metrics} />)
  assert.match(out, /1 \/ 1 \(100 %\)/)
  assert.match(out, /Session counter, not the model(&#x27;|')s overall accuracy\./)
})

test('attack path lists the compromised host and the predicted next one', () => {
  const out = html(<AttackPath2D state={state} />)
  assert.match(out, /Workstation A/)
  assert.match(out, /Web Server B predicted, 74 %/)
})

test('outcome card displays deception message for shadowed hits and plain misses', () => {
  const shadowedHit = {
    status: 'hit',
    outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: true, shadowed: true },
  }
  assert.match(
    html(<OutcomeCard forecast={shadowedHit} state={state} />),
    /Precog was right\. The attacker was redirected to a decoy at Web Server B\./,
  )
  const miss = { status: 'miss', outcome: { attempted_host: 'server-b', rank_hit: null, blocked: false } }
  assert.match(html(<OutcomeCard forecast={miss} state={state} />), /Precog missed\. The attacker went to Web Server B instead\./)
  assert.match(html(<OutcomeCard forecast={{ ...miss, outcome: { ...miss.outcome, shadowed: true } }} state={state} />), /Precog missed, though the attacker was redirected to a decoy at Web Server B\./)
  assert.equal(html(<OutcomeCard forecast={state.forecast} state={state} />), '')
})

test('ContainFlow offers Shadow on non-contained host and Cut channel only when shadowed', () => {
  const eligible = html(<ContainFlow state={state} canContain />)
  assert.match(eligible, /Contain Web Server B/)
  assert.match(eligible, /Shadow Web Server B/)
  assert.doesNotMatch(eligible, /Cut channel/)

  const shadowedState = {
    ...state,
    graph: {
      ...state.graph,
      hosts: [
        { host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'compromised' },
        { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: 'shadowed' },
      ],
    },
  }
  const shadowedOut = html(<ContainFlow state={shadowedState} canContain />)
  assert.match(shadowedOut, /Cut channel \(Web Server B\)/)
  assert.doesNotMatch(shadowedOut, /Shadow Web Server B/)

  const containedState = {
    ...state,
    graph: {
      ...state.graph,
      hosts: [
        { host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'compromised' },
        { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: 'contained' },
      ],
    },
  }
  assert.equal(html(<ContainFlow state={containedState} canContain />), '')
})

test('ContainFlow disables a target that already has a pending backend confirmation', () => {
  const pendingState = { ...state, actions: [{ action_id: 'act-1', target_host: 'server-b', status: 'pending_confirmation' }] }
  const out = html(<ContainFlow state={pendingState} canContain />)
  assert.match(out, /class="m-btn m-btn-contain" disabled="" title="A response for Web Server B is waiting for confirmation[^"]*">Contain Web Server B/)
  assert.match(out, /class="m-btn m-btn-shadow" disabled="" title="[^"]*one pending request at a time[^"]*">Shadow Web Server B/)
  assert.match(out, /waiting for confirmation/)
})

test('ContainFlow disables every host while any action is pending, not just its own target', () => {
  const pendingState = { ...state, actions: [{ action_id: 'act-9', target_host: 'host-a', status: 'pending_confirmation' }] }
  const out = html(<ContainFlow state={pendingState} hostId="server-b" canContain />)
  assert.match(out, /<button[^>]*disabled=""[^>]*>(Contain|Shadow) Web Server B/)
  assert.doesNotMatch(out, /<button type="button" class="m-btn m-btn-(contain|shadow)">/)
})

test('the confirmation sheet shows the backend countdown, or says when none was reported', () => {
  assert.match(html(<ConfirmationSheet mode="shadow" targetName="Web Server B" secondsLeft={12} sending={false} onConfirm={() => {}} onCancel={() => {}} />), /12 s left/)
  const none = html(<ConfirmationSheet mode="shadow" targetName="Web Server B" secondsLeft={null} sending={false} message="Could not cancel: offline" onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(none, /Expiry not reported by the server/)
  assert.match(none, /role="alert"[^>]*>Could not cancel: offline/)
})

test('confirmation sheet clearly states simulated containment action for shadow and cut', () => {
  const shadowSheet = html(
    <ConfirmationSheet mode="shadow" targetName="Web Server B" secondsLeft={58} sending={false} onConfirm={() => {}} onCancel={() => {}} />,
  )
  assert.match(shadowSheet, /Shadow Web Server B\?/)
  assert.match(shadowSheet, /simulated containment action/)
  assert.match(shadowSheet, /Slide to confirm/)

  const cutSheet = html(
    <ConfirmationSheet mode="cut" targetName="Web Server B" secondsLeft={45} sending={false} onConfirm={() => {}} onCancel={() => {}} />,
  )
  assert.match(cutSheet, /Cut channel on Web Server B\?/)
  assert.match(cutSheet, /simulated containment action/)
})

test('history screen includes verify audit log button and engagement card', () => {
  const engagement = {
    shadow_started_at: '2026-12-01T09:30:00Z',
    commands_after_shadow: 3,
    engagement_seconds: 14.2,
    honeytokens_taken: ['payroll.png'],
  }
  const out = html(
    <HistoryScreen
      state={state}
      initialSessions={[{ session_id: 'ses-1', scenario_id: 'golden-path-shadow', forecasts: [], engagement }]}
    />,
  )
  assert.match(out, /Verify audit log/)
  assert.match(out, /Deception engagement/)
  assert.match(out, /payroll\.png/)
  assert.match(out, /14\.2 s/)
  assert.match(html(<EngagementCard engagement={null} />), /No deception engagement recorded yet/)
  assert.match(html(<AuditVerifyCard />), /Verify audit log/)
})

test('the tab bar has five tabs, a high-alert count and a forecast dot', () => {
  const out = html(<TabBar state={state} />)
  for (const word of ['Home', 'Alerts', 'Forecast', 'Defend', 'History']) assert.match(out, new RegExp(word))
  assert.match(out, /1 high alerts/)
  assert.match(out, /A forecast is pending/)
})

test('the home screen shows the threat level, contain & shadow buttons, latest alert and accuracy', () => {
  const out = html(<ToastProvider><HomeScreen state={state} stale={false} /></ToastProvider>)
  assert.match(out, /Under attack/)
  assert.match(out, /Contain Web Server B/)
  assert.match(out, /Shadow Web Server B/)
  assert.match(out, /Latest alert/)
  assert.match(out, /Precog accuracy this session/)
})

test('the home screen shows grey loading bars before the first reply', () => {
  assert.match(html(<ToastProvider><HomeScreen state={null} stale={false} /></ToastProvider>), /Loading/)
})

test('the home screen has no contain button when no forecast is pending and nothing is shadowed', () => {
  assert.doesNotMatch(html(<ToastProvider><HomeScreen state={{ ...state, forecast: null }} stale={false} /></ToastProvider>), /Contain /)
})

test('an idle phone home screen offers the Golden Path launcher', () => {
  const out = html(<ToastProvider><HomeScreen state={{ ...state, replay: { state: 'idle' } }} stale={false} /></ToastProvider>)
  assert.match(out, /Start Golden Path/)
  assert.match(out, /SIMULATION ONLY/)
})
