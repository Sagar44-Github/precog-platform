import { useState } from 'react'
import { api } from '../../shared/api.js'

// Two one-click trust demos. Both run on the server with the real signer and the real audit verifier;
// the audit demo edits only a temporary copy of the log.

function Verdict({ ok, children }) {
  return <p className={`c-insp-verdict ${ok ? 'is-ok' : 'is-bad'}`}><span aria-hidden="true">{ok ? '✓ ' : '✗ '}</span>{children}</p>
}

export function ReplayResult({ result }) {
  const second = result.second_use
  return (
    <div className="c-sec-result">
      <Verdict ok>First use of token {result.token_preview}: accepted (HTTP 200).</Verdict>
      <Verdict ok={!second.accepted}>
        Same token again: {second.accepted ? 'accepted (unexpected)' : `HTTP ${second.status} ${second.code}: ${second.message}`}
      </Verdict>
      <small className="c-muted">No containment state changed.</small>
    </div>
  )
}

export function AuditTamperResult({ result }) {
  const { copy, live } = result
  return (
    <div className="c-sec-result">
      <Verdict ok={false}>
        Temporary copy, line {copy.tampered_index} edited: chain broken at entry {copy.after.broken_index} of {copy.after.entries}.
      </Verdict>
      <Verdict ok={Boolean(live.ok)}>
        Real audit log: {live.ok ? `intact (${live.entries} entries)` : `broken at entry ${live.broken_index}`}.
      </Verdict>
      <small className="c-muted">
        {copy.entries_copied} entries copied{copy.entries_seeded ? `, ${copy.entries_seeded} filler entries added to the copy` : ''}.
        {result.live_log_unchanged ? ' The real log was not changed (same SHA-256 before and after).' : ' Warning: the real log changed during the check.'}
      </small>
    </div>
  )
}

export function SecurityChecks({ client = api }) {
  const [replay, setReplay] = useState(null)
  const [audit, setAudit] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const run = async (name, call, done) => {
    setBusy(name); setError('')
    try { done(await call()) } catch (err) { setError(err?.message || String(err)) } finally { setBusy('') }
  }
  return (
    <section className="c-sec" aria-label="Security checks">
      <h3>Security checks</h3>
      <div className="c-insp-actions">
        <button type="button" className="c-btn c-btn-text" disabled={Boolean(busy)} onClick={() => run('replay', () => client.securityReplayCheck(), setReplay)}>
          {busy === 'replay' ? 'Checking…' : 'Replay a used confirmation'}
        </button>
        <button type="button" className="c-btn c-btn-text" disabled={Boolean(busy)} onClick={() => run('audit', () => client.securityAuditTamperCheck(), setAudit)}>
          {busy === 'audit' ? 'Checking…' : 'Tamper a copy of the audit log'}
        </button>
      </div>
      {error && <p className="c-error" role="alert">{error}</p>}
      {replay && <ReplayResult result={replay} />}
      {audit && <AuditTamperResult result={audit} />}
    </section>
  )
}
