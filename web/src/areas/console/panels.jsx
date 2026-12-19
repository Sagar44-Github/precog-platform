import { useEffect, useId, useMemo, useReducer, useRef, useState } from 'react'
import { blockingPendingAction, isGoneError, pendingBlockReason, timedCall } from '../../shared/confirm-clock.js'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ApiError, api, apiGet, apiPost } from '../../shared/api.js'
import { POLL_INTERVAL_MS } from '../../shared/usePolling.js'
import { CollapsibleSection } from '../../shared/components.jsx'
import { AccuracyCounter, AttackPath2D, ForecastBars, SeverityBadge, StateChip } from '../../shared/operational-widgets.jsx'
import { AlertVolumeChart, ForecastAccuracyChart } from '../charts/index.jsx'
import { actionToCancelOnReset, availableHostActions, CHANNEL_DIRECTION_META, CHANNEL_KIND_META, CHANNEL_ROUTE_META, channelFeedUrl, chooseReplayScenario, CONTAIN_COPY, containmentTargetForecastId, containReducer, createChannelFeedPoller, createSessionEngagementPoller, deriveEngagementView, didReplayReset, executeConfirmStep, executeProposeStep, formatAlertTechnique, formatTime, hostName, initialChannelFeed, initialContain, initialEngagementSession, replayButtons, replaySnapshot, replayWord, resolveForecastOutcome, sceneSummary, shouldResetContainFlow, SPEEDS, summarizeAuditVerify, threatLevel, timelineMarks } from './logic.js'
import '../../shared/security-widgets.css'
import { HandshakePanel, PacketInspector } from './ChannelInspector.jsx'
import { SecurityChecks } from './SecurityChecks.jsx'

// The operator panels reuse shared event and forecast facts while keeping the app shell's presentation consistent.

export function ReplayControls({ replay, client = api, canOperate = true, permissions }) {
  const mayOperate = permissions ? Boolean(permissions.can_run_replay) : canOperate
  const mayRestart = Boolean(permissions?.can_restart_replay)
  const [scenarios, setScenarios] = useState([])
  const [scenario, setScenario] = useState('')
  const [loadingScenarios, setLoadingScenarios] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    let active = true
    const loadScenarios = async () => {
      setLoadingScenarios(true)
      try {
        const items = await apiGet('/api/x/replay/scenarios')
        if (!active) return
        const available = Array.isArray(items) ? items : []
        setScenarios(available)
        setScenario((current) => chooseReplayScenario(available, current))
        setProblem('')
      } catch (error) {
        if (!active) return
        setScenarios([])
        setScenario('')
        setProblem(error.message || 'The active workspace scenarios could not be loaded.')
      } finally {
        if (active) setLoadingScenarios(false)
      }
    }
    loadScenarios()
    const onWorkspaceChanged = () => {
      setScenarios([])
      setScenario('')
      loadScenarios()
    }
    window.addEventListener('precog:workspace-changed', onWorkspaceChanged)
    return () => {
      active = false
      window.removeEventListener('precog:workspace-changed', onWorkspaceChanged)
    }
  }, [])
  useEffect(() => {
    setScenario((current) => chooseReplayScenario(scenarios, current, replay?.scenario_id))
  }, [replay?.scenario_id, scenarios])
  const enabled = replayButtons(replay)
  const run = (call) => () => { setProblem(''); call().catch((e) => setProblem(e.message || 'Replay control failed.')) }
  const waiting = replay && replay.state === 'waiting_for_decision'
  const canStart = mayOperate && enabled.start && Boolean(scenario) && !loadingScenarios
  return (
    <div className="c-replay" role="group" aria-label="Replay controls">
      <span className="c-control-label">REPLAY CONTROL</span>
      {mayOperate && <select className="c-select-scenario" aria-label="Scenario" value={scenario} onChange={(e) => setScenario(e.target.value)} disabled={!mayOperate || !enabled.start || loadingScenarios || !scenarios.length}>
        {scenarios.length
          ? scenarios.map((s) => <option key={s.scenario_id} value={s.scenario_id}>{s.scenario_id}</option>)
          : <option value="">{loadingScenarios ? 'Loading scenarios…' : 'No scenarios available'}</option>}
      </select>}
      {mayOperate && <button type="button" className="c-btn c-btn-start" disabled={!canStart} onClick={run(() => client.startReplay(scenario, speed))}>Start <span aria-hidden="true">▶</span></button>}
      <button type="button" className="c-btn c-btn-icon" aria-label="Pause replay" title="Pause replay" disabled={!mayOperate || !enabled.pause} onClick={run(() => client.pauseReplay())}>Ⅱ</button>
      <button type="button" className="c-btn c-btn-icon" aria-label="Resume replay" title="Resume replay" disabled={!mayOperate || !enabled.resume} onClick={run(() => client.resumeReplay())}>▶</button>
      {mayRestart && <button type="button" className="c-btn c-btn-icon" aria-label="Restart replay" title="Restart replay" disabled={!mayRestart || !enabled.restart} onClick={run(() => client.restartReplay())}>↺</button>}
      <select aria-label="Speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} disabled={!mayOperate || !enabled.start}>
        {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
      <span className={waiting ? 'c-replay-word c-waiting' : 'c-replay-word'}><i aria-hidden="true" />{replayWord(replay)}</span>
      {problem && <span className="c-error" role="alert">{problem}</span>}
      {!mayOperate && <span className="c-replay-word">Viewer access &middot; read only</span>}
    </div>
  )
}

