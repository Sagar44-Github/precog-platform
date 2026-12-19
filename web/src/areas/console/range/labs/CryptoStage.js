// 3D Crypto Lab: a floating platform above the city. Every value shown comes from the server trace
// (/api/x/lab/crypto/*): the 4x4 AES state as a cube grid, 15 round rings, the key-schedule conveyor,
// the sealed packet travelling A -> B, and the avalanche heatmap after a tamper.
import * as THREE from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { createPath, arcPoints, easeInOutCubic } from '../engine/curves.js'
import { hostGeometry } from '../world/hostMeshes.js'
import { applyDissolve, shieldMaterial } from '../engine/shaders.js'
import { KIND } from '../engine/particles.js'

export const CRYPTO_ORIGIN = [0, 150, 0]
export const OPS = ['SubBytes', 'ShiftRows', 'MixColumns', 'AddRoundKey']

/** Flattens the trace's first block into an ordered list of animation steps. Pure; unit tested. */
export function traceSteps(trace) {
  const block = trace?.aes?.blocks?.[0]
  if (!block?.rounds) return []
  const steps = []
  for (const round of block.rounds) {
    for (const stage of round.stages || []) steps.push({ round: round.round, op: stage.op, matrix: stage.matrix, state: stage.state, roundKey: stage.round_key_fingerprint || null })
  }
  return steps
}

export class CryptoStage {
  constructor(world) {
    this.world = world
    this.engine = world.engine
    this.colors = world.colors
    this.group = new THREE.Group()
    this.group.name = 'crypto-stage'
    this.group.position.set(...CRYPTO_ORIGIN)
    this.group.visible = false
    this.engine.scene.add(this.group)
    this.steps = []
    this.index = -1
    this.playing = false
    this.timer = 0
    this.speed = 1
    this.anim = null
    this.packet = null
    this.labels = []
    this._build()
  }

  _label(html, className) {
    const el = document.createElement('div')
    el.className = className
    el.innerHTML = html
    const obj = new CSS2DObject(el)
    obj.center.set(0.5, 1)
    this.labels.push(obj)
    return obj
  }

