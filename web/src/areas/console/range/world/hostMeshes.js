// Procedural host models. Each type is a few primitives merged into ONE BufferGeometry (one draw call per
// type when instanced), with a high-detail and a low-detail (LOD) version. Units: about 1.6 tall.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y + h / 2, z)
  return g
}

function cyl(rt, rb, h, x = 0, y = 0, z = 0, seg = 20) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg)
  g.translate(x, y + h / 2, z)
  return g
}

function sphere(r, x = 0, y = 0, z = 0, seg = 16) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg / 2))
  g.translate(x, y, z)
  return g
}

function torus(r, t, x = 0, y = 0, z = 0, seg = 24) {
  const g = new THREE.TorusGeometry(r, t, 6, seg)
  g.rotateX(Math.PI / 2)
  g.translate(x, y, z)
  return g
}

function merge(parts) {
  const clean = parts.map((g) => (g.index ? g.toNonIndexed() : g))
  clean.forEach((g) => { for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name) })
  const merged = mergeGeometries(clean, false)
  parts.forEach((g) => g.dispose())
  clean.forEach((g) => g.dispose())
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}

const PLINTH = () => cyl(0.78, 0.86, 0.12, 0, 0, 0, 28)

const BUILDERS = {
  workstation: () => [PLINTH(), box(1.1, 0.06, 0.6, 0, 0.62, 0), box(0.06, 0.5, 0.06, -0.45, 0.12, -0.2), box(0.06, 0.5, 0.06, 0.45, 0.12, -0.2),
    box(0.06, 0.5, 0.06, -0.45, 0.12, 0.2), box(0.06, 0.5, 0.06, 0.45, 0.12, 0.2), box(0.8, 0.5, 0.05, 0, 0.74, -0.15), box(0.1, 0.1, 0.1, 0, 0.68, -0.1),
    box(0.26, 0.56, 0.5, 0.62, 0.12, 0)],
  laptop: () => [PLINTH(), box(0.8, 0.05, 0.55, 0, 0.5, 0.05), (() => { const g = box(0.8, 0.5, 0.04, 0, 0, 0); g.rotateX(-0.25); g.translate(0, 0.55, -0.22); return g })(), box(0.9, 0.38, 0.62, 0, 0.12, 0)],
  printer: () => [PLINTH(), box(0.9, 0.55, 0.7, 0, 0.12, 0), box(0.7, 0.05, 0.5, 0, 0.7, 0.05), box(0.6, 0.12, 0.25, 0, 0.32, 0.42)],
  web_server: () => [PLINTH(), box(0.7, 1.25, 0.8, 0, 0.12, 0), box(0.72, 0.04, 0.82, 0, 0.5, 0), box(0.72, 0.04, 0.82, 0, 0.9, 0), sphere(0.16, 0, 1.6, 0, 12), cyl(0.02, 0.02, 0.25, 0, 1.37, 0, 6)],
  mail_server: () => [PLINTH(), box(0.7, 1.15, 0.8, 0, 0.12, 0), box(0.5, 0.32, 0.04, 0, 0.62, 0.42), (() => { const g = new THREE.ConeGeometry(0.2, 0.18, 4); g.rotateY(Math.PI / 4); g.translate(0, 1.38, 0); return g })()],
  app_server: () => [PLINTH(), box(0.62, 1.4, 0.72, 0, 0.12, 0), box(0.64, 0.05, 0.74, 0, 0.6, 0), box(0.64, 0.05, 0.74, 0, 1.05, 0), torus(0.32, 0.03, 0, 1.6, 0, 18)],
  vpn_gateway: () => [PLINTH(), box(1.0, 0.45, 0.7, 0, 0.12, 0), cyl(0.03, 0.03, 0.7, -0.35, 0.57, 0, 6), cyl(0.03, 0.03, 0.7, 0.35, 0.57, 0, 6), torus(0.22, 0.04, 0, 0.9, 0, 16)],
  file_server: () => [PLINTH(), box(0.9, 1.0, 0.8, 0, 0.12, 0), box(0.8, 0.12, 0.05, 0, 0.35, 0.41), box(0.8, 0.12, 0.05, 0, 0.6, 0.41), box(0.8, 0.12, 0.05, 0, 0.85, 0.41)],
  database: () => [PLINTH(), cyl(0.5, 0.5, 0.34, 0, 0.14, 0, 28), cyl(0.5, 0.5, 0.34, 0, 0.52, 0, 28), cyl(0.5, 0.5, 0.34, 0, 0.9, 0, 28), torus(0.5, 0.03, 0, 0.5, 0, 28), torus(0.5, 0.03, 0, 0.88, 0, 28)],
  storage: () => [PLINTH(), box(1.0, 0.8, 0.9, 0, 0.12, 0), box(0.9, 0.3, 0.8, 0, 0.92, 0), box(0.92, 0.04, 0.05, 0, 0.5, 0.46)],
  pki_server: () => [PLINTH(), box(0.7, 1.1, 0.7, 0, 0.12, 0), torus(0.18, 0.06, 0, 1.5, 0, 14), box(0.1, 0.32, 0.1, 0, 1.22, 0)],
  domain_controller: () => [cyl(0.9, 1.0, 0.18, 0, 0, 0, 32), box(0.8, 1.6, 0.8, 0, 0.18, 0), (() => { const g = new THREE.ConeGeometry(0.58, 0.7, 4); g.rotateY(Math.PI / 4); g.translate(0, 2.13, 0); return g })(), torus(0.72, 0.04, 0, 0.6, 0, 32), torus(0.72, 0.04, 0, 1.3, 0, 32)],
  rack_server: () => [box(0.92, 0.46, 0.84, 0, 0, 0), box(0.8, 0.06, 0.02, 0, 0.2, 0.43)],
  iot_camera: () => [PLINTH(), cyl(0.05, 0.05, 0.9, 0, 0.12, 0, 8), box(0.18, 0.18, 0.4, 0, 1.0, 0.1), cyl(0.07, 0.07, 0.1, 0, 0, 0, 12)],
  iot_sensor: () => [PLINTH(), cyl(0.18, 0.22, 0.5, 0, 0.12, 0, 12), cyl(0.015, 0.015, 0.55, 0, 0.62, 0, 6), sphere(0.06, 0, 1.2, 0, 8)],
  mqtt_broker: () => [PLINTH(), box(0.6, 0.8, 0.6, 0, 0.12, 0), torus(0.3, 0.03, 0, 1.1, 0, 18), torus(0.42, 0.025, 0, 1.25, 0, 22)],
  plc: () => [PLINTH(), box(1.0, 0.6, 0.4, 0, 0.12, 0), box(0.12, 0.42, 0.06, -0.3, 0.2, 0.22), box(0.12, 0.42, 0.06, 0, 0.2, 0.22), box(0.12, 0.42, 0.06, 0.3, 0.2, 0.22)],
}

