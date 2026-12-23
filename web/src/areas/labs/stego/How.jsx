// How hiding works: six steps in 3D with the real pixels of a picture and the first letter of your message, then the four
// methods next to each other with the same message.
import { useCallback, useEffect, useState } from 'react'
import { api } from '../../../shared/api.js'
import { Facts, Field, Intro, Problem, ScrollBox, useTask } from '../parts.jsx'
import { StoryPlayer, StoryStage, useStory } from '../player.jsx'
import { EXAMPLE, NextLink, PicturePicker } from './bench.jsx'
import { FIRST_PIXEL, FIRST_VALUE, HOW_STEPS, letterRows, SPOTS, WAYS } from './howSteps.js'
import { bytesOf, count, METHOD_NAMES, needsPassword } from './logic.js'
import { Bits, Changes } from './Viewer.jsx'

const loadStage = () => import('./BitStage.js').then((m) => m.BitStage)

/** Hides the message row by row and collects the exact pixels that the story shows. */
async function makeExample(sample, text) {
  const item = await api.stegoHide({ sample, text, method: 'row' })
  const spot = SPOTS[sample] || [Math.floor(item.width / 2), Math.floor(item.height / 2)]
  const [piece, row] = await Promise.all([api.stegoPixels(item.id, ...spot), api.stegoPixels(item.id, FIRST_PIXEL - 5, 0)])
  const code = new TextEncoder().encode(text)[0]
  return { item, spot, piece, row, code, letter: code < 128 ? text[0] : `the first byte of ${[...text][0]}`, rows: letterRows(row, code) }
}

function LetterTable({ example }) {
  return (
    <ScrollBox label="The nine numbers of three pixels">
      <table className="lab-table lab-bit-table lab-letter" aria-label="The nine numbers of three pixels, before and after">
        <thead><tr><th scope="col">Pixel</th><th scope="col">Before</th><th scope="col">Message</th><th scope="col">After</th></tr></thead>
        <tbody>
          {example.rows.map((r) => (
            <tr key={`${r.pixel}-${r.colour}`}>
              <th scope="row">{r.pixel} {r.colour.toLowerCase()}</th>
              <td><b>{r.before}</b><Bits value={r.before} compare={r.before} /></td>
              <td>{r.bit === null ? <span className="lab-muted">length</span> : <code>{r.bit}</code>}</td>
              <td className={r.before !== r.after ? 'is-changed' : ''}><b>{r.after}</b><Bits value={r.after} compare={r.before} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  )
}

function Story({ onExample }) {
  const [sample, setSample] = useState(EXAMPLE.sample)
  const [text, setText] = useState(EXAMPLE.text)
  const [example, setExample] = useState(null)
  const task = useTask()
  const { run } = task
  const story = useStory({
    load: loadStage, label: 'A letter being hidden in three pixels of a picture, in 3D', count: HOW_STEPS.length, data: example,
    prepare: (stage) => {
      const { item, piece, spot, row, code } = example
      const url = (view) => api.stegoViewUrl(item.id, view, 768)
      stage.setExample({ piece, spot, row, column: FIRST_PIXEL - row.x, code, first: FIRST_VALUE, before: url('before'), after: url('after'), changes: url('changes'), width: item.width, height: item.height, share: ((item.packed_bytes + 8) * 8) / 3 / item.width })
    },
  })
  const { step, show } = story

  const start = useCallback(async (name, message) => {
    const made = await run('hide', () => makeExample(name, message))
    if (made) { setExample(made); onExample({ sample: name, text: message, item: made.item }) }
    return made
  }, [run, onExample])
  useEffect(() => { start(EXAMPLE.sample, EXAMPLE.text) }, [start])
  const again = async (name) => { setSample(name); if (text.trim() && await start(name, text)) show(0, { play: true }) }

  const current = HOW_STEPS[step]
  const size = bytesOf(text)
  return (
    <div className="lab-tour" ref={story.frame} onKeyDown={story.onKeyDown}>
      <StoryStage story={story} flat={<><p>This browser cannot show the 3D view, so here are the same numbers as a table.</p>{example ? <LetterTable example={example} /> : null}</>} />
      <StoryPlayer story={story} steps={HOW_STEPS} />
      <div className="lab-tour-body">
        <section className="lab-explain" aria-live="polite">
          <h3>{step + 1}. {current.title}</h3>
          <p>{current.text}</p>
          <p className="lab-why">{current.why}</p>
        </section>
        <section className="lab-values" aria-label="Real values of this picture">
          <h4>Real values of this picture</h4>
          {example ? <Facts rows={current.facts(example)} /> : <p className="lab-muted">{task.busy ? 'Working…' : ''}</p>}
          {example && step === 4 && !story.failed ? <LetterTable example={example} /> : null}
        </section>
        <form className="lab-controls" onSubmit={(e) => { e.preventDefault(); again(sample) }}>
          <h4>Try it with your own message</h4>
          <PicturePicker value={sample} onPick={again} disabled={Boolean(task.busy)} />
          <Field label="Message"><textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <button type="submit" className="lab-btn is-primary" disabled={Boolean(task.busy) || !text.trim() || size > 8000}>{task.busy ? 'Hiding…' : 'Hide this message'}</button>
          <Problem>{task.error}</Problem>
        </form>
      </div>
    </div>
  )
}

function Ways({ example }) {
  const [made, setMade] = useState({})
  const [error, setError] = useState('')
  useEffect(() => {
    if (!example) return undefined
    let alive = true
    setMade({ row: example.item })
    setError('')
    ;(async () => {
      for (const { id } of WAYS.slice(1)) {
        try {
          const item = await api.stegoHide({ sample: example.sample, text: example.text, method: id, password: needsPassword(id) ? EXAMPLE.password : null })
          if (!alive) return
          setMade((old) => ({ ...old, [id]: item }))
        } catch (err) { if (!alive) return; setMade((old) => ({ ...old, [id]: { problem: err.message } })) }
      }
    })().catch((err) => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [example])
  return (
    <section className="lab-section">
      <Intro title="Four ways to choose the place">The same message, hidden in four ways. Everything that changed is marked in red.</Intro>
      <Problem>{error}</Problem>
      <div className="lab-ways">
        {WAYS.map((way) => {
          const item = made[way.id]
          return (
            <article key={way.id} className="lab-card lab-way">
              <div className="lab-way-picture">{item?.id ? <Changes item={item} size={640} /> : null}</div>
              <h4>{METHOD_NAMES[way.id]}</h4>
              <p>{way.text}</p>
              <p className="lab-muted">{way.but}</p>
              {item?.id ? <Facts rows={[['Holds', `${count(item.room)} bytes`], ['Numbers that changed', `${count(item.quality.changed_values)}, by at most ${item.quality.largest_change}`]]} /> : <p className="lab-muted">{item?.problem || 'Hiding…'}</p>}
            </article>
          )
        })}
      </div>
      <div className="lab-row"><NextLink to="detect">See who notices</NextLink><NextLink to="survive">See what destroys it</NextLink></div>
    </section>
  )
}

export default function How() {
  const [example, setExample] = useState(null)
  return <><Story onExample={setExample} /><Ways example={example} /></>
}
