import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { WhyTarget, whyOf } from './why.jsx'

test('the strongest reason is named, a second one only when it is nearly as strong', () => {
  assert.equal(whyOf({ ease: 1.9, value: 1.2, earlier: 0.7 }).line, 'Mostly because it is easier to reach.')
  assert.equal(whyOf({ ease: 1.9, value: 2.2, earlier: 1 }).line, 'Mostly because it is more valuable, and it is easier to reach.')
  assert.equal(whyOf({ ease: 0.9, value: 1, earlier: 0.7 }).line, 'Nothing speaks for it more than for the others.')
})

test('each row says which way it goes, not only by its bar', () => {
  const { rows } = whyOf({ ease: 1.94, value: 0.5, earlier: 1.01 })
  assert.deepEqual(rows.map((r) => [r.text, r.shown, r.up]), [['Easier to reach', '×1.9', true], ['Less valuable', '×0.5', false], ['Attacked about as often', '×1.0', false]])
  assert.ok(rows[0].share > 0 && rows[2].share === 0 && whyOf({ ease: 500, value: 1e-9, earlier: 1 }).rows.every((r) => r.share <= 1))
})

test('the block names the target and the comparison, and stays silent for forecasts without reasons', () => {
  const forecast = { candidates: 5, targets: [{ rank: 1, host_id: 'a', reasons: { ease: 2, value: 1, earlier: 1 } }, { rank: 2, host_id: 'b', reasons: { ease: 1, value: 1, earlier: 1 } }] }
  const html = renderToStaticMarkup(<WhyTarget forecast={forecast} name={(id) => `Host ${id}`} />)
  assert.match(html, /Why Host a\?/)
  assert.match(html, /average of the 5 computers in reach/)
  assert.match(renderToStaticMarkup(<WhyTarget forecast={{ ...forecast, candidates: 1 }} name={(id) => id} />), /only computer in reach/)
  assert.equal(renderToStaticMarkup(<WhyTarget forecast={{ candidates: 3, targets: [{ rank: 1, host_id: 'a' }] }} name={(id) => id} />), '')
})
