// What was measured, drawn from data.generated.json (built from the result files in the repository). The sentences are
// worked out from the numbers, so they stay true when the numbers change.
import data from './data.generated.json'
import { verdict } from './verdict.js'

const { evaluation, detection } = data
const RANGE = [40, 80]
const along = (v) => ((Math.min(RANGE[1], Math.max(RANGE[0], v)) - RANGE[0]) / (RANGE[1] - RANGE[0])) * 100

function Dots() {
  const right = Math.round(evaluation.top1.value * evaluation.heldOutForecasts)
  return (
    <figure className="ld-dots">
      <div aria-hidden="true">{Array.from({ length: evaluation.heldOutForecasts }, (_, i) => <i key={i} className={i < right ? 'is-right' : ''} />)}</div>
      <figcaption><b>{right} of {evaluation.heldOutForecasts}</b> next moves were named first (precision@1, held-out simulated attacks)</figcaption>
    </figure>
  )
}

function Methods() {
  const rows = [['Precog', evaluation.top1, 'is-ours'], ['Simple rules', evaluation.ruleBased, ''], ['Guessing', evaluation.uniform, '']]
  return (
    <table className="ld-methods">
      <caption>How often the first guess is right</caption>
      <thead className="sr-only"><tr><th scope="col">Method</th><th scope="col">Result with its possible error</th><th scope="col">Percent</th></tr></thead>
      <tbody>{rows.map(([name, r, kind]) => (
        <tr key={name} className={kind}>
          <th scope="row">{name}</th>
          <td><span className="ld-range" aria-hidden="true"><i style={{ left: `${along(r.percent - r.standardErrorPercent)}%`, width: `${along(r.percent + r.standardErrorPercent) - along(r.percent - r.standardErrorPercent)}%` }} /><b style={{ left: `${along(r.percent)}%` }} /></span></td>
          <td>{r.percent}% <small>± {r.standardErrorPercent}</small></td>
        </tr>
      ))}</tbody>
      <tfoot aria-hidden="true"><tr><td /><td><span className="ld-scale"><span>{RANGE[0]}%</span><span>{(RANGE[0] + RANGE[1]) / 2}%</span><span>{RANGE[1]}%</span></span></td><td /></tr></tfoot>
    </table>
  )
}

export default function Results() {
  return (
    <div className="ld-results">
      <article>
        <h3>The forecast</h3>
        <Dots />
        <Methods />
        <p>{verdict(evaluation)} Precision@3 is uninformative on this {data.simulation.hostsCount}-host network: there are never more than {evaluation.maxCandidates} places to go. The attacks are simulated, so this says nothing about real attackers.</p>
      </article>
      <article>
        <h3>The detector</h3>
        <p className="ld-big"><b>{detection.f1Percent}%</b> F1 score on attack types it learned ({detection.dataset.split(' (')[0]})</p>
        <table className="ld-unseen">
          <caption>Found when that attack type was left out of the training</caption>
          <tbody>{detection.unseenAttackRates.map((r) => (
            <tr key={r.attack}><th scope="row">{r.attack.replace(/([a-z])([A-Z][a-z])/g, '$1 $2')}</th><td><span aria-hidden="true"><i style={{ width: `${r.percent}%` }} /></span></td><td>{r.percent}%</td></tr>
          ))}</tbody>
        </table>
        <p>With each attack type omitted from training, it finds at most {detection.unseenRateMaxPercent}% of that type. The split was random, so the score does not test future traffic or establish live detection.</p>
      </article>
    </div>
  )
}
