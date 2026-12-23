// Measured results as dots on one shared line per row. Each method has its own shape, so colour is never the only
// difference, and every number is also there as text.
import './dot-rows.css'

const percent = (v) => `${(v * 100).toFixed(0)}%`
const words = (name) => name.replace(/([a-z])([A-Z][a-z])/g, '$1 $2')

/** marks: [key, label, shape]. rows: { id, name, note, last, lastNote, values: { key: 0…1 } }. The bar joins the two `joins`. */
function DotRows({ caption, first, last, marks, joins, rows, max, tone = 'forecast' }) {
  const at = (v) => (Math.min(v, max) / max) * 100
  const spoken = (r) => marks.map(([key, label]) => `${label} ${percent(r.values[key])}`).join(', ')
  return (
    <div className={`dot-rows is-${tone}`}>
      <table>
        <caption>{caption}</caption>
        <thead><tr><th scope="col">{first}</th><td><ul className="dot-rows-key" aria-hidden="true">{marks.map(([key, label, shape]) => <li key={key}><i className={`is-${shape}`} />{label}</li>)}</ul></td><th scope="col">{last}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} title={spoken(r)}>
            <th scope="row">{r.name}{r.note && <small>{r.note}</small>}</th>
            <td>
              <span className="dot-rows-line" aria-hidden="true">
                <u style={{ left: `${at(r.values[joins[0]])}%`, width: `${Math.max(0, at(r.values[joins[1]]) - at(r.values[joins[0]]))}%` }} />
                {marks.map(([key, , shape]) => <i key={key} className={`is-${shape}`} style={{ left: `${at(r.values[key])}%` }} />)}
              </span>
              <span className="sr-only">{spoken(r)}</span>
            </td>
            <td>{r.last}{r.lastNote && <small>{r.lastNote}</small>}</td>
          </tr>
        ))}</tbody>
        <tfoot aria-hidden="true"><tr><td /><td><span className="dot-rows-scale"><span>0%</span><span>{percent(max / 2)}</span><span>{percent(max)}</span></span></td><td /></tr></tfoot>
      </table>
    </div>
  )
}

/** Precog's first guess on every network (lead-core/precog/results/fresh_attacks.json). */
export function FirstGuess({ networks }) {
  return <DotRows caption="How often the first guess is right, on new simulated attacks" first="Computers" last="Precog" max={0.7} joins={['rules', 'precog']}
    marks={[['chance', 'Guessing', 'triangle'], ['rules', 'Simple rules', 'ring'], ['precog', 'Precog', 'dot'], ['limit', 'Best possible', 'line']]}
    rows={networks.map((n) => ({ id: n.network, name: n.hosts, note: n.name, values: n, last: percent(n.precog), lastNote: `rules ${percent(n.rules)}` }))} />
}

/** One honest sentence about Precog against simple rules, worked out from the numbers. */
export function firstGuessVerdict(networks) {
  const clear = networks.filter((n) => n.lead_over_rules > 3 * n.lead_std_error)
  if (clear.length < networks.length) return `Precog is clearly better than simple rules on ${clear.length} of ${networks.length} networks.`
  const leads = networks.map((n) => n.lead_over_rules * 100)
  return `Precog's first guess beats simple rules on every network, by ${Math.min(...leads).toFixed(1)} to ${Math.max(...leads).toFixed(1)} points. Each time that is more than three times the possible error.`
}

const shownLevel = (report) => report.levels.find((level) => level.allowed_false_alarms === report.shown_level)

/** Attack types a detector was never shown (detect/offline_model/results/anomaly_report.json). */
export function NewAttacks({ report }) {
  const level = shownLevel(report)
  return <DotRows caption="How much of an attack type it never saw is found" first="Attack type" last="Anomaly" max={1} tone="detected" joins={['trained', 'anomaly']}
    marks={[['trained', 'Trained detector', 'ring'], ['anomaly', 'Anomaly detector', 'dot']]}
    rows={Object.entries(level.found).map(([name, r]) => ({ id: name, name: words(name), values: { trained: report.trained_detector_found[name], anomaly: r.mean }, last: percent(r.mean), lastNote: percent(r.min) === percent(r.max) ? '' : `${percent(r.min)} to ${percent(r.max)}` }))} />
}

const average = (level) => Object.values(level.found).reduce((sum, r) => sum + r.mean, 0) / Object.keys(level.found).length

/** What a stricter alarm level would cost. */
export function stricterLevel(report) {
  const strict = report.levels.find((level) => level.allowed_false_alarms === 0.02)
  return `With false alarms held to ${percent(strict.allowed_false_alarms)}, it finds ${percent(average(strict))} of these attacks on average instead of ${percent(average(shownLevel(report)))}.`
}

export function newAttacksVerdict(report) {
  const level = shownLevel(report)
  const found = Object.entries(level.found).sort((a, b) => b[1].mean - a[1].mean)
  const [worst, r] = found[found.length - 1]
  const good = found.filter(([, x]) => x.mean >= 0.5).length
  return `Learning only what normal traffic looks like finds most of ${good} of ${found.length} attack types that the trained detector misses. The price is a false alarm on ${(level.false_alarms.mean * 100).toFixed(0)}% of normal traffic, and it still finds only ${percent(r.mean)} of ${words(worst)} traffic.`
}
