// Range render engine: renderer + scene graph + fixed-timestep systems + post-processing + debug views.
// One instance per mounted 3D view. Everything it creates is tracked and released in dispose().
import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js'
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { TAARenderPass } from 'three/examples/jsm/postprocessing/TAARenderPass.js'
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js'
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { MAP_FOV } from './cameraMath.js'
import { GlowPass } from './glow.js'
import { OcclusionPass } from './occlusion.js'
import { FINISH_SHADER, HEAT_SHADER } from './shaders.js'
import { BLOOM, DEFAULT_EFFECTS, createAutoQuality, frameStats, presetFor, stepAutoQuality } from './quality.js'

export const FIXED_DT = 1 / 60

export const DEBUG_VIEWS = ['lit', 'wireframe', 'normals', 'depth', 'shadow-map', 'ambient-only', 'diffuse-only', 'specular-only', 'lod']

export function webglSupport() {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    if (!gl) return { webgl2: false }
    const info = { webgl2: true, maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE), renderer: '' }
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    if (ext) info.renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return info
  } catch {
    return { webgl2: false }
  }
}

/** Tracks GPU resources so a view can be torn down without leaks. */
export class ResourceTracker {
  constructor() { this.items = new Set() }
  track(item) {
    if (!item) return item
    if (Array.isArray(item)) { item.forEach((i) => this.track(i)); return item }
    if (item.dispose || item instanceof THREE.Object3D) this.items.add(item)
    if (item instanceof THREE.Object3D) {
      if (item.geometry) this.track(item.geometry)
      if (item.material) this.track(item.material)
    }
    if (item instanceof THREE.Material) {
      for (const value of Object.values(item)) if (value instanceof THREE.Texture) this.track(value)
      if (item.uniforms) for (const u of Object.values(item.uniforms)) if (u && u.value instanceof THREE.Texture) this.track(u.value)
    }
    return item
  }
  untrack(item) { this.items.delete(item) }
  dispose() {
    for (const item of this.items) {
      if (item instanceof THREE.Object3D) item.removeFromParent()
      else if (typeof item.dispose === 'function') item.dispose()
    }
    this.items.clear()
  }
  get size() { return this.items.size }
}

