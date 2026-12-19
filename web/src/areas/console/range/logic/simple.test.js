// Simple mode rules: goal text, the recommended action, the short action bar and the grouped timeline.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { contextActions, GLOSSARY, goalFor, groupEvents, LEGEND, recommendAction, UI_MODES } from './simple.js'

const demo = JSON.parse(readFileSync(new URL('../fixtures/demo-6.json', import.meta.url), 'utf8'))
const hosts = (over = {}) => Object.fromEntries(demo.hosts.map((h) => [h.id, { state: 'normal', ...(over[h.id] || {}) }]))
const session = (extra = {}) => ({ status: 'active', mode: 'sandbox', tick: 0, hosts: hosts(), attacker: { foothold: [] }, defender: { ap: 3 }, forecast: { targets: [] }, ...extra })

test('goal text names the crown jewel, always says simulation and never shouts', () => {
  for (const mode of ['sandbox', 'red', 'blue', 'auto']) {
    const g = goalFor(session({ mode }), demo)
    assert.ok(g.title && g.text)
    assert.ok(!/!/.test(g.title + g.text), `${mode} uses an exclamation mark`)
  }
  assert.match(goalFor(session({ mode: 'red' }), demo).title, /db-server|Database/i)
  assert.match(goalFor(null, demo).text, /simulation/)
  assert.match(goalFor(session({ status: 'defender_won' }), demo).title, /ended/)
})

test('the recommendation follows the attack: entry point, then scan, then exploit, then exfiltrate', () => {
  assert.deepEqual(recommendAction(session({ mode: 'red' }), demo).id, 'initial_access')
  assert.equal(recommendAction(session({ mode: 'red' }), demo).target, 'host-a')
  const held = { attacker: { foothold: ['host-a'] }, mode: 'red' }
  assert.equal(recommendAction(session(held), demo).id, 'scan')
  const scanned = session({ ...held, hosts: hosts({ 'host-a': { state: 'compromised' }, 'server-b': { scanned: true } }) })
  const r = recommendAction(scanned, demo)
  assert.equal(r.id, 'exploit')
  assert.equal(r.target, 'server-b', 'highest-probability scanned neighbour first')
  assert.equal(recommendAction(session({ mode: 'red', attacker: { foothold: ['host-a', 'db-server'] } }), demo).id, 'exfiltrate')
  assert.equal(recommendAction(session({ status: 'attacker_won' }), demo), null)
})

test('the defender is told to shadow the top forecast target, else contain a breach', () => {
  const forecast = { targets: [{ host_id: 'file-server', rank: 2, confidence: 0.3 }, { host_id: 'server-b', rank: 1, confidence: 0.62 }] }
  const r = recommendAction(session({ mode: 'blue', forecast }), demo)
  assert.equal(r.id, 'shadow')
  assert.equal(r.target, 'server-b')
  assert.match(r.why, /62%/)
  const shadowed = session({ mode: 'blue', forecast, hosts: hosts({ 'server-b': { state: 'shadowed' }, 'file-server': { state: 'shadowed' }, 'host-a': { state: 'compromised' } }) })
  assert.deepEqual([recommendAction(shadowed, demo).id, recommendAction(shadowed, demo).target], ['contain', 'host-a'])
})

test('the action bar is short, puts the recommendation first and explains disabled actions', () => {
  const s = session({ mode: 'red' })
  const list = contextActions({ session: s, network: demo, selection: null })
  assert.ok(list.length >= 1 && list.length <= 4)
  assert.equal(list[0].id, 'initial_access')
  assert.equal(list[0].recommended, true)
  assert.equal(list[0].enabled, true, 'the recommendation carries its own target')
  const sel = contextActions({ session: session({ mode: 'red', attacker: { foothold: ['host-a'] }, hosts: hosts({ 'host-a': { state: 'compromised' } }) }), network: demo, selection: { kind: 'host', id: 'host-a' } })
  assert.ok(sel.length <= 4)
  assert.ok(sel.every((a) => a.side === 'attacker'), 'red mode shows attacker actions only')
  for (const a of sel) if (!a.enabled) assert.ok(a.reason, `${a.id} is disabled without a reason`)
  assert.deepEqual(contextActions({ session: null, network: demo }), [])
})

test('timeline groups repeats and skips ticks', () => {
  const ev = (seq, action, target, result = 'success', actor = 'attacker') => ({ seq, action, target, result, actor })
  const groups = groupEvents([ev(1, 'scan', 'host-a'), ev(2, 'tick', null), ...[3, 4, 5, 6, 7, 8].map((n) => ev(n, 'exfiltrate', 'internet')), ev(9, 'shadow', 'server-b', 'success', 'defender')])
  assert.deepEqual(groups.map((g) => [g.first.action, g.count]), [['scan', 1], ['exfiltrate', 6], ['shadow', 1]])
  assert.equal(groups[1].last.seq, 8)
  assert.deepEqual(groups[1].seqs, [3, 4, 5, 6, 7, 8])
})

test('glossary and legend are complete and calm', () => {
  for (const term of ['simulation', 'forecast', 'shadow', 'contain', 'decoy', 'honeytoken', 'audit chain']) assert.ok(GLOSSARY[term], term)
  assert.ok(Object.values(GLOSSARY).every((t) => !t.includes('!')))
  assert.ok(LEGEND.every((l) => l.token.startsWith('--range-') && l.shape && l.label))
  assert.deepEqual(UI_MODES.map((m) => m.id), ['simple', 'advanced'])
})
