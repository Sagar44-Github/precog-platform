// The same message hidden in four ways, then damaged in seventeen: what can still be read?
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Field, Intro, Problem, ScrollBox } from '../parts.jsx'
import { EXAMPLE, NextLink, PicturePicker } from './bench.jsx'
import { bytesOf, METHOD_NAMES, percent } from './logic.js'

const METHODS = Object.keys(METHOD_NAMES)

/** Why it failed or how close it was, in a few words. */
function detail(result) {
  if (result.read) return result.corrected_bits_pct > 0 ? `after repairing ${result.corrected_bits_pct}% of the bits` : 'every bit right'
  if (typeof result.bits_kept === 'number') return result.bits_kept < 0.56 ? 'no better than guessing' : `${percent(result.bits_kept)} of the bits still right`
  return result.corrected_bits_pct === undefined && result.score === undefined ? 'the bits have moved' : 'too damaged to repair'
}

export default function Survive() {
  const [picture, setPicture] = useState({ sample: 'tower', file: null })
  const [text, setText] = useState(EXAMPLE.text.slice(0, 38))
  const [trial, setTrial] = useState(null)
  const [results, setResults] = useState({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const turn = useRef(0)

  const start = useCallback(async (source, message) => {
    const mine = turn.current += 1
    const current = () => mine === turn.current
    setBusy('start')
    setError('')
    setResults({})
    try {
      const made = await api.stegoTrial({ ...(source.file ? { carrier: source.file } : { sample: source.sample }), text: message })
      if (!current()) return
      setTrial(made)
      for (const test of made.tests) {
        setBusy(test.id)
        const reply = await api.stegoSurvive(made.id, test.id)
        if (!current()) return
        setResults((old) => ({ ...old, [test.id]: reply }))
      }
    } catch (err) { if (current()) setError(err.message) }
    if (current()) setBusy('')
  }, [])

  useEffect(() => {
    const turns = turn
    start({ sample: 'tower' }, EXAMPLE.text.slice(0, 38))
    return () => { turns.current += 1 }
  }, [start])

  const choose = (next) => { setPicture(next); start(next, text) }
  const done = Object.values(results)
  const size = bytesOf(text)
  return (
    <section className="lab-section">
      <Intro title="Does it survive?">One message, hidden in four ways. Then every picture is damaged as it would be on its way through the internet, and the reader tries again.</Intro>
      <div className="lab-work is-form-first">
        <form className="lab-panel" onSubmit={(e) => { e.preventDefault(); start(picture, text) }}>
          <PicturePicker value={picture.sample} file={picture.file} onPick={(sample) => choose({ sample, file: null })} onFile={(file) => choose({ file })} disabled={busy === 'start'} />
          <Field label="Message" note={size > 120 ? 'Longer messages survive less: the same bits are repeated less often.' : `${size} of at most 300 bytes`}><textarea rows={2} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <button type="submit" className="lab-btn is-primary" disabled={busy === 'start' || !size || size > 300}>{busy ? 'Start again' : 'Run the test again'}</button>
          <Problem>{error}</Problem>
          <div className="lab-tally" aria-live="polite">
            {METHODS.map((m) => { const read = done.filter((r) => r.results[m]?.read).length; return <div key={m}><b>{read}</b><span>of {done.length}<small>{METHOD_NAMES[m]}</small></span></div> })}
          </div>
          <p className="lab-muted">The last-bit methods lose everything as soon as one value in two changes. The JPEG-safe method writes into the part of the picture that JPEG keeps, repeats the message across the picture and repairs wrong bits.</p>
          <NextLink to="how">How that works</NextLink>
        </form>
        <ScrollBox label="What can still be read after each kind of damage">
          <table className="lab-table lab-matrix">
            <thead><tr><th scope="col">Damage</th>{METHODS.map((m) => <th key={m} scope="col">{METHOD_NAMES[m]}</th>)}</tr></thead>
            <tbody>
              {(trial?.tests || []).map((t) => {
                const r = results[t.id]
                return (
                  <tr key={t.id} data-running={busy === t.id || undefined}>
                    <th scope="row"><span className="lab-damage">{r ? <img src={`data:image/jpeg;base64,${r.preview}`} alt="" /> : <i />}<span>{t.name}{r ? <small>{r.size[0]} by {r.size[1]} pixels</small> : null}</span></span></th>
                    {METHODS.map((m) => {
                      const a = r?.results[m]
                      if (!r) return <td key={m} className="lab-muted">{busy === t.id ? '…' : ''}</td>
                      if (!a) return <td key={m} className="lab-muted">did not fit</td>
                      return <td key={m}><span className={`lab-level is-${a.read ? 'clear' : 'found'}`}><Glyph name={a.read ? 'check' : 'close'} /><span><b>{a.read ? 'Read' : 'Lost'}</b><small>{detail(a)}</small></span></span></td>
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ScrollBox>
      </div>
    </section>
  )
}
