import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import LiteNetworkScene from './LiteNetworkScene.jsx'
import { autoViewMode } from './camera-presets.js'
import { buildScene } from '../../areas/console/sceneModel.js'

const makeState = (serverState = 'shadowed') => ({
  version: 2,
  graph: {
    hosts: [
      { host_id: 'host-a', name: 'Workstation A', zone: 'user', state: 'compromised' },
      { host_id: 'server-b', name: 'Web Server B', zone: 'dmz', state: serverState },
      { host_id: 'db-1', name: 'Database 1', zone: 'internal', state: 'normal' },
    ],
    edges: [{ from_host: 'host-a', to_host: 'server-b', first_seen: '2026-10-03T10:00:01Z' }],
    compromised_path: ['host-a'],
  },
  alerts: [],
  forecast: {
    forecast_id: 'fc-000001',
    status: 'pending',
    from_host: 'host-a',
    targets: [{ rank: 1, host_id: 'server-b', confidence: 0.74 }],
  },
})

test('LiteNetworkScene renders shadowed hosts with ring, wireframe body class, Shadowed label, and dimmed forecast', () => {
  const model = buildScene(makeState('shadowed'))
  const html = renderToStaticMarkup(<LiteNetworkScene model={model} selectedHostId={null} />)

  assert.match(html, /class="lite-host-shadowed"/)
  assert.match(html, /class="lite-shadowed-ring"/)
  assert.match(html, /class="lite-host-body state-shadowed"/)
  assert.match(html, /class="lite-forecast-ring is-shadowed"/)
  assert.match(html, />Shadowed</)
  assert.match(html, /74%/)
})

test('Lite mode reflects state transitions normal -> shadowed -> contained -> normal and respects reduced motion', () => {
  assert.equal(autoViewMode({ width: 1440, reducedMotion: true, webgl: true }), 'lite')
  assert.equal(autoViewMode({ width: 1440, reducedMotion: false, webgl: true }), '3d')

  const normalHtml = renderToStaticMarkup(<LiteNetworkScene model={buildScene(makeState('normal'))} selectedHostId="server-b" />)
  assert.doesNotMatch(normalHtml, /lite-shadowed-ring/)
  assert.match(normalHtml, /lite-host-body state-normal/)

  const shadowedHtml = renderToStaticMarkup(<LiteNetworkScene model={buildScene(makeState('shadowed'))} selectedHostId="server-b" />)
  assert.match(shadowedHtml, /lite-host-body state-shadowed/)
  assert.match(shadowedHtml, />Shadowed</)

  const containedHtml = renderToStaticMarkup(<LiteNetworkScene model={buildScene(makeState('contained'))} selectedHostId="server-b" />)
  assert.doesNotMatch(containedHtml, /lite-shadowed-ring/)
  assert.match(containedHtml, /lite-host-body state-contained/)
  assert.match(containedHtml, />CONTAINED</)

  const resetHtml = renderToStaticMarkup(<LiteNetworkScene model={buildScene(makeState('normal'))} selectedHostId="server-b" />)
  assert.match(resetHtml, /lite-host-body state-normal/)
  assert.match(resetHtml, />NORMAL</)
})
