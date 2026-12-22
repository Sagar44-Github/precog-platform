// The signs that say what happened to a host, each a small 3D icon with its own shape, so the state never depends on
// colour alone: a warning triangle (compromised), an eye (detected), an anchor (attacker persists), a cross (patched),
// a padlock (contained), a map pin (where the attacker is) and a crown (the crown jewel). They turn to face the
// camera. All signs of one kind are one draw call.
import * as THREE from 'three'
import { modelMaterial } from '../engine/modelMaterial.js'
import { assemble, at, ball, block, box, cylinder, drum, hoop, part, plate, polygon, ring, roundedRect } from './kit.js'

function triangle(size, r = 0.16) {
  const pts = [[-size, -size * 0.78], [size, -size * 0.78], [0, size * 0.95]]
  const s = new THREE.Shape()
  pts.forEach((p, i) => {
    const a = pts[(i + 2) % 3]
    const b = pts[(i + 1) % 3]
    const to = (q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + ((q[0] - p[0]) / l) * r, p[1] + ((q[1] - p[1]) / l) * r] }
    const from = to(a)
    const next = to(b)
    if (i) s.lineTo(...from)
    else s.moveTo(...from)
    s.quadraticCurveTo(p[0], p[1], ...next)
  })
  s.closePath()
  return s
}

const bob = (phase = 0) => ({ type: 'bob', speed: 1.8, amount: 0.07, phase })
const withMove = (parts, move) => parts.map(([g, surface, options]) => part(g, surface, { ...options, move }))

const MARKS = {
  warning: () => withMove([
    [plate(triangle(0.5), 0.14, { bevel: 0.03 }), 'glow', { glow: 0.75 }],
    [at(plate(triangle(0.37, 0.12), 0.17, { bevel: 0.005 }), 0, -0.01, 0), 'dark', { tone: 0.8 }],
    [at(plate(polygon([[-0.045, -0.04], [0.045, -0.04], [0.062, 0.26], [-0.062, 0.26]]), 0.2, { bevel: 0.004 }), 0, -0.05, 0), 'glow', { glow: 1.3 }],
    [box(0.1, 0.09, 0.2, 0, -0.25, 0), 'glow', { glow: 1.3 }],
  ], bob()),
  eye: () => {
    const lens = new THREE.Shape()
    lens.moveTo(-0.42, 0)
    lens.quadraticCurveTo(0, 0.42, 0.42, 0)
    lens.quadraticCurveTo(0, -0.42, -0.42, 0)
    const hole = new THREE.Path()
    hole.moveTo(-0.3, 0)
    hole.quadraticCurveTo(0, -0.27, 0.3, 0)
    hole.quadraticCurveTo(0, 0.27, -0.3, 0)
    const outline = lens.clone()
    outline.holes.push(hole)
    return withMove([
      [plate(lens, 0.05, { bevel: 0.005 }), 'dark', { tone: 0.8 }],
      [plate(outline, 0.12, { bevel: 0.01 }), 'glow', { glow: 1 }],
      [ball(0.13, 0, 0, 0.02, 14), 'glow', { glow: 1.2 }],
    ], bob(1.2))
  },
  cross: () => withMove([
    [plate(roundedRect(0.62, 0.62, 0.16), 0.1), 'dark', { tone: 0.8 }],
    [box(0.42, 0.15, 0.16, 0, -0.075, 0), 'glow', { glow: 1.1 }],
    [box(0.15, 0.42, 0.16, 0, -0.21, 0), 'glow', { glow: 1.1 }],
  ], bob(2.1)),
  anchor: () => withMove([
    [box(0.1, 0.72, 0.1, 0, -0.36, 0), 'glow', { glow: 0.9 }],
    [box(0.4, 0.09, 0.1, 0, 0.14, 0), 'glow', { glow: 0.9 }],
    [at(hoop(0.1, 0.04, 0, 0, 0, { seg: 14, sides: 5 }), 0, 0.45, 0), 'glow', { glow: 0.9 }],
    [hoop(0.32, 0.055, 0, -0.06, 0, { seg: 16, sides: 5, arc: Math.PI, start: Math.PI }), 'glow', { glow: 0.9 }],
    [at(new THREE.ConeGeometry(0.11, 0.2, 6), -0.33, -0.02, 0), 'glow', { glow: 0.9 }],
    [at(new THREE.ConeGeometry(0.11, 0.2, 6), 0.33, -0.02, 0), 'glow', { glow: 0.9 }],
  ], bob(0.7)),
  lock: () => withMove([
    [block(0.6, 0.46, 0.2, 0, -0.34, 0, 0.06), 'glow', { glow: 0.8 }],
    [hoop(0.18, 0.05, 0, 0.12, 0, { seg: 16, sides: 5, arc: Math.PI }), 'metal', { tone: 1.1 }],
    [box(0.06, 0.18, 0.22, 0, -0.2, 0), 'dark', { tone: 0.7 }],
  ], bob(1.5)),
  pin: () => {
    const move = { type: 'bob', speed: 2.6, amount: 0.16 }
    return withMove([
      [ball(0.36, 0, 0.62, 0, 22), 'glow', { glow: 0.7 }],
      [at(new THREE.ConeGeometry(0.3, 0.72, 20, 1, true).rotateX(Math.PI), 0, 0.16, 0), 'glow', { glow: 0.7 }],
      [at(drum(0.17, 0.06, 0, 0, 0, { seg: 18, bevel: 0.01 }), 0, 0.62, 0.32, { rx: Math.PI / 2 }), 'paper', {}],
      [at(drum(0.08, 0.06, 0, 0, 0, { seg: 14, bevel: 0.01 }), 0, 0.62, 0.36, { rx: Math.PI / 2 }), 'dark', { tone: 0.7 }],
    ], move)
  },
  crown: () => {
    const move = { type: 'spinBob', speed: 0.9, amount: 0.06 }
    const n = 5
    const parts = [[cylinder(0.36, 0.33, 0.17, 0, -0.2, 0, 20, true), 'glow', { glow: 0.55 }], [ring(0.345, 0.035, 0, -0.2, 0, { seg: 24, sides: 5 }), 'glow', { glow: 0.9 }]]
    for (let i = 0; i < n; i += 1) {
      const a = (i * Math.PI * 2) / n
      const spike = plate(polygon([[-0.17, 0], [0.17, 0], [0, 0.3]]), 0.05, { bevel: 0.01 })
      parts.push([at(at(spike, 0, -0.06, 0.34), 0, 0, 0, { ry: a }), 'glow', { glow: 0.75 }])
      parts.push([ball(0.055, Math.sin(a) * 0.35, 0.27, Math.cos(a) * 0.35, 8), 'paper', {}])
    }
    return withMove(parts, move)
  },
}

