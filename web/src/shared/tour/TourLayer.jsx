// The tour overlay: a spotlight on the target, a popover beside it (step counter, Back/Next, Skip on every step,
// "Do it for me" on do steps), Esc to skip, focus kept in the popover, step changes announced, repositioned as the
// page moves. Mounted once in the app shell so a tour can cross pages; progress lives in localStorage.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { markActive, markDone, markSkipped, pickSpot, placePopover, readingMs, readProgress, shouldAutoStart, spotlightRect, tourRegistry, writeProgress, WELCOME } from './engine.js'
import { TOURS_BY_ID } from './tours.js'
import './tour.css'

const resolve = (value, h) => (typeof value === 'function' ? (h ? value(h) : null) : value)
const NO_SPOT = { rect: null, note: null, fallback: false }
const sameRect = (a, b) => (!a && !b) || (a && b && Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1)

/**
 * Hidden from the user although it has a size: inside the tour, folded away in a closed <details> (outside its
 * summary), or under content-visibility: hidden (how Chrome folds a closed <details>).
 */
function hiddenFromUser(e) {
  if (e.closest('.tour-layer')) return true
  const closed = e.closest('details:not([open])')
  if (closed && !closed.querySelector(':scope > summary')?.contains(e)) return true
  return typeof e.checkVisibility === 'function' && !e.checkVisibility()
}

/** Partly outside the window: the tour scrolls such a target into view once per step and spot (never an empty spotlight). */
function offScreen(r) {
  return r.top < 0 || r.left < 0 || r.top + r.height > window.innerHeight || r.left + r.width > window.innerWidth
}

/** The target's rectangle on screen (with its element, for scrolling), or null. */
function targetRect(target, h) {
  if (!target) return null
  if (typeof target === 'object') {
    // A node on the 3D map; null until the network is there.
    const p = target.host ? h?.screenPoint?.(target.host) : null
    if (!p || p.visible === false) return null
    return { left: p.x - 40, top: p.y - 46, width: 80, height: 80 }
  }
  if (typeof target !== 'string') return null
  for (const sel of target.split(',').map((s) => s.trim())) {
    let found = null
    try { found = [...document.querySelectorAll(sel)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !hiddenFromUser(e) }) } catch { found = null }
    if (found) { const r = found.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, el: found } }
  }
  return null
}