export function TopBar({ state, stale, canOperate = true, permissions }) {
  const level = threatLevel(state)
  return (
    <header className="c-top">
      <div className="c-top-state">{level && <span className={`c-threat c-threat-${level.key}`} aria-label={`Threat: ${level.word}`} aria-live="polite"><span aria-hidden="true">{level.icon}</span><span><small>THREAT LEVEL</small><b>{level.word}</b></span></span>}</div>
      <ReplayControls replay={state ? state.replay : null} canOperate={canOperate} permissions={permissions} />
      <div className="c-top-actions"><Link to="/containment" className="c-action-link">Response governance <span aria-hidden="true">↗</span></Link><span className="c-conn" role="status"><i aria-hidden="true" />{stale ? 'Offline · stale data' : 'Connected'}</span></div>
    </header>
  )
}

export const RAIL = [['graph', 'Network', '◉'], ['alerts', 'Events', '≡'], ['reports', 'Metrics', '◔']]

export function LeftRail({ view, onChange }) {
  return (
    <nav className="c-rail" aria-label="Console views">
      <span className="c-rail-caption">CONSOLE VIEW</span>
      {RAIL.map(([key, label, icon]) => (
        <button type="button" key={key} className="c-rail-btn" aria-pressed={view === key} aria-label={label} title={label} onClick={() => onChange(key)}>
          <span className="c-rail-icon" aria-hidden="true">{icon}</span><span className="c-rail-label">{label}</span>
        </button>
      ))}
      <span className="c-rail-spacer" />
      <span className="c-rail-footer" title="Simulation environment">SIM<br />LAB</span>
    </nav>
  )
}

export function containmentClient(client = api) {
  if (client !== api) return client
  return {
    proposeContainment: (targetHost, forecastId, requestedBy, mode = 'contain') =>
      apiPost('/api/x/containment/propose', { target_host: targetHost, forecast_id: forecastId, requested_by: requestedBy, mode }),
    confirmContainment: (actionId, confirmToken) =>
      apiPost('/api/x/containment/confirm', { action_id: actionId, confirm_token: confirmToken }),
    cancelContainment: (actionId) => client.cancelContainment(actionId),
  }
}

function HostStateBadge({ state }) {
  if (state === 'shadowed') {
    return <span className="soc-status-badge c-host-shadowed"><span aria-hidden="true">◈</span>Shadowed</span>
  }
  return <StateChip state={state} />
}

export function ContainmentConfirmDialog({ mode, name, step, secondsLeft, message = '', blockedReason = '', confirmButtonRef, onConfirm, onCancel }) {
  const copy = CONTAIN_COPY[mode] || CONTAIN_COPY.contain
  const buttonClass = { shadow: 'c-btn c-btn-shadow', cut: 'c-btn c-btn-cut', contain: 'c-btn c-btn-contain' }
  const working = step === 'sending' || step === 'cancelling'
  return (
    <section className="c-dialog" role="dialog" aria-modal="true" aria-labelledby="contain-dialog-title" aria-describedby="contain-dialog-copy">
      <span className="c-dialog-kicker">SIMULATED RESPONSE · REVIEW REQUIRED</span>
      <h3 id="contain-dialog-title">{copy.title(name)}</h3>
      <p id="contain-dialog-copy">{copy.body}</p>
      <div className="c-dialog-actions">
        <button ref={confirmButtonRef} type="button" className={buttonClass[mode] || 'c-btn c-btn-contain'} onClick={onConfirm} disabled={working || Boolean(blockedReason)} title={blockedReason || undefined}>{step === 'sending' ? 'Applying…' : copy.confirmLabel}</button>
        <button type="button" className="c-btn" onClick={onCancel} disabled={working}>{step === 'cancelling' ? 'Cancelling…' : 'Cancel'}</button>
        <span className="c-mono c-muted" data-testid="contain-expiry">{Number.isFinite(secondsLeft) ? `Expires in ${secondsLeft}s` : 'Expiry not reported by the server'}</span>
      </div>
      <p className="c-error" role="alert">{message || blockedReason}</p>
    </section>
  )
}

