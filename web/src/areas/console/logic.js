// Pure helper functions for the 3D console (owner: VIZ). No React and no 3D here, so they are easy to test.
// The phone area (GRAPH) has similar helpers, but the console keeps its own copy so the two areas never depend on each other's files.

export const hostName = (state, id) => {
  const host = state && state.graph ? state.graph.hosts.find((h) => h.host_id === id) : null
  return host ? host.name : id
}

export const percent = (confidence) => Math.round(Number(confidence || 0) * 100)

/** Threat rule priority: Under attack > Shadowed > Contained > Watching > Calm. */
export function threatLevel(state) {
  if (!state || !state.graph) return null
  const hosts = state.graph.hosts
  const compromised = hosts.filter((h) => h.state === 'compromised').length
  const shadowed = hosts.filter((h) => h.state === 'shadowed').length
  const contained = hosts.filter((h) => h.state === 'contained').length
  const alerts = state.alerts.length
  const key = compromised ? 'attack' : shadowed ? 'shadowed' : contained ? 'contained' : alerts ? 'watching' : 'calm'
  const meta = {
    calm: { word: 'Calm', icon: '○', color: 'var(--severity-low)' },
    watching: { word: 'Watching', icon: '◆', color: 'var(--severity-medium)' },
    attack: { word: 'Under attack', icon: '⬣', color: 'var(--severity-critical)' },
    shadowed: { word: 'Shadowed', icon: '◈', color: 'var(--state-shadowed)' },
    contained: { word: 'Contained', icon: '⛨', color: 'var(--state-contained)' },
  }[key]
  return { key, ...meta }
}

export function summarizeAuditVerify(result, error = '') {
  if (error) {
    return {
      status: 'error',
      ok: false,
      icon: '!',
      title: 'Audit verification unavailable',
      detail: error,
      entries: null,
      brokenIndex: null,
    }
  }
  if (!result || typeof result.ok !== 'boolean') {
    return {
      status: 'loading',
      ok: null,
      icon: '◌',
      title: 'Checking audit log integrity…',
      detail: 'Querying backend verification endpoint.',
      entries: null,
      brokenIndex: null,
    }
  }
  const entries = Number.isInteger(result.entries) ? result.entries : 0
  if (result.ok) {
    return {
      status: 'verified',
      ok: true,
      icon: '✓',
      title: 'Audit chain verified',
      detail: `${entries} ${entries === 1 ? 'entry' : 'entries'} intact.`,
      entries,
      brokenIndex: null,
    }
  }
  const broken = result.broken_index
  return {
    status: 'failed',
    ok: false,
    icon: '✕',
    title: 'Audit verification failed',
    detail: broken !== null && broken !== undefined
      ? `Chain mismatch at entry ${broken} (${entries} checked).`
      : `Chain integrity check failed (${entries} entries).`,
    entries,
    brokenIndex: broken ?? null,
  }
}

export function formatTime(ts, timeZone) {
  if (!ts) return ''
  const text = String(ts)
  const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : text.replace(' ', 'T') + 'Z')
  return Number.isNaN(date.getTime()) ? text : date.toLocaleTimeString('en-GB', { hour12: false, timeZone })
}

/** The words next to the replay buttons (UI/UX brief 6.9). */
export function replayWord(replay) {
  const words = { idle: 'Idle', running: 'Running', paused: 'Paused', waiting_for_decision: 'Waiting for your decision', finished: 'Finished' }
  return words[replay && replay.state] || 'Idle'
}

/** Which replay buttons do something right now. */
export function replayButtons(replay) {
  const state = replay ? replay.state : 'idle'
  const busy = state === 'running' || state === 'paused' || state === 'waiting_for_decision'
  return {
    start: !busy,
    pause: state === 'running',
    resume: state === 'paused' || state === 'waiting_for_decision',
    restart: state !== 'idle',
  }
}

