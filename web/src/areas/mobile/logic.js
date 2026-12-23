import { confirmDeadline, secondsUntil } from '../../shared/confirm-clock.js'
// Pure functions for the phone containment UI (owner: GRAPH). No React or browser state; no colour codes.
// "state" below is the world state the backend sends (contracts/schemas/world_state.schema.json).

export const SEVERITY = {
  HIGH: { word: 'High', icon: '▲', color: 'var(--severity-high)' },
  MEDIUM: { word: 'Medium', icon: '◆', color: 'var(--severity-medium)' },
  LOW: { word: 'Low', icon: '●', color: 'var(--severity-low)' },
}

export const HOST_STATE = {
  normal: { word: 'Normal', icon: '○', color: 'var(--state-normal)' },
  shadowed: { word: 'Shadowed', icon: '◈', color: 'var(--state-shadowed)' },
  compromised: { word: 'Compromised', icon: '⬣', color: 'var(--state-compromised)' },
  contained: { word: 'Contained', icon: '⛨', color: 'var(--state-contained)' },
}

export const severityMeta = (severity) => SEVERITY[severity] || { word: 'Unrated', icon: '○', color: 'var(--severity-low)' }

export const hostStateMeta = (state) => HOST_STATE[state] || HOST_STATE.normal

/** The name of a host ("Web Server B") from its id ("server-b"), using the hosts in the graph. Unknown ids come back unchanged. */
export function hostName(state, hostId) {
  const found = state && state.graph && state.graph.hosts ? state.graph.hosts.find((h) => h.host_id === hostId) : null
  return found ? found.name : hostId
}

export function hostState(state, hostId) {
  const found = state && state.graph && state.graph.hosts ? state.graph.hosts.find((h) => h.host_id === hostId) : null
  return found ? found.state : 'normal'
}

/** Threat-level ordering: Under attack > Shadowed > Contained > Watching > Calm. */
export function threatLevel(state) {
  if (!state || !state.graph) return null
  const hosts = state.graph.hosts || []
  const compromised = hosts.filter((h) => h.state === 'compromised').length
  const shadowed = hosts.filter((h) => h.state === 'shadowed').length
  const contained = hosts.filter((h) => h.state === 'contained').length
  const alerts = (state.alerts || []).length
  const pending = state.forecast && state.forecast.status === 'pending' ? 1 : 0
  let key
  if (compromised > 0) key = 'attack'
  else if (shadowed > 0) key = 'shadowed'
  else if (contained > 0) key = 'contained'
  else if (alerts > 0) key = 'watching'
  else key = 'calm'
  const meta = {
    calm: { word: 'Calm', icon: '○', color: 'var(--severity-low)' },
    watching: { word: 'Watching', icon: '◆', color: 'var(--severity-medium)' },
    attack: { word: 'Under attack', icon: '⬣', color: 'var(--severity-critical)' },
    shadowed: { word: 'Shadowed', icon: '◈', color: 'var(--state-shadowed)' },
    contained: { word: 'Contained', icon: '⛨', color: 'var(--state-contained)' },
  }[key]
  const parts = []
  if (compromised) parts.push(`${compromised} ${compromised === 1 ? 'host' : 'hosts'} compromised`)
  if (shadowed) parts.push(`${shadowed} ${shadowed === 1 ? 'host' : 'hosts'} shadowed`)
  if (pending) parts.push('1 forecast pending')
  if (!parts.length && contained) parts.push(`${contained} ${contained === 1 ? 'host' : 'hosts'} contained`)
  if (!parts.length && alerts) parts.push(`${alerts} ${alerts === 1 ? 'alert' : 'alerts'}`)
  if (!parts.length) parts.push('No alerts yet')
  return { key, ...meta, caption: parts.join(', ') }
}

/** Local time as HH:MM:SS. timeZone is only for tests ('UTC'). */
export function formatTime(ts, timeZone) {
  if (!ts) return ''
  const text = String(ts)
  const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(text) ? text : text.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return text
  return date.toLocaleTimeString('en-GB', { hour12: false, timeZone })
}