/** Response controls (Shadow, Cut channel, Contain) using propose -> signed confirm. */
export function ConsoleContain({ state, client = api, onDone, allowed = true, hostId = null, includeContain = true }) {
  const [flow, dispatch] = useReducer(containReducer, initialContain)
  const transport = useMemo(() => containmentClient(client), [client])
  const forecast = state && state.forecast && state.forecast.status === 'pending' ? state.forecast : null
  const forecastTarget = forecast ? forecast.targets[0] : null
  const shadowedHost = !hostId && !forecastTarget && Array.isArray(state?.graph?.hosts)
    ? state.graph.hosts.find((host) => host.state === 'shadowed')
    : null
  const resolvedHostId = hostId || (forecastTarget ? forecastTarget.host_id : (shadowedHost ? shadowedHost.host_id : null))
  const targetHost = resolvedHostId && state?.graph?.hosts
    ? state.graph.hosts.find((host) => host.host_id === resolvedHostId)
    : null
  const actions = useMemo(() => availableHostActions(targetHost, { includeContain }), [targetHost, includeContain])
  const name = targetHost ? targetHost.name : (resolvedHostId ? hostName(state, resolvedHostId) : '')
  const open = flow.step === 'confirming' || flow.step === 'sending' || flow.step === 'cancelling'
  const trigger = useRef(null)
  const confirmButton = useRef(null)
  const proposing = useRef(false)
  const submitting = useRef(false)
  const flowGeneration = useRef(0)
  const prevReplayRef = useRef(replaySnapshot(state))
  const prevTargetRef = useRef({ hostId: targetHost?.host_id ?? null, state: targetHost?.state ?? null })
  const flowRef = useRef(flow)
  flowRef.current = flow
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const noteId = useId()

  // Cancel an action the UI is dropping on its own (target or permission change, unmount, a late proposal), so it is
  // not left pending on the backend until it expires. A failure is shown; "already gone" is not a failure.
  const cancelDropped = (actionId) => {
    transport.cancelContainment(actionId).catch((e) => {
      if (isGoneError(e)) return
      const message = `The pending request ${actionId} could not be cancelled (${e?.message || 'unknown error'}). It stays pending until it expires.`
      if (onDoneRef.current) onDoneRef.current({ kind: 'error', title: 'Cancel failed', message, status: 'SIMULATION' })
      else dispatch({ type: 'error', message })
    })
  }

  const cancel = () => {
    if (flow.step !== 'confirming') return
    flowGeneration.current += 1
    proposing.current = false
    if (!flow.action) {
      dispatch({ type: 'reset' })
      return
    }
    const generation = flowGeneration.current
    dispatch({ type: 'cancel' })
    transport.cancelContainment(flow.action.action_id)
      .then(() => {
        if (generation !== flowGeneration.current) return
        dispatch({ type: 'cancelled' })
        window.requestAnimationFrame(() => trigger.current?.focus())
      })
      .catch((e) => {
        if (generation !== flowGeneration.current) return
        dispatch({ type: 'cancelFailed', gone: isGoneError(e), message: `Could not cancel: ${e?.message || 'unknown error'}` })
      })
  }

  useEffect(() => () => {
    const dropped = actionToCancelOnReset(flowRef.current)
    if (dropped) cancelDropped(dropped)
  }, [transport])

  useEffect(() => {
    const replayReset = didReplayReset(prevReplayRef.current, state)
    const nextTarget = { hostId: targetHost?.host_id ?? null, state: targetHost?.state ?? null }
    const targetChanged = prevTargetRef.current.hostId !== nextTarget.hostId || prevTargetRef.current.state !== nextTarget.state

    prevReplayRef.current = replaySnapshot(state)
    prevTargetRef.current = nextTarget

    if (shouldResetContainFlow(flow, {
      allowed,
      targetHost,
      resolvedHostId,
      availableActions: actions,
      stateActions: state?.actions,
      replayReset,
      targetChanged,
    })) {
      const dropped = actionToCancelOnReset(flow, { stateActions: state?.actions, replayReset })
      flowGeneration.current += 1
      proposing.current = false
      submitting.current = false
      dispatch({ type: 'reset' })
      if (dropped) cancelDropped(dropped)
    }
  }, [flow, allowed, targetHost, resolvedHostId, actions, state])

  useEffect(() => {
    if (flow.step !== 'proposing' || !flow.targetHostId) return undefined
    let active = true
    const generation = flowGeneration.current
    proposing.current = true
    timedCall(() => executeProposeStep(transport, { targetHostId: flow.targetHostId, forecastId: flow.forecastId, requestedBy: 'console', mode: flow.mode }))
      .then(({ value: action, sentAt, receivedAt }) => {
        if (active && generation === flowGeneration.current) dispatch({ type: 'proposed', action, sentAt, receivedAt })
        else if (action?.action_id && action.status === 'pending_confirmation') cancelDropped(action.action_id)
      })
      .catch((e) => { if (active && generation === flowGeneration.current) dispatch({ type: 'error', message: e.message }) })
      .finally(() => {
        if (generation === flowGeneration.current) proposing.current = false
      })
    return () => {
      active = false
      proposing.current = false
    }
  }, [flow.step, flow.targetHostId, flow.forecastId, flow.mode, transport])
  useEffect(() => {
    if (flow.step !== 'confirming') return undefined
    const timer = setInterval(() => dispatch({ type: 'tick', now: Date.now() }), 250)
    return () => clearInterval(timer)
  }, [flow.step])

  useEffect(() => {
    if (!open) return undefined
    confirmButton.current?.focus()
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && flow.step === 'confirming') cancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, flow.step])

  if (!resolvedHostId || !allowed) return null
  if (!targetHost) return <p className="c-containment-note" role="status">This forecast target is not part of the active workspace. Refresh the console before proposing a response.</p>
  if (targetHost.state === 'contained') return <p className="c-containment-note" role="status"><strong>Already contained</strong><span>{name} is already contained in this simulation. No additional action is available.</span></p>

  if (!actions.length) return null

  // The backend allows one pending request at a time, for any host: while one waits, every Propose and any other
  // Confirm is disabled, with the reason in a tooltip and a note.
  const blocking = blockingPendingAction(state?.actions, flow.action?.action_id)
  const blockReason = blocking ? pendingBlockReason(hostName(state, blocking.target_host)) : ''
  const busy = flow.step === 'proposing' || open || Boolean(blocking)
  const copy = CONTAIN_COPY[flow.mode] || CONTAIN_COPY.contain

  const startAction = (mode, event) => {
    if (busy || proposing.current) return
    proposing.current = true
    trigger.current = event?.currentTarget || null
    const forecastId = containmentTargetForecastId(forecast, targetHost.host_id)
    dispatch({ type: 'tap', mode, targetHostId: targetHost.host_id, forecastId })
  }

  const confirm = () => {
    if (flow.step !== 'confirming' || submitting.current || !flow.action) return
    const generation = flowGeneration.current
    submitting.current = true
    dispatch({ type: 'confirm' })
    executeConfirmStep(transport, flow.action)
      .then((action) => {
        if (generation !== flowGeneration.current) return
        dispatch({ type: 'confirmed', action })
        if (onDone) onDone({ kind: 'success', title: copy.doneTitle, message: copy.doneMessage(name), status: 'SIMULATION' })
      })
      .catch((e) => {
        if (generation === flowGeneration.current) dispatch({ type: 'error', message: e.message })
      })
      .finally(() => { submitting.current = false })
  }

  const buttonClass = { shadow: 'c-btn c-btn-shadow', cut: 'c-btn c-btn-cut', contain: 'c-btn c-btn-contain' }
  const buttonLabel = (mode) => {
    if (flow.step === 'proposing' && flow.mode === mode) return 'Asking…'
    if (mode === 'shadow') return `Shadow ${name}`
    if (mode === 'cut') return `Cut channel on ${name}`
    return `Contain ${name}`
  }

  return (
    <div className="c-contain-controls">
      <div className="c-action-group" role="group" aria-label={`Response actions for ${name}`}>
        {actions.map((mode) => (
          <button
            key={mode}
            ref={mode === actions[0] ? trigger : undefined}
            type="button"
            className={buttonClass[mode]}
            disabled={busy}
            title={blocking ? blockReason : undefined}
            aria-describedby={blocking && !open ? noteId : undefined}
            onClick={(event) => startAction(mode, event)}
          >
            {buttonLabel(mode)}
          </button>
        ))}
      </div>
      {blocking && !open && <p id={noteId} className="c-containment-note" role="status" title={blockReason}><strong>Confirmation pending</strong><span>{blockReason}</span></p>}
      <div className="c-error" role="alert">{flow.step === 'error' || flow.step === 'expired' ? flow.message : ''}</div>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="c-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && flow.step === 'confirming') cancel() }}>
          <ContainmentConfirmDialog
            mode={flow.mode}
            name={name}
            step={flow.step}
            secondsLeft={flow.secondsLeft}
            message={flow.step === 'confirming' ? flow.message : ''}
            blockedReason={blocking ? blockReason : ''}
            confirmButtonRef={confirmButton}
            onConfirm={confirm}
            onCancel={cancel}
          />
        </div>,
        document.body,
      )}
    </div>
  )
}

