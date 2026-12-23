import test from 'node:test'
import assert from 'node:assert/strict'
import { decidePushStatus, isPushSupported } from './pushLogic.js'

test('status: unsupported without browser support or settings', () => {
  assert.equal(decidePushStatus({ supported: false, configured: true, permission: 'default', registered: false }), 'unsupported')
  assert.equal(decidePushStatus({ supported: true, configured: false, permission: 'default', registered: false }), 'unsupported')
})

test('status: prompt, enabled and denied', () => {
  assert.equal(decidePushStatus({ supported: true, configured: true, permission: 'default', registered: false }), 'prompt')
  assert.equal(decidePushStatus({ supported: true, configured: true, permission: 'granted', registered: false }), 'prompt')
  assert.equal(decidePushStatus({ supported: true, configured: true, permission: 'granted', registered: true }), 'enabled')
  assert.equal(decidePushStatus({ supported: true, configured: true, permission: 'denied', registered: true }), 'denied')
})

test('browser support needs notifications, a service worker and the push manager', () => {
  assert.equal(isPushSupported({ Notification: {}, PushManager: {}, navigator: { serviceWorker: {} } }), true)
  assert.equal(isPushSupported({ Notification: {}, navigator: { serviceWorker: {} } }), false)
  assert.equal(isPushSupported(null), false)
})
