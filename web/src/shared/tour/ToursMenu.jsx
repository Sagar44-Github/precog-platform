// The help and tours menu under (?): every tour with a checkmark when finished, start or replay, presenter mode,
// reset progress, and the keyboard shortcuts.
import { useEffect, useRef, useState } from 'react'
import { readProgress, resetProgress, tourRegistry, writeProgress } from './engine.js'
import { TOURS } from './tours.js'
import './tour.css'

export default function ToursMenu({ open, onClose, onHelp, style }) {
  const [progress, setProgress] = useState(readProgress)
  const ref = useRef(null)
  useEffect(() => tourRegistry.subscribe(() => setProgress(readProgress())), [])
  useEffect(() => {
    if (!open) return undefined
    setProgress(readProgress())
    requestAnimationFrame(() => ref.current?.querySelector('button')?.focus())
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest?.('[aria-label="Help and tours"]')) onClose() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown) }
  }, [open, onClose])
  if (!open) return null
  const save = (next) => { writeProgress(next); setProgress(next); tourRegistry.changed() }
  return (
    <section ref={ref} className="tour-menu" role="dialog" aria-label="Help and tours" style={style}>
      <h2>Tours</h2>
      <p>Short guided walks through the simulation. Esc skips a tour at any step.</p>
      <ul>
        {TOURS.map((t) => {
          const done = progress.done.includes(t.id)
          return (
            <li key={t.id}>
              <span className="tour-check" aria-hidden="true">{done ? '✓' : ''}</span>
              <span><b>{t.title}</b>{done ? <span className="sr-only"> (finished)</span> : null}<small>{t.summary}</small></span>
              <button type="button" onClick={() => { onClose(); tourRegistry.start(t.id) }} aria-label={`${done ? 'Replay' : 'Start'} the ${t.title} tour`}>{done ? 'Replay' : 'Start'}</button>
            </li>
          )
        })}
      </ul>
      <label className="tour-menu-row"><span>Presenter mode: larger text, steps play by themselves</span>
        <input type="checkbox" checked={progress.presenter} onChange={(e) => save({ ...readProgress(), presenter: e.target.checked })} />
      </label>
      <div className="tour-menu-row">
        <button type="button" onClick={() => save(resetProgress(readProgress()))}>Reset tour progress</button>
        <button type="button" onClick={() => { onClose(); onHelp?.() }}>Keyboard shortcuts</button>
      </div>
    </section>
  )
}