export function useChannelFeed(state, { client = api, intervalMs = POLL_INTERVAL_MS } = {}) {
  const [feed, setFeed] = useState(initialChannelFeed)
  const pollerRef = useRef(null)

  useEffect(() => {
    const fetchFeed = client !== api && typeof client?.channelFeed === 'function'
      ? (since) => client.channelFeed(since)
      : (since) => apiGet(channelFeedUrl(since))
    const poller = createChannelFeedPoller({
      fetchFeed,
      intervalMs,
      onChange: (next) => setFeed(next),
      onAuthError: () => {},
    })
    pollerRef.current = poller
    if (state) poller.sync(state)
    return () => {
      poller.dispose()
      if (pollerRef.current === poller) pollerRef.current = null
    }
  }, [client, intervalMs])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    pollerRef.current?.sync(state)
  }, [state?.channel?.state, state?.channel?.session_id, state?.replay?.state, state?.version])  // eslint-disable-line react-hooks/exhaustive-deps

  return feed
}

export function useEngagementSession(state, { client = api, pollIntervalMs = 2500, tickIntervalMs = 1000 } = {}) {
  const [sessionState, setSessionState] = useState(initialEngagementSession)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const pollerRef = useRef(null)

  useEffect(() => {
    const fetchSession = typeof client?.session === 'function' ? () => client.session() : () => api.session()
    const poller = createSessionEngagementPoller({
      fetchSession,
      intervalMs: pollIntervalMs,
      onChange: (next) => {
        setSessionState(next)
        setNowMs(Date.now())
      },
      onAuthError: () => {},
    })
    pollerRef.current = poller
    if (state) poller.sync(state)
    return () => {
      poller.dispose()
      if (pollerRef.current === poller) pollerRef.current = null
    }
  }, [client, pollIntervalMs])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    pollerRef.current?.sync(state)
  }, [state?.channel?.state, state?.channel?.session_id, state?.replay?.state, state?.version])  // eslint-disable-line react-hooks/exhaustive-deps

  const view = deriveEngagementView(state, sessionState.session, nowMs)
  useEffect(() => {
    if (!view.active) return undefined
    setNowMs(Date.now())
    const timer = setInterval(() => setNowMs(Date.now()), tickIntervalMs)
    return () => clearInterval(timer)
  }, [view.active, tickIntervalMs])

  return {
    ...view,
    session: sessionState.session,
    loading: sessionState.loading,
    error: sessionState.error,
  }
}

