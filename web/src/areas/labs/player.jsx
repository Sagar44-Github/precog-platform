// A 3D stage that explains something in steps: the stage, and under it play, one button per step, back and next. While it
// plays it moves on by itself; the arrow keys work everywhere in it except in text fields.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Glyph } from '../console/range/hud/bits.jsx'
import { reducedMotion, useLabStage } from './parts.jsx'

const READING_TIME = 2600 // after a step's animation ends, before the story moves on by itself

/**
 * `prepare(stage)` hands the data to the stage: for every new stage (also after a theme change) and when `data` changes.
 * Nothing moves before there is data.
 */
export function useStory({ load, label, count, data, prepare }) {
  const { ref, stage, failed } = useLabStage(load, { label })
  const frame = useRef(null)
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(() => !reducedMotion()) // with reduced motion nothing moves on by itself
  const now = useRef({})
  now.current = { step, playing, prepare }

  const show = useCallback((next, { play } = {}) => {
    setStep(next)
    if (play !== undefined) setPlaying(play)
    stage?.goto(next)
  }, [stage])

  useEffect(() => {
    if (!stage || !data) return undefined
    now.current.prepare(stage)
    stage.goto(now.current.step)
    let timer = null
    const off = stage.engine.on('step-end', (ended) => {
      if (!now.current.playing || ended !== now.current.step) return
      timer = window.setTimeout(() => {
        if (!now.current.playing || ended !== now.current.step) return
        if (ended >= count - 1) { setPlaying(false); return }
        setStep(ended + 1)
        stage.goto(ended + 1)
      }, READING_TIME)
    })
    return () => { off(); window.clearTimeout(timer) }
  }, [stage, data, count])

  const toggle = () => { if (playing) setPlaying(false); else show(step >= count - 1 ? 0 : step, { play: true }) }
  function onKeyDown(event) {
    if (event.target.closest('input, textarea, select')) return
    const next = step + ({ ArrowRight: 1, ArrowLeft: -1 }[event.key] || 0)
    if (next === step || next < 0 || next >= count) return
    event.preventDefault()
    show(next, { play: false })
  }
  return { ref, frame, stage, failed, step, playing, show, toggle, onKeyDown, ready: Boolean(stage && data) }
}

/** `flat` stands in for the 3D view where the browser cannot show it. */
export function StoryStage({ story, flat }) {
  const { ref, frame, stage, failed } = story
  const fullscreen = () => (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen?.())
  return (
    <div className="lab-stage" data-state={failed ? 'flat' : stage ? 'ready' : 'loading'}>
      <div className="lab-stage-3d" ref={ref} />
      {failed ? <div className="lab-stage-flat">{flat}</div> : null}
      {!failed && typeof document !== 'undefined' && document.fullscreenEnabled ? <button type="button" className="lab-btn is-floating" onClick={fullscreen}><Glyph name="expand" />Full screen</button> : null}
    </div>
  )
}

export function StoryPlayer({ story, steps }) {
  const { step, playing, show, toggle, ready } = story
  const last = steps.length - 1
  return (
    <div className="lab-player">
      <button type="button" className="lab-btn is-primary" onClick={toggle} disabled={!ready}><Glyph name={playing ? 'pause' : 'play'} />{playing ? 'Pause' : step >= last ? 'Play again' : 'Play'}</button>
      <ol className="lab-steps">
        {steps.map((s, i) => (
          <li key={s.id} className={i < step ? 'is-done' : i === step ? 'is-now' : ''}>
            <button type="button" aria-current={i === step ? 'step' : undefined} onClick={() => show(i, { play: false })}><b>{i + 1}</b><span>{s.name}</span></button>
          </li>
        ))}
      </ol>
      <button type="button" className="lab-btn" onClick={() => show(step - 1, { play: false })} disabled={step === 0}>Back</button>
      <button type="button" className="lab-btn" onClick={() => show(step + 1, { play: false })} disabled={step === last}>Next</button>
    </div>
  )
}
