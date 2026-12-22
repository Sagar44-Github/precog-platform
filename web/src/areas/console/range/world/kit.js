// The model kit: small helpers that build the console's 3D models out of primitives. Every part carries its surface
// (painted metal, dark plastic, glow, LED, screen...) and its motion (spin, bob, slide...) as vertex attributes, so a
// whole detailed, animated model stays ONE geometry with ONE material: one draw call per type, however many parts.
// The shader that reads these attributes is engine/modelMaterial.js. No colours here: they come from CSS tokens.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

/** What a surface is made of. The numbers are read by the shader. */
export const SURFACE = Object.freeze({ body: 0, dark: 1, glow: 2, led: 3, screen: 4, wave: 5, metal: 6, paper: 7, floor: 8, brick: 9, paint: 10, hazard: 11 })

/** How a part moves. Rotations turn around the part's pivot. */
export const MOTION = Object.freeze({ none: 0, spin: 1, bob: 2, spinBob: 3, sway: 4, slide: 5, lift: 6, fan: 7, feed: 8, drop: 9 })

const KEEP = ['position', 'normal', 'uv']

/**
 * Tags a geometry with its surface and motion.
 * surface: a SURFACE name. tone: brightness of the surface colour. phase: offset for blinking and waves.
 * glow: strength of the light it gives off. move: { type, speed, amount, phase, pivot }.
 */
export function part(geometry, surface = 'body', { tone = 1, phase = 0, glow = 1, move = null } = {}) {
  let g = geometry
  if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat }
  for (const name of Object.keys(g.attributes)) if (!KEEP.includes(name)) g.deleteAttribute(name)
  const n = g.attributes.position.count
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2))
  const kind = SURFACE[surface] ?? SURFACE.body
  const look = new Float32Array(n * 4)
  const motion = new Float32Array(n * 4)
  const pivot = new Float32Array(n * 3)
  const m = move ? [MOTION[move.type] || 0, move.speed ?? 1, move.amount ?? 0, move.phase ?? 0] : [0, 0, 0, 0]
  const p = move?.pivot || [0, 0, 0]
  for (let i = 0; i < n; i += 1) {
    look[i * 4] = kind; look[i * 4 + 1] = tone; look[i * 4 + 2] = phase; look[i * 4 + 3] = glow
    motion.set(m, i * 4)
    pivot.set(p, i * 3)
  }
  g.setAttribute('aPart', new THREE.BufferAttribute(look, 4))
  g.setAttribute('aMove', new THREE.BufferAttribute(motion, 4))
  g.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3))
  return g
}

/** Merges tagged parts into one geometry and frees the pieces. */
export function assemble(parts) {
  const list = parts.flat(3).filter(Boolean).map((g) => (g.attributes.aPart ? g : part(g)))
  const merged = mergeGeometries(list, false)
  list.forEach((g) => g.dispose())
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}

/** Moves (and turns) a geometry in place. Rotation is applied first, around its own origin. */
export function at(g, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0 } = {}) {
  if (rx) g.rotateX(rx)
  if (ry) g.rotateY(ry)
  if (rz) g.rotateZ(rz)
  g.translate(x, y, z)
  return g
}

// ---------- primitives (y is the bottom of the piece unless said otherwise) ----------

/** Plain box: for small parts where a chamfer would never be seen. */
export function box(w, h, d, x = 0, y = 0, z = 0) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z)
}

/** Box with chamfered edges, which catch the light. */
export function block(w, h, d, x = 0, y = 0, z = 0, r = 0.05) {
  const radius = Math.min(r, w / 2.01, h / 2.01, d / 2.01)
  return new RoundedBoxGeometry(w, h, d, 1, radius).translate(x, y + h / 2, z)
}

export function cylinder(rTop, rBottom, h, x = 0, y = 0, z = 0, seg = 16, open = false) {
  return new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, open).translate(x, y + h / 2, z)
}

