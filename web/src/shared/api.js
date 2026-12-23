// The ONLY place that talks to the backend (owner: LEAD-CORE).
// Every screen uses these functions, so errors and login handling behave the same everywhere.

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export class NetworkError extends Error {
  constructor(message) {
    super(message)
    this.name = 'NetworkError'
  }
}

async function request(method, path, body, headers = {}) {
  let response
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', 'X-Precog-Request': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    throw new NetworkError('Cannot reach the server.')
  }
  let data = null
  try {
    data = await response.json()
  } catch (error) {
    data = null
  }
  if (!response.ok) {
    const info = data && data.error ? data.error : {}
    throw new ApiError(response.status, info.code || 'http_' + response.status, info.message || 'The server answered with an error.', info.details || null)
  }
  return data
}

export const apiGet = (path) => request('GET', path)
export const apiPost = (path, body = {}) => request('POST', path, body)
export const apiDelete = (path) => request('DELETE', path)

/** Text, numbers and files as form data; empty fields are left out. */
function formOf(fields) {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) form.append(key, value instanceof Blob ? value : String(value))
  }
  return form
}

export const apiUpload = (path, file, fields = {}, fileField = 'file') => apiForm(path, { [fileField]: file, ...fields })

/** Sends a form that may carry files, and gets JSON back. */
export async function apiForm(path, fields) {
  const form = formOf(fields)
  let response
  try {
    response = await fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'X-Precog-Request': '1' }, body: form })
  } catch {
    throw new NetworkError('Cannot reach the server.')
  }
  let data = null
  try { data = await response.json() } catch {}
  if (!response.ok) {
    const info = data?.error || {}
    throw new ApiError(response.status, info.code || `http_${response.status}`, info.message || 'The server answered with an error.', info.details || null)
  }
  return data
}

/**
 * Sends a file (or only fields) and gets a file back: resolves { blob, info } (info comes from the X-Lab-Info header).
 * Large files are never read into the page; onProgress gets 0 to 1 while the file is being sent.
 */
export function apiFile(path, file, fields = {}, { field = 'file', onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const form = formOf({ [field]: file, ...fields })
    const xhr = new XMLHttpRequest()
    xhr.open('POST', path)
    xhr.responseType = 'blob'
    xhr.setRequestHeader('X-Precog-Request', '1')
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress?.(event.loaded / event.total) }
    xhr.onerror = () => reject(new NetworkError('Cannot reach the server.'))
    xhr.onload = async () => {
      if (xhr.status < 400) {
        resolve({ blob: xhr.response, info: JSON.parse(xhr.getResponseHeader('X-Lab-Info') || '{}') })
        return
      }
      let info = {}
      try { info = JSON.parse(await xhr.response.text()).error || {} } catch { /* not JSON */ }
      reject(new ApiError(xhr.status, info.code || `http_${xhr.status}`, info.message || 'The server answered with an error.', info.details || null))
    }
    xhr.send(form)
  })
}

