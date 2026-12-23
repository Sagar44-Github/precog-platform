import test from 'node:test'
import assert from 'node:assert/strict'
import demo from '../range/fixtures/demo-6.json'
import { attackerHost, floorPlan, moments, sceneState, typeOf } from './floorPlan.js'

const host = (id, zone, role, criticality = 0.5) => ({ host_id: id, name: id.toUpperCase(), zone, role, criticality })
const graph = (states, path = []) => ({ graph: { hosts: Object.entries(states).map(([host_id, state]) => ({ host_id, state })), compromised_path: path } })

test('the demo network uses the live console floor plan as it is', () => {
  assert.equal(floorPlan({ hosts: demo.hosts.map((h) => host(h.id, 'user', 'x')) }), demo)
  assert.equal(floorPlan({ hosts: [] }), null)
  assert.equal(floorPlan(null), null)
})

test('a role picks the model of its computer', () => {
  assert.deepEqual(['Database', 'domain-controller', 'domain-user workstation', 'web', 'backup', 'something new'].map(typeOf), ['database', 'domain_controller', 'workstation', 'web_server', 'storage', 'app_server'])
})

test('another dataset gets rooms, racks, switches and links for every host', () => {
  const servers = Array.from({ length: 20 }, (_, i) => host(`srv-${i}`, 'server', 'app'))
  const plan = floorPlan({ hosts: [...servers, host('pc-1', 'user', 'workstation'), host('db-1', 'data', 'database', 0.9), host('db-2', 'data', 'database', 0.4), host('eng-1', 'engineering', 'workstation')] })
  assert.deepEqual(plan.zones.map((z) => [z.id, z.host_count]), [['servers', 20], ['campus', 1], ['datacenter', 2], ['engineering', 1]])
  assert.equal(plan.crown_jewel, 'db-1')
  const slots = plan.hosts.filter((h) => h.rack).map((h) => `${h.rack}/${h.slot}`)
  assert.equal(slots.length, 20)
  assert.equal(new Set(slots).size, 20, 'no two servers share a rack slot')
  assert.equal(plan.hosts.find((h) => h.id === 'db-2').rack, null, 'a few servers stand on the floor')
  const ids = new Set([...plan.hosts, ...plan.infra].map((x) => x.id))
  for (const link of plan.links) assert.ok(ids.has(link.a) && ids.has(link.b), link.id)
  for (const h of plan.hosts) assert.ok(plan.links.some((l) => l.b === h.id), `${h.id} has no cable`)
})

test('the attacker works from the last host that is still compromised', () => {
  assert.equal(attackerHost(graph({ a: 'compromised', b: 'compromised' }, ['a', 'b'])), 'b')
  assert.equal(attackerHost(graph({ a: 'compromised', b: 'contained' }, ['a', 'b'])), 'a')
  assert.equal(attackerHost(graph({ a: 'normal' })), null)
})

test('only a pending forecast is drawn, with ranks', () => {
  const state = { ...graph({ a: 'compromised', b: 'normal' }, ['a']), forecast: { status: 'pending', forecast_id: 'f1', from_host: 'a', targets: [{ host_id: 'b', confidence: 0.7 }] } }
  const scene = sceneState(state)
  assert.deepEqual(Object.keys(scene.hosts), ['a'])
  assert.deepEqual(scene.forecast.targets, [{ host_id: 'b', confidence: 0.7, rank: 1 }])
  assert.equal(sceneState({ ...state, forecast: { ...state.forecast, status: 'hit' } }).forecast, null)
})

test('a new breach starts from the host before it on the path', () => {
  const before = graph({ a: 'compromised', b: 'normal', c: 'normal' }, ['a'])
  const after = graph({ a: 'contained', b: 'compromised', c: 'shadowed' }, ['a', 'b'])
  assert.deepEqual(moments(before, after), [{ type: 'contained', to: 'a' }, { type: 'breach', from: 'a', to: 'b' }, { type: 'shadowed', to: 'c' }])
  assert.deepEqual(moments(before, before), [])
  assert.deepEqual(moments(null, after), [])
})