/** Flat drum with chamfered rims (a disk platter, a database layer, a base plate). Returns several pieces. */
export function drum(r, h, x = 0, y = 0, z = 0, { bevel = 0.05, seg = 32 } = {}) {
  const b = Math.min(bevel, h / 2.2)
  return mergeGeometries([
    cylinder(r, r, h - 2 * b, x, y + b, z, seg, true),
    cylinder(r - b, r, b, x, y + h - b, z, seg, true),
    cylinder(r, r - b, b, x, y, z, seg, true),
    new THREE.CircleGeometry(r - b, seg).rotateX(-Math.PI / 2).translate(x, y + h, z),
  ].map(flat), false)
}

export function ball(r, x = 0, y = 0, z = 0, seg = 16) {
  return new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.6))).translate(x, y, z)
}

/** Ring lying flat (its hole faces up). arc < 2 pi gives an open arc. */
export function ring(r, tube, x = 0, y = 0, z = 0, { seg = 32, sides = 6, arc = Math.PI * 2, start = 0 } = {}) {
  return new THREE.TorusGeometry(r, tube, sides, seg, arc).rotateZ(start).rotateX(-Math.PI / 2).translate(x, y, z)
}

/** Ring standing up, facing the viewer (+z). */
export function hoop(r, tube, x = 0, y = 0, z = 0, { seg = 28, sides = 6, arc = Math.PI * 2, start = 0 } = {}) {
  return new THREE.TorusGeometry(r, tube, sides, seg, arc).rotateZ(start).translate(x, y, z)
}

/** Flat rectangle facing +z with uv 0..1: a display. (x, y) is its centre. */
export function face(w, h, x = 0, y = 0, z = 0) {
  return new THREE.PlaneGeometry(w, h).translate(x, y, z)
}

/** An outline pushed into a plate, standing up and facing +z; centred in depth. points: [[x, y], ...]. */
export function plate(shape, depth = 0.1, { bevel = 0.015, curve = 8 } = {}) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, depth - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: curve })
  g.translate(0, 0, -(depth - bevel * 2) / 2)
  return g
}

export function polygon(points) {
  const s = new THREE.Shape()
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)))
  s.closePath()
  return s
}

/** Rounded rectangle centred on (0, 0). */
export function roundedRect(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  const k = Math.min(r, w / 2, h / 2)
  s.moveTo(x + k, y)
  s.lineTo(x + w - k, y)
  s.quadraticCurveTo(x + w, y, x + w, y + k)
  s.lineTo(x + w, y + h - k)
  s.quadraticCurveTo(x + w, y + h, x + w - k, y + h)
  s.lineTo(x + k, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - k)
  s.lineTo(x, y + k)
  s.quadraticCurveTo(x, y, x + k, y)
  return s
}

/** Flat frame (a rounded square outline) lying on the ground. */
export function groundFrame(w, d, thickness, r, depth = 0.05) {
  const outer = roundedRect(w, d, r)
  outer.holes.push(roundedRect(w - thickness * 2, d - thickness * 2, Math.max(0.02, r - thickness)))
  return new THREE.ExtrudeGeometry(outer, { depth, bevelEnabled: false, curveSegments: 5 }).rotateX(-Math.PI / 2)
}

export function gearShape(r, teeth = 9, depth = 0.24, hole = 0.36) {
  const s = new THREE.Shape()
  const step = (Math.PI * 2) / teeth
  for (let i = 0; i < teeth; i += 1) {
    const a = i * step
    const pts = [[0.02, r * (1 - depth)], [0.14, r], [0.38, r], [0.5, r * (1 - depth)]]
    pts.forEach(([k, rad], j) => {
      const t = a + k * step * 1.02
      const x = Math.cos(t) * rad
      const y = Math.sin(t) * rad
      if (i === 0 && j === 0) s.moveTo(x, y)
      else s.lineTo(x, y)
    })
  }
  s.closePath()
  const h = new THREE.Path()
  h.absarc(0, 0, r * hole, 0, Math.PI * 2, true)
  s.holes.push(h)
  return s
}

/** Non-indexed copy (mergeGeometries needs every piece indexed or none). */
function flat(g) {
  if (!g.index) return g
  const out = g.toNonIndexed()
  g.dispose()
  return out
}
