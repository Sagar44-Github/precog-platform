// Camera modes with smooth transitions. Orientation blends with quaternion slerp (no gimbal flips),
// position with eased interpolation. Modes: map (default: drag pans the ground), orbit, fly, follow (attacker),
// tactical (true top-down), tour (cinematic). Pure maths lives in cameraMath.js.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { createPath, easeInOutCubic } from './curves.js'
import { clampTarget, dollyOffset, frameBounds, groundPan, MAP_AZIMUTH, MAP_ELEVATION, MAP_MAX_POLAR, MAP_MIN_POLAR, rotateOffset, viewDirection, yawOf } from './cameraMath.js'

export const CAMERA_MODES = [
  { id: 'map', label: 'Map', short: 'Map', key: 'M', text: 'Drag to move the map, wheel to zoom where you point, right-drag or Alt+drag to rotate. WASD or arrows move, Q/E rotate, +/- zoom, F fits.' },
  { id: 'orbit', label: 'Orbit', short: 'Orbit', key: 'O', text: 'Drag to orbit, right-drag to pan, wheel to zoom.' },
  { id: 'fly', label: 'Fly-through', short: 'Fly', key: 'V', text: 'WASD to move, Q/E down/up, drag to look, Shift for speed.' },
  { id: 'follow', label: 'Follow attacker', short: 'Follow', key: 'G', text: 'The camera chases the attacker\u2019s current position.' },
  { id: 'tactical', label: 'Top-down', short: 'Top-down', key: 'T', text: 'Straight down on every district. Drag to move, wheel to zoom.' },
  { id: 'tour', label: 'Cinematic tour', short: 'Tour', key: 'K', text: 'A flight path around the city on a Catmull-Rom curve.' },
]

/** Modes driven by OrbitControls (mouse, touch, wheel); the others drive the camera themselves. */
export const CONTROL_MODES = new Set(['map', 'orbit', 'tactical'])
const MAP_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract'])

