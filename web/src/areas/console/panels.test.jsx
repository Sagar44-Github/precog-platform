import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { AlertsPanel, AuditVerifyStatus, ChannelFeed, ConsoleContain, ConsoleOutcomeCard, containmentClient, ContainmentConfirmDialog, EngagementTimer, ForecastPanel, LeftRail, NodeDetailPanel, ReportsPanel, ReplayControls, SceneSummary, TimelineStrip, TopBar } from './panels.jsx'
import { api } from '../../shared/api.js'
import { AlertVolumeChart, ForecastAccuracyChart } from '../charts/index.jsx'

const alert = { event_id: 'evt-000001', ts: '2026-10-03T10:00:01Z', host: 'host-a', severity: 'HIGH', explanation: 'Workstation A sent a packet to port 22.', technique_id: null, technique_name: null, source: 'scripted', risk_score: 80, packet_id: null, anomaly: true }
const state = {
  version: 5,
  graph: { hosts: [{ host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'compromised' }, { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: 'normal' }], edges: [], compromised_path: ['host-a'] },
  alerts: [alert],
  forecast: { forecast_id: 'fc-000001', status: 'pending', from_host: 'host-a', targets: [{ rank: 1, host_id: 'server-b', confidence: 0.74 }], technique_hint: null, outcome: null },
  replay: { state: 'waiting_for_decision', scenario_id: 'golden-path', speed: 1, position: 3 },
  metrics: { forecasts_resolved: 1, hits: 1, hit_rate: 1, calibration_bins: [] },
}
const html = (el) => renderToStaticMarkup(<StaticRouter location="/console">{el}</StaticRouter>)

test('the replay top bar shows the threat level and the connection', () => {
  const out = html(<TopBar state={state} stale={false} />)
  assert.match(out, /Threat: Under attack/)
  assert.match(out, /Connected/)
  assert.match(html(<TopBar state={state} stale />), /Offline · stale data/)
})

test('replay controls say "Waiting for your decision" and enable only the useful buttons', () => {
  const out = html(<ReplayControls replay={state.replay} permissions={{ can_run_replay: true, can_restart_replay: true }} />)
  assert.match(out, /Waiting for your decision/)
  assert.match(out, /c-waiting/)
  assert.match(out, /aria-label="Pause replay"[^>]*disabled/)
  assert.doesNotMatch(out, /aria-label="Resume replay"[^>]*disabled/)
  assert.doesNotMatch(out, /aria-label="Restart replay"[^>]*disabled/)
  assert.match(out, /<button[^>]*disabled[^>]*>Start/)
})

test('an idle replay can only be started', () => {
  const out = html(<ReplayControls replay={{ state: 'idle', scenario_id: null, speed: 1, position: 0 }} permissions={{ can_run_replay: true, can_restart_replay: true }} />)
  assert.match(out, /Idle/)
  assert.match(out, /Loading scenarios/)
  assert.match(out, /<button[^>]*disabled[^>]*>Start/)
  assert.match(out, /aria-label="Restart replay"[^>]*disabled/)
})

test('viewer replay controls are read-only and restart requires explicit can_restart_replay permission', () => {
  const viewer = html(<ReplayControls replay={state.replay} permissions={{ can_run_replay: false, can_restart_replay: false }} />)
  assert.match(viewer, /Viewer access · read only/)
  assert.doesNotMatch(viewer, /aria-label="Scenario"/)
  assert.doesNotMatch(viewer, /Start/)
  assert.doesNotMatch(viewer, /aria-label="Restart replay"/)

  const analyst = html(<ReplayControls replay={state.replay} permissions={{ can_run_replay: true, can_restart_replay: false }} />)
  assert.match(analyst, /aria-label="Scenario"/)
  assert.match(analyst, /aria-label="Resume replay"/)
  assert.doesNotMatch(analyst, /aria-label="Restart replay"/)

  const omittedPermissions = html(<ReplayControls replay={state.replay} canOperate />)
  assert.match(omittedPermissions, /aria-label="Scenario"/)
  assert.doesNotMatch(omittedPermissions, /aria-label="Restart replay"/)

  const topBarNoRestart = html(<TopBar state={state} stale={false} canOperate permissions={{ can_run_replay: true, can_restart_replay: false }} />)
  assert.doesNotMatch(topBarNoRestart, /aria-label="Restart replay"/)

  const topBarWithRestart = html(<TopBar state={state} stale={false} canOperate permissions={{ can_run_replay: true, can_restart_replay: true }} />)
  assert.match(topBarWithRestart, /aria-label="Restart replay"/)
})

