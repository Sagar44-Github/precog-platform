import { useState } from 'react'
import { api } from '../../shared/api.js'
import { Tex } from './range/hud/bits.jsx'

// Looks inside the deception channel's real cryptography (simulation only). Every value comes from the server:
// /api/x/channel/trace, /tamper and /honeytoken/trace. Keys are shown only as fingerprints.

// A field this event does not carry (for example a frame recorded before the tap added it): shown as such, never invented.
export const NOT_RECORDED = 'not recorded on this event'
export const FORENSIC_NOTE = 'Session key recovered from compromised host (monitoring tap active)'
const TAP_LABELS = {
  cipher_suite: 'Cipher suite', key_fingerprint: 'Key fingerprint', nonce_hex: 'Nonce', aad: 'AAD',
  cipher_preview: 'Ciphertext preview', ciphertext_length: 'Ciphertext length',
}

export function shown(value) {
  return value === null || value === undefined || value === '' ? NOT_RECORDED : String(value)
}

export function routeBadge(route) {
  const decoy = String(route || '').toLowerCase() === 'decoy'
  return { label: decoy ? 'DECOY' : 'REAL', className: decoy ? 'c-route-decoy' : 'c-route-real' }
}

/** Which link a packet travels in the 3D scene: to the decoy mirror once shadowed, else to the host. */
export function packetPath(event) {
  if (!event?.host) return null
  const to = String(event.route || '').toLowerCase() === 'decoy' ? `decoy:${event.host}` : event.host
  return { id: event.event_id, to, host: event.host, direction: event.direction }
}

export function emitPacket(event) {
  const path = packetPath(event)
  if (path && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('precog:packet', { detail: path }))
}

function fixed(value, digits = 2) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : NOT_RECORDED
}

function Row({ label, children, mono = true }) {
  return (
    <div className="c-insp-row">
      <dt>{label}</dt>
      <dd className={mono ? 'c-mono' : undefined}>{children}</dd>
    </div>
  )
}

export function HandshakePanel({ event, trace }) {
  const wire = trace?.wire
  return (
    <section className="c-insp-handshake" aria-label="Channel handshake">
      <h4>Handshake</h4>
      <dl>
        <Row label="Cipher suite" mono={false}>{shown(event?.cipher_suite ?? wire?.cipher_suite)}</Row>
        <Row label="Key fingerprint">{shown(event?.key_fingerprint ?? wire?.key_fingerprint)}</Row>
        <Row label="Session">{shown(event?.session_id)}</Row>
      </dl>
      <p className="c-insp-note">{FORENSIC_NOTE}</p>
    </section>
  )
}

export function DiffHeatmap({ map }) {
  if (!Array.isArray(map) || !map.length) return null
  return (
    <div className="c-insp-heatmap" role="img" aria-label={`Bit-difference map over ${map.length} bytes; ${map.reduce((a, b) => a + b, 0)} bit changed`}>
      {map.map((bits, i) => <span key={i} className={bits ? 'is-changed' : undefined} title={`byte ${i}: ${bits} bit${bits === 1 ? '' : 's'} changed`} />)}
    </div>
  )
}

function Entropy({ view, label }) {
  if (!view) return null
  return (
    <Row label={label} mono={false}>
      {view.bits_per_byte === null
        ? <>{view.length} bytes · not computed. <small className="c-muted">{view.note}</small></>
        : <>{fixed(view.bits_per_byte, 3)} bits/byte over {view.length} bytes</>}
    </Row>
  )
}

export function HoneytokenResult({ result }) {
  const m = result.metrics
  return (
    <section className="c-insp-honey" aria-label="Honeytoken trace">
      <dl>
        <Row label="Recovered session">{shown(result.session_id)}</Row>
        <Row label="HMAC-SHA256" mono={false}>
          <span className={`c-insp-verdict ${result.hmac_valid ? 'is-ok' : 'is-bad'}`}>{result.hmac_valid ? '✓ valid' : '✗ not valid'}</span>
          {result.mac_prefix_hex && <span className="c-mono c-muted"> · {result.mac_prefix_hex}…</span>}
        </Row>
      </dl>
      {result.reason && <p className="c-muted">{result.reason}</p>}
      {m && (
        <div className="c-insp-formulas">
          <Tex label={`MSE ${fixed(m.mse, 4)}`}>{`\\mathrm{MSE}=\\tfrac{1}{N}\\sum_i (x_i-y_i)^2=${fixed(m.mse, 4)}`}</Tex>
          <Tex label={`PSNR ${fixed(m.psnr_db, 2)} dB`}>{m.psnr_db === null ? '\\mathrm{PSNR}=\\infty' : `\\mathrm{PSNR}=10\\log_{10}\\tfrac{255^2}{\\mathrm{MSE}}=10\\log_{10}\\tfrac{65025}{${fixed(m.mse, 4)}}=${fixed(m.psnr_db, 2)}\\,\\mathrm{dB}`}</Tex>
          <Tex label={`SSIM ${fixed(m.ssim, 4)}`}>{`\\mathrm{SSIM}=\\tfrac{(2\\mu_x\\mu_y+C_1)(2\\sigma_{xy}+C_2)}{(\\mu_x^2+\\mu_y^2+C_1)(\\sigma_x^2+\\sigma_y^2+C_2)}=${fixed(m.ssim, 4)}`}</Tex>
          <div className="c-insp-chi" title={m.chi_square_direction}>
            <Tex label="chi-square">{`\\chi^2=\\sum_k \\tfrac{(n_{2k}-n_{2k+1})^2}{2(n_{2k}+n_{2k+1})}`}</Tex>
            <p>
              Cover χ² {fixed(m.chi_square_cover?.chi_square, 1)} (p {fixed(m.chi_square_cover?.p_value, 3)}) → stolen image χ² {fixed(m.chi_square_stego?.chi_square, 1)} (p {fixed(m.chi_square_stego?.p_value, 3)}){m.chi_square_stego?.suspicious ? ' · suspicious' : ''}
              <span className="c-insp-help" tabIndex={0} aria-label={m.chi_square_direction}> ⓘ</span>
            </p>
            <small className="c-muted">{m.chi_square_direction}</small>
          </div>
        </div>
      )}
    </section>
  )
}

