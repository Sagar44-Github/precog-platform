// Unit tests for the 3D range's pure logic: curves, quality scaling, city layout, actions, effects,
// picking, the AES trace flattening, bit-planes, exporters and the guided demo checks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createPath, bezier3, bspline3, catmullRom, arcPoints, length, sub } from './engine/curves.js'
import { createAutoQuality, frameStats, initialQuality, presetFor, QUALITY_ORDER, stepAutoQuality } from './engine/quality.js'
import { insideBox, nearestPoint } from './engine/picking.js'
import { parseComputed } from './engine/palette.js'
import { computeLayout, zoneGroups } from './world/layout.js'
import { ACTIONS_BY_ID, actionsFor, checkAction, sidesFor } from './logic/actions.js'
import { effectsFor, newEvents, tone } from './logic/effects.js'
import { guideProgress, GUIDE_STEPS } from './logic/guide.js'
import { benchmarkCsv, equationsLatex, sweepCsv, toCsv } from './logic/exporters.js'
import { traceSteps } from './labs/CryptoStage.js'
import { bitPlane, planeDiff } from './labs/StegoStage.js'

const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'))
const demo = fixture('demo-6')
const office = fixture('office-40')
const close = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps

// ---------- curves ----------
test('curves pass through their end points', () => {
  const p = [[0, 0, 0], [1, 2, 0], [3, 2, 1], [4, 0, 0]]
  assert.deepEqual(bezier3(...p, 0), p[0])
  assert.deepEqual(bezier3(...p, 1), p[3])
  // Centripetal Catmull-Rom interpolates the middle control points.
  const c0 = catmullRom(...p, 0)
  const c1 = catmullRom(...p, 1)
  assert.ok(length(sub(c0, p[1])) < 1e-9)
  assert.ok(length(sub(c1, p[2])) < 1e-9)
  // A uniform cubic B-spline only approximates: at t = 0 it is (p0 + 4 p1 + p2) / 6.
  const b0 = bspline3(...p, 0)
  assert.ok(close(b0[0], (0 + 4 * 1 + 3) / 6) && close(b0[1], (0 + 8 + 2) / 6))
})

test('paths are arc-length parameterised: equal t steps cover equal distance', () => {
  const path = createPath([[0, 0, 0], [10, 0, 0], [10, 0, 1], [30, 0, 1]], { kind: 'catmull', samples: 64 })
  assert.ok(path.length > 30 && path.length < 34, `length ${path.length}`)
  // Distance along the curve between t = i/10 and (i+1)/10, measured with fine sub-steps.
  const along = (t0, t1) => {
    let d = 0
    let prev = path.point(t0)
    for (let k = 1; k <= 60; k += 1) { const q = path.point(t0 + ((t1 - t0) * k) / 60); d += length(sub(q, prev)); prev = q }
    return d
  }
  const gaps = Array.from({ length: 10 }, (_, i) => along(i / 10, (i + 1) / 10))
  const mean = gaps.reduce((s, v) => s + v, 0) / gaps.length
  assert.ok(close(mean * 10, path.length, path.length * 0.02))
  for (const g of gaps) assert.ok(Math.abs(g - mean) / mean < 0.05, `uneven step ${g} vs ${mean}`)
  const t = path.tangent(0.5)
  assert.ok(close(length(t), 1, 1e-6))
  assert.ok(createPath([[0, 0, 0], [5, 1, 0], [10, 0, 0]], { kind: 'bspline' }).length > 6)
  assert.ok(createPath([[0, 0, 0], [3, 2, 0], [7, 2, 0], [10, 0, 0]], { kind: 'bezier' }).length > 10)
  assert.throws(() => createPath([[0, 0, 0], [1, 1, 1], [2, 0, 0]], { kind: 'bezier' }))
})

test('arcPoints lifts the middle of a link', () => {
  const pts = arcPoints([0, 0, 0], [10, 0, 0], 0.25, 4)
  assert.equal(pts.length, 5)
  assert.ok(pts[2][1] > 2)
  assert.deepEqual(pts[0], [0, 0, 0])
})

// ---------- quality ----------
test('quality presets grow monotonically and respect the device pixel ratio', () => {
  assert.deepEqual(QUALITY_ORDER, ['low', 'medium', 'high', 'ultra'])
  const particles = QUALITY_ORDER.map((q) => presetFor(q, 2).particles)
  assert.deepEqual([...particles].sort((a, b) => a - b), particles)
  assert.equal(presetFor('ultra', 1).pixelRatio, 1)
  assert.equal(presetFor('nonsense').level, 'medium')
  assert.equal(initialQuality({ webgl2: false }), 'low')
  assert.equal(initialQuality({ cores: 8 }), 'high')
  assert.equal(initialQuality({ cores: 8, reducedMotion: true }), 'medium')
})

