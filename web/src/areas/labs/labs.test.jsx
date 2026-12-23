import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { LogDots } from './charts.jsx'
import { CRYPTO_BASE, CRYPTO_SECTIONS } from './crypto/CryptoPage.jsx'
import Attacks, { ATTACKS } from './crypto/Attacks.jsx'
import Tour from './crypto/Tour.jsx'
import { Choice, Facts, LabShell, Verdict } from './parts.jsx'
import { BenchProvider, STEGO_BASE } from './stego/bench.jsx'
import Hide from './stego/Hide.jsx'
import How from './stego/How.jsx'
import { WAYS } from './stego/howSteps.js'
import { METHOD_NAMES } from './stego/logic.js'
import { STEGO_SECTIONS } from './stego/StegoPage.jsx'

test('the page frame names its sections and links to each', () => {
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={[`${CRYPTO_BASE}/attacks`]}><LabShell title="Crypto Lab" lead="Lead" base={CRYPTO_BASE} sections={CRYPTO_SECTIONS}><p>x</p></LabShell></MemoryRouter>)
  assert.equal(CRYPTO_SECTIONS.length, 7)
  for (const s of CRYPTO_SECTIONS) assert.ok(html.includes(s.label), s.label)
  assert.match(html, /aria-current="page"[^>]*href="\/console\/crypto\/attacks"|href="\/console\/crypto\/attacks"[^>]*aria-current="page"/)
})

test('verdicts carry an icon and words, never colour alone; missing facts are left out', () => {
  assert.match(renderToStaticMarkup(<Verdict good={false}>Refused</Verdict>), /<svg[\s\S]*Refused/)
  const facts = renderToStaticMarkup(<Facts rows={[['Tag', 'ab', true], ['Missing', null], ['Zero', 0]]} />)
  assert.match(facts, /<code>ab<\/code>/)
  assert.doesNotMatch(facts, /Missing/)
  assert.match(facts, /Zero/)
})

test('choices are native radio buttons with a legend', () => {
  const html = renderToStaticMarkup(<Choice legend="Keys" value="a" onChange={() => {}} options={[['a', 'One'], ['b', 'Two', 'note']]} />)
  assert.match(html, /<legend>Keys<\/legend>/)
  assert.equal((html.match(/type="radio"/g) || []).length, 2)
})

test('the logarithmic chart places a value ten times larger one equal step further', () => {
  const html = renderToStaticMarkup(<LogDots label="x" names={['A', 'B']} min={1} max={1000} ticks={[1, 1000]} rows={[{ id: 'r', name: 'r', note: '', a: 10, b: 100, aText: '10', bText: '100' }]} />)
  const at = [...html.matchAll(/class="is-[ab]" style="left:([\d.]+)%/g)].map((m) => Number(m[1]))
  assert.ok(Math.abs(at[0] - 33.33) < 0.1 && Math.abs(at[1] - 66.67) < 0.1, at.join())
})

test('the tour and the attacks render before any answer has arrived', () => {
  const tour = renderToStaticMarkup(<Tour />)
  assert.match(tour, /1\. Agree on a secret/)
  assert.equal((tour.match(/aria-current="step"/g) || []).length, 1)
  const attacks = renderToStaticMarkup(<Attacks />)
  for (const a of ATTACKS) assert.ok(attacks.includes(a.name), a.name)
})

test('the stego page has eight sections, and its first two render before any answer has arrived', () => {
  const bench = (node) => renderToStaticMarkup(<MemoryRouter initialEntries={[STEGO_BASE]}><BenchProvider>{node}</BenchProvider></MemoryRouter>)
  assert.deepEqual(STEGO_SECTIONS.map((s) => s.id), ['hide', 'how', 'reveal', 'detect', 'phone', 'survive', 'sound', 'numbers'])
  const hide = bench(<Hide />)
  assert.match(hide, /Meet me at the old lighthouse/)
  for (const name of Object.values(METHOD_NAMES)) assert.ok(hide.includes(name), name)
  const how = bench(<How />)
  assert.match(how, /A picture is a grid of pixels/)
  for (const w of WAYS) assert.ok(how.includes(METHOD_NAMES[w.id]), w.id)
})
