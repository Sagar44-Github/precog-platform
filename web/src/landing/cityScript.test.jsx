import test from 'node:test'
import assert from 'node:assert/strict'

import { landingSession, routeBetween } from './cityScript.js'
import data from './data.generated.json'

import network from '../areas/console/range/fixtures/demo-6.json'

test('the landing city uses the same hosts as the Golden Path data', () => {
  const ids = new Set(network.hosts.map((h) => h.id))
  for (const host of data.simulation.hosts) assert.ok(ids.has(host.host_id), `${host.host_id} is in the demo network`)
  for (const candidate of data.forecast.candidates) assert.ok(ids.has(candidate.hostId))
})

test('routes follow real links from the internet to the entry host', () => {
  const route = routeBetween(network, 'internet', data.simulation.entryHost)
  assert.equal(route.path[0], 'internet')
  assert.equal(route.path.at(-1), data.simulation.entryHost)
  assert.equal(route.links.length, route.path.length - 1)
  const linkIds = new Set(network.links.map((l) => l.id))
  for (const id of route.links) assert.ok(linkIds.has(id))
})

test('each moment of the story maps to the right state of the network', () => {
  const sim = data.simulation
  assert.deepEqual(landingSession(0).hosts, {})
  assert.equal(landingSession(0).forecast, null)
  assert.equal(landingSession(1).hosts[sim.entryHost].state, 'compromised')
  const forecast = landingSession(2).forecast
  assert.equal(forecast.from_host, sim.attemptedFrom)
  assert.deepEqual(forecast.targets.map((t) => t.host_id), data.forecast.candidates.map((c) => c.hostId))
  assert.equal(forecast.targets[0].confidence, data.forecast.candidates[0].confidence)
  assert.equal(landingSession(3).hosts[sim.attemptedTo].state, 'contained')
  assert.equal(landingSession(4).hosts[sim.attemptedTo].state, 'contained')
  assert.equal(landingSession(4).forecast, null, 'the forecast is settled once the move is made')
})
