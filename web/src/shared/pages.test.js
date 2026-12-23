import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { matchPath } from 'react-router-dom'
import { destinations, FOOT_PAGES, MOVED, PAGES, whereIs } from './pages.js'
import { resolveProjectRoot } from '../../scripts/path-utils.mjs'

const app = readFileSync(`${resolveProjectRoot(import.meta.url)}/App.jsx`, 'utf8')
const routes = [...app.matchAll(/^ {2}'(\/[^']*)': page\(/gm)].map((m) => m[1])
const hasPage = (path) => path === '/mobile' || routes.some((route) => matchPath(route, path))

test('the sidebar has eight pages, then Settings and Help', () => {
  assert.deepEqual(PAGES.map((p) => p.label), ['Live console', 'Scenarios', 'Incidents', 'Hosts', 'Forecast model', 'Reports', 'Audit log', 'Class game', 'Phone app'])
  assert.deepEqual(FOOT_PAGES.map((p) => p.label), ['Settings', 'Help'])
})

test('every page, tab and lab has a route', () => {
  assert.ok(routes.length > 20, 'the route table was read')
  for (const item of destinations()) assert.ok(hasPage(item.to), item.to)
})

test('every old address leads to a page that exists, and none is still a page itself', () => {
  for (const old of ['/twin', '/replay', '/console-classic', '/alerts', '/containment', '/analytics', '/datasets', '/datasets/upload', '/datasets/compare', '/runs', '/system', '/about']) {
    const [, to] = Object.entries(MOVED).find(([from]) => matchPath(from, old)) || []
    assert.ok(to, `${old} has no redirect`)
    assert.ok(hasPage(to), `${old} leads to ${to}, which has no page`)
    assert.ok(!routes.includes(old), `${old} is still a page`)
  }
  for (const [from, to] of Object.entries(MOVED)) assert.ok(hasPage(to.replace(/:\w+/g, 'x1')), `${from} -> ${to}`)
})

test('an address knows its page, its tab, and whether it is one record', () => {
  const at = (path) => { const w = whereIs(path); return [w.page?.label, (w.tab || w.sub)?.label, w.detail] }
  assert.deepEqual(at('/incidents/alerts/evt-1'), ['Incidents', 'Alerts', true])
  assert.deepEqual(at('/incidents/INC-1'), ['Incidents', 'Cases', true])
  assert.deepEqual(at('/reports/runs'), ['Reports', 'Runs', false])
  assert.deepEqual(at('/console/crypto/attacks'), ['Live console', 'Crypto Lab', true])
  assert.deepEqual(at('/settings/system'), ['Settings', 'System health', false])
  assert.equal(whereIs('/nowhere').page, null)
})