export const percent = (confidence) => Math.round(Number(confidence || 0) * 100)

/** The Top-3 rows with readable names and whole-number percentages. */
export function forecastRows(state) {
  const forecast = state && state.forecast
  if (!forecast || forecast.status !== 'pending') return []
  return forecast.targets.map((t) => ({ rank: t.rank, hostId: t.host_id, name: hostName(state, t.host_id), percent: percent(t.confidence) }))
}

export const mitreUrl = (techniqueId) => (techniqueId ? `https://attack.mitre.org/techniques/${String(techniqueId).replace('.', '/')}/` : null)

export function filterAlerts(alerts, severity) {
  return severity === 'ALL' ? alerts : alerts.filter((a) => a.severity === severity)
}

export const highAlertCount = (alerts) => alerts.filter((a) => a.severity === 'HIGH').length

/** The path of compromised hosts as names, ending with the rank-1 predicted host when there is a pending forecast. */
export function attackPath(state) {
  if (!state || !state.graph) return { steps: [], next: null }
  const steps = state.graph.compromised_path.map((id) => ({ hostId: id, name: hostName(state, id) }))
  const rows = forecastRows(state)
  return { steps, next: rows.length ? { hostId: rows[0].hostId, name: rows[0].name, percent: rows[0].percent } : null }
}

/** The wording and tone of a resolved forecast (including deception redirection). */
export function outcomeText(forecast, state) {
  if (!forecast || !forecast.outcome || forecast.status === 'pending' || forecast.status === 'superseded') return null
  const target = hostName(state, forecast.outcome.attempted_host)
  if (forecast.status === 'hit') {
    if (forecast.outcome.shadowed) {
      return { tone: 'shadowed', text: `Precog was right. The attacker was redirected to a decoy at ${target}.` }
    }
    return forecast.outcome.blocked
      ? { tone: 'contained', text: `Precog was right. The move toward ${target} was blocked.` }
      : { tone: 'happened', text: `Precog was right. The attacker reached ${target}.` }
  }
  if (forecast.outcome.shadowed) {
    return { tone: 'muted', text: `Precog missed, though the attacker was redirected to a decoy at ${target}.` }
  }
  return { tone: 'muted', text: `Precog missed. The attacker went to ${target} instead.` }
}

export const accuracyText = (metrics) => (!metrics || !metrics.forecasts_resolved
  ? 'No forecasts resolved yet'
  : `${metrics.hits} / ${metrics.forecasts_resolved} (${percent(metrics.hit_rate)} %)`)

// ---------- containment & deception flow ----------
// Shadow is available for eligible non-contained (and not-yet-shadowed) hosts; Cut channel appears only when shadowed.
export function availableContainmentModes(currentHostState) {
  if (currentHostState === 'contained') return []
  if (currentHostState === 'shadowed') return ['cut']
  return ['contain', 'shadow']
}

export function selectContainmentTarget(state, explicitHostId = null) {
  if (!state || !state.graph) return null
  const pendingForecast = state.forecast && state.forecast.status === 'pending' ? state.forecast : null
  if (explicitHostId) {
    return {
      hostId: explicitHostId,
      name: hostName(state, explicitHostId),
      state: hostState(state, explicitHostId),
      forecastId: pendingForecast ? pendingForecast.forecast_id : null,
    }
  }
  const rows = forecastRows(state)
  if (rows.length > 0) {
    return {
      hostId: rows[0].hostId,
      name: rows[0].name,
      state: hostState(state, rows[0].hostId),
      forecastId: pendingForecast ? pendingForecast.forecast_id : null,
    }
  }
  const shadowedHost = (state.graph.hosts || []).find((h) => h.state === 'shadowed')
  if (shadowedHost) {
    return {
      hostId: shadowedHost.host_id,
      name: shadowedHost.name || shadowedHost.host_id,
      state: 'shadowed',
      forecastId: null,
    }
  }
  return null
}

