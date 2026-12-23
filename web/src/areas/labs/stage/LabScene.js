// Base of the 3D scenes on the lab pages. It uses the live console's engine, light, ground and materials, so the labs
// look like the same place. A lab scene is a pure function of (step, seconds since the step began): pose(step, t).
// Nothing is remembered between frames, so any step can be shown at once, replayed or skipped.
import * as THREE from 'three'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Engine } from '../../console/range/engine/Engine.js'
import { modelMaterial, modelUniforms } from '../../console/range/engine/modelMaterial.js'
import { readPalette } from '../../console/range/engine/palette.js'
import { sceneTheme, setGlowBlending } from '../../console/range/engine/sceneTheme.js'
import { groundMaterial, skyMaterial } from '../../console/range/engine/shaders.js'

const FOV = 30
const TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2))

export const clamp01 = (k) => Math.min(1, Math.max(0, k))
export const smooth = (k) => k * k * (3 - 2 * k)
export const lerp = (a, b, k) => a + (b - a) * k
export const mix3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
/** Eased progress of a move that starts at `start` and takes `length` seconds. */
export const seg = (t, start, length = 1) => smooth(clamp01((t - start) / length))
/** Rises to 1 and falls back to 0 between start and start + length. */
export const pulse = (t, start, length = 1) => Math.sin(clamp01((t - start) / length) * Math.PI)

/** Where a camera must stand so `width` by `height` world units around the target fit a picture of this aspect. */
export function viewDistance({ width, height }, aspect) {
  return Math.max(height / 2 / TAN, width / 2 / (TAN * Math.max(0.2, aspect)))
}

export class LabScene {
  constructor(container, { reducedMotion = false, quality = 'medium' } = {}) {
    const colors = readPalette()
    colors.scene = colors.scene || sceneTheme(colors)
    this.colors = colors
    this.theme = colors.scene
    setGlowBlending(this.theme.blending)
    this.reducedMotion = reducedMotion
    this.engine = new Engine(container, { quality, reducedMotion, colors })
    this.engine.staticShadows = false // everything here moves
    if (this.engine.softwareRenderer) this.engine.setQuality('low')
    this.engine.camera.fov = FOV
    this.engine.camera.near = 1
    this.engine.camera.far = 900
    this.shared = modelUniforms(colors, this.theme)
    this.root = new THREE.Group()
    this.root.name = 'lab'
    this.engine.scene.add(this.root)
    this.labels = []
    this.step = 0
    this.stepTime = reducedMotion ? 1e3 : 0
    this.view = null
    this.drag = { yaw: 0, pitch: 0, held: false, x: 0, y: 0 }
    this._light()
    this._listen(container)
    this.engine.addSystem(this)
  }

