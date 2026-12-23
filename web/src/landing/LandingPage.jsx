// The public front page, told as a story while the page scrolls: one attack on the live console's own 3D network, then
// two things to try, the phone, what was measured, and who made it. One main button: open the console.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../shared/AuthContext.jsx'
import { SimulationBadge } from '../shared/components.jsx'
import { ThemeToggle, useTheme } from '../shared/theme-context.jsx'
import ThemeLogo from '../shared/ThemeLogo.jsx'
import data from './data.generated.json'
import { DEMO_STEPS } from './demoState.js'
import CryptoTry from './CryptoTry.jsx'
import Results from './Results.jsx'
import StegoTry from './StegoTry.jsx'
import './landing.css'

const CityStage = lazy(() => import('../three/CityStage.jsx'))
const CityPlan = lazy(() => import('./CityPlan.jsx'))
const FLAT_KEY = 'precog-landing-flat'
const NAV = [['how', 'How it works'], ['try', 'Try it'], ['phone', 'Phone'], ['results', 'Results'], ['team', 'Team']]
const COVERED = 0.42 // the share of the width the story text takes on a wide screen

function canDraw() {
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(context)
  } catch { return false }
}
function startsFlat() {
  if (typeof window === 'undefined') return true
  try { if (localStorage.getItem(FLAT_KEY)) return localStorage.getItem(FLAT_KEY) === '1' } catch { /* private mode */ }
  return Boolean(navigator.connection?.saveData) || !canDraw()
}

/** Which part of the story is on screen: the last one whose top has passed the reading line. */
function useStoryStep() {
  const parts = useRef([])
  const [step, setStep] = useState(0)
  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const line = window.innerHeight * (window.innerWidth > 900 ? 0.6 : 0.8)
      let now = 0
      parts.current.forEach((el, i) => { if (el && el.getBoundingClientRect().top < line) now = i })
      setStep(now)
    }
    const ask = () => { if (!frame) frame = window.requestAnimationFrame(measure) }
    measure()
    window.addEventListener('scroll', ask, { passive: true })
    window.addEventListener('resize', ask)
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener('scroll', ask); window.removeEventListener('resize', ask) }
  }, [])
  return [step, (i) => (el) => { parts.current[i] = el }]
}

function Forecast() {
  return (
    <ol className="ld-forecast" aria-label="The forecast">
      {data.forecast.candidates.map((c) => <li key={c.hostId}><span>{c.name}</span><b>{c.percent}%</b><i aria-hidden="true" style={{ width: `${c.percent}%` }} /></li>)}
    </ol>
  )
}

export default function LandingPage() {
  const { hash } = useLocation()
  const { username } = useAuth()
  const { theme } = useTheme()
  const [flat, setFlat] = useState(startsFlat)
  const [note, setNote] = useState('')
  const [step, part] = useStoryStep()

  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView() }, [hash])
  const choose = (next) => { setFlat(next); setNote(''); try { localStorage.setItem(FLAT_KEY, next ? '1' : '0') } catch { /* private mode */ } }
  const failed = useCallback(() => { setFlat(true); setNote('The 3D view could not start here, so the plan is shown.') }, [])
  const open = <Link className="ld-open" to={username ? '/console' : '/login'} state={username ? undefined : { from: '/console' }}>Open the console</Link>

  return (
    <div className="landing-page">
      <a className="ld-skip" href="#main-content">Skip to content</a>
      <header className="ld-header">
        <Link className="ld-brand" to="/" aria-label="Precog SOC home"><ThemeLogo className="ld-logo" /><b>Precog</b> SOC</Link>
        <nav aria-label="On this page">{NAV.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
        <SimulationBadge />
        <ThemeToggle className="ld-theme" />
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="ld-story" aria-labelledby="landing-title">
          <div className="ld-stage" data-step={DEMO_STEPS[step].id}>
            <Suspense fallback={null}>
              {flat ? <CityPlan step={step} /> : <CityStage key={theme} step={step} covered={COVERED} onFailure={failed} />}
            </Suspense>
            <div className="ld-stage-tools">
              {note ? <p role="status">{note}</p> : null}
              <button type="button" className="ld-link" onClick={() => choose(!flat)}>{flat ? 'Show it in 3D' : 'Show a flat plan'}</button>
            </div>
          </div>
          <div className="ld-track">
            <div className="ld-hero" ref={part(0)}>
              <h1 id="landing-title">See where the attacker goes next.</h1>
              <p>Precog SOC finds a break-in on a network, predicts which computer comes next, and lets you protect it first.</p>
              {open}
              <p className="ld-small">Everything shown here is a simulation, on a network of {data.simulation.hostsCount} made-up computers.</p>
            </div>
            <div id="how" className="ld-steps">
              <h2>How it works</h2>
              <ol>
                {DEMO_STEPS.slice(1).map((s, i) => (
                  <li key={s.id} ref={part(i + 1)} className={`is-${s.id}`} data-on={step === i + 1 || undefined}>
                    <div><h3>{s.title}</h3><p>{s.body}</p>{s.id === 'forecast' ? <Forecast /> : null}</div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section id="try" className="ld-part" aria-labelledby="try-title">
          <h2 id="try-title">Try it yourself</h2>
          <p className="ld-lead">The attacker in the console talks to a stolen computer in secret: encrypted, and sometimes hidden inside pictures. Both really work, right here.</p>
          <div className="ld-try"><h3>Lock a message</h3><CryptoTry /></div>
          <div className="ld-try"><h3>Hide a message in a picture</h3><StegoTry /></div>
          <p className="ld-more">The console has a whole lab for each: attacks on encryption that really run, files of any kind, sound, and programs that search for hidden data.</p>
        </section>

        <section id="phone" className="ld-part ld-phone" aria-labelledby="phone-title">
          <div>
            <h2 id="phone-title">The same alarm, in your pocket</h2>
            <p className="ld-lead">The phone app follows the same attack live. It installs from the browser, on Android and iPhone. The laptop attacks, the phone defends.</p>
            <ul>
              <li><b>Hear of it.</b> A notification when a computer is taken over, even while the app is closed.</li>
              <li><b>Know what comes next.</b> The three most likely targets, with their odds.</li>
              <li><b>Stop it.</b> Slide, then your fingerprint. A slip of the thumb does nothing.</li>
            </ul>
          </div>
          <div className="ld-phones">
            {[['home', 'The home screen during an attack'], ['forecast', 'The forecast with the three most likely targets'], ['confirm', 'Slide to confirm the response']].map(([name, alt]) => (
              <img key={name} src={`/app/landing/phone-${name}-${theme === 'light' ? 'light' : 'dark'}.webp`} width="390" height="844" alt={alt} loading="lazy" />
            ))}
          </div>
        </section>

        <section id="results" className="ld-part" aria-labelledby="results-title">
          <h2 id="results-title">What we measured</h2>
          <p className="ld-lead">Good and bad, with the limits written next to the numbers.</p>
          <Results />
        </section>

        <section id="team" className="ld-part" aria-labelledby="team-title">
          <h2 id="team-title">Who made it</h2>
          <p className="ld-lead">{data.credits.course}, {data.credits.institution}. Guide: {data.credits.guide}.</p>
          <ul className="ld-team">{data.credits.team.map((m) => <li key={m.name}><b>{m.name}</b><span>{m.role}</span></li>)}</ul>
          <div className="ld-end">{open}</div>
        </section>
      </main>

      <footer className="ld-footer">
        <p>Built with {data.attribution.nids} {data.attribution.attackgraph} {data.attribution.networkx} {data.attribution.three} {data.attribution.mitreNotice}</p>
      </footer>
    </div>
  )
}