export function pendingContainmentAction(actions, hostId) {
  if (!Array.isArray(actions) || !hostId) return null
  return actions.find((action) => action && action.status === 'pending_confirmation' && (
    action.target_host === hostId || (Array.isArray(action.target_hosts) && action.target_hosts.includes(hostId))
  )) || null
}

export function containmentTargetKey(target) {
  return target ? `${target.hostId}|${target.state}|${target.forecastId || ''}` : ''
}

// idle -> proposing -> confirming (the sheet is open) -> sending -> done
// A problem at any step goes to 'error'; reaching the backend's expires_at goes to 'expired' (the countdown comes from
// the backend, see shared/confirm-clock.js); Cancel waits in 'cancelling' for the backend, then goes back to 'idle'.
export const SLIDE_THRESHOLD = 0.8

export const initialContain = { step: 'idle', mode: 'contain', action: null, message: '', deadline: null, secondsLeft: null }
const EXPIRED_MESSAGE = 'This request expired. Try again.'

export function containReducer(state, event) {
  switch (event.type) {
    case 'tap': return state.step === 'idle' || state.step === 'error' || state.step === 'expired' || state.step === 'done'
      ? { ...initialContain, step: 'proposing', mode: event.mode || 'contain' } : state
    case 'proposed': {
      if (state.step !== 'proposing') return state
      const deadline = confirmDeadline(event.action, event)
      const secondsLeft = secondsUntil(deadline, Number.isFinite(event.receivedAt) ? event.receivedAt : Date.now())
      const next = { ...state, step: 'confirming', action: event.action, mode: (event.action && event.action.mode) || state.mode, deadline, secondsLeft, message: '' }
      return secondsLeft === 0 ? { ...next, step: 'expired', message: EXPIRED_MESSAGE } : next
    }
    case 'tick': {
      if (state.step !== 'confirming' || state.deadline == null) return state
      const left = secondsUntil(state.deadline, Number.isFinite(event.now) ? event.now : Date.now())
      if (left <= 0) return { ...state, step: 'expired', secondsLeft: 0, message: EXPIRED_MESSAGE }
      return left === state.secondsLeft ? state : { ...state, secondsLeft: left }
    }
    case 'confirm': return state.step === 'confirming' ? { ...state, step: 'sending', message: '' } : state
    case 'confirmed': return state.step === 'sending' ? { ...state, step: 'done', action: event.action } : state
    case 'cancel': return state.step === 'confirming' ? { ...state, step: 'cancelling', message: '' } : state
    case 'cancelled': return state.step === 'cancelling' ? { ...initialContain } : state
    case 'cancelFailed':
      if (state.step !== 'cancelling') return state
      return event.gone
        ? { ...initialContain, step: 'error', message: event.message || 'This request is no longer pending.' }
        : { ...state, step: 'confirming', message: event.message || 'Could not cancel the request.' }
    case 'error': return { ...state, step: 'error', message: event.message || 'Something went wrong.' }
    case 'reset': return { ...initialContain }
    default: return state
  }
}

export async function proposeContainmentAction(client, { targetHost, forecastId = null, mode = 'contain', requestedBy = 'mobile' }) {
  return client.proposeContainment(targetHost, forecastId, requestedBy, mode)
}

export async function confirmContainmentAction(client, action, proof = {}) {
  const token = action && action.confirm_token
  if (!token) {
    throw new Error('Missing confirmation token. Try again.')
  }
  return client.confirmContainment(action.action_id, token, proof)
}

export function latestEngagement(sessions, channelStatus) {
  const live = channelStatus && channelStatus.telemetry
  if (live && (live.shadow_started_at || live.commands_after_shadow > 0 || (live.honeytokens_taken && live.honeytokens_taken.length > 0))) {
    return live
  }
  if (!Array.isArray(sessions)) return null
  for (let i = sessions.length - 1; i >= 0; i -= 1) {
    if (sessions[i] && sessions[i].engagement) return sessions[i].engagement
  }
  return null
}

export const sliderComplete = (progress) => progress >= SLIDE_THRESHOLD
export const clamp01 = (value) => Math.max(0, Math.min(1, value))
