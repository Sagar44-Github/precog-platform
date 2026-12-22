// The guided tour: one message, six steps, in 3D, with the real values of that message next to it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { LiveChannelCard } from './LiveChannel.jsx'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Choice, Facts, Field, Problem, reducedMotion, ScrollBox, Switch, useLabStage, useTask, Verdict } from '../parts.jsx'
import { alteredByte, openFacts, TOUR_STEPS } from './steps.js'

const loadStage = () => import('./JourneyStage.js').then((m) => m.JourneyStage)
const READING_TIME = 2600 // after a step's animation ends, before the tour moves on by itself
const DEFAULT_MESSAGE = 'Meet me at the north gate at 9.'

/** The first bytes as plain tiles: the picture for browsers without 3D, and the detail behind the 3D one. */
function ByteRows({ trace, altered }) {
  const rows = useMemo(() => {
    const take = (hex) => (String(hex || '').match(/../g) || []).slice(0, 16)
    return { plain: take(trace?.plaintext_hex), stream: take(trace?.aes?.blocks?.[0]?.keystream), cipher: take(trace?.ciphertext) }
  }, [trace])
  if (!trace) return null
  const show = (hex) => { const code = parseInt(hex, 16); return code >= 32 && code < 127 ? String.fromCharCode(code) : hex }
  return (
    <ScrollBox label="The first bytes of the message">
      <table className="lab-bytes" aria-label="The first bytes of the message">
        <tbody>
          <tr className="is-plain"><th scope="row">Message</th>{rows.plain.map((b, i) => <td key={i}>{show(b)}</td>)}</tr>
          <tr className="is-key"><th scope="row">Key stream</th>{rows.stream.slice(0, rows.plain.length).map((b, i) => <td key={i}>{b}</td>)}</tr>
          <tr className="is-cipher"><th scope="row">Sent</th>{rows.cipher.map((b, i) => <td key={i} className={i === altered ? 'is-bad' : ''}>{i === altered ? (parseInt(b, 16) ^ 1).toString(16).padStart(2, '0') : b}</td>)}</tr>
        </tbody>
      </table>
    </ScrollBox>
  )
}