test('the console view tabs use a compact operator hierarchy with the selected view marked', () => {
  const out = html(<LeftRail view="alerts" onChange={() => {}} />)
  for (const word of ['Network', 'Events', 'Metrics']) assert.match(out, new RegExp(word))
  assert.match(out, /aria-label="Events"[^>]*>|aria-pressed="true"[^>]*aria-label="Events"/)
})

test('the contain button names the top predicted host, and is absent without a forecast', () => {
  assert.match(html(<ConsoleContain state={state} />), /Contain Web Server B/)
  assert.equal(html(<ConsoleContain state={{ ...state, forecast: null }} />), '')
  assert.equal(html(<ConsoleContain state={state} allowed={false} />), '')
})

test('a contained forecast target is reported and cannot be proposed a second time', () => {
  const containedState = { ...state, graph: { ...state.graph, hosts: state.graph.hosts.map((host) => host.host_id === 'server-b' ? { ...host, state: 'contained' } : host) } }
  const out = html(<ConsoleContain state={containedState} />)
  assert.match(out, /Already contained/)
  assert.match(out, /No additional action is available/)
  assert.doesNotMatch(out, /<button[^>]*>Contain Web Server B/)
})

test('the forecast panel shows the forecast bars, the contain button and a collapsible attack path', () => {
  const out = html(<ForecastPanel state={state} resolved={null} />)
  assert.match(out, /74%/)
  assert.match(out, /Contain Web Server B/)
  assert.match(out, /Observed attack path/)
  assert.match(out, /<details class="disclosure c-module" open=/)
})

test('an idle workspace shows a compact path to available replays without a Golden Path launch card', () => {
  const idle = { ...state, replay: { state: 'idle', scenario_id: null, speed: 1, position: 0 }, forecast: null }
  const out = html(<ForecastPanel state={idle} resolved={null} />)
  assert.match(out, /Workspace ready/)
  assert.match(out, /Open the replay/)
  assert.doesNotMatch(out, /Start Golden Path/)
})

test('the node panel shows the host, its state, its recent alerts and Contain when it is predicted', () => {
  const out = html(<NodeDetailPanel state={state} hostId="server-b" onClose={() => {}} />)
  assert.match(out, /Web Server B/)
  assert.match(out, /Contain Web Server B/)
  const compromised = html(<NodeDetailPanel state={state} hostId="host-a" onClose={() => {}} />)
  assert.match(compromised, /Workstation A sent a packet/)
  assert.doesNotMatch(compromised, /Contain /)
  assert.equal(html(<NodeDetailPanel state={state} hostId="ghost" onClose={() => {}} />), '')
})

test('the alerts panel lists alerts or says there are none', () => {
  assert.match(html(<AlertsPanel state={state} />), /href="\/incidents\/alerts\/evt-000001"/)
  assert.match(html(<AlertsPanel state={state} />), /Workstation A sent a packet/)
  assert.match(html(<AlertsPanel state={{ ...state, alerts: [] }} />), /No alerts yet/)
})

