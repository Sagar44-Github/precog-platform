// "Try it", part one: the visitor's own message, really encrypted in the browser (seal.js), and what happens when one
// bit changes on the way.
import { useEffect, useRef, useState } from 'react'
import { canSeal, flipBit, hex, newKey, open, seal } from './seal.js'

const SHOWN = 48
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

function Bytes({ name, bytes, changed = -1, kind = '' }) {
  const shown = [...bytes.slice(0, SHOWN)]
  return (
    <div className={`ld-bytes ${kind}`}>
      <span>{name}<small>{count(bytes.length, 'byte')}</small></span>
      <div aria-hidden="true">
        {shown.map((b, i) => <i key={i} className={i === changed ? 'is-changed' : ''}>{hex([b])}</i>)}
        {bytes.length > SHOWN ? <em>and {bytes.length - SHOWN} more</em> : null}
      </div>
    </div>
  )
}

export default function CryptoTry() {
  const [message, setMessage] = useState('Meet me at the server room at nine.')
  const [broken, setBroken] = useState(false)
  const [view, setView] = useState(null)
  const lock = useRef(null)

  useEffect(() => {
    if (!canSeal()) return undefined
    let alive = true
    ;(async () => {
      lock.current ||= newKey()
      const { key, print } = await lock.current
      const frame = await seal(key, message)
      const at = Math.min(3, frame.body.length - 1)
      const sent = broken ? flipBit(frame, Math.max(0, at)) : frame
      const opened = await open(key, sent)
      if (alive) setView({ sent, print, opened, at: broken ? at : -1 })
    })()
    return () => { alive = false }
  }, [message, broken])

  if (!canSeal()) return <p className="ld-note">Your browser only encrypts on a secure address (https, or localhost), so this demo is off here.</p>
  const refused = view && view.opened === null
  return (
    <div className="ld-crypto">
      <div className="ld-crypto-end">
        <label htmlFor="ld-message">Your message</label>
        <textarea id="ld-message" rows={4} maxLength={160} value={message} onChange={(e) => setMessage(e.target.value)} />
      </div>
      <div className="ld-crypto-wire">
        <p>What travels over the network</p>
        {view ? <>
          <Bytes name="Used once" bytes={view.sent.nonce} />
          <Bytes name="Locked message" bytes={view.sent.body} changed={view.at} kind="is-body" />
          <Bytes name="Seal" bytes={view.sent.tag} />
        </> : null}
        <button type="button" className="ld-button" aria-pressed={broken} disabled={!message} onClick={() => setBroken((b) => !b)}>{broken ? 'Send it unchanged' : 'Change one bit on the way'}</button>
      </div>
      <div className={`ld-crypto-end ${refused ? 'is-refused' : ''}`} role="status">
        <p>{refused ? 'Refused' : 'What the receiver reads'}</p>
        {refused ? <span>The seal does not fit any more, so nothing is opened. Not even a part of the message.</span> : <blockquote>{view?.opened}</blockquote>}
      </div>
      <p className="ld-small">AES-256-GCM, done by your browser with a new random key{view ? <> (fingerprint <code>{view.print}</code>)</> : null}. Your message is not sent anywhere.</p>
    </div>
  )
}
