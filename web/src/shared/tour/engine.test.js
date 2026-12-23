// Tour engine: progress storage, auto-start rule, popover placement, spotlight, and every tour definition.
import test from 'node:test'
import assert from 'node:assert/strict'
import { markActive, markDone, markSkipped, pickSpot, placePopover, readingMs, readProgress, resetProgress, shouldAutoStart, spotlightRect, TOUR_KEY, tourRegistry, validateTour, writeProgress } from './engine.js'
import { TOURS, TOURS_BY_ID } from './tours.js'

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m } }

test('progress round-trips through storage and survives junk', () => {
  const s = memory()
  assert.deepEqual(readProgress(s), { done: [], skipped: [], active: null, presenter: false })
  let p = markActive(readProgress(s), 'red', 3)
  writeProgress(p, s)
  assert.deepEqual(readProgress(s).active, { id: 'red', index: 3 })
  p = markDone(p, 'red')
  writeProgress(p, s)
  assert.deepEqual(readProgress(s), { done: ['red'], skipped: [], active: null, presenter: false })
  s.setItem(TOUR_KEY, '{not json')
  assert.deepEqual(readProgress(s).done, [])
  s.setItem(TOUR_KEY, JSON.stringify({ done: ['a', 'a', 3], active: { id: 'x', index: 'nope' } }))
  assert.deepEqual(readProgress(s), { done: ['a'], skipped: [], active: null, presenter: false })
  const broken = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
  assert.deepEqual(readProgress(broken).done, [])
  assert.doesNotThrow(() => writeProgress(p, broken))
})

test('the welcome tour starts on a first visit only', () => {
  const fresh = readProgress(memory())
  assert.equal(shouldAutoStart(fresh), true)
  assert.equal(shouldAutoStart(markDone(fresh, 'welcome')), false)
  assert.equal(shouldAutoStart(markSkipped(fresh, 'welcome')), false)
  assert.equal(shouldAutoStart(markActive(fresh, 'red', 0)), false, 'a tour in progress resumes instead')
  const reset = resetProgress({ ...markDone(fresh, 'welcome'), presenter: true })
  assert.equal(shouldAutoStart(reset), true)
  assert.equal(reset.presenter, true, 'reset keeps the presenter choice')
})

test('the popover goes beside the target, inside the viewport', () => {
  const vp = { width: 1366, height: 768 }
  const size = { width: 360, height: 200 }
  const below = placePopover({ left: 100, top: 100, width: 80, height: 40 }, size, vp)
  assert.equal(below.side, 'bottom')
  assert.ok(below.top >= 140 && below.left >= 12)
  const above = placePopover({ left: 600, top: 650, width: 80, height: 40 }, size, vp)
  assert.equal(above.side, 'top')
  assert.ok(above.top + size.height <= 650)
  const tall = placePopover({ left: 20, top: 20, width: 200, height: 728 }, size, vp)
  assert.equal(tall.side, 'right')
  const centre = placePopover(null, size, vp)
  assert.equal(centre.side, 'center')
  for (const p of [below, above, tall, centre, placePopover({ left: 0, top: 0, width: 1366, height: 768 }, size, vp)]) {
    assert.ok(p.left >= 12 && p.left + size.width <= vp.width - 12 + 0.01 && p.top >= 12 && p.top + size.height <= vp.height - 12 + 0.01, JSON.stringify(p))
  }
})

test('spotlight pads the target and stays on screen', () => {
  const vp = { width: 800, height: 600 }
  assert.deepEqual(spotlightRect({ left: 100, top: 100, width: 50, height: 20 }, vp), { left: 92, top: 92, width: 66, height: 36 })
  assert.deepEqual(spotlightRect({ left: -20, top: 590, width: 50, height: 40 }, vp), { left: 0, top: 582, width: 38, height: 18 })
  assert.equal(spotlightRect({ left: 900, top: 10, width: 10, height: 10 }, vp), null)
  assert.equal(spotlightRect(null, vp), null)
  assert.ok(readingMs('one two') >= 5000 && readingMs(Array(60).fill('w').join(' ')) === 20000)
})

