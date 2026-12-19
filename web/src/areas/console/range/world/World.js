// The cyber-range digital twin: districts, hosts, racks, infrastructure, energy conduits, persistent
// state visuals (shields, holographic twins, breach crystals, anchors, domes), forecast fields and effects.
import * as THREE from 'three'
import { glowBlending, sceneTheme, setGlowBlending } from '../engine/sceneTheme.js'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { arcPoints, createPath } from '../engine/curves.js'
import { conduitMaterial, forecastConeMaterial, GROUND_SHADER, groundMaterial, hologramMaterial, shieldMaterial, skyMaterial } from '../engine/shaders.js'
import { KIND, ParticleSystem } from '../engine/particles.js'
import { computeLayout } from './layout.js'
import { hostGeometry, hostHeight, infraGeometry, rackGeometry } from './hostMeshes.js'
import { EffectManager } from './effects.js'
import { hostReason, labelScale, layoutLabels, zoneTextOpacity } from './labelLayout.js'
import { applyArrangement, emptyArrangement, zoneMembers } from './arrange.js'
import { effectsFor } from '../logic/effects.js'

const LINK_RADIUS = { wan: 0.13, trunk: 0.1, uplink: 0.075, access: 0.045 }
const LINK_LIFT = { wan: 0.22, trunk: 0.2, uplink: 0.16, access: 0.1 }
const STATE_CODE = { normal: 0, cut: 1 }
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)

class PathCurve extends THREE.Curve {
  constructor(path) { super(); this.path = path }
  getPoint(t, target = new THREE.Vector3()) { const p = this.path.point(t); return target.set(p[0], p[1], p[2]) }
}

export class World {
  constructor(engine, colors, { onLabelClick } = {}) {
    this.engine = engine
    this.colors = colors
    this.light = Boolean(colors.light)
    // Every theme-dependent rendering choice (blending, lighting, material response, state gains, outlines).
    this.theme = colors.scene || sceneTheme(colors)
    setGlowBlending(this.theme.blending)
    this.onLabelClick = onLabelClick
    this.root = new THREE.Group()
    this.root.name = 'world'
    engine.scene.add(this.root)
    this.static = new THREE.Group()
    this.static.name = 'static'
    this.root.add(this.static)
    this.dynamic = new THREE.Group()
    this.dynamic.name = 'dynamic'
    this.root.add(this.dynamic)
    this.network = null
    this.layout = null
    this.session = null
    this.selection = null
    this.hover = null
    this.instancing = true
    this.materialModel = 'pbr'
    // Labels control (Smart / All / None); see world/labelLayout.js. Quality no longer decides it.
    this.labelMode = 'smart'
    this.arrangement = emptyArrangement()
    this.smart = new Set()
    this.zoneTexts = []
    this.leaders = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    this.leaders.setAttribute('class', 'rng-leaders')
    this.leaders.setAttribute('aria-hidden', 'true')
    engine.labels.domElement.append(this.leaders)
    this._leaderMarkup = ''
    this.persistent = new Map()
    this.labels = new Map()
    this.forecastOverride = null
    this.showBounds = false
    this.lodCounts = { high: 0, low: 0 }
    this.time = 0
    this._lodTimer = 0
    this._buildEnvironment()
    this.particles = new ParticleSystem(colors, engine.quality.particles * 2, engine.renderer.getPixelRatio())
    engine.scene.add(this.particles.points)
    this.effects = new EffectManager(this)
    engine.on('debugview', (view) => this.applyDebugView(view))
    engine.on('quality', (q) => this._onQuality(q))
  }