export function PacketInspector({ event, client = api }) {
  const [trace, setTrace] = useState(null)
  const [tamper, setTamper] = useState(null)
  const [honey, setHoney] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const isPng = event.kind === 'exfil' && /\.png$/i.test(event.file || '')

  async function run(label, call, done) {
    setBusy(label); setError('')
    try { done(await call()) } catch (err) { setError(err?.message || String(err)) } finally { setBusy('') }
  }

  const open = () => run('trace', () => client.channelTrace(event.event_id), (result) => { setTrace(result); emitPacket(event) })
  const wire = trace?.wire
  const badge = routeBadge(event.route)

  return (
    <div className="c-insp">
      <div className="c-insp-actions">
        <button type="button" className="c-btn c-btn-text" onClick={open} disabled={Boolean(busy)} aria-expanded={Boolean(trace)}>
          {busy === 'trace' ? 'Inspecting…' : 'Inspect encrypted packet'}
        </button>
        {trace && wire && (
          <button type="button" className="c-btn c-btn-text" disabled={Boolean(busy)}
            onClick={() => run('tamper', () => client.channelTamper(event.event_id), setTamper)}>Tamper one bit</button>
        )}
        {isPng && (
          <button type="button" className="c-btn c-btn-text" disabled={Boolean(busy)}
            onClick={() => run('honey', () => client.honeytokenTrace(event.event_id), setHoney)}>Honeytoken trace</button>
        )}
      </div>
      {error && <p className="c-error" role="alert">{error}</p>}
      {trace && (
        <div className="c-insp-body">
          {wire ? (
            <div className="c-insp-split">
              <section aria-label="Wire frame">
                <h4>Wire frame <span className={`c-route-badge ${badge.className}`}>{badge.label}</span></h4>
                <dl>
                  <Row label="Nonce">{wire.nonce_hex}</Row>
                  <Row label="AAD">{wire.aad}</Row>
                  <Row label="Ciphertext">{wire.ciphertext_preview_hex}{wire.ciphertext_length > 64 ? '…' : ''}</Row>
                  <Row label="Tag">{wire.tag_hex}</Row>
                  <Row label="Length" mono={false}>{wire.ciphertext_length} bytes</Row>
                  <Row label="Key">{wire.key_fingerprint} <small className="c-muted">(fingerprint)</small></Row>
                  <Entropy view={wire.entropy} label="Entropy" />
                </dl>
              </section>
              <section aria-label="Tap-decrypted plaintext">
                <h4>Tap decrypted at {event.host || 'host'}</h4>
                <pre className="c-insp-plain">{JSON.stringify(wire.plaintext, null, 2)}</pre>
                <Entropy view={wire.plaintext_entropy} label="Plaintext entropy" />
              </section>
            </div>
          ) : <p className="c-muted">{trace.wire_note}</p>}
          <details className="c-insp-tap">
            <summary>Tap event fields</summary>
            <dl>
              {(trace.tap_fields || Object.keys(TAP_LABELS)).map((name) => <Row key={name} label={TAP_LABELS[name] || name}>{shown(trace.tap?.[name])}</Row>)}
              <Row label="Route" mono={false}><span className={`c-route-badge ${routeBadge(trace.tap?.route || event.route).className}`}>{routeBadge(trace.tap?.route || event.route).label}</span></Row>
            </dl>
            {trace.tap_note && <p className="c-muted">{trace.tap_note}</p>}
          </details>
          {trace.steps?.length > 0 && (
            <ol className="c-insp-steps">{trace.steps.map((s) => <li key={s.step}><strong>{s.step}</strong> {s.detail} <span className="c-mono">{s.value}</span></li>)}</ol>
          )}
        </div>
      )}
      {tamper && (
        <section className="c-insp-tamper" aria-label="Tamper result">
          <p className={`c-insp-verdict ${tamper.tampered_rejected ? 'is-ok' : 'is-bad'}`}>
            {tamper.tampered_rejected ? `Rejected: ${tamper.error}` : 'The changed frame was accepted (unexpected).'}
          </p>
          <p className="c-muted">Flipped bit {tamper.flipped_bit} (byte {tamper.byte_index}{tamper.in_tag ? ', inside the tag' : ''}); {tamper.bits_changed} of {tamper.ciphertext_length * 8} bits differ. The original frame still decrypts.</p>
          <DiffHeatmap map={tamper.diff_map} />
        </section>
      )}
      {honey && <HoneytokenResult result={honey} />}
    </div>
  )
}