test('the timeline strip has a mark per alert and a forecast marker', () => {
  const out = html(<TimelineStrip alerts={[alert]} forecast={state.forecast} />)
  assert.match(out, /1 alerts on the timeline/)
  assert.match(out, /data-severity="HIGH"/)
  assert.match(out, /A forecast was made/)
  assert.match(out, /class="c-timeline-track" aria-hidden="true">.*class="c-mark"/s)
  assert.match(html(<TimelineStrip alerts={[]} forecast={null} />), /Timeline populates as the simulation runs/)
})

test('the scene summary is text for screen readers', () => {
  const output = html(<SceneSummary state={state} />)
  assert.match(output, /2 hosts\. 1 compromised: Workstation A\. 1 forecast: Web Server B 74 %\./)
  assert.match(output, /Hosts as a list/)
})

test('charts show an empty state instead of an empty frame', () => {
  assert.match(html(<ForecastAccuracyChart metrics={{ calibration_bins: [] }} />), /No forecasts resolved yet/)
  assert.match(html(<AlertVolumeChart alerts={[]} />), /No alerts yet/)
})

test('charts with data draw a canvas with a text summary for screen readers', () => {
  const bins = { calibration_bins: [{ bin_low: 0.7, bin_high: 0.8, mean_confidence: 0.74, observed_rate: 1, count: 1 }] }
  assert.match(html(<ForecastAccuracyChart metrics={bins} />), /<canvas[^>]*aria-label="Calibration: stated 74 %, observed 100 %/)
  assert.match(html(<AlertVolumeChart alerts={[alert]} />), /<canvas[^>]*aria-label="1 alerts over 1 minute/)
})

test('correct containment actions appear for each host state and update immediately when state changes', () => {
  // Normal predicted host -> Shadow + direct Contain, NO Cut channel
  const normalOut = html(<NodeDetailPanel state={state} hostId="server-b" onClose={() => {}} />)
  assert.match(normalOut, /Shadow Web Server B/)
  assert.match(normalOut, /Contain Web Server B/)
  assert.doesNotMatch(normalOut, /Cut channel/)

  // Compromised predicted host -> Shadow + direct Contain, NO Cut channel
  const compPredictedState = { ...state, forecast: { ...state.forecast, targets: [{ rank: 1, host_id: 'host-a', confidence: 0.8 }] } }
  const compOut = html(<NodeDetailPanel state={compPredictedState} hostId="host-a" onClose={() => {}} />)
  assert.match(compOut, /Shadow Workstation A/)
  assert.match(compOut, /Contain Workstation A/)
  assert.doesNotMatch(compOut, /Cut channel/)

  // Shadowed host -> Cut channel ONLY (even without an active forecast), plus Shadowed state badge
  const shadowedState = {
    ...state,
    forecast: { ...state.forecast, status: 'hit' },
    graph: { ...state.graph, hosts: state.graph.hosts.map((h) => h.host_id === 'server-b' ? { ...h, state: 'shadowed' } : h) },
  }
  const shadowedOut = html(<NodeDetailPanel state={shadowedState} hostId="server-b" onClose={() => {}} />)
  assert.match(shadowedOut, /◈<\/span>Shadowed/)
  assert.match(shadowedOut, /Cut channel on Web Server B/)
  assert.doesNotMatch(shadowedOut, />Shadow Web Server B</)
  assert.doesNotMatch(shadowedOut, />Contain Web Server B</)

  const shadowedForecastOut = html(<ForecastPanel state={shadowedState} resolved={shadowedState.forecast} />)
  assert.match(shadowedForecastOut, /Cut channel on Web Server B/)
  assert.match(shadowedForecastOut, /Latest forecast outcome/)

  // Contained host -> no Shadow, Cut, or Contain actions
  const containedState = {
    ...state,
    graph: { ...state.graph, hosts: state.graph.hosts.map((h) => h.host_id === 'server-b' ? { ...h, state: 'contained' } : h) },
  }
  const containedOut = html(<NodeDetailPanel state={containedState} hostId="server-b" onClose={() => {}} />)
  assert.match(containedOut, /Already contained/)
  assert.doesNotMatch(containedOut, /Shadow Web Server B/)
  assert.doesNotMatch(containedOut, /Cut channel/)
  assert.doesNotMatch(containedOut, />Contain Web Server B</)
})

test('viewer role permissions cannot see or trigger Shadow, Cut, or Contain actions', () => {
  const shadowedState = {
    ...state,
    graph: { ...state.graph, hosts: state.graph.hosts.map((h) => h.host_id === 'server-b' ? { ...h, state: 'shadowed' } : h) },
  }
  const viewerNode = html(<NodeDetailPanel state={shadowedState} hostId="server-b" onClose={() => {}} canOperate={false} />)
  assert.match(viewerNode, /Viewer access is read-only/)
  assert.doesNotMatch(viewerNode, /Cut channel/)
  assert.doesNotMatch(viewerNode, /Shadow /)

  const viewerForecast = html(<ForecastPanel state={state} resolved={null} canOperate={false} />)
  assert.match(viewerForecast, /Viewer access is read-only/)
  assert.doesNotMatch(viewerForecast, /Shadow /)
  assert.doesNotMatch(viewerForecast, /Contain /)
})

test('pending backend confirmation disables duplicate action submissions in ConsoleContain', () => {
  const pendingState = {
    ...state,
    actions: [{ action_id: 'act-000001', target_host: 'server-b', mode: 'shadow', status: 'pending_confirmation' }],
  }
  const out = html(<ConsoleContain state={pendingState} hostId="server-b" />)
  assert.match(out, /Confirmation pending/)
  assert.match(out, /<button[^>]*disabled[^>]*>Shadow Web Server B/)
  assert.match(out, /<button[^>]*disabled[^>]*>Contain Web Server B/)
})

test('a pending action on any host disables Propose on every host, with the reason as a tooltip', () => {
  const pendingState = {
    ...state,
    actions: [{ action_id: 'act-000002', target_host: 'host-a', mode: 'shadow', status: 'pending_confirmation' }],
  }
  const out = html(<ConsoleContain state={pendingState} hostId="server-b" />)
  assert.match(out, /<button[^>]*disabled=""[^>]*title="A response for [^"]+ is waiting for confirmation\. The simulation allows one pending request at a time: confirm or cancel it first\."[^>]*>Shadow Web Server B/)
  assert.match(out, /aria-describedby="[^"]+"/)
  assert.match(out, /Confirmation pending/)
  const clear = html(<ConsoleContain state={{ ...state, actions: [{ ...pendingState.actions[0], status: 'cancelled' }] }} hostId="server-b" />)
  assert.doesNotMatch(clear, /<button[^>]*disabled/)
  assert.doesNotMatch(clear, /Confirmation pending/)
})

test('the dialog shows the server countdown, a cancel in progress, a cancel error and a blocked Confirm', () => {
  const cancelling = html(<ContainmentConfirmDialog mode="shadow" name="Web Server B" step="cancelling" secondsLeft={30} onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(cancelling, /<button[^>]*disabled[^>]*>Cancelling…/)
  assert.match(cancelling, /<button[^>]*disabled[^>]*>Confirm shadow/)
  const failed = html(<ContainmentConfirmDialog mode="shadow" name="Web Server B" step="confirming" secondsLeft={29} message="Could not cancel: Network error" onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(failed, /role="alert"[^>]*>Could not cancel: Network error/)
  assert.doesNotMatch(failed, /<button[^>]*disabled/)
  const blocked = html(<ContainmentConfirmDialog mode="cut" name="Web Server B" step="confirming" secondsLeft={10} blockedReason="A response for Workstation A is waiting for confirmation." onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(blocked, /<button[^>]*disabled=""[^>]*title="A response for Workstation A is waiting for confirmation\."[^>]*>Confirm cut/)
  const unknown = html(<ContainmentConfirmDialog mode="shadow" name="Web Server B" step="confirming" secondsLeft={null} onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(unknown, /Expiry not reported by the server/)
})

test('confirmation dialog shows clear simulated wording for Shadow, Cut, and Contain and disables while sending', () => {
  const shadowDialog = html(<ContainmentConfirmDialog mode="shadow" name="Web Server B" step="confirming" secondsLeft={55} onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(shadowDialog, /Shadow Web Server B\?/)
  assert.match(shadowDialog, /connection remains open and is redirected to a decoy/)
  assert.match(shadowDialog, /simulation/)
  assert.match(shadowDialog, /Confirm shadow/)
  assert.match(shadowDialog, /Expires in 55s/)

  const cutDialog = html(<ContainmentConfirmDialog mode="cut" name="Web Server B" step="sending" secondsLeft={42} onConfirm={() => {}} onCancel={() => {}} />)
  assert.match(cutDialog, /Cut channel to Web Server B\?/)
  assert.match(cutDialog, /connection is closed and the simulated host becomes contained/)
  assert.match(cutDialog, /simulated/)
  assert.match(cutDialog, /<button[^>]*disabled[^>]*>Applying…/)
  assert.match(cutDialog, /<button[^>]*disabled[^>]*>Cancel/)
})

test('containmentClient forwards propose mode and unmodified confirm_token to backend endpoints', async (t) => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), body: JSON.parse(options.body), headers: options.headers })
    return {
      ok: true,
      status: 200,
      json: async () => ({ action_id: 'act-000010', mode: 'shadow', confirm_token: 'v1.RawToken+With/Chars=' }),
    }
  }
  t.after(() => { globalThis.fetch = originalFetch })

  const client = containmentClient(api)
  const proposed = await client.proposeContainment('server-b', 'fc-000001', 'console', 'shadow')
  await client.confirmContainment(proposed.action_id, proposed.confirm_token)

  assert.equal(calls[0].url, '/api/x/containment/propose')
  assert.deepEqual(calls[0].body, { target_host: 'server-b', forecast_id: 'fc-000001', requested_by: 'console', mode: 'shadow' })
  assert.equal(calls[0].headers['X-Precog-Request'], '1')

  assert.equal(calls[1].url, '/api/x/containment/confirm')
  assert.deepEqual(calls[1].body, { action_id: 'act-000010', confirm_token: 'v1.RawToken+With/Chars=' })
})

test('ChannelFeed displays real vs decoy routes distinctly, lifecycle events, timestamps, empty feed, and API errors', () => {
  const activeState = {
    ...state,
    channel: { state: 'shadowed', session_id: 'ses-000001', route: 'decoy' },
  }
  const feed = {
    events: [
      {
        event_id: 'ch-000001', ts: '2026-12-01T09:30:00Z', session_id: 'ses-000001', host: 'server-b',
        direction: 'attacker_to_target', route: 'real', seq: 1, kind: 'opened',
        text: 'Channel opened on Web Server B', ciphertext_len: 0, entropy: null, file: null,
      },
      {
        event_id: 'ch-000002', ts: '2026-12-01T09:30:05Z', session_id: 'ses-000001', host: 'server-b',
        direction: 'attacker_to_target', route: 'decoy', seq: 2, kind: 'shadowed',
        text: 'Router switched channel to decoy', ciphertext_len: 0, entropy: null, file: null,
      },
      {
        event_id: 'ch-000003', ts: '2026-12-01T09:30:08Z', session_id: 'ses-000001', host: 'server-b',
        direction: 'target_to_attacker', route: 'decoy', seq: 3, kind: 'reply',
        text: 'SSH-2.0-OpenSSH_8.9p1 decoy', ciphertext_len: 48, entropy: 4.2, file: 'notes.txt',
      },
      {
        event_id: 'ch-000004', ts: '2026-12-01T09:30:12Z', session_id: 'ses-000001', host: 'server-b',
        direction: 'attacker_to_target', route: 'decoy', seq: 4, kind: 'cut',
        text: 'Channel cut and closed', ciphertext_len: 0, entropy: null, file: null,
      },
    ],
    lastId: 4,
    loading: false,
    error: '',
    mode: 'shadowed',
    disconnected: false,
  }

  const out = html(<ChannelFeed feed={feed} state={activeState} />)
  assert.match(out, /Channel opened on Web Server B/)
  assert.match(out, /Router switched channel to decoy/)
  assert.match(out, /SSH-2\.0-OpenSSH_8\.9p1 decoy/)
  assert.match(out, /Channel cut and closed/)
  assert.match(out, /c-route-real[^>]*>.*REAL/s)
  assert.match(out, /c-route-decoy[^>]*>.*DECOY/s)
  assert.match(out, /Channel opened/)
  assert.match(out, /Shadowed to decoy/)
  assert.match(out, /Channel cut/)
  assert.match(out, /Attacker -&gt; Host/)
  assert.match(out, /Host -&gt; Attacker/)
  assert.match(out, /File: notes\.txt/)

  // Empty feed handling
  const emptyOut = html(<ChannelFeed feed={{ events: [], lastId: 0, loading: false, error: '', mode: 'idle' }} state={{ ...state, channel: { state: 'none', session_id: null, route: null } }} />)
  assert.match(emptyOut, /No channel events yet/)

  // API error handling
  const errOut = html(<ChannelFeed feed={{ events: [], lastId: 0, loading: false, error: 'Backend channel feed offline', mode: 'active', disconnected: true }} state={activeState} />)
  assert.match(errOut, /Feed disconnected/)
  assert.match(errOut, /Backend channel feed offline/)

  // Cut state shows polling stopped
  const cutOut = html(<ChannelFeed feed={{ ...feed, mode: 'cut' }} state={{ ...state, channel: { state: 'cut', session_id: 'ses-000001', route: null } }} />)
  assert.match(cutOut, /Channel cut · polling stopped/)
})

test('EngagementTimer renders duration, commands_after_shadow, honeytokens_taken, stopped state, and tolerates missing data', () => {
  const shadowedState = { ...state, channel: { state: 'shadowed', session_id: 'ses-000001', route: 'decoy' } }
  const out = html(<EngagementTimer
    state={shadowedState}
    engagement={{
      visible: true,
      active: true,
      headline: 'Attacker engaged for 00:42',
      commandsAfterShadow: 3,
      honeytokensTaken: ['db_backup_key', 'ssh_decoy_id'],
      error: '',
    }}
  />)
  assert.match(out, /Attacker engaged for 00:42/)
  assert.match(out, /Live/)
  assert.match(out, /Commands after shadow/)
  assert.match(out, />3</)
  assert.match(out, /Honeytokens taken/)
  assert.match(out, /2 \(db_backup_key, ssh_decoy_id\)/)

  // Stopped state after cut
  const cutOut = html(<EngagementTimer
    state={{ ...state, channel: { state: 'cut', session_id: 'ses-000001', route: null } }}
    engagement={{
      visible: true,
      active: false,
      stoppedReason: 'Channel cut',
      headline: 'Attacker engaged for 01:05',
      commandsAfterShadow: 4,
      honeytokensTaken: [],
      error: '',
    }}
  />)
  assert.match(cutOut, /Attacker engaged for 01:05/)
  assert.match(cutOut, /Channel cut/)
  assert.match(cutOut, />0</)

  // Missing engagement object when channel is shadowed does not crash
  const fallbackOut = html(<EngagementTimer state={shadowedState} engagement={{ session: null }} />)
  assert.match(fallbackOut, /Attacker engaged for 00:00/)

  // Idle / unshadowed channel hides timer cleanly
  assert.equal(html(<EngagementTimer state={{ ...state, channel: { state: 'none', session_id: null, route: null } }} engagement={null} />), '')
})

test('TimelineStrip renders Shadowed and Cut event markers with backend timestamps', () => {
  const out = html(
    <TimelineStrip
      alerts={[{ event_id: 'evt-1', severity: 'HIGH', ts: '2026-10-03T10:00:00Z' }]}
      actions={[
        { action_id: 'act-1', mode: 'shadow', status: 'executed', target_host: 'server-b', confirmed_at: '2026-10-03T10:00:05Z' },
        { action_id: 'act-2', mode: 'cut', status: 'executed', target_host: 'server-b', confirmed_at: '2026-10-03T10:00:10Z' },
      ]}
      forecast={state.forecast}
    />,
  )
  assert.match(out, /c-mark-shadowed[^>]*data-kind="shadowed"/)
  assert.match(out, /c-mark-cut[^>]*data-kind="cut"/)
  assert.match(out, /Shadowed · Cut/)
})

test('AlertsPanel and NodeDetailPanel display T1027.003 and T1048 alerts with host and timestamp', () => {
  const richState = {
    ...state,
    alerts: [
      {
        event_id: 'evt-steg', ts: '2026-10-03T10:00:04Z', host: 'server-b', severity: 'HIGH',
        explanation: 'Steganographic PNG payload detected on upload.', technique_id: 'T1027.003',
        technique_name: 'Steganography', source: 'nids_detector', risk_score: 88, packet_id: 12, anomaly: true,
      },
      {
        event_id: 'evt-exfil', ts: '2026-10-03T10:00:08Z', host: 'host-a', severity: 'HIGH',
        explanation: 'Outbound UDP exfiltration over alternative protocol.', technique_id: 'T1048',
        technique_name: 'Exfiltration Over Alternative Protocol', source: 'nids_detector', risk_score: 92, packet_id: 15, anomaly: true,
      },
      {
        event_id: 'evt-img', ts: '2026-10-03T10:00:12Z', host: 'server-b', severity: 'NORMAL',
        explanation: 'Routine image GET logo.png.', technique_id: null,
        technique_name: null, source: 'nids_detector', risk_score: 2, packet_id: 18, anomaly: false,
      },
    ],
  }

  const alertsOut = html(<AlertsPanel state={richState} />)
  assert.match(alertsOut, /T1027\.003 · Steganography/)
  assert.match(alertsOut, /T1048 · Exfiltration Over Alternative Protocol/)
  assert.match(alertsOut, /Web Server B · evt-steg/)
  assert.match(alertsOut, /Workstation A · evt-exfil/)
  assert.match(alertsOut, /Steganographic PNG payload detected/)
  assert.match(alertsOut, /Routine image GET logo\.png\./)

  const nodeOut = html(<NodeDetailPanel state={richState} hostId="server-b" onClose={() => {}} />)
  assert.match(nodeOut, /T1027\.003 · Steganography/)

  // Missing/undefined optional fields degrade safely and uncontracted title is not rendered
  const sparseAlertsState = {
    ...richState,
    alerts: [{ event_id: 'evt-sparse', severity: undefined, ts: '', host: '', explanation: '', title: 'Uncontracted title' }],
  }
  const sparseAlertsOut = html(<AlertsPanel state={sparseAlertsState} />)
  assert.doesNotMatch(sparseAlertsOut, /Uncontracted title/)
  assert.doesNotMatch(sparseAlertsOut, /undefined/)
  assert.match(sparseAlertsOut, /No explanation provided\./)
  assert.match(sparseAlertsOut, /Unknown host/)
})

test('ConsoleOutcomeCard renders shadowed, cut chain_ended_early, and unchanged hit/miss outcomes', () => {
  const shadowedOutcome = html(
    <ConsoleOutcomeCard
      forecast={{ forecast_id: 'fc-1', status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: false, shadowed: true } }}
      state={state}
    />,
  )
  assert.match(shadowedOutcome, /Precog was right\. The attacker was redirected to a decoy at Web Server B\./)

  const cutOutcome = html(
    <ConsoleOutcomeCard
      forecast={{ forecast_id: 'fc-2', status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: true, shadowed: false } }}
      state={state}
      reeval={{ mode: 'cut', chain_ended_early: true }}
    />,
  )
  assert.match(cutOutcome, /Attack chain ended early/)

  const blockedHit = html(
    <ConsoleOutcomeCard
      forecast={{ forecast_id: 'fc-3', status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: true, shadowed: false } }}
      state={state}
    />,
  )
  assert.match(blockedHit, /Precog was right\. The move toward Web Server B was blocked\./)
})

