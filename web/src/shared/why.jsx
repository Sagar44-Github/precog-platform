// "Why this computer?": the three reasons behind a forecast, as the model used them (precog_engine/choice.py, reasons()).
// 1.9 means 1.9 times the average computer the attacker could reach from here; the three multiplied give the forecast.
import { useState } from 'react'
import './why.css'

const WORDS = {
  ease: ['Easier to reach', 'Harder to reach', 'About as easy to reach'],
  value: ['More valuable', 'Less valuable', 'About as valuable'],
  earlier: ['Attacked more often from here', 'Attacked less often from here', 'Attacked about as often'],
}
const BECAUSE = { ease: 'it is easier to reach', value: 'it is more valuable', earlier: 'attackers went there more often before' }
const LARGEST = Math.log(8) // a bar is full at 8 times (or one eighth of) the average

/** The rows and the one-line answer. Pure, for the tests. */
export function whyOf(reasons) {
  const rows = Object.keys(WORDS).map((key) => {
    const factor = reasons[key]
    const side = factor >= 1.05 ? 0 : factor <= 0.95 ? 1 : 2
    return { key, factor, text: WORDS[key][side], up: side === 0, share: side === 2 ? 0 : Math.min(1, Math.abs(Math.log(Math.max(factor, 1e-6))) / LARGEST), shown: `×${factor >= 10 ? Math.round(factor) : factor.toFixed(1)}` }
  })
  const best = rows.filter((r) => r.up).sort((a, b) => b.factor - a.factor)
  const line = !best.length ? 'Nothing speaks for it more than for the others.'
    : `Mostly because ${BECAUSE[best[0].key]}${best[1] && best[1].factor > 1 + (best[0].factor - 1) * 0.5 ? `, and ${BECAUSE[best[1].key]}` : ''}.`
  return { rows, line }
}

export function WhyTarget({ forecast, name }) {
  const targets = forecast.targets.filter((t) => t.reasons)
  const [picked, setPicked] = useState(0)
  const target = targets[Math.min(picked, targets.length - 1)]
  if (!target) return null
  if (forecast.candidates === 1) return <p className="why-note">{name(target.host_id)} is the only computer in reach from here.</p>
  const { rows, line } = whyOf(target.reasons)
  return (
    <div className="why">
      <h3>Why {name(target.host_id)}?</h3>
      {targets.length > 1 ? <div className="why-pick" role="group" aria-label="Explain another target">{targets.map((t, i) => <button key={t.host_id} type="button" aria-pressed={t === target} aria-label={`#${t.rank} ${name(t.host_id)}`} onClick={() => setPicked(i)}>#{t.rank}</button>)}</div> : null}
      <p className="why-line">{line}</p>
      <ul>
        {rows.map((r) => (
          <li key={r.key}><span>{r.text}</span><b>{r.shown}</b>
            <i aria-hidden="true" data-up={r.up || undefined}><u style={{ inlineSize: `${r.share * 50}%` }} /></i></li>
        ))}
      </ul>
      <p className="why-note">Compared with the average of the {forecast.candidates} computers in reach. The three together make the forecast.</p>
    </div>
  )
}
