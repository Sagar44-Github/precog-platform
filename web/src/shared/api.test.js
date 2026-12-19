import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from './api.js'

test('alert search forwards nonempty filters to the existing search endpoint', async (t) => {
  const original = globalThis.fetch
  let requested
  globalThis.fetch = async (url) => {
    requested = String(url)
    return { ok: true, json: async () => ({ items: [], total: 0 }) }
  }
  t.after(() => { globalThis.fetch = original })

  await api.searchAlerts({ q: 'ssh login', severity: 'HIGH', cursor: '', limit: 50 })
  const url = new URL(requested, 'http://precog.test')
  assert.equal(url.pathname, '/api/x/alerts/search')
  assert.equal(url.searchParams.get('q'), 'ssh login')
  assert.equal(url.searchParams.get('severity'), 'HIGH')
  assert.equal(url.searchParams.get('limit'), '50')
  assert.equal(url.searchParams.has('cursor'), false)
})

test('report collection and detail use their authenticated API routes', async (t) => {
  const original = globalThis.fetch
  const requested = []
  globalThis.fetch = async (url) => {
    requested.push(String(url))
    return { ok: true, json: async () => ({ items: [] }) }
  }
  t.after(() => { globalThis.fetch = original })

  await api.reports()
  await api.report('session/with space')
  assert.equal(requested[0], '/api/x/reports')
  assert.equal(requested[1], '/api/x/reports/session%2Fwith%20space')
})

test('system health and audit pages call their existing endpoints', async (t) => {
  const original = globalThis.fetch
  const requested = []
  globalThis.fetch = async (url) => {
    requested.push(String(url))
    return { ok: true, json: async () => ({ items: [], checks: {} }) }
  }
  t.after(() => { globalThis.fetch = original })

  await api.system()
  await api.audit({ type: 'incident', ref_id: 'inc 01', q: '', from: '2026-11-01', cursor: '50', limit: 50 })
  assert.equal(requested[0], '/api/x/system')
  const url = new URL(requested[1], 'http://precog.test')
  assert.equal(url.pathname, '/api/x/audit')
  assert.equal(url.searchParams.get('type'), 'incident')
  assert.equal(url.searchParams.get('ref_id'), 'inc 01')
  assert.equal(url.searchParams.get('from'), '2026-11-01')
  assert.equal(url.searchParams.get('cursor'), '50')
  assert.equal(url.searchParams.get('limit'), '50')
  assert.equal(url.searchParams.has('q'), false)
})

test('containment helpers forward shadow mode, signed confirm token, and structured re-evaluation results', async (t) => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), body: options.body ? JSON.parse(options.body) : null })
    return { ok: true, json: async () => [] }
  }
  t.after(() => { globalThis.fetch = original })

  await api.proposeContainment('server-b', 'fc-000001', 'console', 'shadow')
  await api.confirmContainment('act-000001', 'signed-token')
  await api.containmentReevaluations()

  assert.deepEqual(calls, [
    { url: '/api/x/containment/propose', body: { target_host: 'server-b', forecast_id: 'fc-000001', requested_by: 'console', mode: 'shadow' } },
    { url: '/api/x/containment/confirm', body: { action_id: 'act-000001', confirm_token: 'signed-token' } },
    { url: '/api/x/containment/reevaluations', body: null },
  ])
})

test('topology and inventory helpers expose the active workspace endpoints', async (t) => {
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    calls.push(String(url))
    return { ok: true, status: 200, json: async () => ({ items: [], hosts: [] }) }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  const { api } = await import('./api.js')
  await api.assets()
  await api.topologySummary({ offset: 40, limit: 20, q: 'node-0042', zone: 'application' })
  await api.timeTravel({ limit: 200, session_id: 'session 01' })
  assert.equal(calls[0], '/api/x/assets')
  assert.equal(calls[1], '/api/x/topology/summary?offset=40&limit=20&q=node-0042&zone=application')
  assert.equal(calls[2], '/api/x/time-travel?limit=200&session_id=session+01')
})

test('workspace UI helpers use the existing registry, card, and confirmed activation routes', async (t) => {
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options })
    return { ok: true, status: 200, json: async () => ({ workspaces: [], id: 'synth-enterprise-30' }) }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  await api.workspaces()
  await api.workspaceCard('bad/id')
  await api.activateWorkspace('synth-enterprise-30')
  assert.equal(calls[0].url, '/api/x/workspaces')
  assert.equal(calls[1].url, '/api/x/workspaces/bad%2Fid/card')
  assert.equal(calls[2].url, '/api/x/workspaces/synth-enterprise-30/activate')
  assert.deepEqual(JSON.parse(calls[2].options.body), { confirm: true })
})