export default function Tour() {
  const [draft, setDraft] = useState(DEFAULT_MESSAGE)
  const [keys, setKeys] = useState('fresh')
  const [trace, setTrace] = useState(null)
  const [answer, setAnswer] = useState({ decrypted: null, tampered: null })
  const [tamper, setTamper] = useState(false)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(() => !reducedMotion()) // with reduced motion nothing moves on by itself
  const task = useTask()
  const { ref, stage, failed } = useLabStage(loadStage, { label: 'One message being encrypted, sent and opened, in 3D' })
  const frame = useRef(null)
  const now = useRef({})
  now.current = { step, playing, tamper }

  const show = useCallback((next, { play } = {}) => {
    setStep(next)
    if (play !== undefined) setPlaying(play)
    stage?.goto(next)
  }, [stage])

  const start = useCallback((text, mode) => task.run('encrypt', async () => {
    const made = await api.cryptoEncrypt(text, mode === 'same' ? { seed: 'demo' } : {})
    const [decrypted, tampered] = await Promise.all([api.cryptoDecrypt(made.trace_id), api.cryptoTamper(made.trace_id, [alteredByte(made).bit])])
    setTrace(made)
    setAnswer({ decrypted, tampered })
    return made
  }), [task.run]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { start(DEFAULT_MESSAGE, 'fresh') }, [start])

  // The 3D stage follows the page: a new stage (after a theme change) picks up where the page is.
  useEffect(() => {
    if (!stage || !trace) return undefined
    stage.setTrace(trace)
    stage.setTampered(now.current.tamper)
    stage.goto(now.current.step)
    let timer = null
    const off = stage.engine.on('step-end', (ended) => {
      if (!now.current.playing || ended !== now.current.step) return
      timer = window.setTimeout(() => {
        if (!now.current.playing || ended !== now.current.step) return
        if (ended >= TOUR_STEPS.length - 1) { setPlaying(false); return }
        setStep(ended + 1)
        stage.goto(ended + 1)
      }, READING_TIME)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [stage, trace])

  function togglePlay() {
    if (playing) { setPlaying(false); return }
    show(step >= TOUR_STEPS.length - 1 ? 0 : step, { play: true })
  }

  function setChanged(on) {
    setTamper(on)
    stage?.setTampered(on)
    show(4, { play: true })
  }

  function onKeyDown(event) {
    if (event.target.closest('input, textarea, select')) return
    if (event.key === 'ArrowRight' && step < TOUR_STEPS.length - 1) { event.preventDefault(); show(step + 1, { play: false }) }
    if (event.key === 'ArrowLeft' && step > 0) { event.preventDefault(); show(step - 1, { play: false }) }
  }

  async function submit(event) {
    event.preventDefault()
    if (await start(draft, keys)) show(0, { play: true })
  }

  const current = TOUR_STEPS[step]
  const facts = trace ? (current.id === 'open' ? openFacts({ decrypted: answer.decrypted, tampered: tamper ? answer.tampered : null }) : current.facts(trace)) : []
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen?.())

  return (
    <div className="lab-tour" ref={frame} onKeyDown={onKeyDown}>
      <div className="lab-stage" data-state={failed ? 'flat' : stage ? 'ready' : 'loading'}>
        <div className="lab-stage-3d" ref={ref} />
        {failed ? <div className="lab-stage-flat"><p>This browser cannot show the 3D view, so here are the same bytes as a table.</p><ByteRows trace={trace} altered={tamper && step >= 4 ? alteredByte(trace).index : -1} /></div> : null}
        {!failed && typeof document !== 'undefined' && document.fullscreenEnabled ? <button type="button" className="lab-btn is-floating" onClick={fullscreen}><Glyph name="expand" />Full screen</button> : null}
      </div>

      <div className="lab-player">
        <button type="button" className="lab-btn is-primary" onClick={togglePlay} disabled={!trace || !stage}><Glyph name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : step >= TOUR_STEPS.length - 1 ? 'Play again' : 'Play'}</button>
        <ol className="lab-steps">
          {TOUR_STEPS.map((s, i) => (
            <li key={s.id} className={i < step ? 'is-done' : i === step ? 'is-now' : ''}>
              <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => show(i, { play: false })}><b>{i + 1}</b><span>{s.name}</span></button>
            </li>
          ))}
        </ol>
        <button type="button" className="lab-btn" onClick={() => show(step - 1, { play: false })} disabled={step === 0}>Back</button>
        <button type="button" className="lab-btn" onClick={() => show(step + 1, { play: false })} disabled={step === TOUR_STEPS.length - 1}>Next</button>
      </div>

      <div className="lab-tour-body">
        <section className="lab-explain" aria-live="polite">
          <h3>{step + 1}. {current.title}</h3>
          <p className="lab-method">{current.method}</p>
          <p>{current.text}</p>
          <p className="lab-why">{current.why}</p>
          {current.id === 'open' && trace ? (tamper
            ? <Verdict good={false}>Refused. One changed bit was enough, and Bob opened nothing.</Verdict>
            : <Verdict good>Opened. The message arrived exactly as it was sent.</Verdict>) : null}
        </section>
        <section className="lab-values" aria-label="Real values of this message">
          <h4>Real values of this message</h4>
          {trace ? <Facts rows={facts} /> : <p className="lab-muted">{task.busy ? 'Working…' : ''}</p>}
          {current.id === 'scramble' ? <ByteRows trace={trace} altered={-1} /> : null}
        </section>
        <form className="lab-controls" onSubmit={submit}>
          <h4>Try it with your own message</h4>
          <Field label="Message"><textarea rows={2} maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} /></Field>
          <Choice legend="Keys" value={keys} onChange={setKeys} options={[['fresh', 'New keys every time'], ['same', 'Repeatable, for a demo']]} />
          <button type="submit" className="lab-btn is-primary" disabled={Boolean(task.busy) || !draft.trim()}>{task.busy ? 'Encrypting…' : 'Encrypt this message'}</button>
          <Switch checked={tamper} onChange={setChanged} disabled={!trace}>Change one bit on the way</Switch>
          <Problem>{task.error}</Problem>
        </form>
      </div>

      <details className="lab-more">
        <summary>See the same thing on the simulated network</summary>
        <LiveChannelCard />
      </details>
    </div>
  )
}