export function EngagementTimer({ engagement, state }) {
  const view = engagement && typeof engagement.headline === 'string'
    ? engagement
    : deriveEngagementView(state, engagement?.session || null)
  if (!view.visible) return null

  return (
    <section className={`c-engagement${view.active ? ' is-active' : ' is-stopped'}`} aria-label="Attacker engagement timer">
      <div className="c-engagement-head">
        <span className="c-eyebrow">DECEPTION ENGAGEMENT</span>
        <span className={`c-engagement-badge${view.active ? ' is-active' : ''}`}>
          {view.active ? 'Live' : (view.stoppedReason || 'Stopped')}
        </span>
      </div>
      <p className="c-engagement-time" role="status" aria-live="off">
        <strong>{view.headline}</strong>
      </p>
      {view.error && <p className="c-error c-engagement-error" role="alert">{view.error}</p>}
      {(view.commandsAfterShadow !== null || view.honeytokensTaken !== null) && (
        <dl className="c-engagement-metrics">
          {view.commandsAfterShadow !== null && (
            <div>
              <dt>Commands after shadow</dt>
              <dd>{view.commandsAfterShadow}</dd>
            </div>
          )}
          {view.honeytokensTaken !== null && (
            <div>
              <dt>Honeytokens taken</dt>
              <dd>
                {view.honeytokensTaken.length === 0
                  ? '0'
                  : `${view.honeytokensTaken.length} (${view.honeytokensTaken.join(', ')})`}
              </dd>
            </div>
          )}
        </dl>
      )}
    </section>
  )
}

