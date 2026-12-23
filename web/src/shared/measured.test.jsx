import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import data from '../landing/data.generated.json'
import { FirstGuess, NewAttacks, firstGuessVerdict, newAttacksVerdict, stricterLevel } from './measured.jsx'

const network = (over) => ({ network: 'n', name: 'Net', hosts: 40, chance: 0.1, rules: 0.3, precog: 0.36, limit: 0.37, lead_over_rules: 0.06, lead_std_error: 0.005, ...over })

test('the sentence claims a win only where the lead is clear', () => {
  assert.match(firstGuessVerdict([network(), network({ lead_over_rules: 0.034 })]), /every network, by 3\.4 to 6\.0 points/)
  assert.match(firstGuessVerdict([network(), network({ lead_over_rules: 0.01 })]), /clearly better than simple rules on 1 of 2 networks/)
})

test('every number of the chart is also there as text', () => {
  const html = renderToStaticMarkup(<FirstGuess networks={[network()]} />)
  assert.match(html, /<th scope="row">40<small>Net<\/small><\/th>/)
  assert.match(html, /sr-only">Guessing 10%, Simple rules 30%, Precog 36%, Best possible 37%</)
})

test('the anomaly sentence names its price and its weakest attack type', () => {
  const text = newAttacksVerdict(data.anomaly)
  assert.match(text, /false alarm on 5% of normal traffic/)
  assert.match(text, /only 3% of Bot traffic/)
  assert.match(stricterLevel(data.anomaly), /held to 2%, it finds \d+% of these attacks on average instead of \d+%/)
  const html = renderToStaticMarkup(<NewAttacks report={data.anomaly} />)
  assert.equal((html.match(/<tr title=/g) || []).length, 6)
  assert.match(html, /Brute Force/)
})