test('auto quality steps down one level after two seconds under 30 FPS and never steps up', () => {
  let state = createAutoQuality()
  let level = 'high'
  const changes = []
  for (let i = 0; i < 400; i += 1) {
    const r = stepAutoQuality(state, level, 50) // 20 FPS
    state = r.next
    if (r.change) { changes.push(r.change); level = r.change }
  }
  assert.deepEqual(changes, ['medium', 'low'])
  assert.equal(state.downgrades, 2)
  for (let i = 0; i < 300; i += 1) {
    const r = stepAutoQuality(state, level, 8) // 125 FPS
    state = r.next
    assert.equal(r.change, null)
  }
  // Disabled: no change however slow.
  let off = createAutoQuality()
  for (let i = 0; i < 300; i += 1) {
    const r = stepAutoQuality(off, 'ultra', 100, false)
    off = r.next
    assert.equal(r.change, null)
  }
})

test('frame stats report fps, average and p95', () => {
  const s = frameStats([10, 10, 10, 10, 20])
  assert.ok(close(s.avgMs, 12))
  assert.ok(close(s.fps, 1000 / 12))
  assert.equal(s.p95Ms, 20)
  assert.equal(frameStats([]).fps, 0)
})

// ---------- palette ----------
test('computed CSS colours parse into linear colours', () => {
  const red = parseComputed('rgb(255, 0, 0)')
  assert.ok(close(red.r, 1) && close(red.g, 0))
  const mid = parseComputed('color(srgb 0.5 0.5 0.5)')
  assert.ok(mid.r > 0.2 && mid.r < 0.23, `sRGB 0.5 is about 0.214 linear, got ${mid.r}`)
  assert.throws(() => parseComputed('transparent'))
})

// ---------- layout ----------
test('layout is deterministic and gives every host and infra node a position', () => {
  const a = computeLayout(office)
  const b = computeLayout(office)
  assert.deepEqual(a, b)
  for (const h of office.hosts) assert.ok(a.nodes[h.id], `host ${h.id} placed`)
  for (const i of office.infra) assert.ok(a.nodes[i.id], `infra ${i.id} placed`)
  assert.equal(a.districts.length, new Set(office.hosts.map((h) => h.zone)).size)
  assert.ok(a.bounds.radius > 10)
})

test('free-standing hosts in one district never overlap', () => {
  const layout = computeLayout(office)
  const free = office.hosts.filter((h) => !layout.nodes[h.id].rack)
  for (let i = 0; i < free.length; i += 1) {
    for (let j = i + 1; j < free.length; j += 1) {
      const p = layout.nodes[free[i].id].position
      const q = layout.nodes[free[j].id].position
      assert.ok(Math.hypot(p[0] - q[0], p[2] - q[2]) > 1.5, `${free[i].id} overlaps ${free[j].id}`)
    }
  }
  const districts = layout.districts
  for (let i = 0; i < districts.length; i += 1) {
    for (let j = i + 1; j < districts.length; j += 1) {
      const A = districts[i]
      const B = districts[j]
      const overlapX = Math.abs(A.center[0] - B.center[0]) < (A.size[0] + B.size[0]) / 2
      const overlapZ = Math.abs(A.center[1] - B.center[1]) < (A.size[1] + B.size[1]) / 2
      assert.ok(!(overlapX && overlapZ), `${A.id} and ${B.id} overlap`)
    }
  }
})

test('racks group servers by slot and decoys stand on the street', () => {
  const g = zoneGroups([{ id: 'a', rack: 'r2', slot: 2 }, { id: 'b', rack: 'r2', slot: 1 }, { id: 'c', rack: 'r1', slot: 0 }, { id: 'd', rack: 'r1', decoy: true }, { id: 'e' }])
  assert.deepEqual(g.racks.map((r) => r.id), ['r1', 'r2'])
  assert.deepEqual(g.racks[1].hosts.map((h) => h.id), ['b', 'a'])
  assert.deepEqual(g.free.map((h) => h.id), ['e', 'd'])
  assert.throws(() => computeLayout({}))
})

// ---------- actions ----------
const baseSession = (mode = 'sandbox', extra = {}) => ({
  mode, status: 'active',
  hosts: Object.fromEntries(demo.hosts.map((h) => [h.id, { state: 'normal', patched: [], scanned: false }])),
  attacker: { foothold: [], position: null },
  defender: { ap: 3 },
  isolated_zones: [],
  links: {},
  ...extra,
})

