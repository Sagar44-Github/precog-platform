// Arrange mode: overrides, district moves, auto-tidy (no overlaps, deterministic), undo/redo, stored data.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeLayout } from './layout.js'
import { applyArrangement, autoTidy, createHistory, DISTRICT_GAP, emptyArrangement, layoutKey, moveNode, moveZone, normalizeArrangement, snap, TIDY_SPACING } from './arrange.js'

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'))
const demo = fixture('demo-6')
const office = fixture('office-40')

test('an empty arrangement leaves the layout as it was and never mutates the input', () => {
  const base = computeLayout(demo)
  const before = JSON.stringify(base)
  const out = applyArrangement(base, emptyArrangement())
  assert.deepEqual(out.nodes['host-a'].position, base.nodes['host-a'].position)
  applyArrangement(base, moveNode(emptyArrangement(), base, 'host-a', [50, 60]))
  assert.equal(JSON.stringify(base), before)
})

test('moving a host sets its ground position and grows the bounds', () => {
  const base = computeLayout(demo)
  const arr = moveNode(emptyArrangement(), base, 'host-a', [80.123, -70.5], { grid: 1 })
  assert.deepEqual(arr.nodes['host-a'], [80, -70])
  const out = applyArrangement(base, arr)
  assert.equal(out.nodes['host-a'].position[0], 80)
  assert.equal(out.nodes['host-a'].position[2], -70)
  assert.ok(out.bounds.maxX >= 80 && out.bounds.minZ <= -70)
})

test('moving a district carries its hosts, its switch and hand-placed members', () => {
  const base = computeLayout(demo)
  let arr = moveNode(emptyArrangement(), base, 'host-b', [base.nodes['host-b'].position[0] + 1, base.nodes['host-b'].position[2]])
  const campus = base.districts.find((d) => d.id === 'campus')
  arr = moveZone(arr, base, 'campus', [campus.center[0] + 10, campus.center[1] - 5])
  const out = applyArrangement(base, arr)
  const moved = (id) => [out.nodes[id].position[0] - base.nodes[id].position[0], out.nodes[id].position[2] - base.nodes[id].position[2]]
  assert.deepEqual(moved('host-a').map((v) => Math.round(v)), [10, -5])
  assert.deepEqual(moved('sw-campus').map((v) => Math.round(v)), [10, -5])
  assert.deepEqual(moved('host-b').map((v) => Math.round(v)), [11, -5])
  assert.deepEqual(moved('server-b'), [0, 0])
})

function overlappingDistricts(layout) {
  const ds = layout.districts
  let n = 0
  for (let i = 0; i < ds.length; i += 1) for (let j = i + 1; j < ds.length; j += 1) {
    const a = ds[i]; const b = ds[j]
    if (Math.abs(a.center[0] - b.center[0]) < (a.size[0] + b.size[0]) / 2 && Math.abs(a.center[1] - b.center[1]) < (a.size[1] + b.size[1]) / 2) n += 1
  }
  return n
}
function closeHosts(layout) {
  const hs = Object.values(layout.nodes).filter((n) => n.kind === 'host' && !n.rack)
  let n = 0
  for (let i = 0; i < hs.length; i += 1) for (let j = i + 1; j < hs.length; j += 1) {
    if (Math.hypot(hs[i].position[0] - hs[j].position[0], hs[i].position[2] - hs[j].position[2]) < TIDY_SPACING * 0.9) n += 1
  }
  return n
}

for (const [name, network] of [['demo-6', demo], ['office-40', office]]) {
  test(`auto-tidy on ${name}: no overlapping districts or hosts, and deterministic`, () => {
    const base = computeLayout(network)
    // Pile every district onto the first one and drop every host on one spot.
    let messy = emptyArrangement()
    for (const d of base.districts) messy = moveZone(messy, base, d.id, [1, 1])
    for (const id of Object.keys(base.nodes).filter((k) => base.nodes[k].kind === 'host')) messy = moveNode(messy, base, id, [2, 2])
    assert.ok(overlappingDistricts(applyArrangement(base, messy)) > 0)
    const tidy = autoTidy(base, messy)
    const out = applyArrangement(base, tidy)
    assert.equal(overlappingDistricts(out), 0)
    assert.equal(closeHosts(out), 0)
    assert.deepEqual(autoTidy(base, messy), tidy)
    // Gaps are at least the district gap (minus rounding).
    const ds = out.districts
    for (let i = 0; i < ds.length; i += 1) for (let j = i + 1; j < ds.length; j += 1) {
      const gx = Math.abs(ds[i].center[0] - ds[j].center[0]) - (ds[i].size[0] + ds[j].size[0]) / 2
      const gz = Math.abs(ds[i].center[1] - ds[j].center[1]) - (ds[i].size[1] + ds[j].size[1]) / 2
      assert.ok(Math.max(gx, gz) >= DISTRICT_GAP - 0.02, `${ds[i].id}/${ds[j].id}`)
    }
  })
}

test('undo and redo cover at least 20 moves', () => {
  const base = computeLayout(demo)
  const history = createHistory()
  let arr = emptyArrangement()
  for (let i = 1; i <= 25; i += 1) {
    arr = moveNode(arr, base, 'host-a', [i, i])
    assert.equal(history.push(arr), true)
  }
  assert.equal(history.push(arr), false)
  let state = arr
  for (let i = 0; i < 20; i += 1) state = history.undo()
  assert.deepEqual(state.nodes['host-a'], [5, 5])
  for (let i = 0; i < 20; i += 1) state = history.redo()
  assert.deepEqual(state.nodes['host-a'], [25, 25])
  assert.equal(history.canRedo, false)
  history.undo()
  history.push(moveNode(arr, base, 'host-b', [9, 9]))
  assert.equal(history.canRedo, false)
})

test('stored data is validated, keys are per pack and seed, and snap rounds to the grid', () => {
  assert.deepEqual(normalizeArrangement({ version: 2, nodes: { a: [1, 2], b: ['x', 2], c: [1] }, zones: null, locked: 1 }), { version: 2, zones: {}, nodes: { a: [1, 2] }, locked: true })
  assert.deepEqual(normalizeArrangement('nonsense'), emptyArrangement())
  assert.deepEqual(normalizeArrangement({ version: 1, nodes: { a: [1, 2] } }), emptyArrangement(), 'positions saved for the old floor plan are dropped')
  assert.equal(layoutKey(demo), 'precog.range.layout.demo-6.1337')
  assert.equal(snap(2.6), 3)
  assert.equal(snap(2.6, 2), 2)
})
