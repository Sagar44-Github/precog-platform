// Transient 3D effects spawned by range events. Each effect owns its meshes and returns false from
// update() when it has finished; the manager then disposes it. Materials are pooled per type.
import * as THREE from 'three'
import { glowBlending } from '../engine/sceneTheme.js'
import { createPath } from '../engine/curves.js'
import { applyDissolve, shockwaveMaterial, trailMaterial } from '../engine/shaders.js'
import { KIND } from '../engine/particles.js'

/** Builds a camera-facing ribbon along a sampled path: centre points + tangents, two vertices per sample. */
export function ribbonGeometry(path, samples = 96) {
  const count = Math.max(8, samples)
  const positions = new Float32Array(count * 2 * 3)
  const tangents = new Float32Array(count * 2 * 3)
  const sides = new Float32Array(count * 2)
  const us = new Float32Array(count * 2)
  const index = []
  for (let i = 0; i < count; i += 1) {
    const s = i / (count - 1)
    const p = path.point(s)
    const t = path.tangent(s)
    for (let k = 0; k < 2; k += 1) {
      const v = i * 2 + k
      positions.set(p, v * 3)
      tangents.set(t, v * 3)
      sides[v] = k === 0 ? -1 : 1
      us[v] = s
    }
    if (i < count - 1) {
      const a = i * 2
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  g.setAttribute('aTangent', new THREE.BufferAttribute(tangents, 3))
  g.setAttribute('aSide', new THREE.BufferAttribute(sides, 1))
  g.setAttribute('aU', new THREE.BufferAttribute(us, 1))
  g.setIndex(index)
  g.computeBoundingSphere()
  return g
}

export class EffectManager {
  constructor(world) {
    this.world = world
    this.group = new THREE.Group()
    this.group.name = 'effects'
    world.engine.scene.add(this.group)
    this.active = []
    this.rng = mulberry(7)
    this.circle = new THREE.CircleGeometry(1, 64)
    this.packetGeo = new THREE.OctahedronGeometry(0.36, 0)
    this.cubeGeo = new THREE.BoxGeometry(0.3, 0.3, 0.3)
    this.frameGeo = new THREE.PlaneGeometry(1.3, 0.9)
    this.counts = { spawned: 0 }
  }

  get particles() { return this.world.particles }
  color(name) { return this.world.colors[name] || this.world.colors.conduit }
  get reduced() { return this.world.engine.reducedMotion }

  add(effect) {
    this.active.push(effect)
    this.counts.spawned += 1
    return effect
  }

  trail(points, { color = 'happened', speed = 1, thin = false, result = 'success' } = {}) {
    if (!points || points.length < 2) return null
    const path = createPath(points, { kind: 'linear', samples: 2 })
    const geometry = ribbonGeometry(path, Math.min(400, Math.max(48, Math.round(path.length * 6))))
    const material = trailMaterial(this.color(color))
    material.uniforms.uWidth.value = thin ? 0.1 : 0.22
    material.uniforms.uTail.value = Math.min(0.6, 9 / Math.max(path.length, 1))
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 6
    mesh.frustumCulled = false
    this.group.add(mesh)
    const travel = this.reduced ? 0.01 : Math.max(0.6, Math.min(3.2, path.length / (22 * speed)))
    const stopAt = result === 'blocked' ? 0.94 : 1
    let t = 0
    let fade = 1
    const head = path.point(0)
    const self = this
    return this.add({
      kind: 'trail', path,
      update(dt) {
        t += dt
        const k = Math.min(1, t / travel) * stopAt
        material.uniforms.uHead.value = k + (k >= stopAt ? (t - travel) * 0.4 : 0)
        if (k < stopAt && !self.reduced && self.rng() < 0.6) {
          const p = path.point(k)
          self.particles.emitOne(p, [(self.rng() - 0.5) * 0.6, self.rng() * 0.6, (self.rng() - 0.5) * 0.6], { life: 0.5, size: 0.16, kind: KIND.spark })
        }
        if (t > travel) {
          fade -= dt * 0.9
          material.uniforms.uFade.value = Math.max(0, fade)
        }
        head.splice(0, 3, ...path.point(Math.min(1, k)))
        return fade > 0
      },
      dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose() },
    })
  }

  shockwave(at, { color = 'happened', size = 6, duration = 1.1 } = {}) {
    const material = shockwaveMaterial(this.color(color))
    const mesh = new THREE.Mesh(this.circle, material)
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(at[0], 0.09, at[2])
    mesh.scale.setScalar(size)
    mesh.renderOrder = 4
    this.group.add(mesh)
    let t = 0
    const d = this.reduced ? 0.4 : duration
    return this.add({
      kind: 'shockwave',
      update(dt) { t += dt; material.uniforms.uProgress.value = Math.min(1, t / d); return t < d },
      dispose() { mesh.removeFromParent(); material.dispose() },
    })
  }

  burst(at, { color = 'happened', count = 50, kind = KIND.spark, speed = 4 } = {}) {
    if (this.reduced) count = Math.round(count / 4)
    const limit = this.world.engine.quality.particles
    this.particles.burst([at[0], at[1] + 0.2, at[2]], { count: Math.min(count, Math.round(limit / 20)), kind, speed, rng: this.rng })
    return null
  }

  /** An encrypted (lock) or plain packet riding a path; tampered packets shatter half way. */
  packet(points, { encrypted = true, tampered = false } = {}) {
    if (!points || points.length < 2) return null
    const path = createPath(points, { kind: 'linear', samples: 2 })
    const color = this.color(tampered ? 'happened' : encrypted ? 'encrypted' : 'conduit')
    const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 2.4, metalness: 0.3, roughness: 0.3 })
    const dissolve = applyDissolve(material, this.color('happened'))
    const mesh = new THREE.Mesh(this.packetGeo, material)
    mesh.renderOrder = 7
    this.group.add(mesh)
    const travel = this.reduced ? 0.4 : Math.max(0.8, Math.min(3.5, path.length / 16))
    const breakAt = tampered ? 0.5 : 2
    let t = 0
    let broken = false
    const self = this
    return this.add({
      kind: 'packet',
      update(dt) {
        t += dt
        const k = Math.min(1, t / travel)
        if (!broken) {
          const p = path.point(Math.min(k, breakAt))
          mesh.position.set(p[0], p[1], p[2])
          mesh.rotation.y += dt * 4
          mesh.rotation.x += dt * 2.5
          if (!self.reduced && self.rng() < 0.7) self.particles.emitOne(p, [0, 0.25, 0], { life: 0.7, size: 0.34, kind: encrypted ? KIND.lock : KIND.spark })
        }
        if (k >= breakAt && !broken) {
          broken = true
          self.particles.burst(path.point(breakAt), { count: 36, speed: 3.2, kind: KIND.shard, size: 0.3, rng: self.rng })
          self.world.engine.pulseAberration(0.8)
        }
        if (broken) {
          dissolve.uDissolve.value = Math.min(1, dissolve.uDissolve.value + dt * 1.4)
          return dissolve.uDissolve.value < 1
        }
        return k < 1
      },
      dispose() { mesh.removeFromParent(); material.dispose() },
    })
  }

  exfil(points, { megabytes = 0 } = {}) {
    if (!points || points.length < 2) return null
    const path = createPath(points, { kind: 'linear', samples: 2 })
    const samples = path.sample(32)
    const count = Math.min(120, 30 + Math.round(megabytes / 8))
    this.particles.stream(samples, { count, duration: 2.2, life: 0.55, size: 0.3, kind: KIND.exfil, rng: this.rng })
    const color = this.color('happened')
    const material = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8 })
    const cubes = Array.from({ length: 4 }, () => {
      const m = new THREE.Mesh(this.cubeGeo, material)
      this.group.add(m)
      return m
    })
    let t = 0
    return this.add({
      kind: 'exfil',
      update(dt) {
        t += dt
        cubes.forEach((m, i) => {
          const k = (t * 0.45 + i * 0.18) % 1
          const p = path.point(k)
          m.position.set(p[0], p[1], p[2])
          m.rotation.y += dt * 3
        })
        return t < 3.2
      },
      dispose() { cubes.forEach((m) => m.removeFromParent()); material.dispose() },
    })
  }

  image(points, { detected = false } = {}) {
    if (!points || points.length < 2) return null
    const path = createPath(points, { kind: 'linear', samples: 2 })
    const color = this.color(detected ? 'detected' : 'happened')
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    const frame = new THREE.Mesh(this.frameGeo, material)
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(this.frameGeo), new THREE.LineBasicMaterial({ color: this.color('encrypted') }))
    frame.add(edges)
    this.group.add(frame)
    let t = 0
    const travel = this.reduced ? 0.4 : 2.4
    return this.add({
      kind: 'image',
      update(dt) {
        t += dt
        const p = path.point(Math.min(1, t / travel))
        frame.position.set(p[0], p[1] + 0.75, p[2])
        frame.lookAt(frame.position.x, frame.position.y, frame.position.z + 1)
        frame.rotation.y = t * 2
        return t < travel + 0.2
      },
      dispose() { frame.removeFromParent(); edges.geometry.dispose(); edges.material.dispose(); material.dispose() },
    })
  }

  /** Radar sweep: a slow ring plus a short-lived vertical scan plane. */
  scan(at) {
    this.shockwave(at, { color: 'conduit', size: 4.5, duration: 1.6 })
    const material = new THREE.MeshBasicMaterial({ color: this.color('conduit'), transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false, blending: glowBlending() })
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), material)
    plane.position.set(at[0], 1.3, at[2])
    this.group.add(plane)
    let t = 0
    return this.add({
      kind: 'scan',
      update(dt) { t += dt; plane.rotation.y = t * 6; material.opacity = 0.25 * (1 - t / 1.2); return t < 1.2 },
      dispose() { plane.removeFromParent(); plane.geometry.dispose(); material.dispose() },
    })
  }

  /** Rings rising around a host from its base (patch applied, keys rotated). at: the host's base. */
  rings(at, { color = 'defended', count = 3 } = {}) {
    const material = new THREE.MeshBasicMaterial({ color: this.color(color), transparent: true, opacity: 0.9, blending: glowBlending(), depthWrite: false })
    const geometry = new THREE.TorusGeometry(1.5, 0.05, 6, 48)
    const meshes = Array.from({ length: count }, (_, i) => {
      const m = new THREE.Mesh(geometry, material)
      m.rotation.x = Math.PI / 2
      m.position.set(at[0], 0.2 + i * 0.3, at[2])
      this.group.add(m)
      return m
    })
    let t = 0
    return this.add({
      kind: 'rings',
      update(dt) {
        t += dt
        meshes.forEach((m, i) => { m.position.y = at[1] + 0.15 + i * 0.35 + t * 1.8; m.scale.setScalar(1 + t * 0.12) })
        material.opacity = Math.max(0, 0.9 - t * 0.6)
        return t < 1.5
      },
      dispose() { meshes.forEach((m) => m.removeFromParent()); geometry.dispose(); material.dispose() },
    })
  }

  update(dt) {
    this.active = this.active.filter((effect) => {
      let alive = false
      try { alive = effect.update(dt) } catch { alive = false }
      if (!alive) effect.dispose()
      return alive
    })
  }

  clear() {
    this.active.forEach((e) => e.dispose())
    this.active = []
  }

  dispose() {
    this.clear()
    this.circle.dispose()
    this.packetGeo.dispose()
    this.cubeGeo.dispose()
    this.frameGeo.dispose()
    this.group.removeFromParent()
  }
}

/** Small deterministic PRNG so effect jitter is repeatable in tests and screenshots. */
export function mulberry(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