test('sides follow the mode', () => {
  assert.deepEqual(sidesFor('sandbox'), ['attacker', 'defender'])
  assert.deepEqual(sidesFor('red'), ['attacker'])
  assert.deepEqual(sidesFor('blue'), ['defender'])
  assert.deepEqual(sidesFor('auto'), ['defender'])
})

test('initial access needs an entry point; later moves need a foothold', () => {
  const session = baseSession()
  const entry = demo.entry_points[0]
  const inner = demo.hosts.find((h) => !demo.entry_points.includes(h.id)).id
  assert.equal(checkAction('initial_access', { session, network: demo, selection: { kind: 'host', id: entry } }).enabled, true)
  const blocked = checkAction('initial_access', { session, network: demo, selection: { kind: 'host', id: inner } })
  assert.equal(blocked.enabled, false)
  assert.match(blocked.reason, /entry point/)
  assert.match(checkAction('lateral_move', { session, network: demo, selection: { kind: 'host', id: inner } }).reason, /initial access/i)
  assert.match(checkAction('exploit', { session: baseSession('sandbox', { attacker: { foothold: [entry], position: entry } }), network: demo, selection: { kind: 'host', id: inner } }).reason, /Scan/)
})

test('defender actions respect action points, read-only and the mode', () => {
  const host = demo.hosts[0].id
  const sel = { kind: 'host', id: host }
  assert.equal(checkAction('contain', { session: baseSession('blue', { defender: { ap: 0 } }), network: demo, selection: sel }).enabled, false)
  assert.equal(checkAction('contain', { session: baseSession('blue'), network: demo, selection: sel }).enabled, true)
  assert.equal(checkAction('contain', { session: baseSession('red'), network: demo, selection: sel }).enabled, false)
  assert.match(checkAction('contain', { session: baseSession(), network: demo, selection: sel, readOnly: true }).reason, /Viewers/)
  assert.equal(checkAction('rotate_keys', { session: baseSession(), network: demo, selection: null }).enabled, true)
  const zone = checkAction('isolate_zone', { session: baseSession(), network: demo, selection: sel })
  assert.equal(zone.target, demo.hosts[0].zone)
  assert.equal(checkAction('contain', { session: { ...baseSession(), status: 'attacker_won' }, network: demo, selection: sel }).enabled, false)
})

test('encrypted C2 sends from the attacker position to the internet', () => {
  const entry = demo.entry_points[0]
  const r = checkAction('send_encrypted', { session: baseSession('sandbox', { attacker: { foothold: [entry], position: entry } }), network: demo, selection: null })
  assert.deepEqual([r.enabled, r.target, r.source], [true, 'internet', entry])
  assert.equal(actionsFor('attacker', { session: baseSession(), network: demo, selection: null }).length, 9)
  assert.equal(Object.keys(ACTIONS_BY_ID).length, 17)
})

// ---------- effects ----------
test('events map to the visual language: red happened, violet predicted, teal defended', () => {
  assert.equal(tone({ actor: 'attacker', result: 'success' }), 'happened')
  assert.equal(tone({ actor: 'attacker', result: 'blocked' }), 'defended')
  assert.equal(tone({ actor: 'precog' }), 'predicted')
  assert.equal(tone({ actor: 'defender' }), 'defended')
  const hit = effectsFor({ actor: 'attacker', action: 'lateral_move', result: 'success', target: 'h2', path: ['h1', 'h2'] }).map((e) => e.type)
  assert.deepEqual(hit, ['trail', 'impact', 'shockwave', 'focus'])
  assert.deepEqual(effectsFor({ actor: 'attacker', action: 'lateral_move', result: 'redirected', target: 'h2', path: ['h1', 'h2'] }).map((e) => e.type), ['trail', 'twin-hit'])
  const packet = effectsFor({ actor: 'attacker', action: 'send_encrypted', result: 'success', path: ['a', 'b'], detail: { packet: { tampered: true, bytes: 64 } } })[0]
  assert.equal(packet.tampered, true)
  assert.equal(effectsFor({ actor: 'defender', action: 'contain', result: 'failure' }).length, 0)
  assert.equal(effectsFor({ actor: 'system', action: 'game_over', result: 'defender_won', summary: 'x' })[0].type, 'outcome')
  assert.deepEqual(effectsFor(null), [])
  assert.deepEqual(newEvents([{ seq: 3 }, { seq: 1 }, { seq: 2 }], 1).map((e) => e.seq), [2, 3])
})

// ---------- picking ----------
test('box select keeps visible points inside the rectangle', () => {
  const pts = [{ id: 'a', x: 10, y: 10 }, { id: 'b', x: 50, y: 50 }, { id: 'c', x: 20, y: 20, visible: false }, { id: 'd', x: 100, y: 5 }]
  assert.deepEqual(insideBox(pts, { x0: 0, y0: 0, x1: 60, y1: 60 }), ['a', 'b'])
  assert.deepEqual(insideBox(pts, { x0: 200, y0: 200, x1: 300, y1: 300 }), [])
})

