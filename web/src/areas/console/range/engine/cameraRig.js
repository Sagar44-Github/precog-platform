// Camera modes with smooth transitions. Orientation blends with quaternion slerp (no gimbal flips),
// position with eased interpolation. Modes: orbit, fly, follow (attacker), tactical (top-down), tour (cinematic).
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createPath, easeInOutCubic } from './curves.js'

export const CAMERA_MODES = [
  { id: 'orbit', label: 'Orbit', short: 'Orbit', key: 'O', text: 'Drag to orbit, right-drag to pan, wheel to zoom.' },
  { id: 'fly', label: 'Fly-through', short: 'Fly', key: 'V', text: 'WASD to move, Q/E down/up, drag to look, Shift for speed.' },
  { id: 'follow', label: 'Follow attacker', short: 'Follow', key: 'G', text: 'The camera chases the attacker\u2019s current position.' },
  { id: 'tactical', label: 'Tactical', short: 'Tactical', key: 'T', text: 'Top-down map view of every district.' },
  { id: 'tour', label: 'Cinematic tour', short: 'Tour', key: 'K', text: 'A flight path around the city on a Catmull-Rom curve.' },
]

export class CameraRig {
  constructor(engine, { reducedMotion = false } = {}) {
    this.engine = engine
    this.camera = engine.camera
    this.dom = engine.renderer.domElement
    this.reducedMotion = reducedMotion
    this.mode = 'orbit'
    this.bounds = { center: [0, 0, 0], radius: 40, minX: -40, maxX: 40, minZ: -40, maxZ: 40 }
    this.transition = null
    this.followTarget = null
    this.keys = new Set()
    this.look = { yaw: 0, pitch: -0.3, dragging: false, x: 0, y: 0 }
    this.tourT = 0
    this.controls = new OrbitControls(this.camera, this.dom)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.maxPolarAngle = Math.PI * 0.49
    this.controls.minDistance = 4
    this.controls.maxDistance = 420
    this.controls.screenSpacePanning = false
    this._onKeyDown = (e) => { if (this.mode === 'fly' && !isTyping(e)) this.keys.add(e.code) }
    this._onKeyUp = (e) => this.keys.delete(e.code)
    this._onDown = (e) => { if (this.mode === 'fly' && e.button === 0) { this.look.dragging = true; this.look.x = e.clientX; this.look.y = e.clientY } }
    this._onMove = (e) => {
      if (this.mode !== 'fly' || !this.look.dragging) return
      this.look.yaw -= (e.clientX - this.look.x) * 0.004
      this.look.pitch = clamp(this.look.pitch - (e.clientY - this.look.y) * 0.004, -1.4, 1.2)
      this.look.x = e.clientX
      this.look.y = e.clientY
    }
    this._onUp = () => { this.look.dragging = false }
    window.addEventListener('keydown', this._onKeyDown)
    window.addEventListener('keyup', this._onKeyUp)
    this.dom.addEventListener('pointerdown', this._onDown)
    window.addEventListener('pointermove', this._onMove)
    window.addEventListener('pointerup', this._onUp)
  }

  setBounds(bounds) {
    this.bounds = bounds
    this._tourPath = null
    this.controls.maxDistance = Math.max(120, bounds.radius * 4)
  }

  /**
   * Standard framing for the whole city: the camera looks down at about 34° and backs off until the city's
   * width fits the horizontal field of view of the free screen area (between the HUD panels) and its
   * foreshortened depth fits the vertical one.
   */
  overview() {
    const { center, radius } = this.bounds
    const r = Math.max(radius, 12)
    const width = Math.max(24, (this.bounds.maxX ?? center[0] + r) - (this.bounds.minX ?? center[0] - r))
    const depth = Math.max(24, (this.bounds.maxZ ?? center[2] + r) - (this.bounds.minZ ?? center[2] - r))
    const dir = new THREE.Vector3(0.38, 0.72, 0.98).normalize()
    const elevation = Math.asin(dir.y)
    const halfV = THREE.MathUtils.degToRad(this.camera.fov / 2)
    const aspect = this.engine.freeAspect?.() || this.camera.aspect || 1.6
    const halfH = Math.atan(Math.tan(halfV) * aspect)
    const fitWidth = (width / 2 + 10) / Math.tan(halfH)
    const fitDepth = ((depth / 2) * Math.sin(elevation) + 6) / Math.tan(halfV)
    const d = Math.max(fitWidth, fitDepth, 26) * 1.06
    const target = new THREE.Vector3(center[0], 0, center[2])
    const position = target.clone().addScaledVector(dir, d)
    return { position: position.toArray(), target: target.toArray() }
  }

