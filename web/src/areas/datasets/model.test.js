import test from 'node:test'
import assert from 'node:assert/strict'
import { capabilityLabel, isSwitchable, workspaceDetailPath } from './model.js'

test('dataset capability labels distinguish source data from generated estimates', () => {
  assert.equal(capabilityLabel('native'), 'Included in source pack')
  assert.equal(capabilityLabel('derived'), 'Derived for this simulation')
  assert.equal(capabilityLabel('unsupported'), 'Not provided')
})

test('only installed registry entries are switchable', () => {
  assert.equal(isSwitchable({ status: 'active' }), true)
  assert.equal(isSwitchable({ status: 'available' }), true)
  assert.equal(isSwitchable({ status: 'unavailable' }), false)
  assert.equal(isSwitchable(undefined), false)
})

test('workspace deep links stay inside the router basename instead of escaping to a Flask 404', () => {
  assert.equal(workspaceDetailPath('synth-enterprise-30'), '/forecasts/data/synth-enterprise-30')
  assert.equal(workspaceDetailPath('user pack'), '/forecasts/data/user%20pack')
})