export class CameraRig {
  constructor(engine, { reducedMotion = false } = {}) {
    this.engine = engine
    this.camera = engine.camera
    this.dom = engine.renderer.domElement
    this.reducedMotion = reducedMotion
    this.mode = 'map'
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
    this.controls.maxDistance = 600
    this.controls.screenSpacePanning = false
    // framed: the view is the overview, so it may be fitted again when the window or a panel changes. visiting: the
    // camera is on a short trip (visit()) and will fly home. Both end as soon as the user takes the camera: a drag,
    // the wheel or a camera key. A plain click only selects.
    this.framed = false
    this.visiting = null
    this._press = null
    this._configure('map')
    this._onKeyDown = (e) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return
      if (this.mode === 'fly') this.keys.add(e.code)
      else if ((this.mode === 'map' || this.mode === 'tactical') && MAP_KEYS.has(e.code) && !e.shiftKey) {
        this.keys.add(e.code)
        this._taken()
        if (e.code.startsWith('Arrow')) e.preventDefault()
      }
    }
    // Alt+left-drag rotates in Map mode: swap the left button before OrbitControls sees the press.
    this._onAltDown = (e) => {
      if (e.target !== this.dom || this.mode !== 'map') return
      this.controls.mouseButtons.LEFT = e.altKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
    }
    // Trackpad two-finger swipe (horizontal component, no pinch) pans instead of zooming.
    this._onWheel = (e) => {
      if (e.target === this.dom) this._taken()
      if (e.target !== this.dom || (this.mode !== 'map' && this.mode !== 'tactical') || e.ctrlKey || e.deltaMode !== 0) return
      if (Math.abs(e.deltaX) < 1 || Math.abs(e.deltaX) < Math.abs(e.deltaY) * 0.5) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const t = this.controls.target
      const offset = this.camera.position.clone().sub(t).toArray()
      const scale = Math.hypot(...offset) * 0.0016
      const [dx, dz] = groundPan(yawOf(offset), e.deltaX * scale, -e.deltaY * scale, 1)
      this.pan(dx, dz)
    }
    this._onKeyUp = (e) => this.keys.delete(e.code)
    this._onDown = (e) => {
      this._press = [e.clientX, e.clientY]
      if (this.mode === 'fly' && e.button === 0) { this.look.dragging = true; this.look.x = e.clientX; this.look.y = e.clientY }
    }
    this._onMove = (e) => {
      if (this._press && e.buttons && Math.hypot(e.clientX - this._press[0], e.clientY - this._press[1]) > 4) { this._press = null; this._taken() }
      if (this.mode !== 'fly' || !this.look.dragging) return
      this.look.yaw -= (e.clientX - this.look.x) * 0.004
      this.look.pitch = clamp(this.look.pitch - (e.clientY - this.look.y) * 0.004, -1.4, 1.2)
      this.look.x = e.clientX
      this.look.y = e.clientY
    }
    this._onUp = () => { this._press = null; this.look.dragging = false }
    window.addEventListener('keydown', this._onKeyDown)
    window.addEventListener('keyup', this._onKeyUp)
    window.addEventListener('blur', this._onBlur = () => this.keys.clear())
    window.addEventListener('pointerdown', this._onAltDown, true)
    window.addEventListener('wheel', this._onWheel, { capture: true, passive: false })
    this.dom.addEventListener('pointerdown', this._onDown)
    window.addEventListener('pointermove', this._onMove)
    window.addEventListener('pointerup', this._onUp)
  }

  /** Mouse, touch and limits per mode. Map: left pans the ground, right rotates, wheel zooms toward the cursor. */
  _configure(mode) {
    const c = this.controls
    if (mode === 'map' || mode === 'tactical') {
      c.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
      c.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE }
      c.screenSpacePanning = false
      c.zoomToCursor = true
      c.enableRotate = mode === 'map'
      c.minPolarAngle = mode === 'tactical' ? 0 : THREE.MathUtils.degToRad(MAP_MIN_POLAR)
      c.maxPolarAngle = mode === 'tactical' ? 0 : THREE.MathUtils.degToRad(MAP_MAX_POLAR)
      c.dampingFactor = 0.12
      c.minDistance = 6
    } else {
      c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
      c.zoomToCursor = false
      c.enableRotate = true
      c.minPolarAngle = 0
      c.maxPolarAngle = Math.PI * 0.49
      c.dampingFactor = 0.08
      c.minDistance = 4
    }
  }

  /** The user moved the camera: it stays where they put it. */
  _taken() {
    this.framed = false
    this.visiting = null
  }

  /** Fits the overview again after the free area changed, unless the user has moved the camera. */
  reframe() {
    if (this.framed && !this.visiting && (this.mode === 'map' || this.mode === 'tactical')) this.fit({ duration: 0.45 })
  }

  /**
   * Shows something for a moment: flies to `point`, waits, and flies back to where the camera was. Map mode only, and
   * never with reduced motion. Returns false when it did not start.
   */
  visit(point, { distance = 17, fly = 1.15, hold = 2.3 } = {}) {
    if (this.mode !== 'map' || this.reducedMotion || this.visiting) return false
    const to = this.transition
    const home = { position: (to?.to || this.camera.position).toArray(), target: (to?.target || this.controls.target).toArray(), framed: this.framed }
    const dir = new THREE.Vector3(...home.position).sub(new THREE.Vector3(...home.target)).normalize()
    this.flyTo(new THREE.Vector3(...point).addScaledVector(dir, distance).toArray(), point, { duration: fly })
    this.visiting = { home, left: fly + hold }
    return true
  }

  /** Moves camera and look-at point together across the ground. */
  pan(dx, dz) {
    this.controls.target.x += dx
    this.controls.target.z += dz
    this.camera.position.x += dx
    this.camera.position.z += dz
    this._clamp()
  }

  _clamp() {
    const t = this.controls.target
    const [x, z] = clampTarget([t.x, t.z], this.bounds, Math.max(10, (this.bounds.radius || 30) * 0.3))
    if (x !== t.x || z !== t.z) this.pan(x - t.x, z - t.z)
  }

  /** Zoom in (factor < 1) or out (factor > 1) toward the look-at point. */
  zoom(factor, { instant = false } = {}) {
    const t = this.controls.target
    const offset = dollyOffset(this.camera.position.clone().sub(t).toArray(), factor, this.controls.minDistance, this.controls.maxDistance)
    const position = [t.x + offset[0], t.y + offset[1], t.z + offset[2]]
    this.flyTo(position, t.toArray(), { duration: 0.35, instant })
  }

  /** Frames every district. Keeps the current rotation in Map mode; straight down in Top-down. */
  fit({ instant = false, reset = false, duration = 0.9 } = {}) {
    if (this.mode !== 'map' && this.mode !== 'tactical') this.setMode('map', { instant: true, keepView: true })
    // In the middle of a flight the rotation that counts is the one it is flying to.
    const { to, target } = this.transition || {}
    const offset = (to || this.camera.position).clone().sub(target || this.controls.target).toArray()
    const azimuth = reset ? MAP_AZIMUTH : (yawOf(offset) * 180) / Math.PI
    const view = frameBounds(this.bounds, { fovDeg: this.camera.fov, aspect: this.engine.freeAspect?.() || this.camera.aspect || 1.6, elevationDeg: this.mode === 'tactical' ? 90 : MAP_ELEVATION, azimuthDeg: this.mode === 'tactical' ? 0 : azimuth, insetTop: this.insetTop() })
    this.flyTo(view.position, view.target, { instant, duration })
    this.framed = true
    return view
  }

  /** Back to the default Map view of the whole city. */
  reset({ instant = false } = {}) {
    this.setMode('map', { instant: true, keepView: true })
    return this.fit({ instant, reset: true })
  }

  setBounds(bounds) {
    this.bounds = bounds
    this._tourPath = null
    this.controls.maxDistance = Math.max(170, bounds.radius * 5.5)
  }

  /** Fraction of the view height covered at the top by overlays (set by the app; 0 when unknown). */
  insetTop() {
    try { return Number(this.insetProvider?.()) || 0 } catch { return 0 }
  }

  /** Standard framing for the whole network at the Map tilt, fitted to the free screen area between the HUD panels. */
  overview() {
    return frameBounds(this.bounds, { fovDeg: this.camera.fov, aspect: this.engine.freeAspect?.() || this.camera.aspect || 1.6, elevationDeg: MAP_ELEVATION, azimuthDeg: MAP_AZIMUTH, insetTop: this.insetTop() })
  }

  setMode(mode, { instant = false, keepView = false } = {}) {
    if (!CAMERA_MODES.some((m) => m.id === mode)) return
    const previous = this.mode
    this.mode = mode
    this.keys.clear()
    this._configure(mode)
    this.controls.mouseButtons.LEFT = mode === 'orbit' ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
    this.controls.enabled = CONTROL_MODES.has(mode)
    if (CONTROL_MODES.has(mode) && !CONTROL_MODES.has(previous)) {
      const dir = new THREE.Vector3()
      this.camera.getWorldDirection(dir)
      const target = this.camera.position.clone().add(dir.multiplyScalar(40))
      target.y = 0
      this.controls.target.copy(target)
    }
    if (mode === 'fly') {
      const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ')
      this.look.yaw = e.y
      this.look.pitch = e.x
    }
    if (mode === 'tactical' && !keepView) {
      const view = frameBounds(this.bounds, { fovDeg: this.camera.fov, aspect: this.engine.freeAspect?.() || this.camera.aspect || 1.6, elevationDeg: 90, azimuthDeg: 0 })
      this.flyTo(view.position, view.target, { instant })
    }
    if (mode === 'map' && previous === 'tactical' && !keepView) {
      // Tilt back up to the Map angle around the same point and distance.
      const t = this.controls.target
      const d = this.camera.position.distanceTo(t)
      const dir = viewDirection(MAP_ELEVATION, MAP_AZIMUTH)
      this.flyTo([t.x + dir[0] * d, dir[1] * d, t.z + dir[2] * d], t.toArray(), { instant })
    }
    if (mode === 'tour') this.tourT = 0
    this.engine.emit('cameramode', mode)
  }

  /** Smoothly moves the camera to look at `target` from `position` (quaternion slerp + eased lerp). */
  flyTo(position, target, { duration = 1.3, instant = false } = {}) {
    this._taken()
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

  focus(point, distance = 17) {
    const p = new THREE.Vector3(...point)
    if (this.mode === 'map' || this.mode === 'tactical') {
      // Keep the current tilt and rotation; just move in.
      const dir = this.camera.position.clone().sub(this.controls.target).normalize()
      if (this.mode === 'tactical') dir.set(0, 1, 1e-4).normalize()
      this.flyTo(p.clone().addScaledVector(dir, distance).toArray(), point)
      return
    }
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
        const h = (i % 2 ? 0.5 : 0.9) * r + 6
        const rr = r * (i % 2 ? 1.3 : 1.7)
        ring.push([center[0] + Math.cos(a) * rr, h, center[2] + Math.sin(a) * rr])
      }
      this._tourPath = createPath(ring, { kind: 'catmull', closed: true })
    }
    return this._tourPath
  }

  update(dt) {
    const cam = this.camera
    if (this.visiting) {
      this.visiting.left -= dt
      if (this.visiting.left <= 0) {
        const { home } = this.visiting
        this.flyTo(home.position, home.target, { duration: 1.2 })
        this.framed = home.framed
      }
    }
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
    if (CONTROL_MODES.has(this.mode)) {
      if ((this.mode === 'map' || this.mode === 'tactical') && this.keys.size) this._keyboard(dt)
      this.controls.update()
      this._clamp()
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
      const goal = new THREE.Vector3(target[0] + 9, target[1] + 11, target[2] + 18)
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

  /** WASD / arrows pan along the view, Q/E rotate, +/- zoom; speed scales with distance. */
  _keyboard(dt) {
    const k = this.keys
    const t = this.controls.target
    let offset = this.camera.position.clone().sub(t).toArray()
    const dist = Math.hypot(...offset)
    const right = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0)
    const forward = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0)
    if (right || forward) {
      const [dx, dz] = groundPan(yawOf(offset), right, forward, dist * 0.8 * dt)
      this.pan(dx, dz)
    }
    const spin = this.mode === 'map' ? (k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0) : 0
    const zoom = (k.has('Equal') || k.has('NumpadAdd') ? -1 : 0) + (k.has('Minus') || k.has('NumpadSubtract') ? 1 : 0)
    if (spin) offset = rotateOffset(offset, spin * 1.4 * dt)
    if (zoom) offset = dollyOffset(offset, 1 + zoom * 1.6 * dt, this.controls.minDistance, this.controls.maxDistance)
    if (spin || zoom) this.camera.position.set(t.x + offset[0], t.y + offset[1], t.z + offset[2])
  }

  dispose() {
    this.controls.dispose()
    window.removeEventListener('blur', this._onBlur)
    window.removeEventListener('pointerdown', this._onAltDown, true)
    window.removeEventListener('wheel', this._onWheel, { capture: true })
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
