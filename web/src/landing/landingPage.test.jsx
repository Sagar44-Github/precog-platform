import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { AuthProvider } from '../shared/AuthContext.jsx'
import { ThemeProvider } from '../shared/theme-context.jsx'
import data from './data.generated.json'
import { DEMO_STEPS } from './demoState.js'
import LandingPage from './LandingPage.jsx'
import { verdict } from './verdict.js'

const html = renderToStaticMarkup(<StaticRouter location="/"><AuthProvider><ThemeProvider><LandingPage /></ThemeProvider></AuthProvider></StaticRouter>)

test('the front page has one h1, its sections in order, and a skip link first', () => {
  assert.equal((html.match(/<h1\b/g) || []).length, 1)
  assert.deepEqual([...html.matchAll(/<h2\b[^>]*>([^<]+)</g)].map((m) => m[1]), ['How it works', 'Try it yourself', 'The same alarm, in your pocket', 'What we measured', 'Who made it'])
  assert.ok(html.indexOf('Skip to content') < html.indexOf('ld-brand'))
  for (const [, id] of html.matchAll(/<nav[^>]*>.*?<\/nav>/gs).next().value[0].matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), `#${id} exists`)
})

test('there is one action, open the console, at the top and at the end', () => {
  const actions = [...html.matchAll(/<a class="ld-open"[^>]*href="([^"]+)"[^>]*>([^<]+)</g)]
  assert.deepEqual(actions.map((m) => [m[1], m[2]]), [['/login', 'Open the console'], ['/login', 'Open the console']])
})

test('the story, the forecast and the limits come from the project data', () => {
  for (const step of DEMO_STEPS.slice(1)) assert.ok(html.includes(step.title), step.title)
  for (const c of data.forecast.candidates) assert.ok(html.includes(c.name) && html.includes(`${c.percent}%`), c.name)
  assert.match(html, /Everything shown here is a simulation/)
  assert.ok(html.includes(`${data.detection.unseenRateMaxPercent}%`))
  for (const person of data.credits.team) assert.ok(html.includes(person.name), person.name)
})

test('the verdict only claims a win that is larger than the possible error', () => {
  const measured = (value, standardError) => ({ value, standardError })
  assert.match(verdict({ top1: measured(0.651, 0.039), ruleBased: measured(0.638, 0.039) }), /1\.3 points ahead.*do not call it better/)
  assert.match(verdict({ top1: measured(0.6, 0.004), ruleBased: measured(0.57, 0.004) }), /beats the simple rules by 3 points/)
  assert.match(verdict({ top1: measured(0.5, 0.01), ruleBased: measured(0.57, 0.01) }), /not better/)
})