  _build() {
    const c = this.colors
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(24, 25, 0.6, 72), new THREE.MeshStandardMaterial({ color: c.ground.clone().lerp(c.conduit, 0.08).multiplyScalar(this.world.light ? 1 : 2), metalness: 0.7, roughness: 0.35 }))
    deck.position.y = -0.3
    deck.receiveShadow = true
    deck.name = 'crypto-deck'
    const rim = new THREE.Mesh(new THREE.TorusGeometry(24.6, 0.12, 8, 96), new THREE.MeshBasicMaterial({ color: c.encrypted, toneMapped: false }))
    rim.rotation.x = Math.PI / 2
    this.group.add(deck, rim)
    // Endpoints A (attacker side) and B (target side).
    this.nodeA = new THREE.Mesh(hostGeometry('workstation', 'high'), new THREE.MeshStandardMaterial({ color: c.hostBody, emissive: c.happened, emissiveIntensity: 0.35, metalness: 0.6, roughness: 0.35 }))
    this.nodeA.position.set(-17, 0, 0)
    this.nodeA.scale.setScalar(1.6)
    this.nodeB = new THREE.Mesh(hostGeometry('app_server', 'high'), new THREE.MeshStandardMaterial({ color: c.hostBody, emissive: c.conduit, emissiveIntensity: 0.35, metalness: 0.6, roughness: 0.35 }))
    this.nodeB.position.set(17, 0, 0)
    this.nodeB.scale.setScalar(1.6)
    this.group.add(this.nodeA, this.nodeB)
    const la = this._label('<b>Endpoint A</b><span>sender · X25519 key a</span>', 'rng-label rng-label-lab')
    la.position.set(-17, 4.2, 0)
    const lb = this._label('<b>Endpoint B</b><span>receiver · X25519 key b</span>', 'rng-label rng-label-lab')
    lb.position.set(17, 4.2, 0)
    this.group.add(la, lb)
    // 15 round rings (round 0 = initial AddRoundKey, 1..14 = AES-256 rounds) along the x axis.
    this.rings = []
    const ringGeo = new THREE.TorusGeometry(2.6, 0.07, 8, 64)
    for (let r = 0; r < 15; r += 1) {
      const mat = new THREE.MeshBasicMaterial({ color: c.conduit.clone().multiplyScalar(0.5), transparent: true, opacity: 0.55, toneMapped: false })
      const ring = new THREE.Mesh(ringGeo, mat)
      ring.position.set(-10.5 + r * 1.5, 4.2, 0)
      ring.rotation.y = Math.PI / 2
      ring.name = `round-ring-${r}`
      this.group.add(ring)
      this.rings.push(ring)
    }
    this.ringGeo = ringGeo
    // State matrix as 16 cubes; heights encode byte values.
    this.cubeGeo = new THREE.BoxGeometry(0.62, 1, 0.62)
    this.cubeGeo.translate(0, 0.5, 0)
    this.cubes = new THREE.InstancedMesh(this.cubeGeo, new THREE.MeshStandardMaterial({ metalness: 0.4, roughness: 0.3, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.35 }), 16)
    this.cubes.frustumCulled = false // instances move every frame; a cached bounding sphere would cull them
    this.cubes.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor;\n#endif')
    }
    this.cubes.name = 'state-matrix-cubes'
    this.cubes.castShadow = true
    this.group.add(this.cubes)
    this.keyCubes = new THREE.InstancedMesh(this.cubeGeo, new THREE.MeshStandardMaterial({ color: c.encrypted, emissive: c.encrypted, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 }), 16)
    this.keyCubes.frustumCulled = false // instances move every frame; a cached bounding sphere would cull them
    this.keyCubes.name = 'round-key-cubes'
    this.keyCubes.visible = false
    this.group.add(this.keyCubes)
    this.matrixValues = Array(16).fill(0)
    this.cellPos = Array.from({ length: 16 }, (_, i) => this._cell(Math.floor(i / 4), i % 4))
    this.stepLabel = this._label('<b>Ready</b><span>encrypt a message to start</span>', 'rng-label rng-label-lab rng-label-step')
    this.stepLabel.position.set(0, 9.6, 0)
    this.group.add(this.stepLabel)
    // Key-schedule conveyor: 60 words of the expanded key.
    this.wordGeo = new THREE.BoxGeometry(0.42, 0.22, 0.7)
    this.words = new THREE.InstancedMesh(this.wordGeo, new THREE.MeshStandardMaterial({ color: c.encrypted, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.4 }), 60)
    this.words.frustumCulled = false // instances move every frame; a cached bounding sphere would cull them
    this.words.material.onBeforeCompile = this.cubes.material.onBeforeCompile
    this.words.name = 'key-schedule-conveyor'
    this.group.add(this.words)
    const belt = new THREE.Mesh(new THREE.BoxGeometry(30, 0.12, 1.2), new THREE.MeshStandardMaterial({ color: c.hostBody, metalness: 0.8, roughness: 0.4 }))
    belt.position.set(0, 0.06, 5.2)
    this.group.add(belt)
    const lk = this._label('<b>Key schedule</b><span>60 words · AES-256</span>', 'rng-label rng-label-lab')
    lk.position.set(-15.5, 1.2, 5.2)
    this.group.add(lk)
    // Avalanche wall: 8 x 16 tiles = 128 bits.
    this.tileGeo = new THREE.PlaneGeometry(0.46, 0.46)
    this.tiles = new THREE.InstancedMesh(this.tileGeo, new THREE.MeshBasicMaterial({ toneMapped: false, side: THREE.DoubleSide }), 128)
    this.tiles.frustumCulled = false // instances move every frame; a cached bounding sphere would cull them
    this.tiles.name = 'avalanche-heatmap'
    const m = new THREE.Matrix4()
    for (let i = 0; i < 128; i += 1) {
      m.makeTranslation(-3.6 + (i % 16) * 0.5, 7.6 - Math.floor(i / 16) * 0.5, 0)
      this.tiles.setMatrixAt(i, m)
      this.tiles.setColorAt(i, c.hostBody)
    }
    this.tiles.position.set(0, 0, -7)
    this.group.add(this.tiles)
    const lv = this._label('<b>Avalanche</b><span>bits that changed</span>', 'rng-label rng-label-lab')
    lv.position.set(0, 8.4, -7)
    this.group.add(lv)
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(3, 40, 20, 0, Math.PI * 2, 0, Math.PI / 1.9), shieldMaterial(c.defended))
    this.shield.position.copy(this.nodeB.position)
    this.shield.visible = false
    this.group.add(this.shield)
    const key = new THREE.PointLight(c.encrypted, 40, 30, 1.4)
    key.position.set(0, 10, 4)
    this.group.add(key)
    this._layoutWords([])
    this._applyMatrix(this.matrixValues, 0)
  }

  _cell(row, col) {
    return [-1.05 + col * 0.7, 4.2 + (1.5 - row) * 0.7, 0]
  }

  _applyMatrix(values, anchorX, keyMatrix = null) {
    const c = this.colors
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    for (let i = 0; i < 16; i += 1) {
      const [x, y, z] = this.cellPos[i]
      const h = 0.15 + (values[i] / 255) * 1.6
      m.compose(new THREE.Vector3(anchorX + x, y, z - 0.4), q, new THREE.Vector3(1, h, 1))
      this.cubes.setMatrixAt(i, m)
      this.cubes.setColorAt(i, c.conduit.clone().lerp(c.encrypted, values[i] / 255).multiplyScalar(1.2))
    }
    this.cubes.instanceMatrix.needsUpdate = true
    this.cubes.instanceColor.needsUpdate = true
    // The round key is shown as a uniform block: its bytes are the session key's, which never leave the server.
    this.keyCubes.visible = Boolean(keyMatrix)
    if (keyMatrix) {
      for (let i = 0; i < 16; i += 1) {
        const [x, y, z] = this.cellPos[i]
        m.compose(new THREE.Vector3(anchorX + x, y, z + 1.4), q, new THREE.Vector3(0.7, 0.5, 0.7))
        this.keyCubes.setMatrixAt(i, m)
      }
      this.keyCubes.instanceMatrix.needsUpdate = true
    }
  }

  _layoutWords(highlight) {
    const c = this.colors
    const m = new THREE.Matrix4()
    const words = this.trace?.aes?.key_schedule || []
    for (let i = 0; i < 60; i += 1) {
      m.makeTranslation(-14.6 + i * 0.5, 0.25, 5.2)
      this.words.setMatrixAt(i, m)
      // Colour shows only where a word comes from (the key itself or the schedule), never its value.
      const fromKey = words[i]?.source === 'key'
      const hot = highlight.includes(i)
      this.words.setColorAt(i, hot ? c.encrypted.clone().multiplyScalar(2.2) : c.hostBody.clone().lerp(c.encrypted, fromKey ? 0.55 : 0.3))
    }
    this.words.instanceMatrix.needsUpdate = true
    this.words.instanceColor.needsUpdate = true
  }

  show(on) {
    this.group.visible = on
  }

  setTrace(trace) {
    this.trace = trace
    this.steps = traceSteps(trace)
    this.index = -1
    this.shield.visible = false
    this._layoutWords([])
    // GCM runs AES on the counter block, then XORs the keystream with the plaintext.
    // AES fills its state column by column: byte k goes to row k % 4, column floor(k / 4).
    const counter = trace?.aes?.blocks?.[0]?.counter_block || ''
    const values = Array.from({ length: 16 }, (_, i) => {
      const k = (i % 4) * 4 + Math.floor(i / 4)
      return parseInt(counter.slice(k * 2, k * 2 + 2) || '00', 16)
    })
    this._applyMatrix(values, this.rings[0].position.x)
    this._setLabel('<b>Counter block (CTR)</b><span>' + escape(counter) + '</span>')
    this.rings.forEach((r) => { r.material.color.copy(this.colors.conduit).multiplyScalar(0.5); r.material.opacity = 0.55 })
    this.tiles.count = 128
  }

  _setLabel(html) {
    this.stepLabel.element.innerHTML = html
  }

  /** Jump to step i: rings and cubes show the real state after that operation. */
  goto(i) {
    if (!this.steps.length) return null
    const index = Math.max(0, Math.min(this.steps.length - 1, i))
    const step = this.steps[index]
    const prev = index > 0 ? this.steps[index - 1] : null
    this.index = index
    this.rings.forEach((r, k) => {
      const active = k === step.round
      const done = k < step.round
      r.material.color.copy(active ? this.colors.encrypted : done ? this.colors.defended : this.colors.conduit).multiplyScalar(active ? 2 : done ? 0.9 : 0.5)
      r.material.opacity = active ? 1 : done ? 0.75 : 0.45
    })
    const anchor = this.rings[step.round].position.x
    const from = prev ? prev.matrix.flat() : step.matrix.flat()
    this.anim = { from, to: step.matrix.flat(), anchorFrom: prev ? this.rings[prev.round].position.x : anchor, anchorTo: anchor, t: 0, op: step.op, keyMatrix: step.op === 'AddRoundKey' }
    const wordStart = step.round * 4
    this._layoutWords(step.op === 'AddRoundKey' ? [wordStart, wordStart + 1, wordStart + 2, wordStart + 3] : [])
    this._setLabel(`<b>Round ${step.round} · ${step.op}</b><span>${escape(step.state)}</span>`)
    return step
  }

  next() { return this.goto(this.index + 1) }
  prev() { return this.goto(this.index - 1) }
  play(on = true) { this.playing = on }

  /** Packet A -> B carrying the real ciphertext; tampered packets break and B's shield lights up. */
  sendPacket({ tampered = false } = {}) {
    this.packet?.dispose()
    const c = this.colors
    const a = this.nodeA.position.clone().add(new THREE.Vector3(0, 2.4, 0)).add(this.group.position)
    const b = this.nodeB.position.clone().add(new THREE.Vector3(0, 2.4, 0)).add(this.group.position)
    const path = createPath(arcPoints(a.toArray(), b.toArray(), 0.25, 4))
    const material = new THREE.MeshStandardMaterial({ color: tampered ? c.happened : c.encrypted, emissive: tampered ? c.happened : c.encrypted, emissiveIntensity: 2.5 })
    const dissolve = applyDissolve(material, c.happened)
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), material)
    this.engine.scene.add(mesh)
    let t = 0
    let broken = false
    const particles = this.world.particles
    const reduced = this.engine.reducedMotion
    this.shield.visible = false
    this.packet = {
      update: (dt) => {
        t += dt / (reduced ? 0.2 : 2.4)
        const k = Math.min(1, t)
        if (!broken) {
          const p = path.point(tampered ? Math.min(k, 0.55) : k)
          mesh.position.set(...p)
          mesh.rotation.y += dt * 3
          if (!reduced && Math.random() < 0.8) particles.emitOne(p, [0, 0.3, 0], { life: 0.8, size: 0.5, kind: KIND.lock })
        }
        if (tampered && k >= 0.55 && !broken) {
          broken = true
          particles.burst(path.point(0.55), { count: 60, speed: 4, kind: KIND.shard, size: 0.4 })
          this.shield.visible = true
          this.shield.material.uniforms.uHit.value = this.engine.time
          this.engine.pulseAberration(1)
        }
        if (broken) dissolve.uDissolve.value = Math.min(1, dissolve.uDissolve.value + dt)
        return broken ? dissolve.uDissolve.value < 1 : k < 1
      },
      dispose: () => { mesh.removeFromParent(); mesh.geometry.dispose(); material.dispose() },
    }
  }

  /** Lights the tiles for flipped bits (array of 0/1, up to 128). */
  showAvalanche(bits) {
    const c = this.colors
    for (let i = 0; i < 128; i += 1) this.tiles.setColorAt(i, bits?.[i] ? c.happened.clone().multiplyScalar(1.8) : c.hostBody.clone().multiplyScalar(0.8))
    this.tiles.instanceColor.needsUpdate = true
  }

  update(dt, time) {
    if (!this.group.visible) return
    this.rings.forEach((r, i) => { r.rotation.x = time * (0.2 + i * 0.03) })
    this.shield.material.uniforms.uTime.value = time
    if (this.anim) {
      const a = this.anim
      a.t = Math.min(1, a.t + dt / (this.engine.reducedMotion ? 0.05 : 0.7 / this.speed))
      const k = easeInOutCubic(a.t)
      const vals = a.to.map((v, i) => {
        if (a.op === 'ShiftRows') return k < 0.5 ? a.from[i] : v
        return a.from[i] + (v - a.from[i]) * k
      })
      const anchor = a.anchorFrom + (a.anchorTo - a.anchorFrom) * k
      this._applyMatrix(vals, anchor, a.op === 'AddRoundKey' ? a.keyMatrix : null)
      if (a.op === 'ShiftRows' || a.op === 'MixColumns') {
        const m = new THREE.Matrix4()
        const swirl = Math.sin(k * Math.PI)
        for (let i = 0; i < 16; i += 1) {
          this.cubes.getMatrixAt(i, m)
          const pos = new THREE.Vector3().setFromMatrixPosition(m)
          if (a.op === 'ShiftRows') pos.z += swirl * 0.6 * Math.floor(i / 4)
          else pos.y += swirl * 0.35 * Math.sin((i % 4) * 1.7 + k * 6)
          m.setPosition(pos)
          this.cubes.setMatrixAt(i, m)
        }
        this.cubes.instanceMatrix.needsUpdate = true
      }
      if (a.t >= 1) this.anim = null
    }
    if (this.playing && this.steps.length) {
      this.timer += dt * this.speed
      if (this.timer > (this.engine.reducedMotion ? 0.2 : 0.9)) {
        this.timer = 0
        if (this.index >= this.steps.length - 1) { this.playing = false; this.engine.emit('crypto-done') } else this.next()
        this.engine.emit('crypto-step', this.index)
      }
    }
    if (this.packet && !this.packet.update(dt)) { this.packet.dispose(); this.packet = null }
  }

  dispose() {
    this.packet?.dispose()
    this.labels.forEach((l) => l.element.remove())
    this.group.traverse((o) => { if (o.geometry && !o.geometry.name?.includes(':')) o.geometry.dispose(); if (o.material) o.material.dispose() })
    this.group.removeFromParent()
  }
}

function escape(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}