const cache = new Map()
export function markGeometry(name) {
  if (!cache.has(name)) {
    const g = assemble(MARKS[name]())
    g.name = `mark:${name}`
    g.userData.shared = true
    cache.set(name, g)
  }
  return cache.get(name)
}

/** Four corner brackets on the floor around a host tile: the selection frame. */
export function bracketGeometry(size = 2.95) {
  const h = size / 2
  const arm = 0.62
  const parts = []
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    parts.push(part(box(arm, 0.05, 0.09, sx * (h - arm / 2), 0, sz * h), 'glow', { glow: 1.1 }), part(box(0.09, 0.05, arm, sx * h, 0, sz * (h - arm / 2)), 'glow', { glow: 1.1 }))
  }
  return assemble(parts)
}

/** All signs of one kind. set() places them, face() turns them to the camera. */
export class MarkLayer {
  constructor(parent, name, color, capacity, { shared, theme }) {
    const source = markGeometry(name)
    const geometry = new THREE.BufferGeometry()
    for (const [key, attribute] of Object.entries(source.attributes)) geometry.setAttribute(key, attribute)
    geometry.setAttribute('aState', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4))
    geometry.boundingSphere = source.boundingSphere
    geometry.boundingBox = source.boundingBox
    this.mesh = new THREE.InstancedMesh(geometry, modelMaterial(shared, theme), capacity)
    this.mesh.name = `marks-${name}`
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    this.mesh.userData.mark = name
    for (let i = 0; i < capacity; i += 1) this.mesh.setColorAt(i, color)
    this.items = []
    this.yaw = null
    this.free = name === 'crown' // turns by itself
    parent.add(this.mesh)
  }

  /** items: [{ id, x, y, z, scale }] */
  set(items) {
    this.items = items
    this.mesh.count = items.length
    this.mesh.visible = items.length > 0
    this.yaw = null
  }

  face(yaw) {
    if (!this.items.length || (this.yaw !== null && (this.free || Math.abs(yaw - this.yaw) < 0.004))) return
    this.yaw = yaw
    const m = new THREE.Matrix4()
    this.items.forEach((it, i) => {
      const s = it.scale ?? 1
      m.makeRotationY(this.free ? 0 : yaw).scale(new THREE.Vector3(s, s, s)).setPosition(it.x, it.y, it.z)
      this.mesh.setMatrixAt(i, m)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    releaseCopy(this.mesh.geometry)
    this.mesh.material.dispose()
    this.mesh.dispose()
  }
}

/** Frees a geometry whose vertex attributes belong to a shared one: only its own instanced data is released. */
export function releaseCopy(geometry) {
  for (const key of Object.keys(geometry.attributes)) if (key !== 'aState') geometry.deleteAttribute(key)
  geometry.dispose()
}
