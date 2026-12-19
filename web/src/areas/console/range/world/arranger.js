// Arrange mode input: with Arrange on, a left-drag that starts on a host, an infrastructure node or a district
// floor moves it across the ground (ray cast onto y = 0); a drag that starts on empty ground still pans.
// It never selects or runs anything: the picker treats any press that moved more than a few pixels as a drag.
import * as THREE from 'three'
import { snap as snapTo } from './arrange.js'

export class Arranger {
  constructor({ engine, world, rig, picker, onCommit, controlModes }) {
    this.engine = engine
    this.world = world
    this.rig = rig
    this.picker = picker
    this.onCommit = onCommit
    this.controlModes = controlModes
    this.enabled = false
    this.snap = false
    this.locked = false
    this.dom = engine.renderer.domElement
    this.raycaster = new THREE.Raycaster()
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    this.hit = new THREE.Vector3()
    this.drag = null
    this._down = this._down.bind(this)
    this._move = this._move.bind(this)
    this._up = this._up.bind(this)
    // Capture phase on window: runs before OrbitControls, so a drag on a node never pans the map.
    window.addEventListener('pointerdown', this._down, true)
    window.addEventListener('pointermove', this._move)
    window.addEventListener('pointerup', this._up)
    window.addEventListener('pointercancel', this._up)
  }

  /** Ground point under the pointer, [x, z], or null. */
  ground(event) {
    const rect = this.dom.getBoundingClientRect()
    const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(ndc, this.engine.camera)
    return this.raycaster.ray.intersectPlane(this.plane, this.hit) ? [this.hit.x, this.hit.z] : null
  }

  _down(event) {
    if (!this.enabled || this.locked || event.target !== this.dom || event.button !== 0 || event.shiftKey || event.altKey) return
    const item = this.picker.pickAt(event)
    if (!item) return
    let kind = null
    if ((item.kind === 'host' || item.kind === 'infra') && this.world.canMove(item.id)) kind = 'node'
    else if (item.kind === 'zone') kind = 'zone'
    if (!kind) return
    const g = this.ground(event)
    if (!g) return
    const origin = kind === 'node' ? this.world.groundPosition(item.id) : this.world.zoneCenter(item.id)
    if (!origin) return
    this.drag = { kind, id: item.id, grab: [g[0] - origin[0], g[1] - origin[1]], start: [event.clientX, event.clientY], to: origin, moved: false }
    this.rig.controls.enabled = false
    this.dom.style.cursor = 'grabbing'
  }

  _move(event) {
    const d = this.drag
    if (!d) return
    if (!d.moved && Math.hypot(event.clientX - d.start[0], event.clientY - d.start[1]) < 4) return
    d.moved = true
    const g = this.ground(event)
    if (!g) return
    let to = [g[0] - d.grab[0], g[1] - d.grab[1]]
    if (this.snap) to = to.map((v) => snapTo(v))
    d.to = to
    this.world.previewMove(d.kind, d.id, to)
  }

  _up() {
    const d = this.drag
    if (!d) return
    this.drag = null
    this.rig.controls.enabled = this.controlModes.has(this.rig.mode)
    this.dom.style.cursor = ''
    if (d.moved) this.onCommit?.({ kind: d.kind, id: d.id, to: d.to })
    else this.world.previewMove(null)
  }

  dispose() {
    window.removeEventListener('pointerdown', this._down, true)
    window.removeEventListener('pointermove', this._move)
    window.removeEventListener('pointerup', this._up)
    window.removeEventListener('pointercancel', this._up)
  }
}
