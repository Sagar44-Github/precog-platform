// What was measured, drawn from data.generated.json (built from the result files in the repository). The sentences are
// worked out from the numbers, so they stay true when the numbers change.
import { FirstGuess, NewAttacks, firstGuessVerdict, newAttacksVerdict, stricterLevel } from '../shared/measured.jsx'
import data from './data.generated.json'
import { verdict } from './verdict.js'

const { evaluation, detection, fresh, anomaly } = data

export default function Results() {
  return (
    <div className="ld-results">
      <article>
        <h3>The forecast</h3>
        <FirstGuess networks={fresh.networks} />
        <p className="ld-verdict">{firstGuessVerdict(fresh.networks)}</p>
        <details>
          <summary>How this was tested</summary>
          <p>{fresh.attacksPerNetwork.toLocaleString('en')} new simulated attacks on each network, never used for training. These attackers choose partly at random, so the upright line is the best that anyone could reach. This says nothing about real attackers.</p>
          <p>Our first test was smaller: precision@1 of {evaluation.top1.percent}% on {evaluation.heldOutForecasts} held-out moves of the demo network, against {evaluation.ruleBased.percent}% for simple rules (each ± {evaluation.top1.standardErrorPercent}). {verdict(evaluation)} Precision@3 is uninformative on this {data.simulation.hostsCount}-host network: there are never more than {evaluation.maxCandidates} places to go.</p>
        </details>
      </article>
      <article>
        <h3>The detectors</h3>
        <NewAttacks report={anomaly} />
        <p className="ld-verdict">{newAttacksVerdict(anomaly)}</p>
        <details>
          <summary>How this was tested</summary>
          <p>The trained detector reaches an F1 score of {detection.f1Percent}% on attack types it knows ({detection.dataset.split(' (')[0]}). With each attack type omitted from training, it finds at most {detection.unseenRateMaxPercent}% of that type. The split was random, so the score does not test future traffic or establish live detection.</p>
          <p>The anomaly detector never saw any attack. The numbers are the mean and range of {anomaly.splits} random splits of the same lab traffic. {stricterLevel(anomaly)} The live detector does not use it.</p>
        </details>
      </article>
    </div>
  )
}
