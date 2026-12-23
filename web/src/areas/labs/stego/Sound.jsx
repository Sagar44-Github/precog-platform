// The same idea in sound: every sample is a number too, and its last bit cannot be heard.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { useTheme } from '../../../shared/theme-context.jsx'
import { cssVar, Glyph } from '../../console/range/hud/bits.jsx'
import { Choice, Facts, Field, FileDrop, Intro, Problem, useTask, Verdict } from '../parts.jsx'
import { EXAMPLE, fieldsOf, NextLink } from './bench.jsx'
import { bytesOf, count, METHOD_NAMES, needsPassword, percent } from './logic.js'

const START = { ...EXAMPLE, sample: 'tune', method: 'scatter' }
const TRACKS = [['before', 'Before'], ['after', 'After, with the message'], ['changes', 'Only the difference, 8,192 times louder']]

/** One waveform. `at` (0 to 1) is the place that is being played. */
function Wave({ peaks, name, at }) {
  const ref = useRef(null)
  const { theme } = useTheme()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !peaks) return undefined
    const draw = () => {
      const scale = window.devicePixelRatio || 1
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      if (!w) return
      canvas.width = w * scale
      canvas.height = h * scale
      const g = canvas.getContext('2d')
      g.scale(scale, scale)
      const [low, high] = peaks
      const bars = Math.min(low.length, Math.floor(w / 3))
      const [quiet, played] = [cssVar('--ui-text-2', canvas), cssVar('--ui-accent', canvas)]
      for (let i = 0; i < bars; i += 1) {
        const from = Math.floor((i * low.length) / bars)
        const to = Math.max(from + 1, Math.floor(((i + 1) * low.length) / bars))
        const top = Math.max(...high.slice(from, to))
        const bottom = Math.min(...low.slice(from, to))
        g.fillStyle = i / bars < at ? played : quiet
        g.fillRect(i * (w / bars), h / 2 - top * (h / 2) - 0.5, Math.max(1, w / bars - 1), Math.max(1, (top - bottom) * (h / 2)))
      }
    }
    draw()
    const watcher = new ResizeObserver(draw)
    watcher.observe(canvas)
    return () => watcher.disconnect()
  }, [peaks, at, theme])
  return <canvas ref={ref} className="lab-wave" role="img" aria-label={`Waveform: ${name}`} />
}