  _light() {
    const { scene } = this.engine
    const c = this.colors
    const pmrem = new THREE.PMREMGenerator(this.engine.renderer)
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    scene.environment = this.envMap
    scene.environmentIntensity = this.theme.environment
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMaterial(c.skyTop, c.skyHorizon, false))
    this.sky.frustumCulled = false
    scene.fog = new THREE.FogExp2(c.skyHorizon.clone(), 0.008 * this.theme.fogScale)
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), groundMaterial(c))
    this.ground.rotation.x = -Math.PI / 2
    this.ground.position.y = -0.5
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.ShadowMaterial({ opacity: this.theme.shadowOpacity }))
    this.catcher.rotation.x = -Math.PI / 2
    this.catcher.position.y = -0.49
    this.catcher.receiveShadow = true
    const ambient = new THREE.HemisphereLight(c.skyHorizon.clone().lerp(new THREE.Color(1, 1, 1), 0.4), c.ground, this.theme.hemisphere * 1.15)
    const key = new THREE.DirectionalLight(new THREE.Color(1, 1, 1), this.theme.key)
    key.position.set(9, 20, 14)
    key.castShadow = this.engine.quality.shadows
    key.shadow.mapSize.set(this.engine.quality.shadowMapSize, this.engine.quality.shadowMapSize)
    Object.assign(key.shadow.camera, { left: -17, right: 17, top: 13, bottom: -9, near: 4, far: 52 })
    key.shadow.bias = -0.0005
    key.shadow.normalBias = 0.03
    key.shadow.radius = 4
    const rim = new THREE.DirectionalLight(c.conduit, this.theme.rim)
    rim.position.set(-14, 8, -12)
    scene.add(this.sky, this.ground, this.catcher, ambient, key, key.target, rim)
  }

  /** Drag turns the view a little; it glides back when the next step begins. */
  _listen(container) {
    const d = this.drag
    this._down = (e) => { if (e.button === 0) Object.assign(d, { held: true, x: e.clientX, y: e.clientY }) }
    this._move = (e) => {
      if (!d.held) return
      d.yaw = Math.max(-0.7, Math.min(0.7, d.yaw - (e.clientX - d.x) * 0.004))
      d.pitch = Math.max(-0.16, Math.min(0.5, d.pitch + (e.clientY - d.y) * 0.003))
      d.x = e.clientX
      d.y = e.clientY
    }
    this._up = () => { d.held = false }
    container.addEventListener('pointerdown', this._down)
    window.addEventListener('pointermove', this._move)
    window.addEventListener('pointerup', this._up)
    this._unlisten = () => {
      container.removeEventListener('pointerdown', this._down)
      window.removeEventListener('pointermove', this._move)
      window.removeEventListener('pointerup', this._up)
    }
  }

  /** One mesh with the console's animated model material. */
  model(geometry, accent = this.colors.conduit, { seed = 0, parent = this.root } = {}) {
    const mesh = new THREE.Mesh(geometry, modelMaterial(this.shared, this.theme, { kind: 'single', accent, seed }))
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  /** Shiny coloured metal: keys and seals. */
  metal(color) {
    return new THREE.MeshStandardMaterial({ color: color.clone(), metalness: 0.55, roughness: 0.3, envMapIntensity: this.theme.glow ? 1.6 : 2.6, emissive: color.clone(), emissiveIntensity: this.theme.glow ? 0.12 : 0.1 })
  }

  label(text, className = '', parent = this.root) {
    const el = document.createElement('div')
    el.className = `lab-tag ${className}`
    const obj = new CSS2DObject(el)
    obj.center.set(0.5, 1) // the tag stands on its point
    obj.userData.set = (title, note = '') => {
      if (obj.userData.text === `${title}|${note}`) return
      obj.userData.text = `${title}|${note}`
      el.textContent = ''
      const b = document.createElement('b')
      b.textContent = title
      el.append(b)
      if (note) { const s = document.createElement('span'); s.textContent = note; el.append(s) }
    }
    obj.userData.set(...[].concat(text))
    this.labels.push(obj)
    parent.add(obj)
    return obj
  }

  /** Shows an object only while `k` is above zero, growing with it. */
  grow(object, k, size = 1) {
    object.visible = k > 0.002
    if (object.visible) object.scale.setScalar(Math.max(0.001, k * size))
  }

  goto(step, { instant = false } = {}) {
    this.step = step
    this.stepTime = instant || this.reducedMotion ? 1e3 : 0
    this.ended = false
    if (!this.drag.held) this.release = 1
    this._moveCamera(instant || this.reducedMotion)
  }

  _moveCamera(instant) {
    const view = this.viewFor?.(this.step)
    if (!view) return
    this.from = instant || !this.view ? view : this.view
    this.to = view
    this.cameraTime = instant || !this.view ? 1e3 : 0
    this.view = this.from
  }

  _camera(dt) {
    if (!this.to) return
    this.cameraTime += dt
    const k = seg(this.cameraTime, 0, 1.5)
    const a = this.from
    const b = this.to
    this.view = { target: mix3(a.target, b.target, k), width: lerp(a.width, b.width, k), height: lerp(a.height, b.height, k), yaw: lerp(a.yaw || 0, b.yaw || 0, k), pitch: lerp(a.pitch, b.pitch, k) }
    if (this.release && !this.drag.held) {
      const keep = Math.exp(-dt * 3)
      this.drag.yaw *= keep
      this.drag.pitch *= keep
      if (Math.abs(this.drag.yaw) + Math.abs(this.drag.pitch) < 0.002) this.release = 0
    }
    const v = this.view
    const sway = this.reducedMotion ? 0 : Math.sin(this.engine.time * 0.24) * 0.018
    const yaw = v.yaw + this.drag.yaw + sway
    const pitch = v.pitch + this.drag.pitch
    const d = viewDistance(v, this.engine.camera.aspect)
    const cam = this.engine.camera
    cam.position.set(v.target[0] + Math.sin(yaw) * Math.cos(pitch) * d, Math.max(0.3, v.target[1] + Math.sin(pitch) * d), v.target[2] + Math.cos(yaw) * Math.cos(pitch) * d)
    cam.lookAt(...v.target)
  }

  update(dt, time) {
    this.shared.uTime.value = time
    this.stepTime += dt
    this._camera(dt)
    this.pose?.(this.step, this.stepTime, dt)
    if (!this.ended && this.duration && this.stepTime > this.duration(this.step)) {
      this.ended = true
      this.engine.emit('step-end', this.step)
    }
  }

  /** The engine disposes its systems, and this scene is one of them: the second call must do nothing. */
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this._unlisten()
    this.labels.forEach((l) => l.element.remove())
    const seen = new Set()
    this.engine.scene.traverse((o) => {
      if (o.geometry && !o.geometry.userData?.shared) seen.add(o.geometry)
      for (const m of [].concat(o.material || [])) { seen.add(m); if (m.map) seen.add(m.map) }
      if (o.isInstancedMesh) seen.add(o)
    })
    seen.forEach((item) => item.dispose?.())
    this.envMap?.dispose()
    this.engine.dispose()
  }
}
