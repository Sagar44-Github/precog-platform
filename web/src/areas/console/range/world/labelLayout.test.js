// Smart label layout: no overlaps, budget, forced labels, leaders, determinism, modes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { countOverlaps, DEFAULT_BUDGET, hostReason, labelScale, layoutLabels } from './labelLayout.js'

const view = { width: 1000, height: 600 }
// A tight cluster: 20 labels whose anchors sit within 60 px of each other.
const cluster = Array.from({ length: 20 }, (_, i) => ({
  key: `h${i}`, x: 480 + (i % 5) * 12, y: 300 + Math.floor(i / 5) * 12, w: 90, h: 30,
  reason: i === 0 ? 'compromised' : i < 4 ? 'forecast' : 'host', order: i,
}))
const visibleRects = (out, items) => items.filter((it) => out.get(it.key).visible).map((it) => ({ ...out.get(it.key), w: it.w, h: it.h }))

test('smart layout never overlaps and respects the budget', () => {
  const out = layoutLabels(cluster, view)
  const rects = visibleRects(out, cluster)
  assert.ok(rects.length <= DEFAULT_BUDGET)
  assert.ok(rects.length >= 4)
  assert.equal(countOverlaps(rects), 0)
})

test('higher priority wins: the compromised and forecast labels are placed first', () => {
  const out = layoutLabels(cluster, view)
  for (const key of ['h0', 'h1', 'h2', 'h3']) assert.equal(out.get(key).visible, true, key)
  assert.equal(out.get('h0').dx, 0)
  assert.equal(out.get('h0').dy, 0)
})

test('moved labels get a leader line to their anchor', () => {
  const out = layoutLabels(cluster, view)
  const moved = [...out.values()].filter((p) => p.visible && (p.dx || p.dy))
  assert.ok(moved.length > 0)
  for (const p of moved) assert.ok(p.leader)
  assert.equal(out.get('h0').leader, null)
})

test('selected and hovered labels always show, even past the budget', () => {
  const items = [...cluster, { key: 'sel', x: 490, y: 310, w: 90, h: 30, reason: 'selected' }]
  const out = layoutLabels(items, { ...view, budget: 2 })
  assert.equal(out.get('sel').visible, true)
  assert.equal([...out.values()].filter((p) => p.visible).length, 2)
})

test('layout is deterministic regardless of input order', () => {
  const a = layoutLabels(cluster, view)
  const b = layoutLabels([...cluster].reverse(), view)
  assert.deepEqual([...a.entries()].sort(), [...b.entries()].sort())
})

test('labels stay inside the view and out of HUD obstacles', () => {
  const items = [{ key: 'edge', x: 5, y: 10, w: 80, h: 24, reason: 'compromised' }, { key: 'mid', x: 500, y: 300, w: 80, h: 24, reason: 'forecast' }]
  const out = layoutLabels(items, { ...view, obstacles: [{ x: 440, y: 250, w: 120, h: 60 }] })
  for (const [key, p] of out) {
    if (!p.visible) continue
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + 80 <= view.width && p.y + 24 <= view.height, key)
  }
  const mid = out.get('mid')
  if (mid.visible) assert.ok(mid.x + 80 <= 440 || mid.x >= 560 || mid.y + 24 <= 250 || mid.y >= 310)
})

test('"all" shows every on-screen label; "none" shows only forced ones', () => {
  const all = layoutLabels(cluster, { ...view, mode: 'all' })
  assert.equal([...all.values()].filter((p) => p.visible).length, cluster.length)
  const none = hostReason({ state: 'compromised' }, 'none')
  assert.equal(none, null)
  assert.equal(hostReason({ hovered: true }, 'none'), 'hovered')
})

test('host reasons: state first, normal hosts only when near or in "all"', () => {
  assert.equal(hostReason({ state: 'compromised', crown: true }), 'compromised')
  assert.equal(hostReason({ forecast: true, crown: true }), 'forecast')
  assert.equal(hostReason({ state: 'normal' }), null)
  assert.equal(hostReason({ state: 'normal', near: true }), 'host')
  assert.equal(hostReason({ state: 'normal', infra: true }, 'all'), 'infra')
})

test('label scale is bounded and monotonic', () => {
  assert.ok(labelScale(10) <= 1.06 && labelScale(1000) >= 0.82)
  assert.ok(labelScale(40) >= labelScale(120))
})

test('a caption hangs under its model and goes above it when that spot is taken', () => {
  const caption = { key: 'db', x: 500, y: 320, w: 90, h: 20, lift: 140, lead: [500, 250], reason: 'host' }
  const free = layoutLabels([caption], view).get('db')
  assert.deepEqual([free.dx, free.dy, free.leader], [0, 0, null])
  const above = layoutLabels([caption], { ...view, obstacles: [{ x: 440, y: 290, w: 120, h: 40 }] }).get('db')
  assert.deepEqual([above.dx, above.dy, above.leader], [0, -140, null])
  // Neither is free: it moves aside, and the leader line starts at the model, not at the empty caption spot.
  const aside = layoutLabels([caption], { ...view, obstacles: [{ x: 440, y: 290, w: 120, h: 40 }, { x: 440, y: 150, w: 120, h: 40 }] }).get('db')
  assert.ok(Math.hypot(aside.dx, aside.dy) > 6 && aside.visible)
  assert.deepEqual([aside.leader.x1, aside.leader.y1], [500, 250])
})