test('upload preview uses multipart form data and the same-origin request header', async (t) => {
  const originalFetch = globalThis.fetch
  let requested
  globalThis.fetch = async (url, options) => {
    requested = { url: String(url), options }
    return { ok: true, status: 202, json: async () => ({ job_id: 'upload-preview' }) }
  }
  t.after(() => { globalThis.fetch = originalFetch })
  const file = new Blob(['time,src,dst\\n0,a,b\\n'], { type: 'text/csv' })
  await api.previewUpload(file)
  assert.equal(requested.url, '/api/x/workspaces/upload/preview')
  assert.equal(requested.options.headers['X-Precog-Request'], '1')
  assert.equal(Object.hasOwn(requested.options.headers, 'Content-Type'), false)
  const uploaded = requested.options.body.get('file')
  assert.equal(uploaded.name, 'blob')
  assert.equal(uploaded.type, 'text/csv')
  assert.equal(await uploaded.text(), 'time,src,dst\\n0,a,b\\n')
})

test('lab, range and results helpers post JSON with the same-origin header', async (t) => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined })
    return { ok: true, json: async () => ({}) }
  }
  t.after(() => { globalThis.fetch = original })

  await api.cryptoEncrypt('hello', { seed: 'demo' })
  await api.cryptoTamper('ct-1', [3, 4], 'tag')
  await api.rangeAction('defender', 'contain', 'host-a', { params: { vuln_id: 'X' } })
  await api.rangeTick(3)
  await api.rangeSession(12, true)
  await api.channelFeed(-4)
  assert.deepEqual(calls[0], { url: '/api/x/lab/crypto/encrypt', method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: { plaintext: 'hello', seed: 'demo' } })
  assert.deepEqual(calls[1].body, { trace_id: 'ct-1', bits: [3, 4], target: 'tag' })
  assert.deepEqual(calls[2].body, { side: 'defender', action: 'contain', target: 'host-a', params: { vuln_id: 'X' } })
  assert.deepEqual(calls[3].body, { steps: 3 })
  assert.equal(calls[4].url, '/api/x/range/session?since=12&network=1')
  assert.equal(calls[5].url, '/api/x/channel/feed?since=0')
  assert.equal(api.resultsUrl('latex'), '/api/x/results?format=latex')
})

test('API errors keep structured details such as an over-capacity trace', async (t) => {
  const original = globalThis.fetch
  globalThis.fetch = async () => ({ ok: false, status: 422, json: async () => ({ error: { code: 'over_capacity', message: 'too big', details: { capacity_bytes: 10 } } }) })
  t.after(() => { globalThis.fetch = original })
  await assert.rejects(api.stegoEmbed({ message: 'x' }), (error) => error.status === 422 && error.code === 'over_capacity' && error.details.capacity_bytes === 10)
})

test('containment, channel, audit and security helpers send the right requests', async (t) => {
  const original = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null })
    return { ok: true, json: async () => ({}) }
  }
  t.after(() => { globalThis.fetch = original })

  await api.proposeContainment('server-b', 'fc-000001', 'console', 'shadow')
  await api.confirmContainment('act-000001', 'tok.sig')
  await api.channelFeed(7)
  await api.channelFeed(-1)
  await api.auditVerify()
  await api.channelTrace('ch-000002')
  await api.channelTamper('ch-000002', 12)
  await api.channelTamper('ch-000002')
  await api.honeytokenTrace('ch-000009')
  await api.securityReplayCheck()
  await api.securityAuditTamperCheck()
  const path = (i) => new URL(calls[i].url, 'http://precog.test')
  assert.deepEqual(calls[0].body, { target_host: 'server-b', forecast_id: 'fc-000001', requested_by: 'console', mode: 'shadow' })
  assert.deepEqual(calls[1].body, { action_id: 'act-000001', confirm_token: 'tok.sig' })
  assert.equal(path(2).search, '?since=7')
  assert.equal(path(3).search, '?since=0')
  assert.equal(path(4).pathname, '/api/x/audit/verify')
  assert.equal(path(5).pathname, '/api/x/channel/trace/ch-000002')
  assert.deepEqual(calls[6].body, { event_id: 'ch-000002', bit: 12 })
  assert.deepEqual(calls[7].body, { event_id: 'ch-000002' })
  assert.deepEqual(calls[8].body, { event_id: 'ch-000009' })
  assert.equal(path(9).pathname, '/api/x/security/replay-check')
  assert.equal(path(10).pathname, '/api/x/security/audit-tamper-check')
  assert.ok(calls.slice(9).every((c) => c.method === 'POST'))
})