/** Keep the selected scenario inside the active workspace's actual scenario library. */
export function chooseReplayScenario(scenarios, selected = '', activeScenario = '') {
  const available = Array.isArray(scenarios) ? scenarios.map((item) => item?.scenario_id).filter(Boolean) : []
  if (available.includes(activeScenario)) return activeScenario
  if (available.includes(selected)) return selected
  return available[0] || ''
}

export const SPEEDS = [1, 2, 4]

/** The text summary shown beside the 3D canvas, for screen readers and as a plain-list fallback (UI/UX brief 12). */
export function sceneSummary(state) {
  if (!state || !state.graph) return 'No data yet.'
  const hosts = state.graph.hosts
  const parts = [`${hosts.length} hosts.`]
  const compromised = hosts.filter((h) => h.state === 'compromised').map((h) => h.name)
  const shadowed = hosts.filter((h) => h.state === 'shadowed').map((h) => h.name)
  const contained = hosts.filter((h) => h.state === 'contained').map((h) => h.name)
  if (compromised.length) parts.push(`${compromised.length} compromised: ${compromised.join(', ')}.`)
  if (shadowed.length) parts.push(`${shadowed.length} shadowed: ${shadowed.join(', ')}.`)
  if (contained.length) parts.push(`${contained.length} contained: ${contained.join(', ')}.`)
  const forecast = state.forecast && state.forecast.status === 'pending' ? state.forecast.targets[0] : null
  if (forecast) parts.push(`1 forecast: ${hostName(state, forecast.host_id)} ${percent(forecast.confidence)} %.`)
  return parts.join(' ')
}