// ---------- crypto / stego ----------
test('AES trace steps flatten rounds in order', () => {
  const trace = { aes: { blocks: [{ rounds: [
    { round: 0, stages: [{ op: 'AddRoundKey', matrix: [[1]], state: '01', round_key: 'aa', round_key_matrix: [[2]] }] },
    { round: 1, stages: [{ op: 'SubBytes', matrix: [[3]], state: '03' }, { op: 'ShiftRows', matrix: [[4]], state: '04' }] },
  ] }] } }
  const steps = traceSteps(trace)
  assert.deepEqual(steps.map((s) => `${s.round}:${s.op}`), ['0:AddRoundKey', '1:SubBytes', '1:ShiftRows'])
  assert.equal(steps[0].roundKey, 'aa')
  assert.equal(steps[1].roundKey, null)
  assert.deepEqual(traceSteps(null), [])
  assert.deepEqual(traceSteps({ aes: { blocks: [{}] } }), [])
})

test('bit-planes and LSB differences are computed per pixel', () => {
  // Two pixels: (1, 2, 4, 255) and (128, 0, 0, 255)
  const a = new Uint8Array([1, 2, 4, 255, 128, 0, 0, 255])
  assert.deepEqual([...bitPlane(a, 2, 1, 0)], [1, 0])
  assert.deepEqual([...bitPlane(a, 2, 1, 1)], [1, 0])
  assert.deepEqual([...bitPlane(a, 2, 1, 7)], [0, 1])
  const b = new Uint8Array([0, 2, 4, 255, 128, 0, 0, 255])
  assert.deepEqual([...planeDiff(a, b, 2, 1, 0)], [1, 0])
  assert.deepEqual([...planeDiff(a, a, 2, 1, 0)], [0, 0])
})

test('exports: LaTeX blocks and CSV with quoting', () => {
  const tex = equationsLatex([{ title: 'Tag', symbolic: 'T = E_K(J_0)', numeric: 'T = 8c' }])
  assert.match(tex, /\\begin\{align\}/)
  assert.match(tex, /% Tag/)
  assert.equal(toCsv(['a', 'b'], [['x,y', 'he said "hi"'], [null, 2]]), 'a,b\n"x,y","he said ""hi"""\n,2')
  const bench = benchmarkCsv({ rows: [{ bytes: 16, runs: 5, encrypt_ms: { mean: 0.1, std: 0.01 }, decrypt_ms: { mean: 0.2 }, throughput_mb_s: 1.5, ciphertext_entropy: 3.9 }] })
  assert.equal(bench.split('\n')[1], '16,5,0.1,0.01,0.2,1.5,3.9')
  assert.equal(sweepCsv({ rows: [{ payload_bytes: 10, utilisation: 0.1, mse: 0.5, psnr_db: null, ssim: 1, chi_p: 0.2, suspicious: false, changed_pixels_pct: 3 }] }).split('\n')[1], '10,0.1,0.5,,1,0.2,false,3')
})

// ---------- guided demo ----------
test('guided demo progress follows the real session state', () => {
  const none = guideProgress({})
  assert.equal(none.current, 0)
  const started = { preset: 'demo-6', mode: 'sandbox', hosts: { a: { state: 'compromised' }, b: { state: 'shadowed' } }, forecast: { targets: [] } }
  const p = guideProgress({ session: started, events: [{ result: 'redirected' }], tab: 'forecast' })
  assert.deepEqual(p.states.slice(0, 5).map((s) => s.complete), [true, true, true, true, true])
  assert.equal(GUIDE_STEPS[p.current].id, 'c2')
  const all = guideProgress({ session: started, events: [{ result: 'redirected' }, { action: 'send_encrypted', detail: { packet: { tampered: true } } }], tab: 'results', stage: 'stego', trace: {}, embed: {} })
  assert.ok(all.states.filter((s) => !s.complete).every((s) => ['forecast', 'crypto'].includes(s.id)))
})

test('near-host picking returns the closest visible host inside the radius only', () => {
  const pts = [{ id: 'a', x: 100, y: 100 }, { id: 'b', x: 110, y: 104 }, { id: 'c', x: 107, y: 101, visible: false }]
  assert.equal(nearestPoint(pts, { x: 108, y: 103 }, 14).id, 'b')
  assert.equal(nearestPoint(pts, { x: 101, y: 99 }, 14).id, 'a')
  assert.equal(nearestPoint(pts, { x: 200, y: 200 }, 14), null)
  assert.equal(nearestPoint([], { x: 0, y: 0 }, 14), null)
})
