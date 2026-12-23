// What the sections of the Stego Lab share: the picture with a message in it, and the example it starts with.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { FileDrop, useTask } from '../parts.jsx'
import { count, LEVELS } from './logic.js'

export const STEGO_BASE = '/console/stego'
export const EXAMPLE = {
  sample: 'tower', file: null, kind: 'text', secret: null, method: 'row', password: 'lighthouse',
  text: 'Meet me at the old lighthouse at nine. Bring the plans for the north gate and come alone.',
}

const Bench = createContext(null)
export const useBench = () => useContext(Bench)

/** The form's values as the fields the server expects. */
export function fieldsOf(draft) {
  const locked = draft.method === 'scatter' || draft.method === 'gentle' || draft.locked
  return {
    ...(draft.file ? { carrier: draft.file } : { sample: draft.sample }),
    ...(draft.kind === 'file' ? { secret: draft.secret } : { text: draft.text }),
    method: draft.method,
    password: locked ? draft.password : null,
  }
}

export function BenchProvider({ children }) {
  const [draft, setDraft] = useState(EXAMPLE)
  const [item, setItem] = useState(null)
  const [password, setPassword] = useState(null)
  const task = useTask()
  const asked = useRef(0)
  const shown = useRef(null) // the form behind the picture on screen
  const restored = useRef(0)
  const { run } = task

  const hide = useCallback(async (next) => {
    const turn = asked.current += 1
    const fields = fieldsOf(next)
    const made = await run('hide', () => api.stegoHide(fields))
    if (!made || turn !== asked.current) return null // a newer request has overtaken this one
    shown.current = next
    setItem(made)
    setPassword(fields.password)
    return made
  }, [run])

  useEffect(() => { if (!asked.current) hide(EXAMPLE) }, [hide]) // the lab opens with an example, whichever section is first

  // The server keeps results in memory only. When one is gone (it was restarted, or many others came since), it is made again.
  const restore = useCallback(() => {
    if (!shown.current || Date.now() - restored.current < 10000) return
    restored.current = Date.now()
    hide(shown.current)
  }, [hide])

  const value = useMemo(() => ({ draft, setDraft, item, password, hide, restore, busy: Boolean(task.busy), error: task.error }), [draft, item, password, hide, restore, task.busy, task.error])
  return <Bench.Provider value={value}>{children}</Bench.Provider>
}

/** Things that stay the same while the page is open are asked for once. */
const known = {}
function useOnce(name, load, empty) {
  const [value, setValue] = useState(known[name] || empty)
  useEffect(() => { if (!known[name]) load().then((r) => { known[name] = r; setValue(r) }).catch(() => {}) }, [name]) // eslint-disable-line react-hooks/exhaustive-deps
  return value
}
export const usePictures = () => useOnce('pictures', () => api.labPictures().then((r) => r.pictures), [])
/** How large an own picture may be; a small server allows less. */
export function useSizeNote() {
  const limits = useOnce('limits', api.stegoMethods, null)
  return limits ? `Any photo, up to ${count(limits.max_pixels / 1e6)} million pixels` : 'Any photo'
}

/** Sample pictures as small tiles, and (with `onFile`) a place for your own. */
export function PicturePicker({ value, file, onPick, onFile, disabled, legend = 'Picture' }) {
  const pictures = usePictures()
  const note = useSizeNote()
  return (
    <div className="lab-stack">
      <div className="lab-pictures is-small" role="group" aria-label={legend}>
        {pictures.map((p) => (
          <button key={p.id} type="button" aria-pressed={!file && value === p.id} aria-label={p.name} title={p.name} onClick={() => onPick(p.id)} disabled={disabled}>
            <img src={api.labPictureUrl(p.id, 160)} alt="" loading="lazy" />
          </button>
        ))}
      </div>
      {onFile ? <FileDrop compact label={file ? file.name : 'Use your own picture'} note={file ? 'Press to choose another one' : note} accept="image/*" onFile={onFile} disabled={disabled} /> : null}
    </div>
  )
}

/** How a detector or a test answered: a sign, a word and a detail, so it never depends on colour alone. */
export function Level({ level, detail, word }) {
  const about = LEVELS[level]
  return <span className={`lab-level is-${level}`}><Glyph name={about.glyph} /><span><b>{word || about.word}</b>{detail ? <small>{detail}</small> : null}</span></span>
}

export function NextLink({ to, children }) {
  return <Link className="lab-next" to={`${STEGO_BASE}/${to}`}>{children}<Glyph name="arrowRight" /></Link>
}
