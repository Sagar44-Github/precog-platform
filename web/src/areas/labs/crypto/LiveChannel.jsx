import { Fragment, useCallback, useEffect, useState } from 'react'
import { api } from '../../../shared/api.js'
import { routeBadge, shown } from '../../console/ChannelInspector.jsx'

// The deception channel's real tap fields (graph_channel/tap.py), read from /api/x/channel/feed. The key is shown only
// as the fingerprint the tap recorded on the session's "opened" event. Nothing here is invented: a missing field reads
// "not recorded on this event".

const WIRE_KINDS = new Set(['command', 'reply', 'exfil'])

/** The newest wire frame (only PNG exfil when images is set) and its session's opened event. Pure; unit tested. */
export function latestTap(events, { images = false } = {}) {
  const list = Array.isArray(events) ? events : []
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const frame = list[i]
    if (!WIRE_KINDS.has(frame?.kind)) continue
    if (images && !(frame.kind === 'exfil' && /\.png$/i.test(frame.file || ''))) continue
    const opened = list.find((e) => e?.kind === 'opened' && e.session_id === frame.session_id) || null
    return { frame, opened }
  }
  return null
}

/** Display rows for one tap result, in order. Pure; unit tested. */
export function tapRows(tap) {
  if (!tap) return []
  const { frame, opened } = tap
  const rows = [
    ['Cipher suite', frame.cipher_suite ?? opened?.cipher_suite],
    ['Key fingerprint', opened?.key_fingerprint],
    ['Nonce (dir ‖ seq)', frame.nonce_hex],
    ['AAD', frame.aad],
    ['Ciphertext, first 24 bytes', frame.cipher_preview],
    ['Ciphertext length', frame.ciphertext_length ?? frame.ciphertext_len],
  ]
  if (frame.kind === 'exfil') rows.unshift(['File', frame.file])
  return rows.map(([label, value]) => [label, shown(value)])
}

export function LiveChannelCard({ images = false, client = api }) {
  const [state, setState] = useState({ loading: true, tap: null, error: '' })
  const load = useCallback(() => {
    setState((s) => ({ ...s, loading: true }))
    return client.channelFeed(0)
      .then((reply) => setState({ loading: false, tap: latestTap(reply?.events, { images }), error: '' }))
      .catch((err) => setState({ loading: false, tap: null, error: err?.message || String(err) }))
  }, [client, images])
  useEffect(() => { load() }, [load])
  const badge = state.tap ? routeBadge(state.tap.frame.route) : null
  return (
    <section className="rng-section rng-live-channel" aria-label={images ? 'Latest image taken through the deception channel' : 'Latest deception channel frame'}>
      <h3>
        {images ? 'Latest image through the channel' : 'Live channel frame'}{' '}
        {badge ? <span className={`c-route-badge ${badge.className}`}>{badge.label}</span> : null}
        <button type="button" className="rng-btn" onClick={load} disabled={state.loading}>{state.loading ? 'Reading…' : 'Refresh'}</button>
      </h3>
      {state.error ? <p className="rng-muted" role="alert">{state.error}</p> : null}
      {!state.error && !state.loading && !state.tap ? (
        <p className="rng-muted">{images
          ? 'No image has left through the channel yet. Run the golden-path-shadow replay: after Shadow, org-chart.png and payroll.png come back here with their real tap fields.'
          : 'No channel frame yet. Run the golden-path-shadow replay and the tap’s real fields for the newest frame appear here.'}</p>
      ) : null}
      {state.tap ? (
        <>
          <dl className="rng-kv">{tapRows(state.tap).map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd><code className="rng-wrap">{value}</code></dd></Fragment>)}</dl>
          <p className="rng-muted">From <code>graph_channel/tap.py</code>, event {state.tap.frame.event_id} ({state.tap.frame.kind}), session {state.tap.frame.session_id}. The key is shown only as its fingerprint, SHA-256(key)[0..7].</p>
        </>
      ) : null}
    </section>
  )
}
