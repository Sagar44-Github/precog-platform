import test from 'node:test'
import assert from 'node:assert/strict'
import { defences, newsOf } from './defendLogic.js'
import { confirmWithFingerprint, inAndroidApp } from './nativeApp.js'

function phone(answer) {
  const hearers = new Set()
  return {
    asked: [],
    hearers,
    addEventListener: (_, f) => hearers.add(f),
    removeEventListener: (_, f) => hearers.delete(f),
    postMessage(text) {
      const ask = JSON.parse(text)
      this.asked.push(ask)
      for (const data of answer(ask)) setTimeout(() => hearers.forEach((f) => f({ data })), 0)
    },
  }
}

test('in a browser there is nothing to ask, so the slide is enough', async () => {
  assert.equal(inAndroidApp(), false)
  assert.equal(await confirmWithFingerprint('Contain?', 'Text', null), true)
})

test('only the answer to this question counts', async () => {
  const yes = phone(({ id }) => ['not json', JSON.stringify({ id: 'other', result: 'refused' }), JSON.stringify({ id, result: 'confirmed' })])
  assert.equal(await confirmWithFingerprint('Contain File Server?', 'Simulated', yes), true)
  assert.deepEqual([yes.asked[0].type, yes.asked[0].title, yes.hearers.size], ['confirm', 'Contain File Server?', 0])
  assert.equal(await confirmWithFingerprint('T', '', phone(({ id }) => [JSON.stringify({ id, result: 'refused' })])), false)
  assert.equal(await confirmWithFingerprint('T', '', phone(({ id }) => [JSON.stringify({ id, result: 'not_set_up' })])), true, 'a phone without a screen lock is not locked out')
  assert.equal(await confirmWithFingerprint('T', '', phone(() => []), 5), false, 'no answer is a no')
})

// ---------- the Defend screen ----------
const network = { hosts: [{ id: 'a', name: 'Workstation A', zone: 'campus' }, { id: 'w', name: 'Web Server B', zone: 'dmz' }, { id: 'f', name: 'File Server', zone: 'servers' }] }
const game = (states, more = {}) => ({
  status: 'active', mode: 'sandbox', links: {}, defender: { ap: 1 }, attacker: { foothold: ['a'] },
  hosts: Object.fromEntries(['a', 'w', 'f'].map((id) => [id, { state: states[id] || 'normal' }])),
  forecast: { status: 'pending', targets: [{ host_id: 'w', confidence: 0.45 }, { host_id: 'f', confidence: 0.39 }] }, ...more,
})
const said = (list) => list.map((o) => o.label)

test('the phone offers the predicted computer first, then the ones already taken', () => {
  const list = defences(game({ a: 'compromised' }), network)
  assert.deepEqual(said(list), ['Shadow Web Server B', 'Contain Web Server B', 'Contain Workstation A'])
  assert.match(list[0].why, /45% likely/)
})

test('it never offers what the server would refuse', () => {
  assert.deepEqual(said(defences(game({ a: 'compromised', w: 'contained' }), network)), ['Contain Workstation A'])
  assert.deepEqual(said(defences(game({ a: 'contained', w: 'shadowed' }), network)), ['Cut the channel of Web Server B'])
  for (const none of [game({ a: 'compromised' }, { status: 'won' }), game({ a: 'compromised' }, { mode: 'red' }), game({ a: 'compromised' }, { mode: 'blue', defender: { ap: 0 } }), null]) assert.deepEqual(defences(none, network), [])
})

test('the newest events come first and the clock is not news', () => {
  const events = [{ seq: 1, actor: 'attacker', action: 'exploit', summary: 'One' }, { seq: 2, actor: 'system', action: 'tick', summary: 'Tick' }, { seq: 3, actor: 'precog', action: 'forecast', summary: 'Two' }]
  assert.deepEqual(newsOf(events).map((e) => [e.text, e.side]), [['Two', 'violet'], ['One', 'red']])
})
