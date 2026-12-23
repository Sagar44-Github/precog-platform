// Props of the lab scenes, built with the console's model kit: keys, flasks, the key press, the wax seal, the parcel
// frame, the listener on the network and the cable.
import * as THREE from 'three'
import { assemble, at, ball, block, box, cylinder, drum, face, gearShape, hoop, part, plate, polygon, ring, roundedRect } from '../../console/range/world/kit.js'

/** A key lying along x, its bow on the left, centred on the origin. The teeth follow `bits`. */
export function keyGeometry(bits = [3, 1, 2, 3, 1, 2]) {
  const parts = [hoop(0.4, 0.105, -0.95, 0, 0, { seg: 40, sides: 10 }), at(drum(0.13, 0.2, 0, -0.1, 0, { seg: 20, bevel: 0.02 }), -0.46, 0, 0, { rz: Math.PI / 2 }), block(1.75, 0.17, 0.17, 0.42, -0.085, 0, 0.05)]
  bits.forEach((h, i) => parts.push(block(0.12, 0.11 + h * 0.075, 0.13, 0.5 + i * 0.145, -0.16 - h * 0.075, 0, 0.02)))
  return assemble(parts)
}

/** The inside of a hollow piece: same shape, facing inwards. */
function inside(g) {
  const out = g.index ? g.toNonIndexed() : g.clone()
  for (const name of ['position', 'normal', 'uv']) {
    const a = out.attributes[name]
    const n = a.itemSize
    for (let i = 0; i < a.count; i += 3) for (let k = 0; k < n; k += 1) { const x = a.array[(i + 1) * n + k]; a.array[(i + 1) * n + k] = a.array[(i + 2) * n + k]; a.array[(i + 2) * n + k] = x }
  }
  const normal = out.attributes.normal.array
  for (let i = 0; i < normal.length; i += 1) normal[i] = -normal[i]
  return out
}

const FLASK = [[0, 0], [0.6, 0], [0.68, 0.05], [0.67, 0.14], [0.27, 0.92], [0.22, 1.02], [0.22, 1.3], [0.29, 1.34], [0.29, 1.39], [0.24, 1.4]]

/** A laboratory flask with coloured liquid: the well-known "mixing paint" picture of a key exchange. */
export class Flask {
  constructor(scene, color) {
    this.group = new THREE.Group()
    const points = FLASK.map(([x, y]) => new THREE.Vector2(x, y))
    const glass = new THREE.MeshStandardMaterial({ color: scene.colors.glass.clone(), transparent: true, opacity: scene.theme.glow ? 0.24 : 0.34, roughness: 0.06, metalness: 0.1, envMapIntensity: 2.4, side: THREE.DoubleSide, depthWrite: false })
    this.glass = new THREE.Mesh(new THREE.LatheGeometry(points, 40), glass)
    this.glass.renderOrder = 3
    const wall = 0.93
    const level = [[0, 0.04], [0.57 * wall, 0.04], [0.63 * wall, 0.08], [0.62 * wall, 0.15], [0.42 * wall, 0.6], [0, 0.6]]
    this.liquid = new THREE.Mesh(new THREE.LatheGeometry(level.map(([x, y]) => new THREE.Vector2(x, y)), 36), new THREE.MeshStandardMaterial({ color: color.clone(), emissive: color.clone(), emissiveIntensity: scene.theme.glow ? 0.16 : 0.22, roughness: 0.22, envMapIntensity: 1 }))
    this.liquid.castShadow = true
    this.group.add(this.liquid, this.glass)
    scene.root.add(this.group)
  }

  /** at: [x, y, z]; tilt in radians; fill 0 to 1; color: THREE.Color. */
  pose(position, { tilt = 0, fill = 1, color = null, size = 1 } = {}) {
    this.group.visible = size > 0.002
    if (!this.group.visible) return
    this.group.position.set(...position)
    this.group.rotation.z = tilt
    this.group.scale.setScalar(size)
    this.liquid.visible = fill > 0.02
    this.liquid.scale.set(1, Math.max(0.02, fill), 1)
    if (color) { this.liquid.material.color.copy(color); this.liquid.material.emissive.copy(color) }
  }
}

/** The key press (HKDF): a funnel on top, a working gear and screen, and a slot the key comes out of. */
export function pressGeometry() {
  const gear = (r, teeth, x, y, z, speed) => part(at(plate(gearShape(r, teeth, 0.2, 0.3), 0.12, { bevel: 0.012 }), x, y, z), 'metal', { tone: 0.95, move: { type: 'fan', speed, pivot: [x, y, z] } })
  return assemble([
    part(block(2.5, 0.2, 1.7, 0, 0, 0, 0.06), 'dark', { tone: 1.3 }),
    part(block(2.1, 1.35, 1.25, 0, 0.2, 0, 0.09)),
    part(block(1.7, 0.16, 1.05, 0, 1.55, 0, 0.05), 'dark', { tone: 1.2 }),
    part(cylinder(0.62, 0.2, 0.5, 0, 1.7, 0, 28, true), 'metal', { tone: 1.05 }),
    part(inside(cylinder(0.6, 0.18, 0.48, 0, 1.71, 0, 28, true)), 'dark', { tone: 1.2 }),
    part(ring(0.62, 0.045, 0, 2.2, 0, { seg: 32 }), 'metal', { tone: 1.2 }),
    part(block(1.0, 0.66, 0.06, -0.42, 0.72, 0.62, 0.03), 'dark'),
    part(face(0.88, 0.54, -0.42, 1.05, 0.655), 'screen', { phase: 0.4, glow: 1.1 }),
    gear(0.36, 10, 0.6, 1.1, 0.68, 1.6), gear(0.24, 7, 0.86, 0.66, 0.68, -2.3),
    part(block(1.5, 0.2, 0.1, 0, 0.3, 0.63, 0.03), 'dark', { tone: 0.5 }),
    ...[0, 1, 2, 3].map((i) => part(box(0.07, 0.07, 0.03, -0.82 + i * 0.13, 0.57, 0.64), 'led', { phase: i * 0.21, glow: 1.2 })),
    part(cylinder(0.07, 0.07, 1.1, 1.13, 0.4, 0.1, 10), 'metal'), part(cylinder(0.07, 0.07, 1.1, -1.13, 0.4, 0.1, 10), 'metal'),
  ])
}

