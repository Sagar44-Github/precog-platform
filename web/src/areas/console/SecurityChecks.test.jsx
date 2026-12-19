import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { AuditTamperResult, ReplayResult, SecurityChecks } from './SecurityChecks.jsx'

test('security checks panel offers both one-click demos', () => {
  const out = renderToStaticMarkup(<SecurityChecks />)
  assert.match(out, /Replay a used confirmation/)
  assert.match(out, /Tamper a copy of the audit log/)
})

test('replay result shows the HTTP 401 rejection', () => {
  const out = renderToStaticMarkup(<ReplayResult result={{ token_preview: 'eyJhY3Rpb25f…', first_use: { accepted: true, status: 200 }, second_use: { accepted: false, status: 401, code: 'bad_signature', message: 'This confirmation was already used.' } }} />)
  assert.match(out, /HTTP 401 bad_signature: This confirmation was already used\./)
  assert.match(out, /No containment state changed/)
})

test('audit tamper result is red for the copy and green for the real log', () => {
  const out = renderToStaticMarkup(<AuditTamperResult result={{ copy: { entries_copied: 2, entries_seeded: 2, tampered_index: 2, after: { ok: false, broken_index: 2, entries: 4 } }, live: { ok: true, broken_index: null, entries: 2 }, live_log_unchanged: true }} />)
  assert.match(out, /chain broken at entry 2 of 4/)
  assert.match(out, /Real audit log: intact \(2 entries\)/)
  assert.match(out, /is-bad/)
  assert.match(out, /is-ok/)
  assert.match(out, /real log was not changed/)
})