export function ChannelFeed({ feed = initialChannelFeed, state, hostId = null }) {
  const allEvents = Array.isArray(feed?.events) ? feed.events : []
  const events = hostId ? allEvents.filter((event) => !event.host || event.host === hostId) : allEvents
  const channelState = state?.channel?.state || 'none'
  const route = state?.channel?.route || null
  let statusText = 'Channel inactive'
  if (feed?.error) statusText = 'Feed disconnected'
  else if (channelState === 'shadowed') statusText = 'Live · redirected to decoy'
  else if (channelState === 'open') statusText = 'Live · real host route'
  else if (channelState === 'cut') statusText = 'Channel cut · polling stopped'
  else if (feed?.mode === 'ended') statusText = 'Replay ended · polling stopped'

  return (
    <div className="c-channel-feed" aria-label="Deception channel feed">
      <div className="c-channel-status-bar">
        <span className={`c-channel-status c-channel-status-${channelState}`} role="status">{statusText}</span>
        {route && <span className={`c-route-badge c-route-${route}`}>{CHANNEL_ROUTE_META[route]?.label || route.toUpperCase()}</span>}
      </div>
      {feed?.error && <p className="c-error c-channel-error" role="alert">{feed.error}</p>}
      {feed?.loading && events.length === 0 && <p className="c-muted">Loading channel activity…</p>}
      {!feed?.loading && !feed?.error && events.length === 0 && (
        <p className="c-muted">
          {channelState === 'none'
            ? 'No channel events yet. Activity appears once a simulated channel opens.'
            : 'No channel events recorded yet for this view.'}
        </p>
      )}
      {events.length > 0 && (
        <ol className="c-channel-list" aria-live="polite">
          {events.map((event) => {
            const direction = CHANNEL_DIRECTION_META[event.direction] || { label: event.direction || '', arrow: '•' }
            const routeMeta = CHANNEL_ROUTE_META[event.route] || { label: String(event.route || '').toUpperCase(), icon: '•' }
            const kindMeta = CHANNEL_KIND_META[event.kind] || { label: String(event.kind || 'event'), lifecycle: false }
            return (
              <li
                key={event.event_id}
                className={`c-channel-item c-channel-item-${event.route || 'real'}${kindMeta.lifecycle ? ' c-channel-item-lifecycle' : ''}`}
              >
                <div className="c-channel-meta">
                  <span className="c-mono c-muted">{formatTime(event.ts)}</span>
                  <span className="c-channel-dir" title={direction.label}>
                    <span aria-hidden="true">{direction.arrow}</span> {direction.label}
                  </span>
                  <span className={`c-route-badge c-route-${event.route || 'real'}`}>
                    <span aria-hidden="true">{routeMeta.icon}</span> {routeMeta.label}
                  </span>
                </div>
                <div className="c-channel-tags">
                  <span className={`c-channel-kind${kindMeta.lifecycle ? ' is-lifecycle' : ''}`}>{kindMeta.label}</span>
                  {event.host && <span className="c-mono c-muted">{hostName(state, event.host)}</span>}
                  {Number.isInteger(event.seq) && <span className="c-mono c-muted">#{event.seq}</span>}
                </div>
                {event.text && <p className="c-channel-text">{event.text}</p>}
                {event.file && <small className="c-mono c-muted">File: {event.file}</small>}
                {event.kind === 'opened' && <HandshakePanel event={event} />}
                {(event.kind === 'command' || event.kind === 'reply' || event.kind === 'exfil') && <PacketInspector event={event} />}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export function ConsoleOutcomeCard({ forecast, state, reeval = null }) {
  const outcome = resolveForecastOutcome(forecast, state, reeval)
  if (!outcome) return null
  return (
    <section className={`soc-outcome c-outcome soc-outcome-${outcome.tone} c-outcome-${outcome.tone}`} aria-label="Latest forecast outcome">
      <p>{outcome.text}</p>
      {typeof outcome.chainEndedEarly === 'boolean' && (
        <small className="c-outcome-chain">
          {outcome.chainEndedEarly ? 'Attack chain ended early' : 'Attack chain continued'}
        </small>
      )}
      {reeval && typeof reeval.summary === 'string' && reeval.summary && (
        <small className="c-outcome-reeval">Re-evaluation ({reeval.mode || 'contain'}): {reeval.summary}</small>
      )}
    </section>
  )
}

function AlertTechniqueTag({ alert }) {
  const technique = formatAlertTechnique(alert)
  if (!technique) return null
  return (
    <span className={`c-technique-badge${technique.highlighted ? ' is-highlighted' : ''}`}>
      {technique.label}
    </span>
  )
}

export function ForecastPanel({ state, resolved, onDone, canOperate = true, client = api, channelFeed = initialChannelFeed, engagement = null, reeval = null }) {
  const channelActive = state?.channel?.state && state.channel.state !== 'none'
  const feedCount = Array.isArray(channelFeed?.events) ? channelFeed.events.length : 0
  const resolvedMeta = resolved?.status === 'hit'
    ? (resolved?.outcome?.shadowed ? 'Hit · Decoy' : 'Hit')
    : 'Miss'
  return (
    <div className="c-panel-body">
      <div className="c-panel-heading"><span className="c-eyebrow">PRECOG ENGINE / MODEL ESTIMATE</span><h2>Next likely targets</h2><p>Ranked from the current scripted attack path</p></div>
      {state.replay?.state === 'idle' && <div className="c-empty-callout c-console-ready"><strong>Workspace ready</strong><span>Select an available scenario from Replay controls when you want to start the simulation.</span><Link to="/replay">Open Replay Studio ↗</Link></div>}
      <ForecastBars state={state} />
      {canOperate ? <ConsoleContain state={state} client={client} onDone={onDone} /> : <p className="c-muted">Viewer access is read-only. An analyst can propose and confirm simulated containment.</p>}
      <EngagementTimer engagement={engagement} state={state} />
      <CollapsibleSection className="c-module" title="Observed attack path" meta={`${state.graph.compromised_path.length} hosts`} open>
        <AttackPath2D state={state} />
      </CollapsibleSection>
      <CollapsibleSection className="c-module" title="Channel feed" meta={`${feedCount} events`} open={Boolean(channelActive || feedCount > 0)}>
        <ChannelFeed feed={channelFeed} state={state} />
      </CollapsibleSection>
      {resolved && <CollapsibleSection className="c-module" title="Latest forecast outcome" meta={resolvedMeta} open><ConsoleOutcomeCard forecast={resolved} state={state} reeval={reeval} /></CollapsibleSection>}
    </div>
  )
}

export function NodeDetailPanel({ state, hostId, onClose, onDone, canOperate = true, client = api, channelFeed = initialChannelFeed, engagement = null }) {
  const host = state.graph.hosts.find((h) => h.host_id === hostId)
  if (!host) return null
  const alerts = state.alerts.filter((a) => a.host === hostId).slice(0, 5)
  const predicted = state.forecast && state.forecast.status === 'pending' && state.forecast.targets.some((t) => t.host_id === hostId)
  const hostFeedCount = (channelFeed?.events || []).filter((event) => !event.host || event.host === hostId).length
  const showFeedOpen = Boolean(host.state === 'shadowed' || hostFeedCount > 0 || (state?.channel?.state && state.channel.state !== 'none'))
  return (
    <div className="c-panel-body">
      <button type="button" className="c-btn c-btn-text" onClick={onClose}>‹ Back to forecast</button>
      <h2>{host.name}</h2>
      <p className="c-mono c-muted">{host.host_id} · zone {host.zone}</p>
      <HostStateBadge state={host.state} />
      <h3>Recent alerts</h3>
      {alerts.length === 0 ? <p className="c-muted">No alerts for this host.</p> : alerts.map((a, idx) => (
        <div key={a.event_id || `host-alert-${idx}`} className="c-alert-item">
          <div className="c-row">
            <SeverityBadge severity={a.severity || 'NORMAL'} />
            <span className="c-mono c-muted">{a.ts ? formatTime(a.ts) : '—'}</span>
            <AlertTechniqueTag alert={a} />
          </div>
          <p className="c-alert-explanation">{a.explanation || 'No explanation provided.'}</p>
        </div>
      ))}
      {predicted && <ForecastBars state={state} />}
      {canOperate
        ? <ConsoleContain state={state} hostId={hostId} includeContain={Boolean(predicted)} client={client} onDone={onDone} />
        : <p className="c-muted">Viewer access is read-only. Ask an analyst to propose containment.</p>}
      <EngagementTimer engagement={engagement} state={state} />
      <CollapsibleSection className="c-module" title="Channel feed" meta={`${hostFeedCount} events`} open={showFeedOpen}>
        <ChannelFeed feed={channelFeed} state={state} hostId={hostId} />
      </CollapsibleSection>
    </div>
  )
}

export function AlertsPanel({ state }) {
  return (
    <div className="c-panel-body">
      <div className="c-panel-heading"><span className="c-eyebrow">DETECTION STREAM</span><h2>Security events</h2><p>{state.alerts.length} recent signals from the replay pipeline</p></div>
      <CollapsibleSection className="c-module" title="Recent events" meta={`${state.alerts.length} records`} open>
          {state.alerts.length === 0 ? <p className="c-muted">No alerts yet. Start the replay to see activity.</p> : state.alerts.slice(0, 50).map((a, idx) => {
            const eventId = a.event_id || `alert-${idx}`
            const alertHost = a.host ? hostName(state, a.host) : 'Unknown host'
            const meta = a.event_id ? `${alertHost} · ${a.event_id} ↗` : alertHost
            return (
              <Link key={eventId} to={a.event_id ? `/alerts/${encodeURIComponent(a.event_id)}` : '/alerts'} className="c-alert c-alert-link">
                <div className="c-row">
                  <SeverityBadge severity={a.severity || 'NORMAL'} />
                  <span className="c-mono c-muted">{a.ts ? formatTime(a.ts) : '—'}</span>
                  <AlertTechniqueTag alert={a} />
                </div>
                <p>{a.explanation || 'No explanation provided.'}</p><small className="c-mono c-muted">{meta}</small>
              </Link>
            )
          })}
          <Link to="/alerts" className="c-panel-link">Open alert explorer ↗</Link>
      </CollapsibleSection>
    </div>
  )
}

function toAuditError(reason) {
  if (!reason) return { message: 'Audit verification unavailable.', status: null, code: null }
  return {
    message: reason.message || 'Audit verification unavailable.',
    status: typeof reason.status === 'number' ? reason.status : null,
    code: typeof reason.code === 'string' ? reason.code : null,
  }
}

export function AuditVerifyStatus({ auditStatus = null, client = api }) {
  const [state, setState] = useState(() => auditStatus || { result: null, error: '', loading: false })
  const effective = auditStatus || state

  const runVerify = () => {
    setState({ result: null, error: '', loading: true })
    const fetchVerify = client !== api && typeof client?.verifyAudit === 'function'
      ? () => client.verifyAudit()
      : () => apiGet('/api/x/audit/verify')
    fetchVerify()
      .then((result) => setState({ result, error: '', loading: false }))
      .catch((reason) => setState({ result: null, error: toAuditError(reason), loading: false }))
  }

  useEffect(() => {
    if (auditStatus) return undefined
    let active = true
    const fetchVerify = client !== api && typeof client?.verifyAudit === 'function'
      ? () => client.verifyAudit()
      : () => apiGet('/api/x/audit/verify')
    fetchVerify()
      .then((result) => { if (active) setState({ result, error: '', loading: false }) })
      .catch((reason) => { if (active) setState({ result: null, error: toAuditError(reason), loading: false }) })
    return () => { active = false }
  }, [auditStatus, client])

  const summary = summarizeAuditVerify(effective?.result, effective?.error)
  const modifier = summary.status === 'verified'
    ? ' is-verified'
    : summary.status === 'failed'
      ? ' is-failed'
      : summary.status === 'unavailable'
        ? ' is-unavailable'
        : ''
  return (
    <div className={`c-audit-verify${modifier}`} role={summary.status === 'failed' ? 'alert' : 'status'}>
      <div className="c-audit-verify-head">
        <span className="c-audit-verify-badge"><span aria-hidden="true">{summary.icon}</span>{summary.title}</span>
        {!auditStatus && <button type="button" className="c-btn c-btn-text" onClick={runVerify} disabled={effective?.loading}>Verify</button>}
      </div>
      <p>{summary.detail}</p>
    </div>
  )
}

export function ReportsPanel({ state, engagement = null, auditStatus = null, client = api }) {
  return (
    <div className="c-panel-body">
      <div className="c-panel-heading"><span className="c-eyebrow">SESSION INTELLIGENCE</span><h2>Session metrics</h2><p>Replay counters and model calibration</p></div>
      <EngagementTimer engagement={engagement} state={state} />
      <CollapsibleSection className="c-module" title="Audit integrity" meta="Hash chain" open>
        <AuditVerifyStatus auditStatus={auditStatus} client={client} />
        <SecurityChecks client={client} />
        <Link to="/audit" className="c-panel-link">Open full audit log ↗</Link>
      </CollapsibleSection>
      <CollapsibleSection className="c-module" title="Forecast outcomes" meta={`${state.metrics.forecasts_resolved} resolved`} open><AccuracyCounter metrics={state.metrics} /><ForecastAccuracyChart metrics={state.metrics} /><p className="c-honesty-note">Session counters describe this replay. Precision@3 is trivial when three or fewer hosts are reachable.</p></CollapsibleSection>
      <CollapsibleSection className="c-module" title="Alert volume" meta={`${state.alerts.length} signals`}><AlertVolumeChart alerts={state.alerts} /></CollapsibleSection>
      <Link to="/reports" className="c-panel-link">Open session reports ↗</Link>
    </div>
  )
}

export function TimelineStrip({ alerts = [], actions = [], channelEvents = [], forecast }) {
  const marks = timelineMarks(alerts, actions, channelEvents)
  const shadowedCount = marks.filter((m) => m.kind === 'shadowed').length
  const cutCount = marks.filter((m) => m.kind === 'cut').length
  const statusParts = []
  if (alerts.length) statusParts.push(`${alerts.length} signals`)
  if (shadowedCount) statusParts.push('Shadowed')
  if (cutCount) statusParts.push('Cut')
  const markClass = (mark) => {
    if (mark.kind === 'shadowed') return 'c-mark c-mark-shadowed'
    if (mark.kind === 'cut') return 'c-mark c-mark-cut'
    if (mark.kind === 'contained') return 'c-mark c-mark-contained'
    if (mark.kind === 'released') return 'c-mark c-mark-released'
    return 'c-mark'
  }
  const markTitle = (mark) => {
    const time = formatTime(mark.ts)
    return `${mark.label}${time ? ` · ${time}` : ''}`
  }
  return (
    <div className="c-timeline" role="img" aria-label={`${alerts.length} alerts on the timeline${shadowedCount ? ', shadowed' : ''}${cutCount ? ', channel cut' : ''}`}>
      <div className="c-timeline-label"><span className="c-eyebrow">EVENT TIMELINE</span><small>{statusParts.length ? statusParts.join(' · ') : 'Awaiting replay signals'}</small></div>
      <div className="c-timeline-track" aria-hidden="true">
        {marks.map((m) => (
          <span
            key={m.id}
            className={markClass(m)}
            data-kind={m.kind}
            data-severity={m.severity || undefined}
            style={{ left: `${m.position * 100}%` }}
            title={markTitle(m)}
          />
        ))}
        {forecast && forecast.status === 'pending' && <span className="c-forecast-mark" title="A forecast was made">◌</span>}
      </div>
      {marks.length === 0 && <span className="c-timeline-empty">Timeline populates as the simulation runs.</span>}
    </div>
  )
}

export function SceneSummary({ state }) {
  return <p className="c-summary" aria-live="polite"><span>{sceneSummary(state)}</span><Link className="c-summary-host-link" to="/hosts">Browse hosts as a list ↗</Link></p>
}