/** Timeline marks ordered strictly by backend timestamps, positioned 0 to 1 across the span (oldest left). */
export function timelineMarks(alerts = [], actions = [], channelEvents = []) {
  const items = []
  const parseTs = (ts) => {
    if (!ts) return NaN
    const text = String(ts)
    const normalized = /[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`
    return Date.parse(normalized)
  }

  ;(Array.isArray(alerts) ? alerts : []).forEach((alert, index) => {
    const timeMs = parseTs(alert?.ts)
    if (!Number.isFinite(timeMs)) return
    items.push({
      id: alert.event_id,
      kind: 'alert',
      severity: alert.severity,
      ts: alert.ts,
      timeMs,
      order: index,
      host: alert.host || null,
      label: alert.technique_id ? `${alert.severity} (${alert.technique_id})` : alert.severity,
    })
  })

  const channelLifecycleHosts = { shadowed: new Set(), cut: new Set() }
  ;(Array.isArray(channelEvents) ? channelEvents : []).forEach((event, index) => {
    if (event?.kind !== 'shadowed' && event?.kind !== 'cut') return
    const timeMs = parseTs(event.ts)
    if (!Number.isFinite(timeMs)) return
    if (event.host) channelLifecycleHosts[event.kind].add(event.host)
    items.push({
      id: event.event_id,
      kind: event.kind,
      severity: null,
      ts: event.ts,
      timeMs,
      order: items.length + index,
      host: event.host || null,
      label: event.kind === 'shadowed' ? 'Shadowed' : 'Cut',
    })
  })

  ;(Array.isArray(actions) ? actions : []).forEach((action, index) => {
    if (action?.status !== 'executed') return
    const mode = action.mode || 'contain'
    const operation = action.operation || 'contain'
    const ts = action.confirmed_at || action.proposed_at
    const timeMs = parseTs(ts)
    if (!Number.isFinite(timeMs)) return
    const host = action.target_host || null
    let kind = 'contained'
    let label = 'Contained'
    if (operation === 'release') {
      kind = 'released'
      label = 'Released'
    } else if (mode === 'shadow') {
      if (host && channelLifecycleHosts.shadowed.has(host)) return
      kind = 'shadowed'
      label = 'Shadowed'
    } else if (mode === 'cut') {
      if (host && channelLifecycleHosts.cut.has(host)) return
      kind = 'cut'
      label = 'Cut'
    }
    items.push({
      id: action.action_id,
      kind,
      severity: null,
      ts,
      timeMs,
      order: items.length + index,
      host,
      label,
    })
  })

  if (!items.length) return []
  if ((Array.isArray(actions) && actions.length > 0) || (Array.isArray(channelEvents) && channelEvents.length > 0)) {
    items.sort((a, b) => (a.timeMs - b.timeMs) || (a.order - b.order))
  }
  const times = items.map((item) => item.timeMs)
  const low = Math.min(...times)
  const high = Math.max(...times)
  const span = Math.max(1, high - low)
  return items.map((item) => ({
    id: item.id,
    kind: item.kind,
    severity: item.severity,
    ts: item.ts,
    host: item.host,
    label: item.label,
    position: items.length === 1 ? 1 : (item.timeMs - low) / span,
  }))
}

export const TECHNIQUE_LABELS = {
  'T1027.003': 'Steganography',
  'T1048': 'Exfiltration Over Alternative Protocol',
}

export function formatAlertTechnique(alert) {
  const id = alert?.technique_id ? String(alert.technique_id).trim() : ''
  if (!id) return null
  const name = alert?.technique_name || TECHNIQUE_LABELS[id] || null
  return {
    id,
    name,
    label: name ? `${id} · ${name}` : id,
    highlighted: id === 'T1027.003' || id.startsWith('T1048'),
  }
}

export function resolveForecastOutcome(forecast, state, reeval = null) {
  if (!forecast || !forecast.outcome || forecast.status === 'pending' || forecast.status === 'superseded') return null
  const outcome = forecast.outcome
  const target = hostName(state, outcome.attempted_host)
  const shadowed = Boolean(outcome.shadowed)
  const blocked = Boolean(outcome.blocked)

  // Check authoritative chain_ended_early when supplied on reeval, forecast, outcome, or matching action.
  const matchingCutAction = Array.isArray(state?.actions)
    ? state.actions.find((action) =>
      action?.status === 'executed'
      && action?.mode === 'cut'
      && (action.forecast_id === forecast.forecast_id || action.target_host === outcome.attempted_host))
    : null

  let chainEndedEarly = null
  if (typeof reeval?.chain_ended_early === 'boolean') chainEndedEarly = reeval.chain_ended_early
  else if (typeof forecast?.chain_ended_early === 'boolean') chainEndedEarly = forecast.chain_ended_early
  else if (typeof outcome?.chain_ended_early === 'boolean') chainEndedEarly = outcome.chain_ended_early
  else if (typeof matchingCutAction?.result?.chain_ended_early === 'boolean') chainEndedEarly = matchingCutAction.result.chain_ended_early
  else if (matchingCutAction && typeof matchingCutAction.result === 'string' && /ended early/i.test(matchingCutAction.result)) chainEndedEarly = true

  const isCut = (reeval?.mode === 'cut') || Boolean(matchingCutAction) || chainEndedEarly !== null

  if (forecast.status === 'hit') {
    if (shadowed) {
      return {
        tone: 'shadowed',
        text: `Precog was right. The attacker was redirected to a decoy at ${target}.`,
        chainEndedEarly,
        isCut: false,
      }
    }
    if (isCut && chainEndedEarly !== null) {
      if (chainEndedEarly) {
        return {
          tone: 'contained',
          text: `Precog was right. The channel to ${target} was cut and the move was blocked.`,
          chainEndedEarly: true,
          isCut: true,
        }
      }
      return {
        tone: 'happened',
        text: `Precog was right. The attacker reached ${target}.`,
        chainEndedEarly: false,
        isCut: true,
      }
    }
    return blocked
      ? { tone: 'contained', text: `Precog was right. The move toward ${target} was blocked.`, chainEndedEarly: null, isCut: false }
      : { tone: 'happened', text: `Precog was right. The attacker reached ${target}.`, chainEndedEarly: null, isCut: false }
  }

  // Misses must remain marked as forecast misses even when shadow or cut occurred.
  if (shadowed) {
    return {
      tone: 'muted',
      text: `Precog missed, though the attacker was redirected to a decoy at ${target}.`,
      chainEndedEarly,
      isCut: false,
    }
  }
  if (isCut && chainEndedEarly === true) {
    return {
      tone: 'muted',
      text: `Precog missed. The move toward ${target} was cut and blocked.`,
      chainEndedEarly: true,
      isCut: true,
    }
  }
  if (blocked) {
    return {
      tone: 'muted',
      text: `Precog missed. The move toward ${target} was blocked.`,
      chainEndedEarly,
      isCut,
    }
  }
  return {
    tone: 'muted',
    text: `Precog missed. The attacker went to ${target} instead.`,
    chainEndedEarly,
    isCut,
  }
}

// ---------- containment flow for the console: propose, then confirm in a dialog ----------
export const CONFIRM_SECONDS = 60
export const initialContain = { step: 'idle', mode: 'contain', targetHostId: null, forecastId: null, action: null, message: '', secondsLeft: CONFIRM_SECONDS }

export const CONTAIN_COPY = {
  shadow: {
    actionWord: 'Shadow',
    title: (name) => `Shadow ${name}?`,
    body: 'Simulated action: the connection remains open and is redirected to a decoy. The real host is not modified in this simulation.',
    confirmLabel: 'Confirm shadow',
    doneTitle: 'Shadow redirection active',
    doneMessage: (name) => `${name} traffic is redirected to a decoy in this simulation.`,
  },
  cut: {
    actionWord: 'Cut channel',
    title: (name) => `Cut channel to ${name}?`,
    body: 'Simulated action: the connection is closed and the simulated host becomes contained. No real network or system changes.',
    confirmLabel: 'Confirm cut',
    doneTitle: 'Channel cut and contained',
    doneMessage: (name) => `Channel closed and ${name} is contained in this simulation.`,
  },
  contain: {
    actionWord: 'Contain',
    title: (name) => `Contain ${name}?`,
    body: 'This marks the host as contained in the simulation. No real network or system changes.',
    confirmLabel: 'Confirm containment',
    doneTitle: 'Containment completed',
    doneMessage: (name) => `${name} is contained in this simulation.`,
  },
}

export function availableHostActions(host, { includeContain = true } = {}) {
  if (!host || host.state === 'contained') return []
  if (host.state === 'shadowed') return ['cut']
  if (host.state === 'normal' || host.state === 'compromised') {
    return includeContain ? ['shadow', 'contain'] : ['shadow']
  }
  return []
}

export function containReducer(state, event) {
  switch (event.type) {
    case 'tap':
      return ['idle', 'error', 'expired', 'done'].includes(state.step)
        ? {
            ...initialContain,
            step: 'proposing',
            mode: event.mode || 'contain',
            targetHostId: event.targetHostId || null,
            forecastId: event.forecastId ?? null,
          }
        : state
    case 'proposed':
      return state.step === 'proposing'
        ? { ...state, step: 'confirming', action: event.action, mode: event.action?.mode || state.mode, secondsLeft: CONFIRM_SECONDS, message: '' }
        : state
    case 'tick': {
      if (state.step !== 'confirming') return state
      const left = state.secondsLeft - 1
      return left <= 0 ? { ...state, step: 'expired', secondsLeft: 0, message: 'This request expired. Try again.' } : { ...state, secondsLeft: left }
    }
    case 'confirm': return state.step === 'confirming' ? { ...state, step: 'sending' } : state
    case 'confirmed': return state.step === 'sending' ? { ...state, step: 'done', action: event.action } : state
    case 'cancel': return state.step === 'confirming' ? { ...initialContain } : state
    case 'error': return { ...state, step: 'error', message: event.message || 'Something went wrong.' }
    case 'reset': return { ...initialContain }
    default: return state
  }
}

/** Propose an action without executing it; requires explicit confirmation with the returned token. */
export async function executeProposeStep(transport, { targetHostId, forecastId = null, requestedBy = 'console', mode = 'contain' }) {
  return transport.proposeContainment(targetHostId, forecastId, requestedBy, mode)
}

/** Confirm a previously proposed action, forwarding its signed confirm_token unchanged. */
export async function executeConfirmStep(transport, action) {
  if (!action || !action.action_id) throw new Error('Missing containment action id.')
  return transport.confirmContainment(action.action_id, action.confirm_token)
}

// ---------- deception channel feed ----------
export const MAX_CHANNEL_EVENTS = 200
export const CHANNEL_POLL_INTERVAL_MS = 1500

export const CHANNEL_DIRECTION_META = {
  attacker_to_target: { label: 'Attacker -> Host', arrow: '→' },
  target_to_attacker: { label: 'Host -> Attacker', arrow: '←' },
}

export const CHANNEL_ROUTE_META = {
  real: { label: 'REAL', word: 'Real host route', icon: '●' },
  decoy: { label: 'DECOY', word: 'Decoy channel route', icon: '◈' },
}

export const CHANNEL_KIND_META = {
  opened: { label: 'Channel opened', lifecycle: true },
  shadowed: { label: 'Shadowed to decoy', lifecycle: true },
  cut: { label: 'Channel cut', lifecycle: true },
  command: { label: 'Command', lifecycle: false },
  reply: { label: 'Reply', lifecycle: false },
  exfil: { label: 'Exfil', lifecycle: false },
}

export function channelFeedUrl(since = 0) {
  const safeSince = Number.isInteger(since) && since >= 0 ? since : Math.max(0, Math.floor(Number(since) || 0))
  return `/api/x/channel/feed?since=${safeSince}`
}

export function channelFeedMode(state) {
  const channelState = state?.channel?.state || 'none'
  const replayState = state?.replay?.state || 'idle'
  if (channelState === 'cut') return 'cut'
  if (replayState === 'finished') return 'ended'
  if ((channelState === 'open' || channelState === 'shadowed') && replayState !== 'idle') return 'active'
  return 'idle'
}

export const initialChannelFeed = {
  events: [],
  lastId: 0,
  loading: false,
  error: '',
  mode: 'idle',
  disconnected: false,
}

export function mergeChannelFeed(previous, reply) {
  const prevEvents = Array.isArray(previous?.events) ? previous.events : []
  const prevLastId = Number(previous?.lastId) || 0
  const incoming = Array.isArray(reply?.events) ? reply.events : []
  const nextLastId = Number(reply?.last_id)
  const validLastId = Number.isFinite(nextLastId) && nextLastId >= 0 ? nextLastId : prevLastId

  // Replay reset restarts event numbering at 0; replace stale events cleanly.
  if (validLastId < prevLastId) {
    const seen = new Set()
    const fresh = []
    for (const event of incoming) {
      if (!event?.event_id || seen.has(event.event_id)) continue
      seen.add(event.event_id)
      fresh.push(event)
    }
    return { events: fresh.slice(-MAX_CHANNEL_EVENTS), lastId: validLastId }
  }

  const seen = new Set(prevEvents.map((event) => event.event_id))
  const combined = [...prevEvents]
  for (const event of incoming) {
    if (!event?.event_id || seen.has(event.event_id)) continue
    seen.add(event.event_id)
    combined.push(event)
  }
  return {
    events: combined.slice(-MAX_CHANNEL_EVENTS),
    lastId: Math.max(prevLastId, validLastId),
  }
}

/**
 * Coordinates /api/x/channel/feed?since=N polling without duplicate timers,
 * stopping after the channel is cut or the replay/session ends.
 */
export function createChannelFeedPoller({
  fetchFeed,
  intervalMs = CHANNEL_POLL_INTERVAL_MS,
  setTimeoutFn = globalThis.setTimeout,
  clearTimeoutFn = globalThis.clearTimeout,
  onChange,
  onAuthError,
}) {
  let state = { ...initialChannelFeed }
  let disposed = false
  let timer = null
  let inFlight = false
  let pendingSync = false
  let currentMode = 'idle'
  let prevSessionKey = null
  let drainedTerminal = false
  let needTerminalDrain = false
  let generation = 0

  const emit = () => {
    if (!disposed) onChange?.(state)
  }

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
  }

  const scheduleNext = () => {
    clearTimer()
    if (disposed || currentMode !== 'active') return
    timer = setTimeoutFn(() => {
      timer = null
      runPoll(false)
    }, intervalMs)
  }

  async function runPoll(isFinalDrain) {
    if (disposed) return
    if (inFlight) {
      pendingSync = true
      return
    }
    inFlight = true
    const runGen = generation
    const requestSince = state.lastId
    if (!state.events.length && !state.loading) {
      state = { ...state, loading: true }
      emit()
    }
    try {
      const reply = await fetchFeed(requestSince)
      if (disposed || runGen !== generation) return
      const merged = mergeChannelFeed(state, reply)
      state = {
        ...state,
        events: merged.events,
        lastId: merged.lastId,
        loading: false,
        error: '',
        disconnected: false,
      }
      if (isFinalDrain) drainedTerminal = true
      emit()
    } catch (error) {
      if (disposed || runGen !== generation) return
      if (error && error.status === 401) {
        clearTimer()
        state = { ...state, loading: false, disconnected: true, error: error.message || 'Session expired.' }
        emit()
        onAuthError?.(error)
        return
      }
      state = {
        ...state,
        loading: false,
        disconnected: true,
        error: error?.message || 'Channel feed could not be loaded.',
      }
      if (isFinalDrain) drainedTerminal = true
      emit()
    } finally {
      inFlight = false
      if (!disposed) {
        if (pendingSync && currentMode === 'active') {
          pendingSync = false
          runPoll(false)
        } else if (needTerminalDrain && (currentMode === 'cut' || currentMode === 'ended')) {
          needTerminalDrain = false
          drainedTerminal = true
          runPoll(true)
        } else if (currentMode === 'active') {
          scheduleNext()
        }
      }
    }
  }

  function sync(worldState) {
    if (disposed) return
    const nextMode = channelFeedMode(worldState)
    const sessionKey = worldState?.channel?.session_id || null
    const wasActive = currentMode === 'active'
    const modeChanged = nextMode !== currentMode

    // Replay reset back to idle with no channel clears previous session feed cleanly.
    if (nextMode === 'idle' && sessionKey === null && (prevSessionKey !== null || state.lastId > 0 || state.events.length > 0) && worldState?.channel?.state === 'none') {
      generation += 1
      clearTimer()
      drainedTerminal = false
      needTerminalDrain = false
      currentMode = 'idle'
      prevSessionKey = null
      state = { ...initialChannelFeed, mode: 'idle' }
      emit()
      return
    }

    if (sessionKey && prevSessionKey && sessionKey !== prevSessionKey) {
      generation += 1
      clearTimer()
      drainedTerminal = false
      needTerminalDrain = false
      state = { ...initialChannelFeed, mode: nextMode }
    }
    if (sessionKey) prevSessionKey = sessionKey

    if (modeChanged || state.mode !== nextMode) {
      state = { ...state, mode: nextMode }
      emit()
    }

    if (nextMode === 'active') {
      drainedTerminal = false
      needTerminalDrain = false
      const shouldKick = currentMode !== 'active' || timer === null
      currentMode = nextMode
      if (shouldKick && !inFlight) runPoll(false)
      return
    }

    currentMode = nextMode
    clearTimer()

    if ((nextMode === 'cut' || nextMode === 'ended') && (wasActive || !drainedTerminal)) {
      if (inFlight) {
        needTerminalDrain = true
      } else {
        drainedTerminal = true
        runPoll(true)
      }
    }
  }

  function dispose() {
    disposed = true
    generation += 1
    clearTimer()
  }

  return {
    sync,
    dispose,
    getState: () => state,
  }
}

// ---------- attacker engagement timer (backed by session_record.engagement) ----------
export function formatDuration(totalSeconds) {
  const numeric = Number(totalSeconds)
  if (!Number.isFinite(numeric) || numeric < 0) return '00:00'
  const whole = Math.floor(numeric)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const seconds = whole % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  if (hours > 0) return `${String(hours).padStart(2, '0')}:${mm}:${ss}`
  return `${mm}:${ss}`
}

export function isEngagementActive(worldState, sessionRecord) {
  const channelState = worldState?.channel?.state || 'none'
  const replayState = worldState?.replay?.state || 'idle'
  if (channelState !== 'shadowed') return false
  if (replayState === 'idle' || replayState === 'finished') return false
  if (sessionRecord?.ended_at) return false
  return true
}

export function deriveEngagementView(worldState, sessionRecord, nowMs = Date.now()) {
  const engagement = sessionRecord && typeof sessionRecord.engagement === 'object' ? sessionRecord.engagement : null
  const channelState = worldState?.channel?.state || 'none'
  const replayState = worldState?.replay?.state || 'idle'
  const shadowStartedAt = engagement?.shadow_started_at || null
  const backendSeconds = engagement && engagement.engagement_seconds !== null && engagement.engagement_seconds !== undefined
    ? Number(engagement.engagement_seconds)
    : null
  const validBackendSeconds = Number.isFinite(backendSeconds) && backendSeconds >= 0 ? Math.floor(backendSeconds) : null
  const startedMs = shadowStartedAt ? Date.parse(shadowStartedAt) : NaN
  const endedMs = sessionRecord?.ended_at ? Date.parse(sessionRecord.ended_at) : NaN
  const active = isEngagementActive(worldState, sessionRecord)

  let durationSeconds = 0
  if (active) {
    if (Number.isFinite(startedMs)) {
      const elapsedFromStart = Math.max(0, Math.floor((nowMs - startedMs) / 1000))
      durationSeconds = validBackendSeconds !== null ? Math.max(validBackendSeconds, elapsedFromStart) : elapsedFromStart
    } else if (validBackendSeconds !== null) {
      durationSeconds = validBackendSeconds
    }
  } else if (validBackendSeconds !== null) {
    // When stopped (cut/closed/ended), rely on the authoritative backend duration.
    durationSeconds = validBackendSeconds
  } else if (Number.isFinite(startedMs) && Number.isFinite(endedMs)) {
    durationSeconds = Math.max(0, Math.floor((endedMs - startedMs) / 1000))
  } else if (Number.isFinite(startedMs) && channelState === 'shadowed') {
    durationSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000))
  }

  const hasEngagementData = Boolean(
    engagement && (
      shadowStartedAt
      || validBackendSeconds !== null
      || Number.isInteger(engagement.commands_after_shadow)
      || Array.isArray(engagement.honeytokens_taken)
    ),
  )
  const visible = channelState === 'shadowed'
    || (channelState === 'cut' && hasEngagementData)
    || (replayState !== 'idle' && Boolean(engagement?.shadow_started_at || (validBackendSeconds !== null && validBackendSeconds > 0)))

  const commandsAfterShadow = engagement && Number.isInteger(engagement.commands_after_shadow)
    ? engagement.commands_after_shadow
    : null
  const honeytokensTaken = engagement && Array.isArray(engagement.honeytokens_taken)
    ? engagement.honeytokens_taken
    : null

  const formattedDuration = formatDuration(durationSeconds)
  return {
    visible,
    active,
    hasEngagementData,
    durationSeconds,
    formattedDuration,
    headline: `Attacker engaged for ${formattedDuration}`,
    shadowStartedAt,
    commandsAfterShadow,
    honeytokensTaken,
    stoppedReason: active ? null : (channelState === 'cut' ? 'Channel cut' : replayState === 'finished' || sessionRecord?.ended_at ? 'Session ended' : channelState === 'none' ? 'Channel closed' : null),
  }
}

export const initialEngagementSession = {
  session: null,
  loading: false,
  error: '',
}

export function createSessionEngagementPoller({
  fetchSession,
  intervalMs = 2500,
  setTimeoutFn = globalThis.setTimeout,
  clearTimeoutFn = globalThis.clearTimeout,
  onChange,
  onAuthError,
}) {
  let state = { ...initialEngagementSession }
  let disposed = false
  let timer = null
  let inFlight = false
  let currentActive = false
  let wasShadowed = false
  let drainedEnd = false
  let prevSessionId = null
  let lastVersionFetched = null
  let generation = 0

  const emit = () => {
    if (!disposed) onChange?.(state)
  }

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
  }

  const scheduleNext = () => {
    clearTimer()
    if (disposed || !currentActive) return
    timer = setTimeoutFn(() => {
      timer = null
      runFetch(false)
    }, intervalMs)
  }

  async function runFetch(isFinalDrain) {
    if (disposed || inFlight) return
    inFlight = true
    const runGen = generation
    if (!state.session && !state.loading) {
      state = { ...state, loading: true }
      emit()
    }
    try {
      const record = await fetchSession()
      if (disposed || runGen !== generation) return
      state = { session: record || null, loading: false, error: '' }
      if (isFinalDrain) drainedEnd = true
      emit()
    } catch (error) {
      if (disposed || runGen !== generation) return
      if (error && error.status === 404) {
        state = { session: null, loading: false, error: '' }
        if (isFinalDrain) drainedEnd = true
        emit()
        return
      }
      if (error && error.status === 401) {
        clearTimer()
        state = { ...state, loading: false, error: error.message || 'Session expired.' }
        emit()
        onAuthError?.(error)
        return
      }
      state = { ...state, loading: false, error: error?.message || 'Engagement details could not be loaded.' }
      if (isFinalDrain) drainedEnd = true
      emit()
    } finally {
      inFlight = false
      if (!disposed && currentActive) {
        scheduleNext()
      }
    }
  }

  function sync(worldState) {
    if (disposed) return
    if (!worldState) return
    const channelState = worldState?.channel?.state || 'none'
    const sessionId = worldState?.channel?.session_id || null
    const replayState = worldState?.replay?.state || 'idle'
    const version = worldState?.version ?? null

    // Replay reset clears any prior session engagement record immediately.
    if (replayState === 'idle' && channelState === 'none') {
      if (state.session !== null || wasShadowed || currentActive || prevSessionId !== null) {
        generation += 1
        clearTimer()
        currentActive = false
        wasShadowed = false
        drainedEnd = false
        prevSessionId = null
        lastVersionFetched = version
        state = { ...initialEngagementSession }
        emit()
      }
      return
    }

    if (sessionId && prevSessionId && sessionId !== prevSessionId) {
      generation += 1
      clearTimer()
      wasShadowed = false
      drainedEnd = false
      state = { ...initialEngagementSession }
      emit()
    }
    if (sessionId) prevSessionId = sessionId

    const nextActive = channelState === 'shadowed' && replayState !== 'finished'
    const versionBumped = version !== null && version !== lastVersionFetched

    if (nextActive) {
      wasShadowed = true
      drainedEnd = false
      const shouldKick = !currentActive || versionBumped || timer === null
      currentActive = true
      if (shouldKick && !inFlight) {
        lastVersionFetched = version
        runFetch(false)
      }
      return
    }

    const becameInactive = currentActive || wasShadowed
    currentActive = false
    clearTimer()

    if ((channelState === 'cut' || replayState === 'finished') && (becameInactive || (!drainedEnd && state.session === null))) {
      lastVersionFetched = version
      drainedEnd = true
      runFetch(true)
    }
  }

  function dispose() {
    disposed = true
    generation += 1
    clearTimer()
  }

  return {
    sync,
    dispose,
    getState: () => state,
  }
}
