// One picture, four ways to encrypt it, and how fast each one is.
import { useEffect, useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { LineChart } from '../charts.jsx'
import { Facts, FileDrop, Intro, Problem, useTask, Verdict } from '../parts.jsx'
import { humanBytes } from './logic.js'

const ABOUT = {
  ecb: { how: 'Every 16-byte block on its own, always with the same result.', use: 'Never use it for data with a pattern.' },
  cbc: { how: 'Every block is mixed with the one before it.', use: 'Hides the picture, but does not notice changes.' },
  gcm: { how: 'A counter makes a stream of bytes, and a tag seals it.', use: 'What this project\u2019s own channel uses.' },
  chacha: { how: 'The same idea without AES: a different stream, and a tag.', use: 'A good choice for phones without AES hardware.' },
}
/** Two in a hundred repeated blocks is where shapes start to show. */
const leaks = (mode) => mode.repeated_blocks / mode.blocks > 0.02
const share = (n, of) => `${n.toLocaleString('en')} of ${of.toLocaleString('en')}`

function ModeCard({ mode }) {
  const about = ABOUT[mode.id]
  const bad = leaks(mode)
  return (
    <article className="lab-card lab-mode" data-mode={mode.id}>
      <img src={`data:image/png;base64,${mode.png}`} alt={bad ? `The picture encrypted with ${mode.name}: its shapes can still be seen` : `The picture encrypted with ${mode.name}: coloured noise`} />
      <h4>{mode.name}</h4>
      <p>{about.how}</p>
      <Verdict good={!bad}>{bad ? 'You can still see the picture' : mode.id === 'ecb' ? 'Looks like noise here, but only because this photo never repeats a block' : 'Nothing of the picture is left'}</Verdict>
      <Verdict good={!mode.one_bit_changed.accepted}>{mode.one_bit_changed.accepted ? `A changed bit is accepted; ${mode.one_bit_changed.wrong_pixels} pixels come out wrong` : 'A changed bit is refused'}</Verdict>
      <Facts rows={[
        ['Blocks that repeat', share(mode.repeated_blocks, mode.blocks)],
        ['Likeness of neighbouring pixels', mode.neighbour_correlation.toFixed(3)],
        ['Randomness', `${mode.entropy.toFixed(3)} of 8 bits`],
        ['Same picture twice', mode.same_twice_percent > 99 ? 'gives the same result' : 'gives a new result'],
      ]} />
      <p className="lab-muted">{about.use}</p>
    </article>
  )
}

export default function Ciphers() {
  const [pictures, setPictures] = useState([])
  const [picked, setPicked] = useState('badge')
  const [result, setResult] = useState(null)
  const [speed, setSpeed] = useState(null)
  const task = useTask()
  const timing = useTask()

  const choose = (id) => { setPicked(id); return task.run('compare', async () => setResult(await api.cryptoCompare(id))) }
  const upload = (file) => { setPicked('own'); return task.run('compare', async () => setResult(await api.cryptoCompareUpload(file))) }
  const measure = () => timing.run('speed', async () => setSpeed(await api.cryptoSpeed()))
  useEffect(() => {
    api.labPictures().then((r) => setPictures(r.pictures)).catch(() => {})
    choose('badge')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      <section className="lab-section">
        <Intro title="One picture, four ciphers">The same picture is encrypted four times with a fresh key. A good cipher leaves nothing to see, and notices when somebody changes the result.</Intro>
        <div className="lab-pictures" role="group" aria-label="Choose a picture">
          {pictures.map((p) => (
            <button key={p.id} type="button" aria-pressed={picked === p.id} onClick={() => choose(p.id)} disabled={Boolean(task.busy)}>
              <img src={api.labPictureUrl(p.id, 160)} alt="" loading="lazy" /><span>{p.name}</span>
            </button>
          ))}
          <FileDrop compact label="Your own picture" note="up to 12 MB" accept="image/*" onFile={upload} disabled={Boolean(task.busy)} />
        </div>
        <Problem>{task.error}</Problem>
        <div className="lab-modes" aria-busy={Boolean(task.busy)}>
          {result ? (
            <>
              <article className="lab-card lab-mode is-original">
                <img src={`data:image/png;base64,${result.original.png}`} alt="The original picture" />
                <h4>Original</h4>
                <p>What goes in: {result.width} by {result.height} pixels, {humanBytes(result.bytes)} of colour values.</p>
                <Facts rows={[
                  ['Blocks that repeat', share(result.original.repeated_blocks, result.original.blocks)],
                  ['Likeness of neighbouring pixels', result.original.neighbour_correlation.toFixed(3)],
                  ['Randomness', `${result.original.entropy.toFixed(3)} of 8 bits`],
                  ['Key, as a fingerprint', result.key_fingerprint, true],
                ]} />
              </article>
              {result.modes.map((m) => <ModeCard key={m.id} mode={m} />)}
            </>
          ) : <p className="lab-muted">{task.busy ? 'Encrypting the picture four times…' : ''}</p>}
        </div>
      </section>

      <section className="lab-section">
        <Intro title="How fast is each one?">Safe does not have to mean slow. Most processors have instructions made for AES, which is why AES-GCM usually wins with long messages. Measured on this server when you press the button.</Intro>
        <div className="lab-row"><button type="button" className="lab-btn is-primary" onClick={measure} disabled={Boolean(timing.busy)}><Glyph name="play" />{timing.busy ? 'Measuring…' : speed ? 'Measure again' : 'Measure the speed'}</button></div>
        <Problem>{timing.error}</Problem>
        {speed ? (
          <LineChart
            label="Encryption speed by message size" deps={[speed.measured_at]} height={320} x={speed.rows.map((r) => humanBytes(r.bytes))} xTitle="Message size" yTitle="MB per second"
            series={speed.schemes.map((s, i) => ({ id: s.id, name: s.authenticated ? s.name : `${s.name} (no tag)`, slot: i + 1, values: speed.rows.map((r) => r[s.id]) }))}
            format={(v) => (v < 100 ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString('en')}
          />
        ) : null}
      </section>
    </>
  )
}
