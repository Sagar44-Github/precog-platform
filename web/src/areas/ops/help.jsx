// Help: the guided tours, how one attack goes from start to report, the shortcuts and the words used in the app.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { readProgress, tourRegistry } from '../../shared/tour/engine.js'
import { TOURS } from '../../shared/tour/tours.js'
import { PageFrame, PageHeader } from './shared.jsx'
import './help-about.css'

const STEPS = [
  ['Play a scenario', '/scenarios/replay', 'Choose golden-path-shadow and press Start. The attacker takes the first computer.'],
  ['Read the alerts', '/incidents/alerts', 'The detector marks the suspicious traffic, with a severity and a technique.'],
  ['Look at the forecast', '/forecasts', 'Precog ranks the computers the attacker is likely to try next.'],
  ['Respond', '/scenarios/replay', 'Shadow the likely target, then confirm. The attacker now talks to a decoy.'],
  ['See the result', '/scenarios/replay', 'The replay goes on and shows whether the forecast was right.'],
  ['Read the report', '/reports', 'The finished session: timeline, forecasts and responses.'],
]

const shortcuts = [
  ['Ctrl K', 'Search and open any page'],
  ['Escape', 'Close the search, a dialog or a tour'],
  ['Tab', 'Next control (Shift Tab: previous)'],
  ['Enter or Space', 'Use the selected control'],
]

const consoleKeys = [
  ['1 to 9', 'Attack the selected host: break in, scan, guess passwords, exploit, move, steal data, stay, encrypted channel, hide in a picture'],
  ['Shift and a letter', 'Defend: C contain, S shadow, X cut channel, Z isolate zone, R new keys, P patch, D decoy, I inspect'],
  ['Space', 'Next tick'],
  ['O V G T K', 'Camera: orbit, fly, follow the attacker, top-down, tour'],
  ['F', 'Go to the selected host'],
  ['L, P, ?', '2D map, screenshot, all shortcuts'],
  ['Right-click a host', 'Its actions'],
]

const glossary = [
  ['Attack path', 'The computers the attacker took, in order.'],
  ['Forecast', 'A ranked guess of the next computer the attacker will try, with a confidence for each.'],
  ['Shadow', 'Sends the attacker\u2019s traffic to a decoy copy. The attacker keeps the same session and notices nothing.'],
  ['Cut', 'Closes the attacker\u2019s channel and contains the computer.'],
  ['Contain', 'Takes a computer off the simulated network. It happens only after you confirm.'],
  ['Right first time', 'How often the attacker went to the forecast\u2019s first choice (also called precision at 1).'],
  ['Weak point', 'Invented for the demo and used to rank computers. Nothing is scanned.'],
  ['Crypto Lab', 'The real encryption code of the project, shown step by step and checked against a standard library.'],
  ['Stego Lab', 'Hides a message in a picture or a sound, tries to detect it, and tests what destroys it.'],
]

export default function HelpPage() {
  const [done, setDone] = useState(() => readProgress().done)
  useEffect(() => tourRegistry.subscribe(() => setDone(readProgress().done)), [])
  return (
    <PageFrame className="help-page">
      <PageHeader description="Everything here is a simulation: no real traffic is captured and no real computer is touched." />
      <section className="ops-card help-card">
        <h3>Guided tours</h3>
        <ul className="help-tours">
          {TOURS.map((tour) => (
            <li key={tour.id}>
              <span><b>{tour.title}</b>{done.includes(tour.id) && <em>Finished</em>}<small>{tour.summary}</small></span>
              <button type="button" className="ops-button ops-button-secondary" aria-label={`Start the ${tour.title} tour`} onClick={() => tourRegistry.start(tour.id)}>Start</button>
            </li>
          ))}
        </ul>
      </section>
      <section className="ops-card help-card">
        <h3>One attack, from start to report</h3>
        <ol className="help-steps">{STEPS.map(([title, to, text]) => <li key={title}><Link to={to}>{title}</Link><span>{text}</span></li>)}</ol>
      </section>
      <div className="help-columns">
        <section className="ops-card help-card">
          <h3>Keys in the live console</h3>
          <dl className="help-keys">{consoleKeys.map(([key, text]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{text}</dd></div>)}</dl>
        </section>
        <section className="ops-card help-card">
          <h3>Keys everywhere</h3>
          <dl className="help-keys">{shortcuts.map(([key, text]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{text}</dd></div>)}</dl>
        </section>
      </div>
      <section className="ops-card help-card">
        <h3>Words used here</h3>
        <dl className="help-words">{glossary.map(([word, text]) => <div key={word}><dt>{word}</dt><dd>{text}</dd></div>)}</dl>
      </section>
    </PageFrame>
  )
}
