// The audit trail as what it is: a chain of blocks. Every event of the session is one block on the front edge of the
// platform, linked to the one before it, as each event's hash covers the previous one. The newest block is larger.
// Block colour follows who acted (red attacker, violet Precog, teal defender); a click opens the event.
import * as THREE from 'three'
import { modelMaterial } from '../engine/modelMaterial.js'
import { tone } from '../logic/effects.js'
import { assemble, block, box, face, part } from './kit.js'
import { SLAB_TOP } from './rooms.js'

const MAX_BEADS = 64
const PITCH = 0.72 // between two blocks; it shrinks when the chain would run off the platform

/** One block (0.5 wide) with the link that joins it to the block on its left. */
function blockGeometry() {
  return assemble([
    part(block(0.5, 0.36, 0.36, 0, 0, 0, 0.05), 'dark', { tone: 1.7 }),
    part(box(0.38, 0.05, 0.02, 0, 0.27, 0.18), 'glow', { glow: 1 }),
    part(face(0.38, 0.13, 0, 0.13, 0.187), 'glow', { glow: 0.6 }),
    part(box(0.4, 0.02, 0.26, 0, 0.352, 0), 'glow', { glow: 0.8 }),
    part(box(0.24, 0.07, 0.09, -0.36, 0.15, 0), 'metal', { tone: 1.1 }),
  ])
}

export class AuditRibbon {
  constructor(world) {
    this.world = world
    this.group = new THREE.Group()
    this.group.name = 'audit-chain'
    world.engine.scene.add(this.group) // outside world.dynamic so a rebuild of the network keeps it
    const geometry = blockGeometry()
    geometry.setAttribute('aState', new THREE.InstancedBufferAttribute(new Float32Array(MAX_BEADS * 4), 4))
    this.beads = new THREE.InstancedMesh(geometry, modelMaterial(world.shared, world.theme), MAX_BEADS)
    this.beads.name = 'audit-blocks'
    this.beads.count = 0
    this.beads.receiveShadow = true
    this.beads.setColorAt(0, new THREE.Color(1, 1, 1))
    this.group.add(this.beads)
    this.events = []
  }

  layout() {
    const s = this.world.slab
    if (!s) return
    // On the front lip of the platform, below the room names.
    this.line = { x: s.minX + 1.5, width: s.maxX - s.minX - 3, y: SLAB_TOP - 0.45, z: s.maxZ + 0.24 }
    this.setEvents(this.events)
  }

  setEvents(events) {
    this.events = (events || []).filter((e) => e.action !== 'tick').slice(-MAX_BEADS)
    if (!this.line) return
    const n = this.events.length
    const pitch = Math.min(PITCH, this.line.width / Math.max(1, n))
    const m = new THREE.Matrix4()
    const c = this.world.colors
    const state = this.beads.geometry.attributes.aState
    this.events.forEach((e, i) => {
      const head = i === n - 1
      const size = (pitch / PITCH) * (head ? 1.22 : 1)
      m.makeScale(size, size, size).setPosition(this.line.x + i * pitch, this.line.y, this.line.z)
      this.beads.setMatrixAt(i, m)
      const t = tone(e)
      const color = t === 'happened' ? c.happened : t === 'predicted' ? c.predicted : t === 'defended' ? c.defended : c.muted
      this.beads.setColorAt(i, color.clone().multiplyScalar(e.result === 'failure' ? 0.55 : 1))
      state.setXYZW(i, 0, 0, 0, head ? 1 : 0)
    })
    this.beads.count = n
    this.beads.visible = n > 0
    this.beads.instanceMatrix.needsUpdate = true
    this.beads.instanceColor.needsUpdate = true
    state.needsUpdate = true
    this.beads.computeBoundingSphere()
  }

  resolve(hit) {
    if (hit.object !== this.beads) return null
    const e = this.events[hit.instanceId]
    return e ? { kind: 'event', id: e.seq } : null
  }

  dispose() {
    this.group.removeFromParent()
    this.beads.geometry.dispose()
    this.beads.material.dispose()
    this.beads.dispose()
  }
}