export class Engine {
  constructor(container, { quality = 'medium', reducedMotion = false, colors, effects = {} } = {}) {
    this.container = container
    this.reducedMotion = reducedMotion
    this.colors = colors
    this.resources = new ResourceTracker()
    this.systems = []
    this.listeners = new Map()
    this.time = 0
    this.accumulator = 0
    this.frameTimes = []
    this.autoQuality = createAutoQuality()
    this.autoQualityEnabled = true
    this.debugView = 'lit'
    this.postEnabled = true
    this.paused = false
    this.aberrationPulse = 0
    this.effects = { ...DEFAULT_EFFECTS, ...effects }
    this.heatSources = []
    // Shadows are redrawn only when something that casts one has moved (touchShadows) and twice a second for the slow
    // moving parts. A stage that moves its objects all the time sets staticShadows to false.
    this.staticShadows = true
    this._shadowFrames = 0
    this._shadowAge = 0
    this.lastFrame = performance.now()
    this.disposed = false

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false, stencil: false })
    renderer.outputColorSpace = THREE.SRGBColorSpace
    // Tone mapping and exposure come from the scene theme (engine/sceneTheme.js): ACES for the dark glow look,
    // Neutral for light, which keeps light albedos from being pushed to white.
    renderer.toneMapping = colors?.scene?.toneMapping ?? THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = colors?.scene?.exposure ?? 1.05
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap // r186: PCF with hardware comparison; PCFSoft was folded into it
    renderer.domElement.className = 'rng-canvas'
    // Software rasterisers (SwiftShader, llvmpipe) cannot hold 60 FPS above the Low preset.
    try {
      const gl = renderer.getContext()
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      this.rendererName = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '')
    } catch { this.rendererName = '' }
    this.softwareRenderer = /swiftshader|llvmpipe|software|softpipe/i.test(this.rendererName)
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D cyber range')
    renderer.domElement.setAttribute('role', 'img')
    renderer.domElement.tabIndex = 0
    container.appendChild(renderer.domElement)
    this.renderer = renderer
    this.gl = renderer.getContext()

    this.labels = new CSS2DRenderer()
    this.labels.domElement.className = 'rng-labels'
    container.appendChild(this.labels.domElement)

    this.scene = new THREE.Scene()
    this.scene.name = 'range-root'
    this.camera = new THREE.PerspectiveCamera(MAP_FOV, 1, 0.5, 2400)
    this.camera.position.set(30, 34, 60)
    this.camera.name = 'main-camera'

    this._onContextLost = (event) => { event.preventDefault(); this.emit('contextlost') }
    renderer.domElement.addEventListener('webglcontextlost', this._onContextLost)

    this.composer = null
    this.setQuality(quality)
    this._resize = new ResizeObserver(() => this.resize())
    this._resize.observe(container)
    this.resize()
    this._loop = this._loop.bind(this)
    this.raf = requestAnimationFrame(this._loop)
  }

  on(name, fn) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set())
    this.listeners.get(name).add(fn)
    return () => this.listeners.get(name)?.delete(fn)
  }

  emit(name, payload) {
    for (const fn of this.listeners.get(name) || []) fn(payload)
  }

  addSystem(system) {
    this.systems.push(system)
    return system
  }

  removeSystem(system) {
    this.systems = this.systems.filter((s) => s !== system)
  }

  setQuality(level) {
    this.quality = presetFor(level, window.devicePixelRatio || 1)
    const r = this.renderer
    r.setPixelRatio(this.quality.pixelRatio)
    r.shadowMap.enabled = this.quality.shadows
    this.scene.traverse((o) => {
      if (o.isDirectionalLight || o.isSpotLight) {
        o.castShadow = this.quality.shadows
        if (o.shadow) {
          o.shadow.mapSize.set(this.quality.shadowMapSize, this.quality.shadowMapSize)
          o.shadow.map?.dispose()
          o.shadow.map = null
        }
      }
      if (o.material) {
        const list = Array.isArray(o.material) ? o.material : [o.material]
        list.forEach((m) => { m.needsUpdate = true })
      }
    })
    this._buildComposer()
    this.touchShadows()
    this.emit('quality', this.quality)
  }

  _buildComposer() {
    this.composer?.dispose()
    const size = this._size || { w: 1, h: 1 }
    const q = this.quality
    // Eleven bits per colour are enough for these scenes and move half the data of a half-float buffer.
    const compact = q.antialias !== 'taa' && this.renderer.extensions.has('EXT_color_buffer_float')
    const buffer = compact ? { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat } : { type: THREE.HalfFloatType }
    const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(size.w, size.h, { ...buffer, samples: 0 }))
    // Multisampling smooths the edges of thin cables, rails and text. Only the buffer the scene is drawn into needs it
    // (render() below makes sure that is always this one); the full-screen passes after it do not.
    composer.renderTarget2.samples = q.antialias === 'msaa' ? q.samples : 0
    this.passes = {}
    if (q.antialias === 'taa' && !this.reducedMotion) {
      const taa = new TAARenderPass(this.scene, this.camera, 0, 0)
      taa.sampleLevel = 2
      taa.unbiased = true
      this.passes.render = taa
    } else {
      this.passes.render = new RenderPass(this.scene, this.camera)
    }
    composer.addPass(this.passes.render)
    if (q.ssao && q.antialias !== 'taa') {
      composer.renderTarget2.depthTexture = new THREE.DepthTexture(size.w, size.h)
      this.passes.occlusion = new OcclusionPass(this.camera, size.w, size.h)
      composer.addPass(this.passes.occlusion)
    } else if (q.ssao) {
      // Ultra averages several renders, so there is no one depth buffer to read: three.js' own pass draws its own.
      const ssao = new SSAOPass(this.scene, this.camera, size.w, size.h, 12)
      ssao.kernelRadius = 0.9
      ssao.minDistance = 0.002
      ssao.maxDistance = 0.06
      this.passes.ssao = ssao
      composer.addPass(ssao)
    }
    // Bloom is a dark-theme effect: on a light background almost every pixel passes its threshold.
    if (q.bloom && this.colors?.scene?.bloom !== false) {
      const bloom = new GlowPass(size.w, size.h, BLOOM, buffer)
      this.passes.bloom = bloom
      composer.addPass(bloom)
    }
    if (this.effects.heat) {
      const heat = new ShaderPass(HEAT_SHADER)
      this.passes.heat = heat
      composer.addPass(heat)
    }
    if (q.dof && !this.reducedMotion) {
      const bokeh = new BokehPass(this.scene, this.camera, { focus: 60, aperture: 0.00012, maxblur: 0.006 })
      this.passes.dof = bokeh
      composer.addPass(bokeh)
    }
    const finish = new ShaderPass(FINISH_SHADER)
    this.passes.finish = finish
    finish.uniforms.uVignette.value = this.effects.vignette ? (this.colors?.scene?.vignette ?? 0.9) : 0
    composer.addPass(finish)
    // Drawn to the screen, the finish pass also does the tone mapping and colour encoding. FXAA (Ultra) must come after
    // those, so there they are a pass of their own.
    if (q.antialias === 'taa') {
      composer.addPass(new OutputPass())
      const fxaa = new ShaderPass(FXAAShader)
      this.passes.fxaa = fxaa
      composer.addPass(fxaa)
    }
    this.composer = composer
    if (this._size) this.resize()
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this._size = { w, h }
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = `${w}px`
    this.renderer.domElement.style.height = `${h}px`
    this.labels.setSize(w, h)
    this.camera.aspect = w / h
    this._applyViewShift()
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio())
      this.composer.setSize(w, h)
      const pr = this.renderer.getPixelRatio()
      if (this.passes?.fxaa) this.passes.fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr))
      if (this.passes?.heat) this.passes.heat.uniforms.uAspect.value = w / h
    }
    this.emit('resize', { w, h })
  }

  /**
   * HUD panels cover the left and right edges. A view offset moves the projection centre into the free
   * area between them, so what the camera looks at appears centred where the user can see it. Picking,
   * labels and screen projection all use the same projection matrix, so they stay consistent.
   */
  setInsets({ left = 0, right = 0 } = {}) {
    this.insets = { left, right }
    this._applyViewShift()
  }

  /** Width / height of the screen area left free by the HUD panels. */
  freeAspect() {
    const { w, h } = this._size || { w: 1, h: 1 }
    const free = Math.max(160, w - (this.insets?.left || 0) - (this.insets?.right || 0))
    return free / Math.max(1, h)
  }

  _applyViewShift() {
    const { w, h } = this._size || { w: 1, h: 1 }
    const shift = Math.round(((this.insets?.right || 0) - (this.insets?.left || 0)) / 2)
    if (shift && w > 2 * Math.abs(shift)) this.camera.setViewOffset(w, h, shift, 0, w, h)
    else this.camera.clearViewOffset()
    this.camera.updateProjectionMatrix()
  }

  setDebugView(view) {
    this.debugView = DEBUG_VIEWS.includes(view) ? view : 'lit'
    this.emit('debugview', this.debugView)
  }

  /**
   * An event flash (compromise, shadow, cut, outcome): raises the bloom for a moment, and the chromatic split too when
   * that effect is on. Nothing with reduced motion.
   */
  pulseAberration(amount = 1) {
    if (this.reducedMotion) return
    this.aberrationPulse = Math.max(this.aberrationPulse, amount)
  }

  /** Turns the cinematic effects (vignette, chromatic, heat) on or off; heat needs its own pass, so it rebuilds. */
  setEffects(next = {}) {
    const merged = { ...this.effects, ...next }
    const rebuild = merged.heat !== this.effects.heat
    this.effects = merged
    if (rebuild && this.composer) this._buildComposer()
    else if (this.passes?.finish) this.passes.finish.uniforms.uVignette.value = merged.vignette ? (this.colors?.scene?.vignette ?? 0.9) : 0
  }

  _loop(now) {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this._loop)
    const frameMs = Math.min(250, now - this.lastFrame)
    this.lastFrame = now
    if (this.paused || document.hidden) return
    this.frameTimes.push(frameMs)
    if (this.frameTimes.length > 240) this.frameTimes.shift()
    const auto = stepAutoQuality(this.autoQuality, this.quality.level, frameMs, this.autoQualityEnabled)
    this.autoQuality = auto.next
    if (auto.change) {
      this.setQuality(auto.change)
      this.emit('autoquality', auto.change)
    }
    // Fixed-timestep simulation: systems advance in 1/60 s steps; rendering interpolates nothing heavier.
    this.accumulator += frameMs / 1000
    let steps = 0
    while (this.accumulator >= FIXED_DT && steps < 5) {
      this.time += FIXED_DT
      for (const system of this.systems) this._safe(system, 'fixedUpdate', FIXED_DT)
      this.accumulator -= FIXED_DT
      steps += 1
    }
    if (steps === 5) this.accumulator = 0
    const alpha = this.accumulator / FIXED_DT
    for (const system of this.systems) this._safe(system, 'update', frameMs / 1000, alpha)
    this.render()
  }

  /** Something that casts a shadow moved: redraw the shadows for the next `frames` frames. */
  touchShadows(frames = 2) {
    this._shadowFrames = Math.max(this._shadowFrames, frames)
  }

  _stepShadows() {
    const { shadowMap } = this.renderer
    shadowMap.autoUpdate = !this.staticShadows
    this._shadowAge += 1
    if (!this.staticShadows || (this._shadowFrames <= 0 && this._shadowAge < 30)) return
    this._shadowFrames = Math.max(0, this._shadowFrames - 1)
    this._shadowAge = 0
    shadowMap.needsUpdate = true
  }

  /** Runs one system hook; a failing system is reported once and skipped instead of stopping every frame. */
  _safe(system, hook, dt, alpha) {
    if (!system[hook] || system.failed) return
    try {
      system[hook](dt, this.time, alpha)
    } catch (err) {
      system.failed = true
      console.error(`3D system ${system.constructor?.name || 'anonymous'} stopped: ${err.message}`, err)
    }
  }

  render() {
    const { renderer, scene, camera } = this
    const view = this.debugView
    renderer.info.autoReset = false
    renderer.info.reset()
    if (this.passes?.finish) {
      this.aberrationPulse = Math.max(0, this.aberrationPulse - 0.03)
      this.passes.finish.uniforms.uAberration.value = this.effects.chromatic ? this.aberrationPulse * 1.6 + 0.15 : 0
      this.passes.finish.uniforms.uTime.value = this.time
    }
    const { bloom, finish, occlusion } = this.passes || {}
    if (occlusion) {
      finish.uniforms.tOcclusion.value = occlusion.texture
      finish.uniforms.uOcclusion.value = 1
    }
    if (bloom) {
      bloom.strength = BLOOM.strength + this.aberrationPulse * BLOOM.eventBoost
      finish.uniforms.tGlow.value = bloom.texture
      finish.uniforms.uGlow.value = bloom.gain
    }
    this._stepShadows()
    if (this.passes?.heat) {
      const list = this.heatSources.slice(0, 8)
      list.forEach((s, i) => this.passes.heat.uniforms.uSources.value[i].set(s[0], s[1], s[2]))
      this.passes.heat.uniforms.uCount.value = list.length
      this.passes.heat.uniforms.uTime.value = this.time
      this.passes.heat.enabled = list.length > 0
    }
    const special = view !== 'lit' && view !== 'lod' && view !== 'ambient-only' && view !== 'diffuse-only' && view !== 'specular-only'
    if (special) {
      scene.overrideMaterial = this._overrideFor(view)
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
      scene.overrideMaterial = null
      if (view === 'shadow-map') this._renderShadowMap()
    } else if (this.postEnabled && this.composer) {
      this.composer.readBuffer = this.composer.renderTarget2
      this.composer.writeBuffer = this.composer.renderTarget1
      this.composer.render()
    } else {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
    }
    this.labels.render(scene, camera)
    // After the CSS2D pass: systems that lay out DOM labels in screen space (World's smart labels).
    for (const system of this.systems) this._safe(system, 'afterRender', 0, 0)
    this.stats = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      points: renderer.info.render.points,
      lines: renderer.info.render.lines,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length || 0,
      ...frameStats(this.frameTimes.slice(-120)),
      level: this.quality.level,
      downgrades: this.autoQuality.downgrades,
    }
  }

  _overrideFor(view) {
    this._overrides ||= {}
    if (!this._overrides[view]) {
      if (view === 'wireframe') this._overrides[view] = new THREE.MeshBasicMaterial({ color: this.colors?.conduit || new THREE.Color(1, 1, 1), wireframe: true })
      else if (view === 'normals') this._overrides[view] = new THREE.MeshNormalMaterial()
      else if (view === 'depth' || view === 'shadow-map') this._overrides[view] = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking })
      else this._overrides[view] = null
    }
    return this._overrides[view]
  }

  /** Shadow-map view: draws the key light's depth map as a quad in the corner. */
  _renderShadowMap() {
    const light = this.keyLight
    if (!light?.shadow?.map) return
    if (!this._shadowQuad) {
      const material = new THREE.ShaderMaterial({
        uniforms: { tDepth: { value: null } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: '#include <packing>\nuniform sampler2D tDepth; varying vec2 vUv; void main() { float d = unpackRGBAToDepth(texture2D(tDepth, vUv)); gl_FragColor = vec4(vec3(d), 1.0); }',
        depthTest: false, depthWrite: false,
      })
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), material)
      quad.position.set(0.6, -0.6, 0)
      quad.frustumCulled = false
      this._shadowQuad = { scene: new THREE.Scene(), cam: new THREE.Camera(), quad, material }
      this._shadowQuad.scene.add(quad)
    }
    this._shadowQuad.material.uniforms.tDepth.value = light.shadow.map.texture
    const auto = this.renderer.autoClear
    this.renderer.autoClear = false
    this.renderer.render(this._shadowQuad.scene, this._shadowQuad.cam)
    this.renderer.autoClear = auto
  }

  /** Renders one fresh frame and returns it as a PNG blob (works with preserveDrawingBuffer off). */
  screenshot() {
    this.render()
    return new Promise((resolve) => this.renderer.domElement.toBlob((blob) => resolve(blob), 'image/png'))
  }

  /** Projects a world point to CSS pixels inside the container. */
  project(point) {
    const v = new THREE.Vector3(point[0], point[1], point[2]).project(this.camera)
    const { w, h } = this._size || { w: 1, h: 1 }
    // visible: in front of the camera and inside the canvas (a point beside the canvas is not on screen).
    const inFront = v.z > -1 && v.z < 1
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: inFront && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1, inFront, ndc: [v.x, v.y, v.z] }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this._resize.disconnect()
    for (const system of this.systems) system.dispose?.()
    this.systems = []
    this.resources.dispose()
    this.scene.traverse((o) => {
      o.geometry?.dispose?.()
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []
      mats.forEach((m) => m.dispose?.())
    })
    Object.values(this._overrides || {}).forEach((m) => m?.dispose?.())
    if (this._shadowQuad) { this._shadowQuad.quad.geometry.dispose(); this._shadowQuad.material.dispose() }
    this.composer?.dispose()
    this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLost)
    this.renderer.dispose()
    this.renderer.forceContextLoss?.()
    this.renderer.domElement.remove()
    this.labels.domElement.remove()
    this.listeners.clear()
  }
}