test('TopBar and AuditVerifyStatus display shadowed threat level and verified/failed audit states', () => {
  const shadowedWorld = {
    ...state,
    graph: {
      ...state.graph,
      hosts: [
        { host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'shadowed' },
        { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: 'contained' },
      ],
    },
  }
  assert.match(html(<TopBar state={shadowedWorld} stale={false} />), /Threat: Shadowed/)

  const verifiedOut = html(<AuditVerifyStatus auditStatus={{ result: { ok: true, broken_index: null, entries: 8 }, error: '', loading: false }} />)
  assert.match(verifiedOut, /is-verified/)
  assert.match(verifiedOut, /role="status"/)
  assert.match(verifiedOut, /Audit chain verified/)
  assert.match(verifiedOut, /8 entries intact/)

  const failedOut = html(<AuditVerifyStatus auditStatus={{ result: { ok: false, broken_index: 3, entries: 8 }, error: '', loading: false }} />)
  assert.match(failedOut, /is-failed/)
  assert.match(failedOut, /role="alert"/)
  assert.match(failedOut, /Audit verification failed/)
  assert.match(failedOut, /entry 3/)

  const unavailableOut = html(
    <AuditVerifyStatus auditStatus={{ result: null, error: { status: 501, code: 'not_built', message: 'Audit verification has not been built yet.' }, loading: false }} />,
  )
  assert.match(unavailableOut, /is-unavailable/)
  assert.match(unavailableOut, /role="status"/)
  assert.doesNotMatch(unavailableOut, /is-failed/)
  assert.doesNotMatch(unavailableOut, /is-verified/)
  assert.match(unavailableOut, /Audit verification unavailable/)
  assert.match(unavailableOut, /has not been built yet/)

  const reportsOut = html(
    <ReportsPanel
      state={shadowedWorld}
      engagement={{ visible: true, active: true, headline: 'Attacker engaged for 00:42', commandsAfterShadow: 2, honeytokensTaken: ['key.pem'], error: '' }}
      auditStatus={{ result: { ok: true, broken_index: null, entries: 8 }, error: '', loading: false }}
    />,
  )
  assert.match(reportsOut, /Attacker engaged for 00:42/)
  assert.match(reportsOut, /Audit chain verified/)
})

test('ConsoleContain falls back to shadowed host when pending forecast resolves and respects forecast eligibility', () => {
  const resolvedWithShadowed = {
    ...state,
    forecast: { ...state.forecast, status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: false, shadowed: true } },
    graph: {
      ...state.graph,
      hosts: state.graph.hosts.map((h) => h.host_id === 'server-b' ? { ...h, state: 'shadowed' } : h),
    },
  }
  const out = html(<ConsoleContain state={resolvedWithShadowed} />)
  assert.match(out, /Cut channel on Web Server B/)
  assert.doesNotMatch(out, /Shadow Web Server B/)

  const resolvedAllNormal = {
    ...state,
    forecast: { ...state.forecast, status: 'hit', outcome: { attempted_host: 'server-b', rank_hit: 1, blocked: false, shadowed: false } },
  }
  assert.equal(html(<ConsoleContain state={resolvedAllNormal} />), '')
})
