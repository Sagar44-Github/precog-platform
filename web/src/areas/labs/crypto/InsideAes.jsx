// Inside AES: one block through the 14 rounds in 3D, how one bit spreads, the equations and the benchmark for the report.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { copyText, download, fmt, Glyph, Tex } from '../../console/range/hud/bits.jsx'
import { benchmarkCsv, equationsLatex } from '../../console/range/logic/exporters.js'
import { LineChart } from '../charts.jsx'
import { Intro, NumbersTable, Problem, ScrollBox, useLabStage, useTask } from '../parts.jsx'
import { humanBytes, OPERATIONS, statesOf, traceSteps } from './logic.js'

const loadStage = () => import('./AesStage.js').then((m) => m.AesStage)
const SIZES = [16, 256, 1024, 4096, 16384, 65536]

function Matrix({ matrix }) {
  if (!matrix) return null
  return <table className="lab-bytes" aria-label="The 16 bytes of the block"><tbody>{matrix.map((row, r) => <tr key={r} className="is-cipher">{row.map((v, c) => <td key={c}>{v.toString(16).padStart(2, '0')}</td>)}</tr>)}</tbody></table>
}

export default function InsideAes() {
  const [text, setText] = useState('Meet me at the north gate at 9.')
  const [trace, setTrace] = useState(null)
  const [spread, setSpread] = useState(null)
  const [bench, setBench] = useState(null)
  const [copied, setCopied] = useState('')
  const [index, setIndex] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const task = useTask()
  const { ref, stage, failed } = useLabStage(loadStage, { label: 'One 16-byte block on its way through AES, in 3D' })
  const now = useRef({})
  now.current = { index, playing }
  const steps = useMemo(() => traceSteps(trace), [trace])
  const states = useMemo(() => statesOf(trace), [trace])

  const load = useCallback((message) => task.run('encrypt', async () => {
    const made = await api.cryptoEncrypt(message)
    setTrace(made)
    setIndex(-1)
    setSpread((await api.cryptoTamper(made.trace_id, [0])).avalanche)
  }), [task.run]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load('Meet me at the north gate at 9.') }, [load])

  const show = useCallback((next, play) => {
    setIndex(next)
    if (play !== undefined) setPlaying(play)
    stage?.goto(next)
  }, [stage])
  useEffect(() => {
    if (!stage || !trace) return undefined
    stage.setTrace(trace)
    stage.goto(now.current.index)
    let timer = null
    const off = stage.engine.on('step-end', (ended) => {
      if (!now.current.playing || ended !== now.current.index) return
      timer = window.setTimeout(() => {
        if (!now.current.playing || ended !== now.current.index) return
        if (ended >= steps.length - 1) { setPlaying(false); return }
        setIndex(ended + 1)
        stage.goto(ended + 1)
      }, 260)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [stage, trace, steps])

  const step = steps[index]
  const about = step ? OPERATIONS[step.op] : { title: 'The block AES starts from', text: 'In counter mode AES never touches the message. It encrypts this counter block, and the result is the key stream.' }
  const benchmark = () => task.run('bench', async () => setBench(await api.cryptoBenchmark(SIZES, 40)))
  const copy = async () => setCopied(await copyText(equationsLatex(trace.equations)) ? 'Copied' : 'The browser did not allow copying')

  return (
    <>
      <section className="lab-tour">
        <div className="lab-stage" data-state={failed ? 'flat' : stage ? 'ready' : 'loading'}>
          <div className="lab-stage-3d" ref={ref} />
          {failed ? <div className="lab-stage-flat"><Matrix matrix={states[index + 1]} /></div> : null}
        </div>
        <div className="lab-player">
          <button type="button" className="lab-btn is-primary" onClick={() => (playing ? setPlaying(false) : show(index >= steps.length - 1 ? 0 : index + 1, true))} disabled={!stage || !steps.length}><Glyph name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : 'Play the rounds'}</button>
          <input type="range" min={-1} max={Math.max(0, steps.length - 1)} value={index} onChange={(e) => show(Number(e.target.value), false)} aria-label="Position in the 14 rounds" aria-valuetext={step ? `Round ${step.round}, ${step.op}` : 'Start'} />
          <button type="button" className="lab-btn" onClick={() => show(index - 1, false)} disabled={index < 0}>Back</button>
          <button type="button" className="lab-btn" onClick={() => show(index + 1, false)} disabled={index >= steps.length - 1}>Next</button>
        </div>
        <div className="lab-tour-body">
          <section className="lab-explain" aria-live="polite">
            <h3>{about.title}</h3>
            <p className="lab-method">{step ? `Round ${step.round} of 14, ${step.op}` : 'Before round 0'}</p>
            <p>{about.text}</p>
            {step?.roundKey ? <p className="lab-why">Round key {step.round} has the fingerprint <code>{step.roundKey}</code>. Its bytes are the key itself, so they are never sent to the browser.</p> : null}
          </section>
          <section className="lab-values"><h4>The block now</h4><Matrix matrix={states[index + 1]} /></section>
          <form className="lab-controls" onSubmit={(e) => { e.preventDefault(); load(text) }}>
            <h4>Another message, another key</h4>
            <label className="lab-field"><span>Message</span><input value={text} maxLength={2000} onChange={(e) => setText(e.target.value)} /></label>
            <button type="submit" className="lab-btn" disabled={!text.trim() || Boolean(task.busy)}>{task.busy === 'encrypt' ? 'Encrypting…' : 'Encrypt and trace again'}</button>
            <Problem>{task.error}</Problem>
          </form>
        </div>
      </section>

      {spread ? (
        <section className="lab-section">
          <Intro title="One bit changes everything">Two blocks that differ in a single bit go through the same rounds. After two rounds about half of the 128 bits are different, which is what chance would give.</Intro>
          <LineChart label="Bits that differ after each round" deps={[trace?.trace_id]} height={240} max={128} x={spread.per_round_diffusion.map((r) => r.round)} xTitle="Round" yTitle="Bits that differ, of 128" series={[{ id: 'bits', name: 'Bits that differ', slot: 1, values: spread.per_round_diffusion.map((r) => r.differing_bits) }]} />
        </section>
      ) : null}

      {trace ? (
        <section className="lab-section">
          <Intro title="The same thing as equations">With the numbers of this message filled in.</Intro>
          <div className="lab-row">
            <button type="button" className="lab-btn" onClick={copy}>Copy as LaTeX</button>
            <button type="button" className="lab-btn" onClick={() => download(`precog-crypto-${trace.trace_id}.json`, JSON.stringify(trace, null, 2))}><Glyph name="load" />Save the full trace</button>
            <span role="status" className="lab-muted">{copied}</span>
          </div>
          <div className="lab-equations">{trace.equations.map((e) => <ScrollBox key={e.id} label={e.title}><h4>{e.title}</h4><Tex>{e.symbolic}</Tex><Tex>{e.numeric}</Tex></ScrollBox>)}</div>
        </section>
      ) : null}

      <section className="lab-section">
        <Intro title="Benchmark for the report">Encrypts messages of six sizes 40 times each with this project&#8217;s own channel code, and gives you the table.</Intro>
        <div className="lab-row">
          <button type="button" className="lab-btn is-primary" onClick={benchmark} disabled={Boolean(task.busy)}>{task.busy === 'bench' ? 'Measuring…' : 'Run the benchmark'}</button>
          {bench ? <button type="button" className="lab-btn" onClick={() => download('precog-crypto-benchmark.csv', benchmarkCsv(bench), 'text/csv')}><Glyph name="load" />CSV</button> : null}
          {bench ? <button type="button" className="lab-btn" onClick={() => download('precog-crypto-benchmark.json', JSON.stringify(bench, null, 2))}><Glyph name="load" />JSON</button> : null}
        </div>
        {bench ? (
          <>
            <p className="lab-muted">Agreeing on a key (two X25519 key pairs and HKDF): {fmt(bench.handshake_ms.mean, 3)} ms, give or take {fmt(bench.handshake_ms.std, 3)}, over {bench.handshake_ms.runs} runs.</p>
            <LineChart label="Encryption speed of the project's channel by message size" deps={[bench.measured_at]} height={240} x={bench.rows.map((r) => humanBytes(r.bytes))} xTitle="Message size" yTitle="MB per second" series={[{ id: 'speed', name: 'MB per second', slot: 1, values: bench.rows.map((r) => r.throughput_mb_s) }]} format={(v) => Math.round(v * 10) / 10} />
            <NumbersTable title="Show the times" head={['Message size', 'Encrypt, ms', 'Give or take', 'Decrypt, ms', 'Randomness, bits per byte']} rows={bench.rows.map((r) => [humanBytes(r.bytes), fmt(r.encrypt_ms.mean, 4), fmt(r.encrypt_ms.std, 4), fmt(r.decrypt_ms.mean, 4), fmt(r.ciphertext_entropy, 3)])} />
          </>
        ) : null}
      </section>
    </>
  )
}