  setMode(mode, { instant = false } = {}) {
    if (!CAMERA_MODES.some((m) => m.id === mode)) return
    const previous = this.mode
    this.mode = mode
    this.controls.enabled = mode === 'orbit'
    if (mode === 'orbit' && previous !== 'orbit') {
      const dir = new THREE.Vector3()
      this.camera.getWorldDirection(dir)
      const target = this.camera.position.clone().add(dir.multiplyScalar(30))
      target.y = 0
      this.controls.target.copy(target)
    }
    if (mode === 'fly') {
      const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ')
      this.look.yaw = e.y
      this.look.pitch = e.x
    }
    if (mode === 'tactical') {
      const { center, radius } = this.bounds
      const h = Math.max(radius * 2.1, 40)
      this.flyTo([center[0], h, center[2] + h * 0.03], [center[0], 0, center[2]], { instant })
    }
    if (mode === 'tour') this.tourT = 0
    this.engine.emit('cameramode', mode)
  }

  /** Smoothly moves the camera to look at `target` from `position` (quaternion slerp + eased lerp). */
  flyTo(position, target, { duration = 1.3, instant = false } = {}) {
    const to = new THREE.Vector3(...position)
    const look = new THREE.Vector3(...target)
    const m = new THREE.Matrix4().lookAt(to, look, new THREE.Vector3(0, 1, 0))
    const q = new THREE.Quaternion().setFromRotationMatrix(m)
    if (instant || this.reducedMotion) {
      this.camera.position.copy(to)
      this.camera.quaternion.copy(q)
      this.controls.target.copy(look)
      this.transition = null
      return
    }
    this.transition = { from: this.camera.position.clone(), fromQ: this.camera.quaternion.clone(), to, toQ: q, target: look, t: 0, duration }
  }

  focus(point, distance = 14) {
    const p = new THREE.Vector3(...point)
    const dir = this.camera.position.clone().sub(p).setY(0)
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1)
    dir.normalize().multiplyScalar(distance)
    const pos = p.clone().add(dir).setY(p.y + distance * 0.7)
    if (this.mode !== 'orbit' && this.mode !== 'tactical') this.setMode('orbit')
    this.flyTo(pos.toArray(), point)
  }

  _tour() {
    if (!this._tourPath) {
      const { center, radius } = this.bounds
      const r = Math.max(radius, 16)
      const ring = []
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2
        const h = (i % 2 ? 0.35 : 0.75) * r + 6
        const rr = r * (i % 2 ? 0.75 : 1.2)
        ring.push([center[0] + Math.cos(a) * rr, h, center[2] + Math.sin(a) * rr])
      }
      this._tourPath = createPath(ring, { kind: 'catmull', closed: true })
    }
    return this._tourPath
  }

  update(dt) {
    const cam = this.camera
    if (this.transition) {
      const tr = this.transition
      tr.t = Math.min(1, tr.t + dt / tr.duration)
      const k = easeInOutCubic(tr.t)
      cam.position.lerpVectors(tr.from, tr.to, k)
      cam.quaternion.slerpQuaternions(tr.fromQ, tr.toQ, k)
      if (tr.t >= 1) {
        this.transition = null
        this.controls.target.copy(tr.target)
      }
      return
    }
    if (this.mode === 'orbit') {
      this.controls.update()
    } else if (this.mode === 'fly') {
      const speed = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 40 : 14) * dt
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.look.pitch, this.look.yaw, 0, 'YXZ'))
      cam.quaternion.slerp(q, 1 - Math.pow(0.0001, dt))
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion)
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion)
      if (this.keys.has('KeyW')) cam.position.addScaledVector(fwd, speed)
      if (this.keys.has('KeyS')) cam.position.addScaledVector(fwd, -speed)
      if (this.keys.has('KeyA')) cam.position.addScaledVector(right, -speed)
      if (this.keys.has('KeyD')) cam.position.addScaledVector(right, speed)
      if (this.keys.has('KeyE')) cam.position.y += speed
      if (this.keys.has('KeyQ')) cam.position.y = Math.max(0.8, cam.position.y - speed)
    } else if (this.mode === 'follow') {
      const target = this.followTarget || this.bounds.center
      const goal = new THREE.Vector3(target[0] + 9, target[1] + 9, target[2] + 13)
      cam.position.lerp(goal, 1 - Math.pow(0.02, dt))
      const m = new THREE.Matrix4().lookAt(cam.position, new THREE.Vector3(target[0], target[1] + 0.8, target[2]), new THREE.Vector3(0, 1, 0))
      cam.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(m), 1 - Math.pow(0.01, dt))
    } else if (this.mode === 'tour') {
      const path = this._tour()
      this.tourT = (this.tourT + dt * (this.reducedMotion ? 0 : 0.018)) % 1
      const p = path.point(this.tourT)
      cam.position.set(p[0], p[1], p[2])
      const c = this.bounds.center
      const m = new THREE.Matrix4().lookAt(cam.position, new THREE.Vector3(c[0], 1.5, c[2]), new THREE.Vector3(0, 1, 0))
      cam.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(m), 1 - Math.pow(0.05, dt))
    }
  }

  dispose() {
    this.controls.dispose()
    window.removeEventListener('keydown', this._onKeyDown)
    window.removeEventListener('keyup', this._onKeyUp)
    this.dom.removeEventListener('pointerdown', this._onDown)
    window.removeEventListener('pointermove', this._onMove)
    window.removeEventListener('pointerup', this._onUp)
  }
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v))
}

function isTyping(event) {
  const el = event.target
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}
