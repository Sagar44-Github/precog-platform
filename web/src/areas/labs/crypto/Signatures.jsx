// Sign a message, then edit it and watch the signature stop fitting.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Facts, Field, Intro, Problem, ScrollBox, useTask, Verdict } from '../parts.jsx'
import { shortHex } from './logic.js'

const ms = (v) => (v < 10 ? `${v.toFixed(2)} ms` : `${Math.round(v)} ms`)

export default function Signatures() {
  const [text, setText] = useState('Contain server-c. Signed by the analyst on duty.')
  const [signed, setSigned] = useState(null)
  const [check, setCheck] = useState(null)
  const [table, setTable] = useState(null)
  const task = useTask()
  const asked = useRef(0)

  const sign = (newKey = false) => task.run('sign', async () => {
    const made = await api.cryptoSign(text, newKey)
    setSigned({ ...made, text })
    setCheck({ valid: true, text })
  })
  useEffect(() => { sign() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // While you type, the server checks the old signature against the new text.
  useEffect(() => {
    if (!signed || !text) return undefined
    const n = ++asked.current
    const timer = window.setTimeout(() => {
      api.cryptoVerify(text, signed.signature, signed.public_key).then((reply) => { if (n === asked.current) setCheck({ ...reply, text }) }).catch(() => {})
    }, 160)
    return () => window.clearTimeout(timer)
  }, [text, signed])

  const compare = () => task.run('compare', async () => setTable((await api.cryptoSignatures()).rows))
  return (
    <>
      <section className="lab-section">
        <Intro title="Prove who wrote it">Encryption keeps a message secret. A signature does something else: anyone can check who wrote it and that not one letter has changed. Sign the message, then edit it.</Intro>
        <div className="lab-two">
          <div className="lab-stack">
            <Field label="Message"><textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <div className="lab-row">
              <button type="button" className="lab-btn is-primary" onClick={() => sign()} disabled={!text || Boolean(task.busy)}><Glyph name="check" />Sign this text</button>
              <button type="button" className="lab-btn" onClick={() => sign(true)} disabled={!text || Boolean(task.busy)}>Sign with a new key</button>
              {signed && signed.text !== text ? <button type="button" className="lab-btn" onClick={() => setText(signed.text)}>Put the signed text back</button> : null}
            </div>
            <Problem>{task.error}</Problem>
          </div>
          <div className="lab-stack" aria-live="polite">
            {signed && check ? (
              <>
                <Verdict good={check.valid}>{check.valid ? 'Valid: this is exactly what was signed' : 'Not valid: the text is not what was signed'}</Verdict>
                <Facts rows={[
                  ['Signature, 64 bytes', shortHex(signed.signature, 32), true],
                  ['Public key, for anyone who wants to check', shortHex(signed.public_key, 32), true],
                  ['Hash of the text now', shortHex(check.sha512 || signed.sha512, 32), true],
                  ['Time to sign', ms(signed.sign_ms)],
                ]} />
                <p className="lab-muted">{signed.used_in}</p>
              </>
            ) : null}
          </div>
        </div>
      </section>
      <section className="lab-section">
        <Intro title="Three kinds of signature">All three are equally hard to forge today. They differ in size and speed.</Intro>
        <div className="lab-row"><button type="button" className="lab-btn is-primary" onClick={compare} disabled={Boolean(task.busy)}>{task.busy === 'compare' ? 'Measuring…' : table ? 'Measure again' : 'Measure all three'}</button></div>
        {table ? (
          <ScrollBox label="Three kinds of signature">
            <table className="lab-table">
              <thead><tr><th scope="col">Kind</th><th scope="col">Public key</th><th scope="col">Signature</th><th scope="col">Make a key</th><th scope="col">Sign</th><th scope="col">Check</th></tr></thead>
              <tbody>{table.map((row) => <tr key={row.name}><th scope="row">{row.name}{row.name === 'Ed25519' ? ' (used in this project)' : ''}</th><td>{row.public_key_bytes} bytes</td><td>{row.signature_bytes} bytes</td><td>{ms(row.make_key_ms)}</td><td>{ms(row.sign_ms)}</td><td>{ms(row.verify_ms)}</td></tr>)}</tbody>
            </table>
          </ScrollBox>
        ) : null}
      </section>
    </>
  )
}