export default function Sound() {
  const [draft, setDraft] = useState(START)
  const [item, setItem] = useState(null)
  const [playing, setPlaying] = useState('')
  const [at, setAt] = useState(0)
  const [read, setRead] = useState(null)
  const audio = useRef(null)
  const task = useTask()
  const reading = useTask()
  const { run } = task

  const hide = useCallback((next) => run('hide', async () => {
    const made = await api.stegoHide(fieldsOf(next))
    audio.current?.pause()
    setPlaying('')
    setRead(null)
    setItem({ ...made, password: fieldsOf(next).password })
  }), [run])
  useEffect(() => { hide(START) }, [hide])

  function play(track) {
    const player = audio.current
    if (playing === track) { player.pause(); return }
    player.src = api.stegoFileUrl(item.id, track)
    setAt(0)
    setPlaying(track)
    player.play().catch(() => setPlaying(''))
  }
  const change = (patch, now = false) => { const next = { ...draft, ...patch }; setDraft(next); if (now && (next.kind === 'text' ? next.text.trim() : next.secret)) hide(next) }
  const readBack = () => reading.run('read', async () => {
    const { blob, info } = await api.stegoReveal({ result: item.id, password: item.password })
    setRead(info.kind === 'text' ? `\u201c${await blob.text()}\u201d` : `the file ${info.name}, ${count(info.bytes)} bytes`)
  })
  const size = draft.kind === 'file' ? draft.secret?.size || 0 : bytesOf(draft.text)

  return (
    <section className="lab-section">
      <Intro title="Hide something in a sound">A sound is a long row of numbers, one for every moment. Changing the last bit of each number makes a noise far too quiet to hear.</Intro>
      <div className="lab-work">
        <div className="lab-stack">
          <audio ref={audio} preload="none" onTimeUpdate={(e) => setAt(e.currentTarget.currentTime / (e.currentTarget.duration || 1))} onEnded={() => { setPlaying(''); setAt(0) }} onPause={() => setPlaying('')} />
          {TRACKS.map(([track, name]) => (
            <div key={track} className="lab-track">
              <button type="button" className="lab-btn" onClick={() => play(track)} disabled={!item}><Glyph name={playing === track ? 'pause' : 'play'} />{playing === track ? 'Stop' : 'Play'}<span className="sr-only"> {name.toLowerCase()}</span></button>
              <div><span>{name}</span>{track === 'changes' ? <p className="lab-muted">{item ? `This is all that was added: a hiss ${item.quality.noise_db === null ? '' : `${Math.abs(item.quality.noise_db)} dB quieter than the sound`}.` : ''}</p> : <Wave peaks={item?.waves[track]} name={name} at={playing === track ? at : 0} />}</div>
            </div>
          ))}
          {item ? (
            <>
              <Verdict good>Nobody can hear the difference. {count(item.quality.changed_values)} of {count(item.samples * item.channels)} numbers changed, each by {item.quality.largest_change}.</Verdict>
              <Facts className="is-wide" rows={[
                ['Length', `${item.seconds.toFixed(1)} seconds`],
                ['Numbers per second', `${count(item.rate)}${item.channels > 1 ? `, ${item.channels} channels` : ''}`],
                ['Room', `${count(item.room)} bytes, ${percent(item.used_share)} used`],
              ]} />
              <div className="lab-row">
                <a className="lab-btn" href={api.stegoFileUrl(item.id)} download><Glyph name="load" />Save this sound</a>
                <button type="button" className="lab-btn" onClick={readBack} disabled={Boolean(reading.busy)}><Glyph name="key" />Read it back</button>
              </div>
              {read ? <Verdict good>Read back: {read}</Verdict> : null}
              <Problem>{reading.error}</Problem>
            </>
          ) : <p className="lab-muted">{task.busy ? 'Hiding the example message…' : ''}</p>}
        </div>
        <form className="lab-panel" onSubmit={(e) => { e.preventDefault(); hide(draft) }}>
          <FileDrop compact label={draft.file ? draft.file.name : 'Use your own sound'} note="A 16-bit WAV file. MP3 would lose the hidden bits" accept=".wav,audio/wav" onFile={(file) => change({ file }, true)} disabled={Boolean(task.busy)} />
          {draft.file ? <button type="button" className="lab-btn" onClick={() => change({ file: null }, true)}>Back to the sample tune</button> : null}
          <Choice legend="What to hide" value={draft.kind} onChange={(kind) => change({ kind })} options={[['text', 'A message'], ['file', 'Any file']]} />
          {draft.kind === 'text'
            ? <Field label="Message"><textarea rows={3} value={draft.text} onChange={(e) => change({ text: e.target.value })} /></Field>
            : <FileDrop compact label={draft.secret ? draft.secret.name : 'Choose the file to hide'} note={draft.secret ? `${count(draft.secret.size)} bytes` : 'Anything that fits'} onFile={(secret) => change({ secret })} />}
          <Choice legend="How to hide it" value={draft.method} onChange={(method) => change({ method }, true)} options={['row', 'scatter', 'gentle'].map((id) => [id, METHOD_NAMES[id]])} />
          {needsPassword(draft.method) ? <Field label="Password"><input type="text" autoComplete="off" spellCheck={false} minLength={4} maxLength={128} value={draft.password} onChange={(e) => change({ password: e.target.value })} /></Field> : null}
          <button type="submit" className="lab-btn is-primary" disabled={Boolean(task.busy) || !size || (needsPassword(draft.method) && draft.password.length < 4)}>{task.busy ? 'Hiding…' : 'Hide it'}</button>
          <Problem>{task.error}</Problem>
          <NextLink to="reveal">Read a saved sound</NextLink>
        </form>
      </div>
    </section>
  )
}