/** The seal that carries the tag: a scalloped disc with a padlock pressed into it. Faces +z. */
export function sealGeometry() {
  const lock = [block(0.36, 0.28, 0.07, 0, -0.2, 0.12, 0.03), hoop(0.115, 0.032, 0, 0.08, 0.12, { seg: 18, sides: 6, arc: Math.PI })]
  return assemble([plate(gearShape(0.62, 18, 0.07, 0.001), 0.14, { bevel: 0.03, curve: 4 }), hoop(0.42, 0.035, 0, 0, 0.09, { seg: 40, sides: 6 }), ...lock])
}

/** A metal frame that holds a parcel of tiles, centred, facing +z. */
export function frameGeometry(w, h, thickness = 0.2, tone = 1) {
  const outer = roundedRect(w + thickness * 2, h + thickness * 2, 0.24)
  outer.holes.push(roundedRect(w, h, 0.1))
  const bolts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => part(at(drum(0.075, 0.07, 0, 0, 0, { seg: 12, bevel: 0.015 }), x * (w / 2 + thickness / 2), y * (h / 2 + thickness / 2), 0.2, { rx: Math.PI / 2 }), 'dark', { tone: 1.5 }))
  return assemble([part(plate(outer, 0.42, { bevel: 0.04 }), 'metal', { tone }), part(at(plate(roundedRect(w + 0.1, h + 0.1, 0.1), 0.06), 0, 0, -0.16), 'dark', { tone: 0.8 }), ...bolts])
}

/** The listener on the network: a dish on a mast. Its eye is a separate sign. */
export function listenerGeometry() {
  const dish = new THREE.SphereGeometry(0.72, 28, 10, 0, Math.PI * 2, 0, 0.95)
  return assemble([
    part(drum(0.62, 0.16, 0, 0, 0, { seg: 28 }), 'dark', { tone: 1.3 }),
    part(cylinder(0.08, 0.12, 1.5, 0, 0.16, 0, 14), 'metal'),
    ...[0, 2.1, 4.2].map((a) => part(at(box(0.05, 1.0, 0.05), Math.sin(a) * 0.3, 0.12, Math.cos(a) * 0.3, { rx: -Math.cos(a) * 0.42, rz: Math.sin(a) * 0.42 }), 'metal', { tone: 0.8 })),
    part(block(0.5, 0.36, 0.36, 0, 1.6, -0.06, 0.06), 'dark', { tone: 1.4 }),
    part(at(dish.clone().rotateX(-Math.PI / 2), 0, 1.86, 0.98)), part(inside(at(dish.rotateX(-Math.PI / 2), 0, 1.86, 0.99)), 'metal', { tone: 0.8 }),
    part(at(hoop(0.585, 0.03, 0, 0, 0, { seg: 40, sides: 6 }), 0, 1.86, 0.565), 'metal', { tone: 1.2 }),
    part(at(cylinder(0.03, 0.03, 0.5, 0, 0, 0, 8), 0, 1.86, 0.3, { rx: Math.PI / 2 }), 'metal'), part(ball(0.08, 0, 1.86, 0.84, 12), 'led', { glow: 1.4 }),
  ])
}

/** The public cable between the two sides: a dark duct with a light that runs along it. */
export function cableGeometry(length) {
  const n = Math.round(length / 0.42)
  const lights = Array.from({ length: n }, (_, i) => part(block(0.26, 0.05, 0.12, -length / 2 + (i + 0.5) * (length / n), 0.17, 0, 0.02), 'wave', { phase: i / 9, glow: 1.2 }))
  return assemble([part(block(length, 0.16, 0.5, 0, 0, 0, 0.06), 'dark', { tone: 1.5 }), part(block(length, 0.03, 0.24, 0, 0.155, 0, 0.01), 'dark', { tone: 0.6 }), ...lights])
}

/** The floor plate everything stands on, with a tiled top. */
export function floorGeometry(w, d, tone = 1) {
  const plateShape = roundedRect(w, d, 0.7)
  const body = new THREE.ExtrudeGeometry(plateShape, { depth: 0.42, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 10 }).rotateX(-Math.PI / 2).translate(0, -0.48, 0)
  return assemble([part(body, 'floor', { tone, phase: 4 })])
}

/** A tick, for "the tags match". Faces +z. */
export function tickGeometry() {
  const s = polygon([[-0.42, 0.02], [-0.26, 0.18], [-0.08, 0.0], [0.34, 0.42], [0.5, 0.26], [-0.08, -0.32]])
  return assemble([part(plate(s, 0.16, { bevel: 0.03 }), 'glow', { glow: 1 })])
}

/** A cross, for "refused". Faces +z. */
export function crossGeometry() {
  const bar = () => block(1.05, 0.22, 0.18, 0, -0.11, 0, 0.04)
  return assemble([part(at(bar(), 0, 0, 0, { rz: Math.PI / 4 }), 'glow', { glow: 1 }), part(at(bar(), 0, 0, 0, { rz: -Math.PI / 4 }), 'glow', { glow: 1 })])
}
