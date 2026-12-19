// Focus view state: enter, exit, Esc, fullscreen sync, auto-fade and saved preferences.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_FOCUS_PREFS, FOCUS_STORE_KEY, focusReducer, initialFocus, readFocusPrefs, writeFocusPrefs } from './focus.js'

const run = (state, ...actions) => actions.reduce((s, a) => focusReducer(s, typeof a === 'string' ? { type: a } : a), state)

test('starts off, with controls shown, even when preferences were saved', () => {
  const s = initialFocus({ alwaysShow: true, inspector: true, timeline: false })
  assert.equal(s.on, false)
  assert.equal(s.fullscreen, false)
  assert.equal(s.controls, true)
  assert.deepEqual([s.alwaysShow, s.inspector, s.timeline], [true, false, false])
})

test('enter, exit and toggle', () => {
  const on = run(initialFocus(), 'enter')
  assert.equal(on.on, true)
  assert.equal(run(on, 'exit').on, false)
  assert.equal(run(initialFocus(), 'toggle').on, true)
  assert.equal(run(initialFocus(), 'toggle', 'toggle').on, false)
  assert.equal(run(on, 'enter'), on, 'entering twice changes nothing')
})

test('Esc leaves Focus view', () => {
  const s = run(initialFocus(), 'enter', { type: 'fullscreen', active: true }, 'escape')
  assert.equal(s.on, false)
  assert.equal(s.fullscreen, false)
})

test('fullscreen sync: granted, then left by the browser (Esc or F11) exits Focus view', () => {
  const granted = run(initialFocus(), 'enter', { type: 'fullscreen', active: true })
  assert.equal(granted.fullscreen, true)
  const left = run(granted, { type: 'fullscreen', active: false })
  assert.equal(left.on, false)
  assert.equal(left.fullscreen, false)
})

test('fullscreen refused: Focus view stays on inside the window', () => {
  const s = run(initialFocus(), 'enter', { type: 'fullscreen', active: false })
  assert.equal(s.on, true)
  assert.equal(s.fullscreen, false)
})

test('fullscreen that is not ours does not turn Focus view on', () => {
  const s = run(initialFocus(), { type: 'fullscreen', active: true })
  assert.equal(s.on, false)
  assert.equal(s.fullscreen, false)
})

test('controls fade when idle and come back on activity; Always show keeps them', () => {
  const on = run(initialFocus(), 'enter')
  const idle = run(on, 'idle')
  assert.equal(idle.controls, false)
  assert.equal(run(idle, 'activity').controls, true)
  const always = run(on, { type: 'alwaysShow', value: true }, 'idle')
  assert.equal(always.controls, true)
  assert.equal(run(initialFocus(), 'idle').controls, true, 'no fading outside Focus view')
  assert.equal(run(idle, 'exit').controls, true)
})

test('inspector and timeline toggle or take a value; the inspector starts folded on every entry', () => {
  const s = initialFocus()
  assert.equal(s.inspector, false, 'inspector collapsed by default')
  assert.equal(run(s, 'inspector', 'enter').inspector, false, 'opened outside Focus view, folded on entry')
  assert.equal(run(s, 'enter', 'inspector').inspector, true)
  assert.equal(s.timeline, true)
  assert.equal(run(s, 'inspector').inspector, true)
  assert.equal(run(s, { type: 'inspector', value: false }).inspector, false)
  assert.equal(run(s, 'timeline').timeline, false)
})

test('preferences persist through storage and survive storage errors', () => {
  const box = new Map()
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)) }
  const s = run(initialFocus(), 'enter', { type: 'alwaysShow', value: true }, 'inspector', 'timeline')
  assert.equal(writeFocusPrefs(storage, s), true)
  assert.deepEqual(JSON.parse(box.get(FOCUS_STORE_KEY)), { alwaysShow: true, timeline: false })
  assert.deepEqual(readFocusPrefs(storage), { alwaysShow: true, timeline: false })
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('quota') } }
  assert.deepEqual(readFocusPrefs(broken), { ...DEFAULT_FOCUS_PREFS })
  assert.equal(writeFocusPrefs(broken, s), false)
  box.set(FOCUS_STORE_KEY, '{not json')
  assert.deepEqual(readFocusPrefs(storage), { ...DEFAULT_FOCUS_PREFS })
  box.set(FOCUS_STORE_KEY, JSON.stringify({ alwaysShow: 'yes', timeline: false }))
  assert.deepEqual(readFocusPrefs(storage), { alwaysShow: false, timeline: false })
  assert.equal(readFocusPrefs(null).alwaysShow, false)
})
