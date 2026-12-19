// GPU particle pool: one THREE.Points, a ring buffer of slots. Emitting writes only the touched slots;
// motion is evaluated in the vertex shader (see particleMaterial).
import * as THREE from 'three'
import { particleMaterial } from './shaders.js'

export const KIND = { spark: 0, lock: 1, shard: 2, exfil: 3, shield: 4, mote: 5 }

export class ParticleSystem {
  constructor(colors, capacity = 4000, pixelRatio = 1) {
    this.capacity = capacity
    this.cursor = 0
    this.time = 0
    const geometry = new THREE.BufferGeometry()
    this.position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3)
    this.velocity = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3)
    this.birth = new THREE.BufferAttribute(new Float32Array(capacity).fill(-1000), 1)
    this.life = new THREE.BufferAttribute(new Float32Array(capacity), 1)
    this.size = new THREE.BufferAttribute(new Float32Array(capacity), 1)
    this.kind = new THREE.BufferAttribute(new Float32Array(capacity), 1)
    for (const attr of [this.position, this.velocity, this.birth, this.life, this.size, this.kind]) attr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', this.position)
    geometry.setAttribute('aVel', this.velocity)
    geometry.setAttribute('aBirth', this.birth)
    geometry.setAttribute('aLife', this.life)
    geometry.setAttribute('aSize', this.size)
    geometry.setAttribute('aKind', this.kind)
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5)
    this.material = particleMaterial(colors, pixelRatio)
    this.points = new THREE.Points(geometry, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = 5
    this.points.name = 'gpu-particles'
    this.dirty = null
    this.emitted = 0
  }

  setColors(colors) {
    const list = [colors.happened, colors.encrypted, colors.happened, colors.happened, colors.defended, colors.conduit]
    list.forEach((c, i) => this.material.uniforms.uColors.value[i].copy(c))
  }

  _mark(index) {
    if (!this.dirty) this.dirty = { min: index, max: index }
    else {
      this.dirty.min = Math.min(this.dirty.min, index)
      this.dirty.max = Math.max(this.dirty.max, index)
    }
  }

  emitOne(pos, vel, { life = 1, size = 0.3, kind = 0, delay = 0 } = {}) {
    const i = this.cursor
    this.cursor = (this.cursor + 1) % this.capacity
    this.position.array.set(pos, i * 3)
    this.velocity.array.set(vel, i * 3)
    this.birth.array[i] = this.time + delay
    this.life.array[i] = life
    this.size.array[i] = size
    this.kind.array[i] = kind
    this._mark(i)
    if (this.cursor === 0) this._wrapped = true
    this.emitted += 1
  }

  /** A spherical burst (sparks, shield shards). */
  burst(center, { count = 40, speed = 4, life = 0.9, size = 0.25, kind = KIND.spark, up = 0.6, rng = Math.random } = {}) {
    for (let i = 0; i < count; i += 1) {
      const u = rng() * 2 - 1
      const theta = rng() * Math.PI * 2
      const r = Math.sqrt(1 - u * u)
      const s = speed * (0.4 + rng() * 0.6)
      this.emitOne(center, [r * Math.cos(theta) * s, (Math.abs(u) + up) * s, r * Math.sin(theta) * s], { life: life * (0.6 + rng() * 0.6), size: size * (0.6 + rng() * 0.8), kind })
    }
  }

  /** Particles riding a path (sampled points), each delayed so they travel as a stream. */
  stream(points, { count = 30, duration = 1.6, life = 0.5, size = 0.28, kind = KIND.exfil, jitter = 0.15, rng = Math.random } = {}) {
    if (!points || points.length < 2) return
    for (let i = 0; i < count; i += 1) {
      const t = i / count
      const idx = Math.min(points.length - 2, Math.floor(t * (points.length - 1)))
      const a = points[idx]
      const b = points[idx + 1]
      const vel = [(b[0] - a[0]) * 2, (b[1] - a[1]) * 2, (b[2] - a[2]) * 2]
      const pos = [a[0] + (rng() - 0.5) * jitter, a[1] + (rng() - 0.5) * jitter, a[2] + (rng() - 0.5) * jitter]
      this.emitOne(pos, vel, { life, size, kind, delay: t * duration })
    }
  }

  /** Ambient motes drifting over the city. */
  ambient(bounds, count = 300, rng = Math.random) {
    for (let i = 0; i < count; i += 1) {
      const pos = [bounds.minX + rng() * (bounds.maxX - bounds.minX), 1 + rng() * 14, bounds.minZ + rng() * (bounds.maxZ - bounds.minZ)]
      this.emitOne(pos, [(rng() - 0.5) * 0.2, (rng() - 0.3) * 0.15, (rng() - 0.5) * 0.2], { life: 1e6, size: 0.12 + rng() * 0.12, kind: KIND.mote })
    }
  }

  update(dt) {
    this.time += dt
    this.material.uniforms.uTime.value = this.time
    if (this.dirty) {
      const { min, max } = this.dirty
      for (const [attr, size] of [[this.position, 3], [this.velocity, 3], [this.birth, 1], [this.life, 1], [this.size, 1], [this.kind, 1]]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(min * size, (max - min + 1) * size)
        attr.needsUpdate = true
      }
      this.dirty = null
    }
  }

  /** Live particles right now (for the inspector). */
  alive() {
    let n = 0
    for (let i = 0; i < this.capacity; i += 1) {
      const age = this.time - this.birth.array[i]
      if (age >= 0 && age <= this.life.array[i]) n += 1
    }
    return n
  }

  dispose() {
    this.points.geometry.dispose()
    this.material.dispose()
  }
}