// Named helpers, one per backend endpoint the screens need. Names match docs: TRD section 11.
export const api = {
  health: () => apiGet('/api/x/health'),
  system: () => apiGet('/api/x/system'),
  login: (username, password) => apiPost('/api/x/login', { username, password }),
  logout: () => apiPost('/api/x/logout'),
  me: () => apiGet('/api/x/me'),
  state: (since) => apiGet(since === null || since === undefined ? '/api/x/state' : `/api/x/state?since=${since}`),
  alerts: (limit = 50) => apiGet(`/api/x/alerts?limit=${limit}`),
  alert: (id) => apiGet(`/api/x/alerts/${encodeURIComponent(id)}`),
  searchAlerts: (filters = {}) => {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value) !== '') query.set(key, String(value))
    })
    return apiGet(`/api/x/alerts/search?${query.toString()}`)
  },
  reports: () => apiGet('/api/x/reports'),
  report: (sessionId) => apiGet(`/api/x/reports/${encodeURIComponent(sessionId)}`),
  audit: (filters = {}) => {
    const query = new URLSearchParams()
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value) !== '') query.set(key, String(value))
    })
    return apiGet(`/api/x/audit?${query.toString()}`)
  },
  graph: () => apiGet('/api/x/graph'),
  forecasts: (status) => apiGet(status ? `/api/x/forecasts?status=${status}` : '/api/x/forecasts'),
  currentForecast: () => apiGet('/api/x/forecasts/current'),
  forecastExplanation: (id) => apiGet(`/api/x/forecasts/${encodeURIComponent(id)}/explain`),
  whatIf: (input) => apiPost('/api/x/whatif', input),
  modelOverview: () => apiGet('/api/x/analytics/model'),
  evaluatePrecog: (parameters) => apiPost('/api/x/analytics/evaluate', parameters),
  precogExperiments: () => apiGet('/api/x/analytics/experiments'),
  proposeContainment: (targetHost, forecastId, requestedBy, mode = 'contain') =>
    apiPost('/api/x/containment/propose', { target_host: targetHost, forecast_id: forecastId, requested_by: requestedBy, mode }),
  // proof: what ownerProof() resolved, {} without a fingerprint
  confirmContainment: (actionId, confirmToken, proof = {}) => apiPost('/api/x/containment/confirm', { action_id: actionId, confirm_token: confirmToken, ...proof }),
  cancelContainment: (actionId) => apiPost('/api/x/containment/cancel', { action_id: actionId }),
  containmentReevaluations: () => apiGet('/api/x/containment/reevaluations'),
  responsePlaybooks: () => apiGet('/api/x/containment/playbooks'),
  previewPlaybook: (input) => apiPost('/api/x/containment/preview', input),
  responseRecords: (limit = 100) => apiGet(`/api/x/containment/governance?limit=${limit}`),
  proposePlaybook: (input) => apiPost('/api/x/containment/governance/propose', input),
  approvePlaybook: (actionId, decision, reason = '') => apiPost('/api/x/containment/governance/approve', { action_id: actionId, decision, reason }),
  confirmPlaybook: (actionId, proof = {}) => apiPost('/api/x/containment/governance/confirm', { action_id: actionId, ...proof }),
  cancelPlaybook: (actionId, reason) => apiPost('/api/x/containment/governance/cancel', { action_id: actionId, reason }),
  exportResponseRecords: (format = 'json') => `/api/x/containment/governance/export?format=${encodeURIComponent(format)}`,
  session: () => apiGet('/api/x/session'),
  sessions: () => apiGet('/api/x/sessions'),
  precogMetrics: () => apiGet('/api/x/metrics/precog'),
  replayStatus: () => apiGet('/api/x/replay/status'),
  startReplay: (scenarioId, speed = 1) => apiPost('/api/x/replay/start', { scenario_id: scenarioId, speed }),
  pauseReplay: () => apiPost('/api/x/replay/pause'),
  resumeReplay: () => apiPost('/api/x/replay/resume'),
  restartReplay: () => apiPost('/api/x/replay/restart'),
  scenarios: () => apiGet('/api/x/scenarios'),
  scenario: (id) => apiGet(`/api/x/scenarios/${encodeURIComponent(id)}`),
  validateScenario: (scenario) => apiPost('/api/x/scenarios/validate', { scenario }),
  dryRunScenario: (scenario) => apiPost('/api/x/scenarios/dry-run', { scenario }),
  saveScenario: (scenario) => apiPost('/api/x/scenarios', { scenario }),
  deleteScenario: (id) => apiDelete(`/api/x/scenarios/${encodeURIComponent(id)}`),
  startStudio: (scenarioId, speed = 1, replace = false) => apiPost('/api/x/replay/studio/start', { scenario_id: scenarioId, speed, ...(replace && { replace }) }),
  studioStatus: () => apiGet('/api/x/replay/studio/status'),
  stepReplay: () => apiPost('/api/x/replay/step'),
  stepBackReplay: () => apiPost('/api/x/replay/step-back'),
  seekReplay: (position) => apiPost('/api/x/replay/seek', { position }),
  setReplaySpeed: (speed) => apiPost('/api/x/replay/speed', { speed }),
  setBreakpoints: (sequences) => apiPost('/api/x/replay/breakpoints', { sequences }),
  runs: () => apiGet('/api/x/runs'),
  run: (id) => apiGet(`/api/x/runs/${encodeURIComponent(id)}`),
  runSnapshots: (id) => apiGet(`/api/x/runs/${encodeURIComponent(id)}/snapshots`),
  runSnapshot: (id, version) => apiGet(`/api/x/snapshots?run=${encodeURIComponent(id)}&version=${version}`),
  timeTravel: ({ limit = 120, session_id = '' } = {}) => {
    const params = new URLSearchParams({ limit: String(limit) })
    if (session_id) params.set('session_id', session_id)
    return apiGet(`/api/x/time-travel?${params.toString()}`)
  },
  compareRuns: (a, b) => apiGet(`/api/x/runs/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  topology: () => apiGet('/api/x/topology'),
  assets: () => apiGet('/api/x/assets'),
  topologySummary: ({ offset = 0, limit = 100, q = '', zone = '' } = {}) => {
    const params = new URLSearchParams({ offset: String(offset), limit: String(limit) })
    if (q) params.set('q', q)
    if (zone) params.set('zone', zone)
    return apiGet(`/api/x/topology/summary?${params.toString()}`)
  },
  topologyPaths: (from, to, limit = 10) => apiGet(`/api/x/topology/paths?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&limit=${limit}`),
  segmentationPreview: (from, removeFrom, removeTo) => apiGet(`/api/x/topology/segmentation-preview?from=${encodeURIComponent(from)}&remove_from=${encodeURIComponent(removeFrom)}&remove_to=${encodeURIComponent(removeTo)}`),
  host: (id) => apiGet(`/api/x/hosts/${encodeURIComponent(id)}`),
  hostHistory: (id, limit = 200) => apiGet(`/api/x/hosts/${encodeURIComponent(id)}/history?limit=${limit}`),
  // the installed phone app: fingerprint (areas/pwa/fingerprint.js) and notifications (areas/push)
  passkeyOptions: (purpose) => apiPost('/api/x/phone/passkey/options', { purpose }),
  passkeyRegister: (key) => apiPost('/api/x/phone/passkey/register', key),
  passkeyLogin: (proof) => apiPost('/api/x/phone/passkey/login', proof),
  passkeyOff: (proof) => apiPost('/api/x/phone/passkey/off', proof),
  pushStatus: () => apiGet('/api/x/phone/push'),
  pushSubscribe: (subscription) => apiPost('/api/x/phone/push/subscribe', subscription),
  pushUnsubscribe: (endpoint) => apiPost('/api/x/phone/push/unsubscribe', { endpoint }),
  workspaces: () => apiGet('/api/x/workspaces'),
  activeWorkspace: () => apiGet('/api/x/workspaces/active'),
  workspaceCard: (id) => apiGet(`/api/x/workspaces/${encodeURIComponent(id)}/card`),
  activateWorkspace: (id) => apiPost(`/api/x/workspaces/${encodeURIComponent(id)}/activate`, { confirm: true }),
  previewUpload: (file) => apiUpload('/api/x/workspaces/upload/preview', file),
  buildUpload: (jobId, options) => apiPost(`/api/x/workspaces/upload/jobs/${encodeURIComponent(jobId)}/build`, options),
  uploadStatus: (jobId) => apiGet(`/api/x/workspaces/upload/jobs/${encodeURIComponent(jobId)}`),
  cancelUpload: (jobId) => apiPost(`/api/x/workspaces/upload/jobs/${encodeURIComponent(jobId)}/cancel`, {}),
  // deception channel and audit
  channelFeed: (since = 0) => apiGet(`/api/x/channel/feed?since=${Number.isInteger(since) && since >= 0 ? since : 0}`),
  channelStatus: () => apiGet('/api/x/channel/status'),
  auditVerify: () => apiGet('/api/x/audit/verify'),
  channelTrace: (eventId) => apiGet(`/api/x/channel/trace/${encodeURIComponent(eventId)}`),
  channelTamper: (eventId, bit) => apiPost('/api/x/channel/tamper', Number.isInteger(bit) ? { event_id: eventId, bit } : { event_id: eventId }),
  honeytokenTrace: (eventId) => apiPost('/api/x/channel/honeytoken/trace', { event_id: eventId }),
  securityReplayCheck: () => apiPost('/api/x/security/replay-check'),
  securityAuditTamperCheck: () => apiPost('/api/x/security/audit-tamper-check'),
  // Crypto Lab (real X25519 + HKDF + AES-256-GCM from graph_channel.crypto, traced and verified)
  cryptoEncrypt: (plaintext, options = {}) => apiPost('/api/x/lab/crypto/encrypt', { plaintext, ...options }),
  cryptoDecrypt: (traceId) => apiPost('/api/x/lab/crypto/decrypt', { trace_id: traceId }),
  cryptoTamper: (traceId, bits, target = 'ciphertext') => apiPost('/api/x/lab/crypto/tamper', { trace_id: traceId, bits, target }),
  cryptoRotate: (traceId) => apiPost('/api/x/lab/crypto/rotate', { trace_id: traceId }),
  cryptoBenchmark: (sizes, runs = 50) => apiPost('/api/x/lab/crypto/benchmark', { sizes, runs }),
  labPictures: () => apiGet('/api/x/lab/pictures'),
  labPictureUrl: (id, side = 640) => `/api/x/lab/pictures/${encodeURIComponent(id)}?side=${side}`,
  cryptoCompare: (picture) => apiPost('/api/x/lab/crypto/compare', { picture }),
  cryptoCompareUpload: (file) => apiUpload('/api/x/lab/crypto/compare-upload', file, {}, 'picture'),
  cryptoAttack: (kind, input = {}) => apiPost(`/api/x/lab/crypto/attacks/${encodeURIComponent(kind)}`, input),
  cryptoLockFile: (file, password, onProgress) => apiFile('/api/x/lab/crypto/files/lock', file, { password }, { onProgress }),
  cryptoUnlockFile: (file, password, onProgress) => apiFile('/api/x/lab/crypto/files/unlock', file, { password }, { onProgress }),
  cryptoPasswords: (password) => apiPost('/api/x/lab/crypto/passwords', { password }),
  cryptoSign: (message, newKey = false) => apiPost('/api/x/lab/crypto/sign', { message, new_key: newKey }),
  cryptoVerify: (message, signature, publicKey) => apiPost('/api/x/lab/crypto/verify', { message, signature, public_key: publicKey }),
  cryptoSignatures: () => apiGet('/api/x/lab/crypto/signatures'),
  cryptoSpeed: () => apiGet('/api/x/lab/crypto/speed'),
  // Stego Lab (addons/lab/stego_workshop.py; row by row is graph_channel.lsb, "pairs" is detect_events.stego)
  stegoMethods: () => apiGet('/api/x/lab/stego/methods'),
  stegoHide: (fields) => apiForm('/api/x/lab/stego/hide', fields),
  stegoViewUrl: (id, view, side = 1024) => `/api/x/lab/stego/results/${encodeURIComponent(id)}/view/${view}?side=${side}`,
  stegoPixels: (id, x, y, size = 16) => apiGet(`/api/x/lab/stego/results/${encodeURIComponent(id)}/pixels?x=${x}&y=${y}&size=${size}`),
  stegoFileUrl: (id, name = 'after') => `/api/x/lab/stego/results/${encodeURIComponent(id)}/file?name=${name}`,
  stegoReveal: ({ carrier, ...fields }, onProgress) => apiFile('/api/x/lab/stego/reveal', carrier, fields, { field: 'carrier', onProgress }),
  stegoInspect: (fields) => apiForm('/api/x/lab/stego/inspect', fields),
  stegoTrial: (fields) => apiForm('/api/x/lab/stego/survival', fields),
  stegoSurvive: (id, test) => apiGet(`/api/x/lab/stego/survival/${encodeURIComponent(id)}/${encodeURIComponent(test)}`),
  stegoScoreboard: (part) => apiGet(`/api/x/lab/stego/scoreboard/${encodeURIComponent(part)}`),
  stegoMeasure: (fields) => apiForm('/api/x/lab/stego/measure', fields),
  // the class game (addons/classgame): the host's room, and the players without an account
  classRoom: () => apiGet('/api/x/class/room'),
  classOpen: (rounds, seconds) => apiPost('/api/x/class/room', { rounds, seconds }),
  classNetwork: () => apiGet('/api/x/class/room/network'),
  classStep: (step, body = {}) => apiPost(`/api/x/class/room/${step}`, body),
  classJoin: (code, name) => apiPost('/api/x/class/join', { code, name }),
  classPlay: (code, token) => request('GET', `/api/x/class/play/${encodeURIComponent(code)}`, undefined, { 'X-Precog-Player': token }),
  classVote: (code, token, choice) => apiPost('/api/x/class/vote', { code, token, choice }),
  // secret photos: from the phone app to the Stego Lab (addons/phone/secret_photo.py)
  photoSend: (fields) => apiForm('/api/x/phone/photos', fields),
  photosSent: () => apiGet('/api/x/phone/photos'),
  photosArrived: () => apiGet('/api/x/phone/photos/arrived'),
  photoCheck: (id) => apiPost(`/api/x/phone/photos/${encodeURIComponent(id)}/check`, {}),
  photoTruth: (id) => apiPost(`/api/x/phone/photos/${encodeURIComponent(id)}/truth`, {}),
  // cyber range
  rangePresets: () => apiGet('/api/x/range/presets'),
  rangeGenerate: (preset, seed) => apiGet(`/api/x/range/generate?preset=${encodeURIComponent(preset)}&seed=${Number(seed) || 0}`),
  rangeCreate: (preset, mode, seed) => apiPost('/api/x/range/session', { preset, mode, seed }),
  rangeSession: (since = 0, network = false) => apiGet(`/api/x/range/session?since=${since}${network ? '&network=1' : ''}`),
  // Resolves { active: false } instead of failing when this user has no range session yet.
  rangeSessionIfAny: () => apiGet('/api/x/range/session?since=0&network=1&optional=1'),
  rangeAction: (side, action, target = null, extra = {}) => apiPost('/api/x/range/action', { side, action, target, ...extra }),
  rangeConfirm: (token, proof = {}) => apiPost('/api/x/range/confirm', { confirm_token: token, ...proof }),
  rangeCancel: (token) => apiPost('/api/x/range/cancel', { confirm_token: token }),
  rangeTick: (steps = 1) => apiPost('/api/x/range/tick', { steps }),
  rangeReset: () => apiPost('/api/x/range/reset'),
  rangeExport: () => apiGet('/api/x/range/export'),
  rangeImport: (data) => apiPost('/api/x/range/import', data),
  rangeForecasts: () => apiGet('/api/x/range/forecasts'),
  rangeAuditVerify: () => apiGet('/api/x/range/audit/verify'),
  // results for the paper
  results: () => apiGet('/api/x/results'),
  resultsUrl: (format = 'json') => `/api/x/results?format=${encodeURIComponent(format)}`,
}
