// Read a hidden message back, from the picture made here or from any picture or sound.
import { useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Facts, Field, FileDrop, Intro, Problem, SaveButton, useBlobUrl, useTask, Verdict } from '../parts.jsx'
import { NextLink, useBench } from './bench.jsx'
import { count, METHOD_NAMES } from './logic.js'

const PICTURE = /\.(png|jpe?g|gif|webp|bmp)$/i
const how = (method) => (method === 'scatter' ? 'Scattered (plain or disguised, both read the same)' : METHOD_NAMES[method])

function Found({ answer }) {
  const { info, blob, text } = answer
  const preview = useBlobUrl(info.kind === 'file' && PICTURE.test(info.name) ? blob : null)
  return (
    <div className="lab-card is-with">
      <Verdict good>{info.kind === 'text' ? 'Found a message' : `Found a file: ${info.name}`}</Verdict>
      {info.kind === 'text' ? <p className="lab-quote">{text}</p> : null}
      {preview ? <img className="lab-found" src={preview} alt={`The hidden picture ${info.name}`} /> : null}
      <Facts className="is-wide" rows={[
        ['How it was hidden', how(info.method)],
        ['Size', `${count(info.bytes)} bytes`],
        ['Password', info.locked ? 'needed, and correct' : 'none was needed'],
        ['Time', info.ms ? `${count(info.ms)} ms` : 'under 1 ms'],
        info.robust ? ['Repaired bits', `${info.robust.corrected_bits_pct}%`] : null,
        info.robust && info.robust.size_factor !== 1 ? ['Size of the picture', `${Math.round(info.robust.size_factor * 100)}% of the original`] : null,
      ]} />
      {info.kind === 'file' ? <div className="lab-row"><SaveButton blob={blob} name={info.name}>Save the file</SaveButton></div> : null}
    </div>
  )
}

export default function Reveal() {
  const { item, password: used } = useBench()
  const [file, setFile] = useState(null)
  const [side, setSide] = useState('after')
  const [typed, setTyped] = useState(null)
  const [answer, setAnswer] = useState(null)
  const task = useTask()
  const password = typed ?? (file ? '' : used || '')
  const source = file ? { carrier: file } : { result: item?.id, side }

  const look = (fields, key) => {
    setAnswer(null)
    return task.run(key, async () => {
      const { blob, info } = await api.stegoReveal({ ...fields, password: password || null })
      setAnswer({ blob, info, text: info.kind === 'text' ? await blob.text() : '' })
    })
  }
  const pick = (next) => { setAnswer(null); setSide(next); setFile(null) }

  return (
    <section className="lab-section">
      <Intro title="Read it back">The reader gets only the picture and the password. It tries every method, and needs nothing from the original.</Intro>
      <form className="lab-work is-even" onSubmit={(e) => { e.preventDefault(); look(source, 'look') }}>
        <div className="lab-stack">
          <div className="lab-sources" role="group" aria-label="Where to look">
            {item?.kind === 'picture' ? ['after', 'before'].map((s) => (
              <button key={s} type="button" aria-pressed={!file && side === s} onClick={() => pick(s)}>
                <img src={api.stegoViewUrl(item.id, s, 480)} alt="" /><span>{s === 'after' ? 'The picture with the message' : 'The original picture'}</span>
              </button>
            )) : null}
          </div>
          <FileDrop label={file ? file.name : 'Look in your own picture or sound'} note={file ? `${count(file.size)} bytes. Press to choose another one` : 'A saved picture, a photo from a chat, or a WAV file'} accept="image/*,.wav" onFile={(f) => { setAnswer(null); setFile(f) }} />
        </div>
        <div className="lab-stack">
          <Field label="Password" note="Leave it empty if none was used."><input type="text" autoComplete="off" spellCheck={false} maxLength={128} value={password} onChange={(e) => setTyped(e.target.value)} /></Field>
          <div className="lab-row"><button type="submit" className="lab-btn is-primary" disabled={Boolean(task.busy) || (!file && !item)}><Glyph name="key" />{task.busy ? 'Looking…' : 'Look for a message'}</button></div>
          <Problem>{task.error}</Problem>
          {answer ? <Found answer={answer} /> : null}
          <div className="lab-row"><NextLink to="survive">What happens after JPEG or cropping?</NextLink></div>
        </div>
      </form>
    </section>
  )
}
