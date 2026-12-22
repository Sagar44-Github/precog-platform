// Simple mode pieces: the "Your goal" banner, the short next-step action bar, glossary terms and the legend.
// Everything here is a simulation; the copy says so and stays calm.
import { Fragment } from 'react'
import { Glyph } from './bits.jsx'
import { GLOSSARY, goalFor, LEGEND, UI_MODES } from '../logic/simple.js'

const TERM_RE = new RegExp(`\\b(${Object.keys(GLOSSARY).sort((a, b) => b.length - a.length).map((t) => t.replace(/ /g, '\\s')).join('|')})\\b`, 'gi')

/** A glossary word: dotted underline, definition on hover and on keyboard focus. */
export function Term({ term, children }) {
  const def = GLOSSARY[term.toLowerCase()]
  if (!def) return children ?? term
  return <dfn className="rng-term" tabIndex={0} title={def} data-tip={def} aria-description={def}>{children ?? term}</dfn>
}

/** Wraps the glossary words in plain text with Term (first mention of each term only). */
export function withTerms(text) {
  if (!text) return text
  const seen = new Set()
  const out = []
  let last = 0
  for (const m of text.matchAll(TERM_RE)) {
    const key = m[1].toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(text.slice(last, m.index), <Term key={m.index} term={key}>{m[1]}</Term>)
    last = m.index + m[1].length
  }
  out.push(text.slice(last))
  return out.map((part, i) => (typeof part === 'string' ? <Fragment key={`t${i}`}>{part}</Fragment> : part))
}

/** Replaces the map heading in Simple mode. */
export function GoalBanner({ session, network, recommendation }) {
  const goal = goalFor(session, network)
  return (
    <div className="c-map-heading rng-map-heading rng-goal">
      <div>
        <header>
          <span className="c-eyebrow">Your goal · simulation</span>
          <h1>{goal.title}</h1>
        </header>
        <div>
          <p>{withTerms(goal.text)}</p>
          {recommendation ? <p className="rng-goal-next"><Glyph name="arrow" size={16} /> {withTerms(recommendation.why)}</p> : null}
        </div>
      </div>
    </div>
  )
}

/** The short contextual action list (Simple mode): the suggested action first, each disabled one says why. */
export function ActionBar({ actions, busy, onRun, onAdvanced, children }) {
  return (
    <nav className="rng-tools rng-actionbar" aria-label="Suggested actions">
      <h3 className="rng-actionbar-title">Next step</h3>
      {actions.length ? actions.map((a) => (
        <div key={a.id} className={`rng-next ${a.recommended ? 'is-recommended' : ''}`}>
          <button type="button" className={`rng-tool side-${a.side} ${a.recommended ? 'is-recommended' : ''}`} disabled={busy || !a.enabled}
            onClick={() => onRun(a)} aria-describedby={`rng-next-${a.id}`} title={a.enabled ? a.text : a.reason}>
            <Glyph name={a.glyph} size={16} /><span>{a.label}</span>
          </button>
          <small id={`rng-next-${a.id}`} className={a.enabled ? '' : 'is-why-not'}>{a.recommended ? <b>Suggested next step. </b> : null}{a.enabled ? (a.recommended ? '' : a.text) : a.reason}</small>
        </div>
      )) : <p className="rng-muted">Select a host on the map to see what you can do with it.</p>}
      <button type="button" className="rng-link" onClick={onAdvanced}>All actions (Advanced)</button>
      {children}
    </nav>
  )
}

/** Colour and shape legend plus the glossary, folded by default. */
export function Legend() {
  return (
    <details className="rng-legend">
      <summary>Legend and terms</summary>
      <ul>
        {LEGEND.map((l) => (
          <li key={l.id} title={l.text}><i className={`rng-swatch shape-${l.shape}`} style={{ '--sw': `var(${l.token})` }} aria-hidden="true" /><b>{l.label}</b><span>{l.text}</span></li>
        ))}
      </ul>
      <dl>
        {Object.entries(GLOSSARY).map(([term, def]) => <Fragment key={term}><dt>{term}</dt><dd>{def}</dd></Fragment>)}
      </dl>
    </details>
  )
}

/** Simple / Advanced switch for the top bar. */
export function UiToggle({ ui, onUi }) {
  return (
    <div className="rng-ui-toggle" role="group" aria-label="Interface">
      {UI_MODES.map((m) => (
        <button key={m.id} type="button" aria-pressed={ui === m.id} className={ui === m.id ? 'is-on' : ''} onClick={() => onUi(m.id)} title={m.text}>{m.label}</button>
      ))}
    </div>
  )
}
