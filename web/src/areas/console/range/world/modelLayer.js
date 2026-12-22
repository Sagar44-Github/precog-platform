// Draws every host, rack and network device. All models of one type share one instanced mesh per level of detail, so
// 150 hosts are a few dozen draw calls; only the instances that use a level are in its mesh. With instancing off (the
// Graphics tab's comparison) every model is a mesh of its own.
import * as THREE from 'three'
import { hostGeometry, infraGeometry, rackGeometry } from './hostMeshes.js'
import { releaseCopy } from './marks.js'

/** Geometry for a model key: 'host:<type>', 'unit:<type>', 'infra:<type>', 'rack'. */
export function geometryOf(key, lod) {
  if (key === 'rack') return rackGeometry()
  if (key.startsWith('infra:')) return infraGeometry(key.slice(6), lod)
  if (key.startsWith('unit:')) return hostGeometry(key, lod)
  return hostGeometry(key.slice(5), lod)
}

export class ModelLayer {
  /** entries: [{ id, kind, key, position: [x, y, z], rotation }]. material: shared by all instanced meshes. */
  constructor(parent, entries, { material, makeSingle, instancing = true, sphere }) {
    this.parent = parent
    this.instancing = instancing
    this.material = material
    this.entries = {}
    this.meshes = []
    this.individual = []
    this.byKey = new Map()
    for (const source of entries) {
      const e = { ...source, position: [...source.position], lod: 'high', color: new THREE.Color(1, 1, 1), state: [0, 0, 0, 0], mesh: null, slot: 0 }
      this.entries[e.id] = e
      if (!this.byKey.has(e.key)) this.byKey.set(e.key, { list: [], high: null, low: null })
      this.byKey.get(e.key).list.push(e)
    }
    for (const [key, group] of this.byKey) {
      if (!instancing) {
        for (const e of group.list) {
          const mesh = new THREE.Mesh(geometryOf(key, 'high'), makeSingle())
          mesh.name = `model-${e.id}`
          mesh.castShadow = mesh.receiveShadow = true
          mesh.userData = { kind: 'model', ids: [e.id] }
          parent.add(mesh)
          e.mesh = mesh
          this.individual.push(mesh)
          this._place(e)
        }
        continue
      }
      for (const lod of key === 'rack' ? ['high'] : ['high', 'low']) {
        const source = geometryOf(key, lod)
        const geometry = new THREE.BufferGeometry()
        for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute)
        geometry.setAttribute('aState', new THREE.InstancedBufferAttribute(new Float32Array(group.list.length * 4), 4).setUsage(THREE.DynamicDrawUsage))
        geometry.boundingBox = source.boundingBox
        geometry.boundingSphere = source.boundingSphere
        const mesh = new THREE.InstancedMesh(geometry, material, group.list.length)
        mesh.name = `models-${key}-${lod}`
        mesh.castShadow = mesh.receiveShadow = true
        mesh.userData = { kind: 'model', key, lod, ids: [] }
        // One sphere around the whole site: instances move between the two meshes, so a computed one would go stale.
        mesh.boundingSphere = sphere.clone()
        mesh.setColorAt(0, new THREE.Color(1, 1, 1))
        parent.add(mesh)
        group[lod] = mesh
        this.meshes.push(mesh)
      }
      this._pack(group)
    }
  }

  _matrix(e, target = new THREE.Matrix4()) {
    target.makeRotationY(e.rotation || 0)
    return target.setPosition(e.position[0], e.position[1], e.position[2])
  }

  /** Writes one entry's place, colour and state into its mesh. */
  _place(e) {
    const { mesh, slot } = e
    if (!this.instancing) {
      mesh.position.set(...e.position)
      mesh.rotation.y = e.rotation || 0
      this._paint(e)
      return
    }
    mesh.setMatrixAt(slot, this._matrix(e))
    mesh.instanceMatrix.needsUpdate = true
    this._paint(e)
  }

  _paint(e) {
    if (!this.instancing) {
      e.mesh.material.userData.own.uAccent.value.copy(e.color)
      e.mesh.material.userData.own.uState.value.set(...e.state)
      return
    }
    e.mesh.setColorAt(e.slot, e.color)
    e.mesh.instanceColor.needsUpdate = true
    const state = e.mesh.geometry.attributes.aState
    state.setXYZW(e.slot, ...e.state)
    state.needsUpdate = true
  }

  /** Sorts a type's instances into its two meshes by their level of detail. */
  _pack(group) {
    for (const lod of ['high', 'low']) {
      const mesh = group[lod]
      if (!mesh) continue
      const list = group.low ? group.list.filter((e) => e.lod === lod) : group.list
      list.forEach((e, i) => { e.mesh = mesh; e.slot = i })
      mesh.userData.ids = list.map((e) => e.id)
      mesh.count = list.length
      mesh.visible = list.length > 0
      list.forEach((e) => this._place(e))
    }
  }

  /** Sets a model's accent colour and state: [tint, alarm, powered down, highlighted]. */
  look(id, color, state) {
    const e = this.entries[id]
    if (!e) return
    if (e.color.equals(color) && e.state.every((v, i) => v === state[i])) return
    e.color.copy(color)
    e.state = state
    this._paint(e)
  }

  move(id, x, z) {
    const e = this.entries[id]
    if (!e) return
    e.position[0] = x
    e.position[2] = z
    this._place(e)
  }

  /** Detailed models near the camera, light ones further away. Returns true when something changed. */
  updateLod(camera, near) {
    if (!this.instancing) return false
    let changed = false
    for (const group of this.byKey.values()) {
      if (!group.low) continue
      let dirty = false
      for (const e of group.list) {
        const d = Math.hypot(camera.x - e.position[0], camera.y - e.position[1], camera.z - e.position[2])
        // A little hysteresis, so a model at the limit does not flicker between the two.
        const lod = d < near * (e.lod === 'high' ? 1.04 : 1) ? 'high' : 'low'
        if (lod !== e.lod) { e.lod = lod; dirty = true }
      }
      if (dirty) { this._pack(group); changed = true }
    }
    return changed
  }

  counts(kind = 'host') {
    const out = { high: 0, low: 0 }
    for (const e of Object.values(this.entries)) if (e.kind === kind) out[e.lod] += 1
    return out
  }

  /** The entry under a ray-cast hit. */
  resolve(hit) {
    const ids = hit.object.userData.ids
    return ids ? this.entries[ids[hit.instanceId ?? 0]] || null : null
  }

  matrixOf(id) {
    const e = this.entries[id]
    return e ? this._matrix(e) : null
  }

  get pickTargets() {
    return [...this.meshes, ...this.individual].filter((m) => m.visible)
  }

  dispose() {
    for (const mesh of this.meshes) { mesh.removeFromParent(); releaseCopy(mesh.geometry); mesh.dispose() }
    for (const mesh of this.individual) { mesh.removeFromParent(); mesh.material.dispose() }
    this.material?.dispose()
    this.meshes = []
    this.individual = []
  }
}