  // ---------- environment ----------
  _buildEnvironment() {
    const { scene } = this.engine
    const c = this.colors
    const pmrem = new THREE.PMREMGenerator(this.engine.renderer)
    this.envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    scene.environment = this.envMap
    scene.environmentIntensity = this.theme.environment
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), skyMaterial(c.skyTop, c.skyHorizon, !this.light))
    this.sky.name = 'sky'
    this.sky.frustumCulled = false
    scene.add(this.sky)
    scene.fog = new THREE.FogExp2(c.skyHorizon.clone(), 0.0042 * this.theme.fogScale)
    this.ambient = new THREE.HemisphereLight(c.skyHorizon.clone().lerp(new THREE.Color(1, 1, 1), 0.35), c.ground, this.theme.hemisphere)
    this.ambient.name = 'ambient-hemisphere'
    scene.add(this.ambient)
    const key = new THREE.DirectionalLight(new THREE.Color(1, 1, 1), this.theme.key)
    key.name = 'key-light'
    key.position.set(40, 70, 30)
    key.castShadow = this.engine.quality.shadows
    key.shadow.mapSize.set(this.engine.quality.shadowMapSize, this.engine.quality.shadowMapSize)
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.03
    key.shadow.radius = 4
    scene.add(key)
    scene.add(key.target)
    this.keyLight = key
    this.engine.keyLight = key
    const rim = new THREE.DirectionalLight(c.conduit, this.theme.rim)
    rim.position.set(-50, 20, -40)
    rim.name = 'rim-light'
    scene.add(rim)
    this.rimLight = rim
    this.spot = new THREE.SpotLight(new THREE.Color(1, 1, 1), 0, 40, Math.PI / 9, 0.45, 1.2)
    this.spot.name = 'selection-spotlight'
    this.spot.castShadow = false
    scene.add(this.spot)
    scene.add(this.spot.target)
    this.breachLights = Array.from({ length: 4 }, (_, i) => {
      const light = new THREE.PointLight(c.happened, 0, 9, 1.6)
      light.name = `breach-light-${i}`
      scene.add(light)
      return light
    })
    this._buildGround()
  }

  _buildGround() {
    this.ground?.removeFromParent()
    this.ground?.geometry?.dispose()
    if (this.ground?.dispose) this.ground.dispose()
    else this.ground?.material?.dispose()
    const size = 1200
    const geometry = new THREE.PlaneGeometry(size, size)
    let ground
    if (this.engine.quality.reflections) {
      const shader = { ...GROUND_SHADER, uniforms: THREE.UniformsUtils.clone(GROUND_SHADER.uniforms) }
      ground = new Reflector(geometry, { clipBias: 0.003, textureWidth: 1024, textureHeight: 1024, color: new THREE.Color(1, 1, 1), shader })
      ground.material.uniforms.uGround.value.copy(this.colors.ground)
      ground.material.uniforms.uGrid.value.copy(this.colors.grid)
      ground.material.uniforms.uReflect.value = this.theme.reflect
    } else {
      ground = new THREE.Mesh(geometry, groundMaterial(this.colors))
    }
    ground.rotation.x = -Math.PI / 2
    ground.name = 'ground'
    ground.receiveShadow = true
    this.engine.scene.add(ground)
    this.ground = ground
    // Separate shadow catcher so the custom ground shader stays simple.
    if (!this.shadowCatcher) {
      this.shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShadowMaterial({ opacity: this.theme.shadowOpacity }))
      this.shadowCatcher.rotation.x = -Math.PI / 2
      this.shadowCatcher.position.y = 0.01
      this.shadowCatcher.receiveShadow = true
      this.shadowCatcher.name = 'shadow-catcher'
      this.engine.scene.add(this.shadowCatcher)
    }
  }

  _onQuality(q) {
    this._buildGround()
    this.particles.material.uniforms.uPixelRatio.value = this.engine.renderer.getPixelRatio()
    this._refreshLabels()
  }

  // ---------- build ----------
  build(network) {
    this.clearNetwork()
    this.network = network
    this.baseLayout = computeLayout(network)
    // The user's own placement (Arrange mode); drawing only, never the simulation.
    this.layout = applyArrangement(this.baseLayout, this.arrangement)
    this.hostsById = Object.fromEntries(network.hosts.map((h) => [h.id, h]))
    this.infraById = Object.fromEntries((network.infra || []).map((i) => [i.id, i]))
    this._buildDistricts()
    this._buildHosts()
    this._buildRacks()
    this._buildInfra()
    this._buildConduits()
    this._buildMarkers()
    this.particles.ambient(this.layout.bounds, Math.round(this.engine.quality.particles / 24))
    const { minX, maxX, minZ, maxZ } = this.layout.bounds
    const span = Math.max(maxX - minX, maxZ - minZ)
    const cam = this.keyLight.shadow.camera
    cam.left = -span * 0.7
    cam.right = span * 0.7
    cam.top = span * 0.7
    cam.bottom = -span * 0.7
    cam.near = 1
    cam.far = 260
    cam.updateProjectionMatrix()
    const c = this.layout.bounds.center
    this.keyLight.position.set(c[0] + 45, 80, c[2] + 35)
    this.keyLight.target.position.set(c[0], 0, c[2])
    this.engine.scene.fog.density = Math.min(0.006, 0.9 / Math.max(span, 60)) * this.theme.fogScale
    return this.layout
  }

  setArrangement(arrangement) {
    this.arrangement = arrangement || emptyArrangement()
  }

  canMove(id) {
    const n = this.layout?.nodes[id]
    return Boolean(n && !n.rack && !(n.kind === 'infra' && n.type === 'switch'))
  }

  groundPosition(id) {
    const n = this.layout?.nodes[id]
    return n ? [n.position[0], n.position[2]] : null
  }

  zoneCenter(id) {
    const d = this.layout?.districts.find((it) => it.id === id)
    return d ? [...d.center] : null
  }

  /**
   * Live feedback while dragging in Arrange mode: moves the host (or the district and its members), its label and
   * halo, and draws straight guide lines for the links that touch what moved. The drop rebuilds the city properly.
   * previewMove(null) puts everything back.
   */
  previewMove(kind, id, to) {
    const layer = this.hostLayer
    const m = new THREE.Matrix4()
    const moves = {}
    const restore = !kind
    if (restore) for (const nid of Object.keys(this._previewed || {})) moves[nid] = this.groundPosition(nid)
    else if (kind === 'node') moves[id] = to
    else {
      const d = this.layout.districts.find((it) => it.id === id)
      if (!d) return
      const dx = to[0] - d.center[0]
      const dz = to[1] - d.center[1]
      for (const nid of zoneMembers(this.layout, id)) {
        const p = this.layout.nodes[nid].position
        moves[nid] = [p[0] + dx, p[2] + dz]
      }
      for (const name of [`district-${id}`, `district-edge-${id}`, `zone-text-${id}`]) {
        const o = this.static.getObjectByName(name)
        if (!o) continue
        o.userData.home = o.userData.home || o.position.clone()
        o.position.set(o.userData.home.x + dx, o.userData.home.y, o.userData.home.z + dz)
      }
    }
    if (restore) {
      for (const o of this.static.children) if (o.userData.home) { o.position.copy(o.userData.home); delete o.userData.home }
    }
    for (const [nid, ground] of Object.entries(moves)) {
      if (!ground) continue
      const n = this.layout.nodes[nid]
      const y = n.position[1]
      const e = layer?.entries[nid]
      if (e && this.instancing) {
        for (const mesh of layer.meshes) {
          if (mesh.userData.type !== e.type) continue
          m.makeTranslation(ground[0], y, ground[1])
          mesh.setMatrixAt(e.index, mesh.userData.lod === e.lod ? m : HIDDEN)
          mesh.instanceMatrix.needsUpdate = true
        }
        m.makeTranslation(ground[0], y + 0.16, ground[1])
        if (y <= 0.5) layer.halo.setMatrixAt(e.halo, m)
        layer.halo.instanceMatrix.needsUpdate = true
      } else if (e?.mesh) e.mesh.position.set(ground[0], y, ground[1])
      const infra = (this.infraMeshes || []).find((o) => o.userData.id === nid)
      if (infra) infra.position.set(ground[0], infra.position.y, ground[1])
      for (const key of [`host:${nid}`, `infra:${nid}`]) {
        const label = this.labels.get(key)
        if (!label) continue
        label.userData.home = label.userData.home || label.position.clone()
        label.position.set(ground[0] + (label.userData.home.x - n.position[0]), label.userData.home.y, ground[1] + (label.userData.home.z - n.position[2]))
        if (restore) { label.position.copy(label.userData.home); delete label.userData.home }
      }
    }
    this._previewed = restore ? null : { ...(this._previewed || {}), ...Object.fromEntries(Object.keys(moves).map((k) => [k, true])) }
    // Guide lines for every link that touches a moved node.
    this.previewLines?.removeFromParent()
    this.previewLines?.geometry.dispose()
    this.previewLines?.material.dispose()
    this.previewLines = null
    if (this.conduits) this.conduits.material.uniforms.uIntensity.value = restore ? this.theme.conduitIntensity : this.theme.conduitIntensity * 0.35
    if (restore) return
    const at = (nid) => {
      const g = moves[nid] || this.groundPosition(nid)
      const n = this.layout.nodes[nid]
      return g && n ? [g[0], n.position[1] + 0.6, g[1]] : null
    }
    const pts = []
    for (const link of this.network.links || []) {
      if (!moves[link.a] && !moves[link.b]) continue
      const a = at(link.a)
      const b = at(link.b)
      if (a && b) pts.push(...a, ...b)
    }
    if (!pts.length) return
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    this.previewLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: this.colors.conduit, transparent: true, opacity: 0.9, depthTest: false }))
    this.previewLines.renderOrder = 20
    this.previewLines.name = 'arrange-preview-links'
    this.dynamic.add(this.previewLines)
  }

  clearNetwork() {
    this.previewLines = null
    this._previewed = null
    this.effects?.clear()
    for (const item of this.persistent.values()) item.dispose()
    this.persistent.clear()
    for (const label of this.labels.values()) { label.removeFromParent(); label.element.remove() }
    this.labels.clear()
    this.smart.clear()
    for (const t of this.zoneTexts) t.material.map?.dispose()
    this.zoneTexts = []
    const disposeTree = (group) => {
      group.traverse((o) => {
        if (o.isCSS2DObject) o.element.remove()
        if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose()
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []
        mats.forEach((m) => m.dispose())
      })
      group.clear()
    }
    disposeTree(this.static)
    disposeTree(this.dynamic)
    this.hostLayer = null
  }

  nodePosition(id, lift = 0) {
    const n = this.layout?.nodes[id]
    if (!n) return null
    const top = n.kind === 'host' ? (n.rack ? 0.25 : hostHeight(this.hostsById[id]?.type)) : (n.type === 'internet' ? 0 : n.type === 'firewall' ? 1.7 : 0.5)
    return [n.position[0], n.position[1] + top * lift, n.position[2]]
  }

  _buildDistricts() {
    const c = this.colors
    for (const d of this.layout.districts) {
      const [w, dd] = d.size
      const shape = roundedRect(w, dd, 1.4)
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 6 })
      geo.rotateX(-Math.PI / 2)
      const zoneColor = c[`zone_${d.id}`] || c.conduit
      const mat = new THREE.MeshStandardMaterial({ color: c.ground.clone().lerp(c.hostBody, this.theme.district.body).lerp(zoneColor, this.theme.district.zone), metalness: 0.3, roughness: 0.7 })
      const platform = new THREE.Mesh(geo, mat)
      platform.position.set(d.center[0], 0, d.center[1])
      platform.receiveShadow = true
      platform.name = `district-${d.id}`
      platform.userData = { kind: 'zone', id: d.id }
      this.static.add(platform)
      const ring = roundedRect(w + 0.5, dd + 0.5, 1.6)
      ring.holes.push(roundedRect(w + 0.1, dd + 0.1, 1.45))
      const edgeGeo = new THREE.ExtrudeGeometry(ring, { depth: 0.06, bevelEnabled: false, curveSegments: 6 })
      edgeGeo.rotateX(-Math.PI / 2)
      const edge = new THREE.Mesh(edgeGeo, new THREE.MeshBasicMaterial({ color: zoneColor.clone().multiplyScalar(this.theme.gain.edge), toneMapped: false }))
      edge.position.set(d.center[0], 0.36, d.center[1])
      edge.name = `district-edge-${d.id}`
      this.static.add(edge)
      this._zoneText(d)
    }
    this.pickZones = this.static.children.filter((o) => o.userData?.kind === 'zone')
  }

  /** District name painted flat on the ground in front of the district; it fades out when the camera is close. */
  _zoneText(d) {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const ctx = canvas.getContext('2d')
    const font = getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() || 'sans-serif'
    const hex = (color) => `#${color.getHexString(THREE.SRGBColorSpace)}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    ctx.fillStyle = hex(this.colors.label)
    ctx.font = `600 70px ${font}`
    ctx.fillText(String(d.name), 256, 46, 500)
    ctx.fillStyle = hex(this.colors.muted)
    ctx.font = `400 34px ${font}`
    ctx.fillText(`${d.hostCount} host${d.hostCount === 1 ? '' : 's'}`, 256, 100, 500)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 4
    const w = Math.max(9, Math.min(d.size[0] + 2, 18))
    const h = w / 4
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false }))
    mesh.rotation.x = -Math.PI / 2
    mesh.position.set(d.center[0], 0.06, d.center[1] + d.size[1] / 2 + h / 2 + 0.7)
    mesh.name = `zone-text-${d.id}`
    mesh.userData = { kind: 'zone-text', id: d.id }
    mesh.renderOrder = 2
    this.static.add(mesh)
    this.zoneTexts.push(mesh)
  }

  _hostColor(hostId, state) {
    const c = this.colors
    const host = this.hostsById[hostId]
    const base = c.hostBody.clone().lerp(c[`zone_${host?.zone}`] || c.conduit, 0.22)
    const st = state?.state || 'normal'
    if (this.debugView === 'lod') return null
    const gain = this.theme.gain
    if (st === 'compromised') return c.happened.clone().multiplyScalar(gain.compromised)
    if (st === 'contained') return c.defended.clone().multiplyScalar(gain.contained)
    if (st === 'shadowed') return c.shadow.clone().multiplyScalar(gain.shadowed)
    if (this.selection?.kind === 'host' && this.selection.id === hostId) return this.theme.selected(base)
    if (this.hover?.kind === 'host' && this.hover.id === hostId) return this.theme.hover(base)
    return base
  }

  _hostMaterial(color = null) {
    const opts = { vertexColors: false }
    const m = this.materialModel === 'phong'
      ? new THREE.MeshPhongMaterial({ ...opts, color: color || new THREE.Color(1, 1, 1), specular: new THREE.Color(0.55, 0.6, 0.65), shininess: 70, emissive: new THREE.Color().setScalar(this.theme.host.emissive) })
      : new THREE.MeshStandardMaterial({ ...opts, color: color || new THREE.Color(1, 1, 1), metalness: this.theme.host.metalness, roughness: this.theme.host.roughness, emissive: new THREE.Color().setScalar(this.theme.host.emissive), envMapIntensity: this.theme.host.envMapIntensity })
    // Per-instance colour drives the emissive glow too, so a compromised (red) host visibly burns.
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor;\n#endif')
    }
    m.customProgramCacheKey = () => `host-${this.materialModel}`
    m.userData.base = { color: m.color.clone(), specular: m.specular?.clone(), metalness: m.metalness, roughness: m.roughness }
    return m
  }

  /** Dark back-face hull, pushed out along the normals: a cheap outline that keeps light-theme hosts crisp. */
  _outlineMaterial() {
    const m = new THREE.MeshBasicMaterial({ color: this.theme.outline, side: THREE.BackSide })
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = transformed * 1.04 + normal * 0.045;')
    }
    m.customProgramCacheKey = () => 'host-outline'
    return m
  }

  _buildHosts() {
    const entries = []
    for (const host of this.network.hosts) {
      if (host.decoy) continue
      const node = this.layout.nodes[host.id]
      if (!node) continue
      entries.push({ id: host.id, type: host.type, position: node.position, lod: 'high' })
    }
    const byType = new Map()
    entries.forEach((e) => {
      if (!byType.has(e.type)) byType.set(e.type, [])
      byType.get(e.type).push(e)
    })
    const layer = { entries: Object.fromEntries(entries.map((e) => [e.id, e])), meshes: [], outlines: [], pick: new Map(), byType, individual: [] }
    const matrix = new THREE.Matrix4()
    if (this.instancing) {
      for (const [type, list] of byType) {
        for (const lod of ['high', 'low']) {
          const geometry = hostGeometry(type, lod)
          geometry.userData.shared = true
          const mesh = new THREE.InstancedMesh(geometry, this._hostMaterial(), list.length)
          mesh.name = `hosts-${type}-${lod}`
          mesh.castShadow = lod === 'high'
          mesh.receiveShadow = true
          mesh.userData = { kind: 'host-instances', type, lod }
          list.forEach((e, i) => {
            e.index = i
            matrix.makeTranslation(e.position[0], e.position[1], e.position[2])
            mesh.setMatrixAt(i, lod === 'high' ? matrix : HIDDEN)
            mesh.setColorAt(i, this._hostColor(e.id, null))
          })
          mesh.instanceMatrix.needsUpdate = true
          mesh.instanceColor.needsUpdate = true
          this.static.add(mesh)
          layer.meshes.push(mesh)
          list.forEach((e) => layer.pick.set(`${mesh.uuid}:${e.index}`, e.id))
          if (this.theme.outline) {
            // Light theme: an inverted hull shares the host instances' matrices, so it follows LOD and layout.
            const outline = new THREE.InstancedMesh(geometry, this._outlineMaterial(), list.length)
            outline.instanceMatrix = mesh.instanceMatrix
            outline.name = `host-outlines-${type}-${lod}`
            outline.userData = { kind: 'host-outline' }
            this.static.add(outline)
            layer.outlines.push(outline)
          }
        }
      }
    } else {
      for (const e of entries) {
        const geometry = hostGeometry(e.type, 'high')
        geometry.userData.shared = true
        const mesh = new THREE.Mesh(geometry, this._hostMaterial(this._hostColor(e.id, null)))
        mesh.material.emissive.copy(mesh.material.color).multiplyScalar(this.theme.host.emissive)
        mesh.position.set(...e.position)
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.name = `host-${e.id}`
        mesh.userData = { kind: 'host', id: e.id }
        this.static.add(mesh)
        layer.individual.push(mesh)
        e.mesh = mesh
      }
    }
    // State halos: one instanced ring per host (one draw call), coloured and scaled by state.
    const ringGeo = new THREE.TorusGeometry(0.95, 0.05, 6, 40)
    ringGeo.rotateX(Math.PI / 2)
    const halo = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), entries.length)
    halo.name = 'state-halos'
    entries.forEach((e, i) => {
      e.halo = i
      matrix.makeTranslation(e.position[0], e.position[1] + 0.16, e.position[2])
      halo.setMatrixAt(i, e.position[1] > 0.5 ? HIDDEN : matrix)
      halo.setColorAt(i, this.colors.conduit.clone().multiplyScalar(0.5))
    })
    halo.instanceColor.needsUpdate = true
    this.static.add(halo)
    layer.halo = halo
    // One conservative bounding sphere for every instanced layer: instances move between LOD meshes at run
    // time, so a sphere computed once would wrongly cull (and fail to ray-cast) the meshes that gain instances.
    const { center, radius } = this.layout.bounds
    const sphere = new THREE.Sphere(new THREE.Vector3(center[0], 3, center[2]), radius + 14)
    for (const mesh of [...layer.meshes, ...layer.outlines, halo]) mesh.boundingSphere = sphere.clone()
    this.hostLayer = layer
    // Decoys are holograms, not solid hosts.
    for (const host of this.network.hosts.filter((h) => h.decoy)) this._ensureDecoy(host)
  }

  _buildRacks() {
    const racks = new Map()
    for (const node of Object.values(this.layout.nodes)) {
      if (node.rack && node.rackBase) racks.set(node.rack, node.rackBase)
    }
    if (!racks.size) return
    const maxSlots = 8
    const geo = rackGeometry(maxSlots)
    const mat = new THREE.MeshStandardMaterial({ color: this.colors.hostBody.clone().multiplyScalar(0.7), metalness: 0.8, roughness: 0.3 })
    const mesh = new THREE.InstancedMesh(geo, mat, racks.size)
    const m = new THREE.Matrix4()
    ;[...racks.values()].forEach((pos, i) => { m.makeTranslation(pos[0], 0, pos[2]); mesh.setMatrixAt(i, m) })
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = 'rack-frames'
    this.static.add(mesh)
  }

  _buildInfra() {
    this.infraMeshes = []
    const c = this.colors
    for (const item of this.network.infra || []) {
      const node = this.layout.nodes[item.id]
      if (!node) continue
      const geometry = infraGeometry(item.type)
      let mesh
      if (item.type === 'internet') {
        mesh = new THREE.Group()
        const wire = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: c.conduit.clone().multiplyScalar(this.theme.gain.wire), wireframe: true, transparent: true, opacity: 0.55, toneMapped: false }))
        const core = new THREE.Mesh(new THREE.SphereGeometry(2.3, 32, 16), new THREE.MeshStandardMaterial({ color: this.theme.glow ? c.skyHorizon : c.conduit, emissive: c.conduit, emissiveIntensity: 0.55 * this.theme.gain.infraEmissive, metalness: 0.2, roughness: 0.6 }))
        mesh.add(wire, core)
        mesh.userData.spin = wire
      } else {
        const color = item.type === 'firewall' ? c.zone_dmz : item.type === 'router' ? c.zone_core : c.hostTrim
        mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: c.hostBody, emissive: color, emissiveIntensity: (item.type === 'firewall' ? 0.55 : 0.35) * this.theme.gain.infraEmissive, metalness: this.theme.glow ? 0.7 : 0.15, roughness: this.theme.glow ? 0.32 : 0.6 }))
        mesh.castShadow = true
        if (item.type === 'firewall') {
          const d = this.layout.districts.find((z) => z.id === (item.id === 'edge-fw' ? 'dmz' : 'datacenter'))
          if (d) mesh.lookAt(d.center[0], 0, d.center[1])
        }
      }
      mesh.position.set(...node.position)
      mesh.name = `infra-${item.id}`
      mesh.userData = { ...mesh.userData, kind: 'infra', id: item.id }
      mesh.traverse((o) => { o.userData.kind = 'infra'; o.userData.id = item.id })
      this.static.add(mesh)
      this.infraMeshes.push(mesh)
      if (item.type !== 'switch') {
        const label = this._label(`<b>${escapeHtml(item.name || item.id)}</b>`, 'rng-label rng-label-infra', { kind: 'infra', id: item.id })
        label.position.set(node.position[0], node.position[1] + (item.type === 'internet' ? 4.2 : 2.3), node.position[2])
        this.static.add(label)
        this.labels.set(`infra:${item.id}`, label)
        this._smartLabel(label, { kind: 'infra', id: item.id })
      }
    }
  }

  _buildConduits() {
    const links = this.network.links || []
    this.linkIndex = new Map()
    this.linkPaths = new Map()
    const geos = []
    links.forEach((link, i) => {
      const a = this.nodePosition(link.a, 0.55)
      const b = this.nodePosition(link.b, 0.55)
      if (!a || !b) return
      const pts = arcPoints(a, b, LINK_LIFT[link.kind] || 0.12, 3)
      const path = createPath(pts, { kind: 'catmull', samples: 12 })
      this.linkPaths.set(link.id, { path, a: link.a, b: link.b, kind: link.kind })
      this.linkIndex.set(link.id, i)
      const segments = Math.max(8, Math.min(64, Math.round(path.length * 1.6)))
      const radial = link.kind === 'access' ? 5 : 8
      const tube = new THREE.TubeGeometry(new PathCurve(path), segments, LINK_RADIUS[link.kind] || 0.06, radial, false)
      const n = tube.attributes.position.count
      const aLink = new Float32Array(n).fill(i)
      const aU = new Float32Array(n)
      const aLen = new Float32Array(n).fill(path.length)
      for (let s = 0; s <= segments; s += 1) for (let r = 0; r <= radial; r += 1) aU[s * (radial + 1) + r] = s / segments
      tube.setAttribute('aLink', new THREE.BufferAttribute(aLink, 1))
      tube.setAttribute('aU', new THREE.BufferAttribute(aU, 1))
      tube.setAttribute('aLen', new THREE.BufferAttribute(aLen, 1))
      tube.deleteAttribute('uv')
      geos.push(tube)
    })
    if (!geos.length) return
    const merged = mergeIndexed(geos)
    geos.forEach((g) => g.dispose())
    const count = Math.max(1, links.length)
    this.linkData = new Float32Array(count * 4)
    this.linkTexture = new THREE.DataTexture(this.linkData, count, 1, THREE.RGBAFormat, THREE.FloatType)
    this.linkTexture.needsUpdate = true
    links.forEach((link, i) => { this.linkData[i * 4] = link.base_load ?? 0.3 })
    const material = conduitMaterial(this.colors, this.linkTexture, count)
    material.uniforms.uIntensity.value = this.theme.conduitIntensity
    this.conduits = new THREE.Mesh(merged, material)
    this.conduits.name = 'conduits-merged'
    this.conduits.renderOrder = 3
    this.conduits.frustumCulled = false
    this.static.add(this.conduits)
    // Invisible fat pick tubes are expensive; picking links uses a line proxy instead.
    const proxy = []
    links.forEach((link) => {
      const lp = this.linkPaths.get(link.id)
      if (!lp) return
      const pts = lp.path.sample(10)
      for (let i = 0; i < pts.length - 1; i += 1) proxy.push(...pts[i], ...pts[i + 1])
    })
    const proxyGeo = new THREE.BufferGeometry()
    proxyGeo.setAttribute('position', new THREE.Float32BufferAttribute(proxy, 3))
    this.linkProxy = new THREE.LineSegments(proxyGeo, new THREE.LineBasicMaterial({ visible: false }))
    this.linkProxy.name = 'link-pick-proxy'
    this.linkProxy.userData.segmentLinks = links.filter((l) => this.linkPaths.has(l.id)).flatMap((l) => Array(9).fill(l.id))
    this.static.add(this.linkProxy)
  }

  _buildMarkers() {
    const c = this.colors
    this.attackerToken = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ color: c.happened, emissive: c.happened, emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.3 }))
    this.attackerToken.name = 'attacker-token'
    this.attackerToken.visible = false
    this.dynamic.add(this.attackerToken)
    const selGeo = new THREE.TorusGeometry(1.25, 0.05, 8, 64)
    selGeo.rotateX(Math.PI / 2)
    this.selectionRing = new THREE.Mesh(selGeo, new THREE.MeshBasicMaterial({ color: c.label, transparent: true, opacity: 0.9, toneMapped: false }))
    this.selectionRing.name = 'selection-ring'
    this.selectionRing.visible = false
    this.dynamic.add(this.selectionRing)
    const crown = this.network.crown_jewel
    if (crown && this.layout.nodes[crown]) {
      const p = this.nodePosition(crown, 1)
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.32, 7, 12, 1, true), new THREE.MeshBasicMaterial({ color: c.zone_core, transparent: true, opacity: 0.2, blending: glowBlending(), depthWrite: false, toneMapped: false }))
      beacon.position.set(p[0], p[1] + 3.6, p[2])
      beacon.name = 'crown-jewel-beacon'
      this.dynamic.add(beacon)
    }
  }

  _label(html, className, pick) {
    const el = document.createElement('div')
    el.className = className
    el.innerHTML = html
    if (pick && this.onLabelClick) {
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.onLabelClick(pick) })
    }
    const obj = new CSS2DObject(el)
    obj.center.set(0.5, 1)
    return obj
  }

  // ---------- picking ----------
  pickTargets() {
    const hostMeshes = this.hostLayer ? (this.instancing ? this.hostLayer.meshes : this.hostLayer.individual) : []
    const decoys = [...this.persistent.values()].filter((p) => p.kind === 'decoy').map((p) => p.mesh)
    return [...hostMeshes, ...decoys, ...(this.infraMeshes || []).flatMap((m) => (m.isGroup ? m.children : [m])), this.linkProxy, ...(this.pickZones || [])].filter(Boolean)
  }

  resolveHit(hit) {
    const o = hit.object
    if (o.isInstancedMesh && o.userData.kind === 'host-instances') {
      const id = this.hostLayer?.pick.get(`${o.uuid}:${hit.instanceId}`)
      return id ? { kind: 'host', id } : null
    }
    if (o === this.linkProxy) {
      const id = o.userData.segmentLinks[Math.floor(hit.index / 2)]
      return id ? { kind: 'link', id } : null
    }
    if (o.userData?.kind === 'host' || o.userData?.kind === 'decoy') return { kind: 'host', id: o.userData.id }
    if (o.userData?.kind === 'infra') return { kind: 'infra', id: o.userData.id }
    if (o.userData?.kind === 'zone') return { kind: 'zone', id: o.userData.id }
    return null
  }

  screenPoints() {
    // Mid-height of each host, so a click on the visible body and a box around it both count.
    return Object.values(this.layout?.nodes || {}).filter((n) => n.kind === 'host').map((n) => ({ id: n.id, kind: 'host', ...this.engine.project(this.nodePosition(n.id, 0.5) || n.position) }))
  }

  // ---------- state sync ----------
  sync(session) {
    this.session = session
    if (!this.hostLayer || !session) return
    const hosts = session.hosts || {}
    const layer = this.hostLayer
    const c = this.colors
    for (const [id, e] of Object.entries(layer.entries)) {
      const st = hosts[id]
      const color = this.debugView === 'lod' ? (e.lod === 'high' ? c.conduit : c.predicted) : this._hostColor(id, st)
      if (this.instancing) {
        for (const mesh of layer.meshes) if (mesh.userData.type === e.type) mesh.setColorAt(e.index, color)
      } else if (e.mesh) {
        e.mesh.material.color.copy(color)
        e.mesh.material.emissive.copy(color).multiplyScalar(this.theme.host.emissive)
      }
      const state = st?.state || 'normal'
      const haloColor = state === 'compromised' ? c.happened : state === 'contained' ? c.defended : state === 'shadowed' ? c.shadow : st?.detected ? c.detected : c.conduit.clone().multiplyScalar(0.45)
      layer.halo.setColorAt(e.halo, haloColor.clone().multiplyScalar(state === 'normal' ? 1 : this.theme.gain.halo))
    }
    layer.meshes.forEach((m) => { if (m.instanceColor) m.instanceColor.needsUpdate = true })
    layer.halo.instanceColor.needsUpdate = true
    // Links → data texture.
    if (this.linkTexture) {
      for (const [lid, i] of this.linkIndex) {
        const ls = session.links?.[lid]
        if (!ls) continue
        this.linkData[i * 4] = Math.min(1, ls.load ?? 0)
        this.linkData[i * 4 + 1] = ls.state === 'cut' ? 1 : ls.tampered ? 3 : ls.encrypted ? 2 : 0
        this.linkData[i * 4 + 3] = (session.defender?.inspect_links || []).includes(lid) ? 1 : 0
      }
      this.linkTexture.needsUpdate = true
    }
    this._syncPersistent(session)
    this._syncAttacker(session)
    this._syncForecast(this.forecastOverride || session.forecast)
    this._refreshLabels()
  }

  _syncAttacker(session) {
    const pos = session.attacker?.position
    const p = pos ? this.nodePosition(pos, 1) : this.nodePosition('internet', 0)
    this.attackerToken.visible = Boolean(p) && session.status === 'active'
    if (p) this.attackerTarget = [p[0], p[1] + 1.4, p[2]]
  }

  _syncPersistent(session) {
    const want = new Map()
    const hosts = session.hosts || {}
    for (const [id, st] of Object.entries(hosts)) {
      if (!this.layout.nodes[id]) continue
      if (st.decoy) want.set(`decoy:${id}`, () => this._decoyItem(id))
      if (st.state === 'contained') want.set(`shield:${id}`, () => this._shieldItem(id))
      if (st.state === 'shadowed') want.set(`twin:${id}`, () => this._twinItem(id))
      if (st.state === 'compromised') want.set(`breach:${id}`, () => this._breachItem(id))
      if (st.persistence) want.set(`anchor:${id}`, () => this._anchorItem(id))
      if (st.detected && st.state === 'compromised') want.set(`eye:${id}`, () => this._eyeItem(id))
      if ((st.patched || []).length) want.set(`patch:${id}`, () => this._patchItem(id))
    }
    for (const zone of session.isolated_zones || []) want.set(`dome:${zone}`, () => this._domeItem(zone))
    for (const [key, item] of this.persistent) {
      if (!want.has(key)) { item.dispose(); this.persistent.delete(key) }
    }
    for (const [key, make] of want) {
      if (!this.persistent.has(key)) {
        const item = make()
        if (item) this.persistent.set(key, item)
      }
    }
    // Breach point lights follow up to four compromised hosts; heat haze uses up to eight.
    const burning = Object.entries(hosts).filter(([id, st]) => st.state === 'compromised' && this.layout.nodes[id]).map(([id]) => id)
    this.burning = burning
    this.breachLights.forEach((light, i) => {
      const id = burning[burning.length - 1 - i]
      if (!id) { light.intensity = 0; return }
      const p = this.nodePosition(id, 1)
      light.position.set(p[0], p[1] + 1.2, p[2])
      light.intensity = 14
    })
  }

  _persistentMesh(mesh, kind, update) {
    this.dynamic.add(mesh)
    return {
      kind, mesh,
      update,
      dispose: () => {
        mesh.removeFromParent()
        mesh.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); if (o.material) o.material.dispose() })
      },
    }
  }

  _shieldItem(id) {
    const p = this.nodePosition(id, 0)
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1.45, 48, 24, 0, Math.PI * 2, 0, Math.PI / 1.9), shieldMaterial(this.colors.defended))
    mesh.position.set(p[0], p[1], p[2])
    mesh.name = `shield-${id}`
    mesh.renderOrder = 8
    return this._persistentMesh(mesh, 'shield', (dt, t) => { mesh.material.uniforms.uTime.value = t })
  }

  hitShield(id) {
    const item = this.persistent.get(`shield:${id}`)
    if (item) { item.mesh.material.uniforms.uHit.value = this.time; item.mesh.material.uniforms.uHitDir.value.set(0.3, 0.6, 0.5) }
  }

  _twinItem(id) {
    const host = this.hostsById[id]
    const p = this.nodePosition(id, 0)
    const geometry = hostGeometry(host?.type || 'app_server', 'high')
    const group = new THREE.Group()
    const twin = new THREE.Mesh(geometry, hologramMaterial(this.colors.shadow))
    twin.position.set(0, 2.6, 0)
    twin.scale.setScalar(1.05)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.4, 6, 1, true), new THREE.MeshBasicMaterial({ color: this.colors.shadow, transparent: true, opacity: 0.5, blending: glowBlending(), depthWrite: false }))
    beam.position.y = 1.5
    group.add(twin, beam)
    group.position.set(p[0], p[1], p[2])
    group.name = `twin-${id}`
    const label = this._label('<b>Decoy twin</b><span>shadowed</span>', 'rng-label rng-label-twin', { kind: 'host', id })
    label.position.set(0, 4.6, 0)
    group.add(label)
    this._smartLabel(label, { kind: 'decoy', id })
    return this._persistentMesh(group, 'twin', (dt, t) => {
      twin.material.uniforms.uTime.value = t
      twin.rotation.y = t * 0.6
      twin.position.y = 2.6 + Math.sin(t * 1.4) * 0.12
    })
  }

  glitchTwin(id) {
    const item = this.persistent.get(`twin:${id}`)
    if (!item) return
    const twin = item.mesh.children[0]
    twin.material.uniforms.uGlitch.value = 3
    setTimeout(() => { if (twin.material) twin.material.uniforms.uGlitch.value = 0.3 }, 1200)
  }

  _breachItem(id) {
    const p = this.nodePosition(id, 1)
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), new THREE.MeshStandardMaterial({ color: this.colors.happened, emissive: this.colors.happened, emissiveIntensity: 2.6, roughness: 0.15, metalness: 0.2 }))
    mesh.position.set(p[0], p[1] + 0.9, p[2])
    mesh.name = `breach-${id}`
    const baseY = mesh.position.y
    return this._persistentMesh(mesh, 'breach', (dt, t) => { mesh.rotation.y = t * 1.8; mesh.position.y = baseY + Math.sin(t * 2.2 + p[0]) * 0.14 })
  }

  _anchorItem(id) {
    const p = this.nodePosition(id, 0)
    const group = new THREE.Group()
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1.4, 6), new THREE.MeshStandardMaterial({ color: this.colors.happened, emissive: this.colors.happened, emissiveIntensity: 1.2 }))
    spike.rotation.x = Math.PI
    spike.position.y = -0.2
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: this.colors.happened, toneMapped: false }))
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.05
    group.add(spike, ring)
    group.position.set(p[0] + 0.9, p[1], p[2] + 0.9)
    group.name = `anchor-${id}`
    return this._persistentMesh(group, 'anchor', (dt, t) => { ring.scale.setScalar(1 + 0.15 * Math.sin(t * 3)) })
  }

  _eyeItem(id) {
    const p = this.nodePosition(id, 1)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 6, 28), new THREE.MeshBasicMaterial({ color: this.colors.detected, toneMapped: false }))
    ring.position.set(p[0] - 0.8, p[1] + 0.5, p[2])
    ring.name = `detected-${id}`
    return this._persistentMesh(ring, 'eye', (dt, t) => { ring.rotation.y = t * 1.5 })
  }

  _patchItem(id) {
    const p = this.nodePosition(id, 1)
    const geo = new THREE.BoxGeometry(0.5, 0.12, 0.12)
    const mat = new THREE.MeshBasicMaterial({ color: this.colors.defended, toneMapped: false })
    const group = new THREE.Group()
    const a = new THREE.Mesh(geo, mat)
    const b = new THREE.Mesh(geo, mat)
    b.rotation.z = Math.PI / 2
    group.add(a, b)
    group.position.set(p[0] + 0.8, p[1] + 0.4, p[2] - 0.5)
    group.name = `patched-${id}`
    return this._persistentMesh(group, 'patch', (dt, t) => { group.rotation.y = t })
  }

  _domeItem(zone) {
    const d = this.layout.districts.find((z) => z.id === zone)
    if (!d) return null
    const r = Math.hypot(d.size[0], d.size[1]) / 2 + 1
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), shieldMaterial(this.colors.defended))
    mesh.scale.y = 0.55
    mesh.position.set(d.center[0], 0, d.center[1])
    mesh.name = `isolation-dome-${zone}`
    mesh.renderOrder = 9
    return this._persistentMesh(mesh, 'dome', (dt, t) => { mesh.material.uniforms.uTime.value = t })
  }

  _ensureDecoy(host) {
    if (!this.layout.nodes[host.id]) return
    const key = `decoy:${host.id}`
    if (!this.persistent.has(key)) this.persistent.set(key, this._decoyItem(host.id))
  }

  _decoyItem(id) {
    const host = this.hostsById[id]
    const p = this.layout.nodes[id]?.position
    if (!host || !p) return null
    const geometry = hostGeometry(host.type, 'high')
    const mesh = new THREE.Mesh(geometry, hologramMaterial(this.colors.defended))
    mesh.position.set(p[0], p[1], p[2])
    mesh.name = `decoy-${id}`
    mesh.userData = { kind: 'decoy', id }
    const label = this._label(`<b>${escapeHtml(host.name)}</b><span>honeypot</span>`, 'rng-label rng-label-twin', { kind: 'host', id })
    label.position.set(0, 2.4, 0)
    mesh.add(label)
    this._smartLabel(label, { kind: 'decoy', id })
    return this._persistentMesh(mesh, 'decoy', (dt, t) => { mesh.material.uniforms.uTime.value = t })
  }

  // ---------- forecast ----------
  setForecastOverride(forecast) {
    this.forecastOverride = forecast
    this._syncForecast(forecast || this.session?.forecast)
  }

  _syncForecast(forecast) {
    const key = forecast ? `${forecast.forecast_id}:${forecast.status}` : null
    if (this._forecastKey === key) return
    this._forecastKey = key
    if (this.forecastGroup) {
      this.forecastGroup.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); o.geometry?.dispose(); o.material?.dispose() })
      this.forecastGroup.removeFromParent()
      this.forecastGroup = null
    }
    if (!forecast || (forecast.status !== 'pending' && !this.forecastOverride)) return
    const from = this.nodePosition(forecast.from_host, 1)
    if (!from) return
    const group = new THREE.Group()
    group.name = `forecast-${forecast.forecast_id}`
    this.cones = []
    for (const target of forecast.targets || []) {
      const to = this.nodePosition(target.host_id, 1)
      if (!to) continue
      const a = new THREE.Vector3(from[0], from[1] + 0.6, from[2])
      const b = new THREE.Vector3(to[0], to[1] + 0.3, to[2])
      const len = a.distanceTo(b)
      const geo = new THREE.CylinderGeometry(0.12, 0.35 + 1.1 * target.confidence, len, 32, 1, true)
      const mat = forecastConeMaterial(this.colors.predicted)
      mat.uniforms.uConfidence.value = target.confidence
      const cone = new THREE.Mesh(geo, mat)
      cone.position.copy(a).add(b).multiplyScalar(0.5)
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), a.clone().sub(b).normalize())
      cone.renderOrder = 7
      group.add(cone)
      this.cones.push(cone)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.05 + 0.08 * target.confidence, 6, 48), new THREE.MeshBasicMaterial({ color: this.colors.predicted, transparent: true, opacity: 0.4 + target.confidence * 0.6, toneMapped: false }))
      ring.rotation.x = Math.PI / 2
      ring.position.set(to[0], to[1] + 0.2, to[2])
      group.add(ring)
      const host = this.hostsById[target.host_id]
      const label = this._label(`<b>${Math.round(target.confidence * 100)}%</b><span>#${target.rank} ${escapeHtml(host?.name || target.host_id)}</span>`, `rng-label rng-label-forecast rank-${target.rank}`, { kind: 'host', id: target.host_id })
      label.position.set(to[0], to[1] + 2.4, to[2])
      group.add(label)
      this._smartLabel(label, { kind: 'forecast', id: target.host_id, rank: target.rank })
    }
    this.forecastGroup = group
    this.forecastBorn = this.time
    this.dynamic.add(group)
  }

  // ---------- events ----------
  pointsFor(effect) {
    const nodes = (effect.path || []).filter((id) => this.layout.nodes[id])
    const links = effect.links || []
    const out = []
    for (let i = 0; i < nodes.length - 1; i += 1) {
      const a = nodes[i]
      const b = nodes[i + 1]
      const lid = links.find((l) => { const lp = this.linkPaths.get(l); return lp && ((lp.a === a && lp.b === b) || (lp.a === b && lp.b === a)) })
      const lp = lid ? this.linkPaths.get(lid) : null
      let pts
      if (lp) {
        pts = lp.path.sample(10)
        if (lp.a !== a) pts.reverse()
      } else {
        pts = arcPoints(this.nodePosition(a, 0.6), this.nodePosition(b, 0.6), 0.2, 4)
      }
      if (out.length) pts.shift()
      out.push(...pts)
    }
    return out
  }

  playEvent(event) {
    for (const fx of effectsFor(event)) {
      const at = fx.at ? this.nodePosition(fx.at, 1) : null
      switch (fx.type) {
        case 'trail': this.effects.trail(this.pointsFor(fx), { color: fx.color, speed: fx.speed, thin: fx.thin, result: fx.result }); break
        case 'impact': if (at) { this.effects.burst(at, { count: 70 }); this.engine.pulseAberration(1) } break
        case 'shockwave': if (at) this.effects.shockwave(at, { color: fx.color }); break
        case 'shield-hit': if (fx.at) this.hitShield(fx.at); if (at) this.effects.burst(at, { kind: KIND.shield, count: 40 }); break
        case 'twin-hit': if (fx.at) this.glitchTwin(fx.at); if (at) this.effects.shockwave([at[0], 0, at[2]], { color: 'shadow', size: 4 }); break
        case 'alert': if (at) this.effects.shockwave(at, { color: 'detected', size: 3.5, duration: 1.4 }); break
        case 'fizzle': if (at) this.effects.burst(at, { count: 12, speed: 1.5 }); break
        case 'scan': if (at) this.effects.scan(at); break
        case 'packet': this.effects.packet(this.pointsFor(fx), { encrypted: fx.encrypted, tampered: fx.tampered }); break
        case 'exfil': this.effects.exfil(this.pointsFor(fx), { megabytes: fx.megabytes }); break
        case 'image': this.effects.image(this.pointsFor(fx), { detected: fx.detected }); break
        case 'anchor': if (at) this.effects.rings(at, { color: 'happened', count: 2 }); break
        case 'shield': if (at) this.effects.burst(at, { kind: KIND.shield, count: 60, speed: 3 }); break
        case 'twin': if (at) { this.effects.rings(at, { color: 'shadow' }); this.engine.pulseAberration(0.7) } break
        case 'cut': (fx.links || []).forEach((lid) => { const lp = this.linkPaths.get(lid); if (lp) this.effects.burst(lp.path.point(0.5), { count: 40, kind: KIND.spark }) }); this.engine.pulseAberration(0.7); break
        case 'dome': this.engine.pulseAberration(0.6); break
        case 'rotate': (fx.links || []).slice(0, 12).forEach((lid) => { const lp = this.linkPaths.get(lid); if (lp) this.effects.packet(lp.path.sample(12), { encrypted: true }) }); break
        case 'patch': if (at) this.effects.rings(at, { color: 'defended' }); break
        case 'decoy': this.engine.emit('needs-network', fx.at); break
        case 'inspect': if (at) this.effects.rings(at, { color: 'defended', count: 2 }); break
        case 'forecast': break
        case 'forecast-resolve': if (at) this.effects.shockwave(at, { color: fx.hit ? 'predicted' : 'muted', size: 5 }); break
        case 'focus': this.engine.emit('focus', fx.at); break
        case 'outcome': this.engine.pulseAberration(1); break
        default: break
      }
    }
  }

  // ---------- selection / labels ----------
  setSelection(selection) {
    this.selection = selection
    if (!this.selectionRing) return
    const p = selection?.kind === 'host' ? this.nodePosition(selection.id, 0) : selection?.kind === 'infra' ? this.layout?.nodes[selection.id]?.position : null
    this.selectionRing.visible = Boolean(p)
    if (p) this.selectionRing.position.set(p[0], p[1] + 0.12, p[2])
    if (p) {
      this.spot.position.set(p[0] + 2, p[1] + 14, p[2] + 2)
      this.spot.target.position.set(p[0], p[1], p[2])
      this.spot.intensity = 70
    } else {
      this.spot.intensity = 0
    }
    if (this.session) this.sync(this.session)
  }

  setHover(item) {
    const before = this.hover ? `${this.hover.kind}:${this.hover.id}` : null
    const after = item ? `${item.kind}:${item.id}` : null
    if (before === after) return
    this.hover = item
    if (this.session) this.sync(this.session)
  }

  _smartLabel(label, info) {
    label.userData.smart = info
    label.userData.size = null
    this.smart.add(label)
    return label
  }

  /** Keeps one label per host with current text; which ones show is decided each frame by _layoutLabels. */
  _refreshLabels() {
    if (!this.layout) return
    const s = this.session
    for (const host of this.network.hosts) {
      if (host.decoy) continue
      const key = `host:${host.id}`
      let label = this.labels.get(key)
      if (!label) {
        label = this._label('', 'rng-label rng-label-host', { kind: 'host', id: host.id })
        const p = this.nodePosition(host.id, 1)
        label.position.set(p[0], p[1] + 0.55, p[2])
        this.dynamic.add(label)
        this.labels.set(key, label)
        this._smartLabel(label, { kind: 'host', id: host.id })
        label.userData.state = null
      }
      const st = s?.hosts?.[host.id]
      const stateText = st ? st.state : 'normal'
      const tags = [host.crown_jewel ? 'crown jewel' : null, st?.detected ? 'detected' : null, st?.persistence ? 'persistent' : null].filter(Boolean)
      // Normal hosts carry only their name (shown when the camera is near or the host is pointed at).
      const compact = stateText === 'normal' && !tags.length
      const signature = `${stateText}|${tags.join(',')}`
      if (label.userData.state !== signature) {
        label.userData.state = signature
        label.userData.size = null
        label.element.className = `rng-label rng-label-host state-${stateText}${compact ? ' is-compact' : ''}`
        label.element.innerHTML = compact
          ? `<b>${escapeHtml(host.name)}</b>`
          : `<b>${escapeHtml(host.name)}</b><span>${escapeHtml(stateText)}${tags.length ? ' · ' + escapeHtml(tags.join(' · ')) : ''}</span>`
      }
    }
  }

  setLabelMode(mode) {
    this.labelMode = ['smart', 'all', 'none'].includes(mode) ? mode : 'smart'
  }

  _labelReason(info, distance, forecastIds) {
    const mode = this.labelMode
    const sel = this.selection
    const hov = this.hover
    const near = distance < 46
    if (info.kind === 'forecast') return mode === 'none' ? null : info.rank === 1 ? 'target' : 'forecast'
    if (info.kind === 'decoy') return mode === 'none' ? null : 'decoy'
    if (info.kind === 'infra') {
      return hostReason({ selected: sel?.kind === 'infra' && sel.id === info.id, hovered: hov?.kind === 'infra' && hov.id === info.id, infra: true, near }, mode)
    }
    const st = this.session?.hosts?.[info.id]
    const reason = hostReason({
      selected: sel?.kind === 'host' && sel.id === info.id,
      hovered: hov?.kind === 'host' && hov.id === info.id,
      state: st?.state,
      forecast: forecastIds.has(info.id),
      crown: Boolean(this.hostsById[info.id]?.crown_jewel || this.network?.crown_jewel === info.id),
      detected: Boolean(st?.detected),
      near,
    }, mode)
    // A forecast target is already named by its forecast tag; a second tag would only collide with it.
    return reason === 'forecast' ? null : reason
  }

  _readObstacles(dom) {
    const base = dom.getBoundingClientRect()
    const app = dom.closest('.rng-app') || document
    return [...app.querySelectorAll('.rng-tools, .rng-corner, .rng-hint, .rng-arrange, .rng-map-heading > div:first-child, .c-map-totals, .rng-summary, .rng-app[data-focus-view="on"] :is(.rng-session-control, .rng-rail, .rng-status, .rng-inspector, .rng-timeline, .c-top-state)')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }))
  }

  /** Screen boxes of every host body (base to top, about a host wide): tags are never placed over a host. */
  _hostFootprints(width, height) {
    const camera = this.engine.camera
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const out = []
    for (const id of Object.keys(this.hostLayer?.entries || {})) {
      const top = this.nodePosition(id, 1)
      const n = this.layout.nodes[id]
      if (!top || !n) continue
      a.set(top[0], top[1], top[2])
      const dist = a.distanceTo(camera.position)
      a.project(camera)
      b.set(n.position[0], n.position[1], n.position[2]).project(camera)
      if (a.z < -1 || a.z > 1) continue
      const ppu = height / (2 * Math.max(dist, 1) * tanHalf)
      const r = Math.max(5, Math.min(70, 0.85 * ppu))
      const x = (a.x + 1) / 2 * width
      const yTop = (1 - a.y) / 2 * height
      const yBottom = (1 - b.y) / 2 * height
      out.push({ x: x - r, y: yTop, w: 2 * r, h: Math.max(4, yBottom - yTop + r * 0.4) })
    }
    return out
  }

  /** Engine hook after the CSS2D pass: priority, budget, collision avoidance, leader lines, distance scale. */
  afterRender() {
    if (!this.layout || !this.smart.size) return
    const camera = this.engine.camera
    const dom = this.engine.labels.domElement
    const width = dom.clientWidth
    const height = dom.clientHeight
    if (!width || !height) return
    this._labelFrame = (this._labelFrame || 0) + 1
    if (!this._obstacles || this._labelFrame % 30 === 1) this._obstacles = this._readObstacles(dom)
    const forecastIds = new Set()
    for (const obj of this.smart) if (obj.userData.smart.kind === 'forecast' && obj.parent) forecastIds.add(obj.userData.smart.id)
    const v = new THREE.Vector3()
    const items = []
    for (const obj of [...this.smart]) {
      if (!obj.parent) { this.smart.delete(obj); continue }
      let shown = true
      for (let p = obj.parent; p; p = p.parent) if (!p.visible) { shown = false; break }
      obj.getWorldPosition(v)
      const distance = v.distanceTo(camera.position)
      const reason = shown ? this._labelReason(obj.userData.smart, distance, forecastIds) : null
      obj.visible = Boolean(reason)
      if (!reason) continue
      v.project(camera)
      if (v.z < -1 || v.z > 1) continue
      const el = obj.element
      if (!obj.userData.size) {
        const w = el.offsetWidth
        const h = el.offsetHeight
        if (!w || !h) { el.classList.add('is-culled'); continue }
        obj.userData.size = { w, h }
      }
      const scale = labelScale(distance)
      items.push({ key: obj.id, obj, reason, scale, order: obj.userData.smart.rank ?? 0, x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height, w: obj.userData.size.w * scale, h: obj.userData.size.h * scale })
    }
    const placed = layoutLabels(items, { width, height, mode: this.labelMode, obstacles: [...this._obstacles, ...this._hostFootprints(width, height)] })
    let markup = ''
    for (const item of items) {
      const p = placed.get(item.key)
      const el = item.obj.element
      if (!p?.visible) { el.classList.add('is-culled'); continue }
      el.classList.remove('is-culled')
      // Scale about the anchor (the label's bottom centre), then move to the free spot.
      el.style.transformOrigin = `${item.x.toFixed(1)}px ${item.y.toFixed(1)}px`
      el.style.scale = item.scale.toFixed(3)
      el.style.translate = `${p.dx}px ${p.dy}px`
      if (p.leader) markup += `<line x1="${p.leader.x1.toFixed(1)}" y1="${p.leader.y1.toFixed(1)}" x2="${p.leader.x2.toFixed(1)}" y2="${p.leader.y2.toFixed(1)}"/><circle cx="${p.leader.x1.toFixed(1)}" cy="${p.leader.y1.toFixed(1)}" r="2"/>`
    }
    if (markup !== this._leaderMarkup) {
      this._leaderMarkup = markup
      this.leaders.innerHTML = markup
    }
    this.labelStats = { candidates: items.length, shown: [...placed.values()].filter((p) => p.visible).length }
  }

  // ---------- debug ----------
  setInstancing(on) {
    if (this.instancing === on || !this.network) return
    this.instancing = on
    this.rebuild()
  }

  setMaterialModel(model) {
    if (this.materialModel === model || !this.network) return
    this.materialModel = model
    this.rebuild()
  }

  rebuild() {
    const net = this.network
    const session = this.session
    const sel = this.selection
    this.build(net)
    if (session) this.sync(session)
    this.setSelection(sel)
    this.applyDebugView(this.debugView || 'lit')
    if (this.showBounds) this.setShowBounds(true)
    this.engine.emit('rebuilt')
  }

  applyDebugView(view) {
    this.debugView = view
    const mats = []
    this.hostLayer?.meshes.forEach((m) => mats.push(m.material))
    this.hostLayer?.individual.forEach((m) => mats.push(m.material))
    for (const m of mats) {
      const base = m.userData.base
      if (!base) continue
      if (m.isMeshPhongMaterial) m.specular.copy(view === 'diffuse-only' ? new THREE.Color(0, 0, 0) : base.specular)
      if (m.isMeshStandardMaterial) {
        m.metalness = view === 'diffuse-only' || view === 'specular-only' ? 0 : base.metalness
        m.roughness = view === 'diffuse-only' ? 1 : view === 'specular-only' ? 0.22 : base.roughness
        m.envMapIntensity = view === 'diffuse-only' ? 0 : 0.9
      }
      m.userData.specOnly = view === 'specular-only'
      m.color.copy(view === 'specular-only' ? new THREE.Color(0, 0, 0) : base.color)
      m.needsUpdate = true
    }
    const directOn = view !== 'ambient-only'
    this.keyLight.visible = directOn
    this.rimLight.visible = directOn
    this.breachLights.forEach((l) => { l.visible = directOn })
    this.spot.visible = directOn
    this.ambient.intensity = view === 'ambient-only' ? 1.8 : view === 'specular-only' ? 0 : 0.9
    this.engine.scene.environment = view === 'diffuse-only' || view === 'ambient-only' ? null : this.envMap
    if (this.session) this.sync(this.session)
  }

  setShowBounds(on) {
    this.showBounds = on
    this.boundsLines?.removeFromParent()
    this.boundsLines?.geometry.dispose()
    this.boundsLines?.material.dispose()
    this.boundsLines = null
    if (!on || !this.layout) return
    const verts = []
    const box = new THREE.Box3()
    for (const host of this.network.hosts) {
      const n = this.layout.nodes[host.id]
      if (!n) continue
      const g = hostGeometry(host.type, 'high')
      box.copy(g.boundingBox).translate(new THREE.Vector3(...n.position))
      const { min, max } = box
      const c = [[min.x, min.y, min.z], [max.x, min.y, min.z], [max.x, max.y, min.z], [min.x, max.y, min.z], [min.x, min.y, max.z], [max.x, min.y, max.z], [max.x, max.y, max.z], [min.x, max.y, max.z]]
      const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
      for (const [a, b] of e) verts.push(...c[a], ...c[b])
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    this.boundsLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: this.colors.detected, toneMapped: false }))
    this.boundsLines.name = 'bounding-volumes'
    this.dynamic.add(this.boundsLines)
  }

  /** Model matrix of the selected host (instance matrix or mesh matrix) for the live MVP readout. */
  modelMatrixOf(id) {
    const e = this.hostLayer?.entries[id]
    if (!e) {
      const n = this.layout?.nodes[id]
      return n ? new THREE.Matrix4().makeTranslation(...n.position) : null
    }
    if (!this.instancing) return e.mesh?.matrixWorld.clone() || null
    const mesh = this.hostLayer.meshes.find((m) => m.userData.type === e.type && m.userData.lod === e.lod)
    const m = new THREE.Matrix4()
    mesh?.getMatrixAt(e.index, m)
    return m
  }

  // ---------- frame ----------
  update(dt, time) {
    this.time = time
    if (this.zoneTexts.length) {
      const cam = this.engine.camera.position
      for (const t of this.zoneTexts) t.material.opacity = 0.92 * zoneTextOpacity(cam.distanceTo(t.position))
    }
    this.sky.material.uniforms.uTime.value = time
    if (this.conduits) this.conduits.material.uniforms.uTime.value = time
    if (this.ground?.material?.uniforms?.uTime) this.ground.material.uniforms.uTime.value = time
    for (const item of this.persistent.values()) item?.update?.(dt, time)
    this.effects.update(dt)
    this.particles.update(dt)
    for (const m of this.infraMeshes || []) if (m.userData.spin) m.userData.spin.rotation.y = time * 0.08
    if (this.attackerToken?.visible && this.attackerTarget) {
      const p = this.attackerToken.position
      p.lerp(new THREE.Vector3(...this.attackerTarget), 1 - Math.pow(0.05, dt))
      p.y = this.attackerTarget[1] + Math.sin(time * 2.4) * 0.18
      this.attackerToken.rotation.y = time * 2
    }
    if (this.selectionRing?.visible) this.selectionRing.rotation.y = time * 0.8
    if (this.cones) {
      const reveal = Math.min(1, (time - (this.forecastBorn || 0)) / (this.engine.reducedMotion ? 0.01 : 0.9))
      this.cones.forEach((c) => { c.material.uniforms.uTime.value = time; c.material.uniforms.uReveal.value = reveal })
    }
    this._lodTimer += dt
    if (this._lodTimer > 0.25) { this._lodTimer = 0; this._updateLod() }
    this._updateHeat()
  }

  _updateLod() {
    if (!this.hostLayer || !this.instancing) return
    const cam = this.engine.camera.position
    const near = this.engine.quality.lodNear
    const m = new THREE.Matrix4()
    let high = 0
    let low = 0
    const changed = new Set()
    for (const e of Object.values(this.hostLayer.entries)) {
      const d = Math.hypot(cam.x - e.position[0], cam.y - e.position[1], cam.z - e.position[2])
      const lod = d < near ? 'high' : 'low'
      if (lod === 'high') high += 1
      else low += 1
      if (lod !== e.lod) {
        e.lod = lod
        changed.add(e.type)
        for (const mesh of this.hostLayer.meshes) {
          if (mesh.userData.type !== e.type) continue
          m.makeTranslation(e.position[0], e.position[1], e.position[2])
          mesh.setMatrixAt(e.index, mesh.userData.lod === lod ? m : HIDDEN)
        }
      }
    }
    for (const mesh of this.hostLayer.meshes) if (changed.has(mesh.userData.type)) mesh.instanceMatrix.needsUpdate = true
    this.lodCounts = { high, low }
    if (changed.size && this.debugView === 'lod' && this.session) this.sync(this.session)
  }

  _updateHeat() {
    const list = []
    if (this.engine.effects?.heat && this.burning?.length) {
      const { w, h } = this.engine._size || { w: 1, h: 1 }
      for (const id of this.burning.slice(-8)) {
        const p = this.nodePosition(id, 1)
        const s = this.engine.project([p[0], p[1] + 0.6, p[2]])
        if (!s.visible) continue
        const dist = this.engine.camera.position.distanceTo(new THREE.Vector3(...p))
        list.push([s.x / w, 1 - s.y / h, Math.min(0.12, 2.2 / Math.max(dist, 1))])
      }
    }
    this.engine.heatSources = list
  }

  dispose() {
    this.clearNetwork()
    this.leaders.remove()
    this.effects.dispose()
    this.particles.dispose()
    this.particles.points.removeFromParent()
    this.envMap?.dispose()
    this.linkTexture?.dispose()
    this.ground?.removeFromParent()
    this.ground?.dispose?.()
    this.root.removeFromParent()
  }
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

function mergeIndexed(geos) {
  let vertexCount = 0
  let indexCount = 0
  for (const g of geos) { vertexCount += g.attributes.position.count; indexCount += g.index.count }
  const out = new THREE.BufferGeometry()
  const names = ['position', 'normal', 'aLink', 'aU', 'aLen']
  for (const name of names) {
    const size = geos[0].attributes[name].itemSize
    const array = new Float32Array(vertexCount * size)
    let offset = 0
    for (const g of geos) { array.set(g.attributes[name].array, offset); offset += g.attributes[name].array.length }
    out.setAttribute(name, new THREE.BufferAttribute(array, size))
  }
  const index = new Uint32Array(indexCount)
  let io = 0
  let vo = 0
  for (const g of geos) {
    const src = g.index.array
    for (let i = 0; i < src.length; i += 1) index[io + i] = src[i] + vo
    io += src.length
    vo += g.attributes.position.count
  }
  out.setIndex(new THREE.BufferAttribute(index, 1))
  out.computeBoundingSphere()
  return out
}

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}