test('every tour is complete, calm and says it is a simulation', () => {
  assert.deepEqual(TOURS.map((t) => t.id), ['welcome', 'red', 'blue', 'both', 'pages'])
  for (const t of TOURS) assert.deepEqual(validateTour(t), [], t.id)
  const red = TOURS_BY_ID.red.steps.filter((s) => s.kind === 'do').map((s) => s.target)
  for (const key of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) assert.ok(red.some((sel) => sel.includes(`"${key}"`)), `red tour misses action ${key}`)
  const redText = TOURS_BY_ID.red.steps.map((s) => s.title).join(' ')
  assert.match(redText, /Crypto Lab/)
  assert.match(redText, /Stego Lab/)
  assert.deepEqual(TOURS_BY_ID.red.steps.filter((s) => s.route).map((s) => s.route), ['/console/crypto', '/console/stego'])
  const blue = TOURS_BY_ID.blue.steps.map((s) => s.title.toLowerCase()).join(' | ')
  for (const word of ['alerts', 'forecast', 'shadow', 'contain', 'cut channel', 'decoy', 'channel feed', 'packet inspector', 'honeytoken', 'audit', 'security checks', 'governance', 'outcomes']) assert.ok(blue.includes(word), `blue tour misses ${word}`)
  const routes = new Set(TOURS_BY_ID.pages.steps.map((s) => s.route))
  for (const r of ['/incidents', '/twin', '/hosts', '/alerts', '/forecasts', '/containment', '/replay', '/datasets', '/analytics', '/reports', '/audit', '/system', '/settings']) assert.ok(routes.has(r), r)
  assert.ok(TOURS_BY_ID.welcome.steps.length <= 7, 'welcome stays about thirty seconds')
  assert.ok(validateTour({ id: 'x', title: 'X', steps: [{ title: 'Hi!', text: 'loud' }] }).length >= 2)
})

test('the registry hands over hooks and start requests', () => {
  const seen = []
  const off = tourRegistry.subscribe(() => seen.push(tourRegistry.hooks))
  const hooks = { ready: () => true }
  tourRegistry.setHooks(hooks)
  tourRegistry.start('red')
  assert.deepEqual(tourRegistry.takeRequest().id, 'red')
  assert.equal(tourRegistry.takeRequest(), null)
  tourRegistry.clearHooks({})
  assert.equal(tourRegistry.hooks, hooks, 'only the owner clears its hooks')
  tourRegistry.clearHooks(hooks)
  assert.equal(tourRegistry.hooks, null)
  off()
  assert.ok(seen.length >= 3)
})

test('the spotlight falls back in order and is never empty while a fallback is on screen', () => {
  const step = { target: '.feed', fallback: [{ target: '.start', note: 'press Start' }, { target: '.bar', note: 'wait for it' }] }
  const rect = { left: 1, top: 2, width: 30, height: 10 }
  const only = (...shown) => (target) => (shown.includes(target) ? rect : null)
  assert.deepEqual(pickSpot(step, only('.feed', '.start', '.bar')), { rect, note: null, fallback: false })
  assert.deepEqual(pickSpot(step, only('.start', '.bar')), { rect, note: 'press Start', fallback: true })
  assert.deepEqual(pickSpot(step, only('.bar')), { rect, note: 'wait for it', fallback: true })
  assert.deepEqual(pickSpot(step, only()), { rect: null, note: null, fallback: false })
  assert.deepEqual(pickSpot({ target: null }, only('.feed')), { rect: null, note: null, fallback: false })
  assert.deepEqual(pickSpot({ target: '.feed' }, only()), { rect: null, note: null, fallback: false })
})

test('a step that can be missing must bring fallback targets with notes', () => {
  const tour = (step) => ({ id: 't', title: 'T', steps: [{ title: 'A simulation', text: 'Calm text.', ...step }] })
  assert.ok(validateTour(tour({ target: '.feed', missing: 'Not here yet.' })).some((p) => /fallback/.test(p)))
  assert.ok(validateTour(tour({ target: '.feed', missing: 'Not here yet.', fallback: [{ target: '.start' }] })).some((p) => /fallback/.test(p)))
  assert.deepEqual(validateTour(tour({ target: '.feed', missing: 'Not here yet.', fallback: [{ target: '.start', note: 'Press Start.' }] })), [])
})

test('the replay console steps fall back to the Start control, then the replay control bar', () => {
  const steps = TOURS.flatMap((t) => t.steps).filter((s) => s.route === '/console-classic' && s.missing)
  assert.equal(steps.length, 3)
  for (const s of steps) {
    assert.deepEqual(s.fallback.map((f) => f.target), ['.c-replay .c-btn-start:not(:disabled)', '.c-replay'], s.title)
    assert.ok(s.fallback.every((f) => f.note.includes('golden-path-shadow')), s.title)
  }
})