export default function TourLayer() {
  const navigate = useNavigate()
  const location = useLocation()
  const [progress, setProgressState] = useState(readProgress)
  // A stored position resumes only on its own page (a reload); see the step effect.
  const [run, setRun] = useState(() => (readProgress().active ? { ...readProgress().active, fresh: false, resumed: true } : null))
  const reached = useRef(null) // the step whose page the tour has reached; leaving it afterwards closes the tour
  const [hooks, setHooks] = useState(tourRegistry.hooks)
  const [spot, setSpot] = useState(NO_SPOT)
  const [status, setStatus] = useState('idle') // do steps: waiting | working | done
  const [prepared, setPrepared] = useState(false)
  const [grace, setGrace] = useState(false) // the missing-target note waits a moment for pages to render
  const graceRef = useRef(false)
  graceRef.current = grace
  const scrolled = useRef(null) // the step and spot last scrolled into view
  const popRef = useRef(null)
  const headRef = useRef(null)
  const [popSize, setPopSize] = useState({ width: 360, height: 200 })
  const ctx = useRef({ since: 0 })
  const tour = run ? TOURS_BY_ID[run.id] : null
  const step = tour?.steps[run.index] || null
  const route = step ? (step.route || tour.route || '/console') : null
  const onRoute = route ? location.pathname === route || location.pathname === route.replace(/\/$/, '') : false
  const needsHooks = Boolean(step && route === '/console')
  const ready = !needsHooks || Boolean(hooks?.ready?.())

  // While something is loading (the console, a page, the sandbox), look again a few times a second.
  const [, setBeat] = useState(0)
  const waiting = Boolean(hooks && !hooks.ready?.()) || Boolean(run && (!onRoute || !ready || (run.fresh && !prepared)))
  useEffect(() => {
    if (!waiting && (run || !hooks)) return undefined
    const id = setInterval(() => setBeat((b) => (b + 1) % 1000), 400)
    return () => clearInterval(id)
  }, [waiting, run, hooks])
  if (typeof window !== 'undefined') window.__precogTour = { run, status, ready, onRoute, prepared, hooks: Boolean(hooks) }

  const setProgress = useCallback((next) => { writeProgress(next); setProgressState(next); tourRegistry.changed?.() }, [])

  // The console registers its hooks; the Tours menu asks for tours through the registry.
  useEffect(() => {
    const sync = () => {
      setHooks(tourRegistry.hooks)
      const req = tourRegistry.takeRequest()
      if (req && TOURS_BY_ID[req.id]) { setRun({ id: req.id, index: 0, fresh: true }); setPrepared(false) }
      setProgressState(readProgress())
    }
    const off = tourRegistry.subscribe(sync)
    sync() // the console may have registered before this effect ran (child effects run first)
    return off
  }, [])

  // First visit: the welcome tour starts on its own in the live console (?tours=off turns that off).
  const consoleReady = Boolean(hooks?.ready?.())
  useEffect(() => {
    if (run || !consoleReady || location.pathname !== '/console') return
    if (new URLSearchParams(location.search).get('tours') === 'off') return
    if (shouldAutoStart(readProgress())) { setRun({ id: WELCOME, index: 0, fresh: true }); setPrepared(false) }
  }, [consoleReady, run, location.pathname, location.search])

  // Keep the stored position current so a reload or a page change resumes the tour.
  useEffect(() => {
    if (!run) { document.documentElement.removeAttribute('data-tour'); return }
    document.documentElement.setAttribute('data-tour', 'on')
    setProgress(markActive(readProgress(), run.id, run.index))
  }, [run?.id, run?.index]) // eslint-disable-line react-hooks/exhaustive-deps

  const finish = useCallback((how) => {
    hooks?.clearScene?.()
    if (run) setProgress(how === 'done' ? markDone(readProgress(), run.id) : markSkipped(readProgress(), run.id))
    setRun(null)
    setStatus('idle')
    setSpot(NO_SPOT)
  }, [run, hooks, setProgress])

  // Enter a step: go to its page, prepare the tour once, set the step up, drive the scene.
  useEffect(() => {
    if (!step) return undefined
    const key = `${run.id}:${run.index}`
    if (onRoute) reached.current = key
    else if (reached.current === key || run.resumed) {
      // The user went somewhere else (or reloaded another page): close the tour quietly, never pull them back.
      hooks?.clearScene?.()
      const p = readProgress()
      setProgress(run.id === WELCOME ? markSkipped(p, WELCOME) : { ...p, active: null })
      setRun(null)
      return undefined
    } else { navigate(route); return undefined }
    if (run.resumed) { setRun((r) => (r ? { ...r, resumed: false } : r)); return undefined }
    if (!ready) return undefined
    let alive = true
    ;(async () => {
      const h = needsHooks ? hooks : null
      if (run.fresh && !prepared) {
        setStatus('working')
        try { await tour.prepare?.(h) } catch { /* the step still shows */ }
        if (!alive) return
        setPrepared(true)
        setRun((r) => (r ? { ...r, fresh: false } : r))
        return
      }
      try { step.prepare?.(h) } catch { /* optional */ }
      setGrace(false)
      setTimeout(() => { if (alive) setGrace(true) }, 1500)
      ctx.current = { since: h?.lastSeq?.() ?? 0 }
      h?.clearScene?.()
      try {
        const scene = step.scene || {}
        const focus = resolve(scene.focus, h)
        const pulse = resolve(scene.pulse, h)
        const arrow = resolve(scene.arrow, h)
        if (focus) h?.focus?.(focus)
        if (pulse) h?.pulse?.(pulse)
        if (arrow?.[0] && arrow?.[1]) h?.arrow?.(arrow[0], arrow[1])
      } catch { /* the scene is decoration; the step still works */ }
      let doneAlready = false
      try { doneAlready = step.kind === 'do' && step.waitFor(h, ctx.current) } catch { doneAlready = false }
      setStatus(step.kind === 'do' ? (doneAlready ? 'done' : 'waiting') : 'idle')
      requestAnimationFrame(() => headRef.current?.focus({ preventScroll: true }))
    })()
    return () => { alive = false }
  }, [run?.id, run?.index, run?.fresh, run?.resumed, onRoute, ready, prepared]) // eslint-disable-line react-hooks/exhaustive-deps

  // Do steps: watch for the real action.
  useEffect(() => {
    if (!step || step.kind !== 'do' || status !== 'waiting') return undefined
    const id = setInterval(() => { try { if (step.waitFor(hooks, ctx.current)) setStatus('done') } catch { /* keep waiting */ } }, 300)
    return () => clearInterval(id)
  }, [step, status, hooks])

  const go = useCallback((delta) => {
    if (!run) return
    const next = run.index + delta
    if (next >= tour.steps.length) { finish('done'); return }
    if (next < 0) return
    setStatus('idle')
    setRun({ ...run, index: next })
  }, [run, tour, finish])

  const doIt = useCallback(async () => {
    if (!step?.doIt || status === 'working') return
    setStatus('working')
    try { await step.doIt(hooks) } catch { /* reported by the console */ }
    setStatus(step.waitFor(hooks, ctx.current) ? 'done' : 'waiting')
  }, [step, status, hooks])

  // A finished do step moves on by itself after a short pause.
  useEffect(() => {
    if (status !== 'done' || !run) return undefined
    const t = setTimeout(() => go(1), progress.presenter ? 1600 : 1100)
    return () => clearTimeout(t)
  }, [status, run?.index]) // eslint-disable-line react-hooks/exhaustive-deps

  // Presenter mode: read steps advance after their reading time; do steps run themselves.
  useEffect(() => {
    if (!progress.presenter || !step || !ready || !onRoute || (run?.fresh && !prepared)) return undefined
    if (step.kind === 'do' && status === 'waiting') { const t = setTimeout(doIt, 2200); return () => clearTimeout(t) }
    if (step.kind !== 'do' && status === 'idle') { const t = setTimeout(() => go(1), readingMs(step.text)); return () => clearTimeout(t) }
    return undefined
  }, [progress.presenter, step, status, ready, onRoute, prepared, run?.fresh, doIt, go])

  // Follow the target as the page and the camera move.
  useEffect(() => {
    if (!step) return undefined
    const tick = () => {
      let next = NO_SPOT
      try { next = pickSpot(step, (target) => targetRect(resolve(target, needsHooks ? hooks : null), hooks)) } catch { next = NO_SPOT }
      setSpot((old) => (old.fallback === next.fallback && old.note === next.note && sameRect(old.rect, next.rect) ? old : next))
      // A fallback is shown (and scrolled to) only after the grace period, like the note that goes with it.
      const shown = next.rect?.el && (!next.fallback || graceRef.current)
      const key = `${run?.id}:${run?.index}:${next.fallback ? next.note : ''}`
      if (shown && offScreen(next.rect) && scrolled.current !== key) {
        scrolled.current = key
        try { next.rect.el.scrollIntoView({ block: 'nearest', inline: 'nearest' }) } catch { /* the spot follows on the next tick */ }
      }
      const el = popRef.current
      if (el) setPopSize((s) => (Math.abs(s.width - el.offsetWidth) < 1 && Math.abs(s.height - el.offsetHeight) < 1 ? s : { width: el.offsetWidth, height: el.offsetHeight }))
    }
    tick()
    const id = setInterval(tick, 120)
    window.addEventListener('resize', tick)
    return () => { clearInterval(id); window.removeEventListener('resize', tick) }
  }, [step, hooks, needsHooks, run?.id, run?.index])

  // Esc skips; Tab stays inside the popover.
  useEffect(() => {
    if (!run) return undefined
    const onKey = (e) => {
      // Another dialog (a confirmation, the help) keeps its own keys.
      if (document.querySelector('[aria-modal="true"], .rng-dialog')) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish('skip'); return }
      if (e.key !== 'Tab' || !popRef.current) return
      const items = [...popRef.current.querySelectorAll('button:not(:disabled), [href], [tabindex="0"]')]
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      const inside = popRef.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [run, finish])

  useLayoutEffect(() => () => document.documentElement.removeAttribute('data-tour'), [])

  if (!run || !tour || !step) return null
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const waitingForPage = !onRoute || !ready || (run.fresh && !prepared)
  const isLast = run.index === tour.steps.length - 1
  // A fallback (for example the replay's Start control) waits for the grace period, so a target that is still
  // rendering is not preceded by a flash on the fallback.
  const rect = spot.rect && (!spot.fallback || grace) ? spot.rect : null
  const hole = spotlightRect(rect, viewport)
  const pos = placePopover(hole, popSize, viewport)
  const missing = !rect && step.target && !waitingForPage && grace ? (step.missing || 'This part is not on screen right now.') : null
  const note = rect && spot.fallback && !waitingForPage ? spot.note : missing
  const titleId = 'tour-step-title'
  return (
    <div className={`tour-layer ${progress.presenter ? 'is-presenter' : ''}`}>
      {hole ? <div className="tour-spot" style={{ left: hole.left, top: hole.top, width: hole.width, height: hole.height }} aria-hidden="true" /> : <div className="tour-dim" aria-hidden="true" />}
      <section ref={popRef} className={`tour-pop side-${pos.side}`} style={{ top: pos.top, left: pos.left }} role="dialog" aria-modal="false" aria-labelledby={titleId} aria-describedby="tour-step-text">
        <p className="tour-eyebrow">{tour.title.toUpperCase()} · STEP {run.index + 1} OF {tour.steps.length} · SIMULATION</p>
        <div className="tour-bar" role="progressbar" aria-label="Tour progress" aria-valuemin={1} aria-valuemax={tour.steps.length} aria-valuenow={run.index + 1}><span style={{ width: `${((run.index + 1) / tour.steps.length) * 100}%` }} /></div>
        <h2 id={titleId} ref={headRef} tabIndex={-1}>{step.title}</h2>
        <p id="tour-step-text">{waitingForPage ? 'Getting the simulation ready…' : step.text}</p>
        {note ? <p className={`tour-note${spot.fallback && rect ? ' is-fallback' : ''}`}>{note}</p> : null}
        {step.kind === 'do' && !waitingForPage ? (
          <p className={`tour-status is-${status}`} role="status">{status === 'done' ? 'Done. Moving on.' : status === 'working' ? 'Working on it…' : 'Waiting for you to do it.'}</p>
        ) : null}
        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={() => finish('skip')}>Skip tour</button>
          <span className="tour-fill" />
          <button type="button" onClick={() => go(-1)} disabled={run.index === 0 || status === 'working'}>Back</button>
          {step.kind === 'do' && status !== 'done' ? <button type="button" onClick={doIt} disabled={status === 'working' || waitingForPage}>Do it for me</button> : null}
          <button type="button" className="tour-next" onClick={() => go(1)} disabled={waitingForPage || (step.kind === 'do' && status !== 'done')}>{isLast ? 'Finish' : 'Next'}</button>
        </div>
      </section>
      <div className="tour-live" aria-live="polite">{`${tour.title} tour, step ${run.index + 1} of ${tour.steps.length}: ${step.title}`}</div>
    </div>
  )
}