// The camera piece of iot_camera sits on the arm; fix the lens position after the generic builder.
const FIX = {
  iot_camera: (parts) => { parts[3].rotateX(Math.PI / 2); parts[3].translate(0, 1.09, 0.32); return parts },
}

const LOW = {
  default: () => [cyl(0.7, 0.78, 0.12, 0, 0, 0, 10), box(0.7, 1.0, 0.7, 0, 0.12, 0)],
  workstation: () => [cyl(0.7, 0.78, 0.12, 0, 0, 0, 10), box(1.0, 0.7, 0.6, 0, 0.12, 0)],
  database: () => [cyl(0.7, 0.78, 0.12, 0, 0, 0, 10), cyl(0.5, 0.5, 1.1, 0, 0.12, 0, 10)],
  domain_controller: () => [cyl(0.9, 1.0, 0.18, 0, 0, 0, 10), box(0.8, 1.6, 0.8, 0, 0.18, 0)],
  rack_server: () => [box(0.92, 0.46, 0.84, 0, 0, 0)],
}

export const HOST_TYPES = Object.keys(BUILDERS)

const cache = new Map()

/** Geometry for a host type at a level of detail ('high' | 'low'). Shared and cached; callers must not dispose it. */
export function hostGeometry(type, lod = 'high') {
  const key = `${type}:${lod}`
  if (cache.has(key)) return cache.get(key)
  let parts
  if (lod === 'low') parts = (LOW[type] || LOW.default)()
  else {
    parts = (BUILDERS[type] || BUILDERS.app_server)()
    if (FIX[type]) parts = FIX[type](parts)
  }
  const geometry = merge(parts)
  geometry.name = key
  cache.set(key, geometry)
  return geometry
}

export function disposeHostGeometries() {
  for (const g of cache.values()) g.dispose()
  cache.clear()
}

/** Height of a type's model (labels and effects sit above it). */
export function hostHeight(type) {
  if (type === 'rack_server') return 0.5
  const g = hostGeometry(type, 'high')
  return g.boundingBox.max.y
}

/** Rack frame: four posts, a top and a base (one merged geometry). */
export function rackGeometry(slots = 8) {
  const h = 0.35 + slots * 0.62 + 0.2
  return merge([box(1.1, 0.08, 1.0, 0, 0, 0), box(1.1, 0.08, 1.0, 0, h - 0.08, 0), box(0.06, h, 0.06, -0.52, 0, -0.47), box(0.06, h, 0.06, 0.52, 0, -0.47),
    box(0.06, h, 0.06, -0.52, 0, 0.47), box(0.06, h, 0.06, 0.52, 0, 0.47)])
}

/** Infrastructure models (not instanced: there are only a handful). */
export function infraGeometry(type) {
  if (type === 'firewall') {
    const parts = [box(2.6, 1.7, 0.36, 0, 0, 0)]
    for (let i = 0; i < 6; i += 1) parts.push(box(0.08, 1.78, 0.48, -1.1 + i * 0.44, 0, 0))
    return merge(parts)
  }
  if (type === 'router') return merge([cyl(0.9, 1.0, 0.32, 0, 0, 0, 32), cyl(0.04, 0.04, 0.9, -0.6, 0.32, 0, 6), cyl(0.04, 0.04, 0.9, 0.6, 0.32, 0, 6), cyl(0.04, 0.04, 0.9, 0, 0.32, -0.6, 6), torus(0.95, 0.05, 0, 0.34, 0, 32)])
  if (type === 'switch') return merge([box(1.5, 0.24, 0.8, 0, 0, 0), box(1.3, 0.04, 0.04, 0, 0.12, 0.41)])
  if (type === 'internet') return new THREE.IcosahedronGeometry(3.2, 2)
  return box(1, 1, 1)
}
