// The cyber-range digital twin: the building with its rooms, the animated host and device models, the cables with the
// data moving through them, and everything that shows state on top: signs, shields, isolation fields, gates that close,
// decoy twins, the forecast and the short event effects.
import * as THREE from 'three'
import { sceneTheme, setGlowBlending } from '../engine/sceneTheme.js'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { arcPoints } from '../engine/curves.js'
import { glassMaterial, modelMaterial, modelUniforms } from '../engine/modelMaterial.js'
import { forecastArcMaterial, GROUND_SHADER, groundMaterial, hologramMaterial, shieldMaterial, skyMaterial } from '../engine/shaders.js'
import { KIND, ParticleSystem } from '../engine/particles.js'
import { computeLayout } from './layout.js'
import { gateShutterGeometry, hostGeometry, hostHeight } from './hostMeshes.js'
import { GATE } from './scale.js'
import { buildNames, buildRooms, GROUND_LEVEL, namesMaterial, WALLS } from './rooms.js'
import { CableLayer, LINK_CODE } from './cableLayer.js'
import { ModelLayer } from './modelLayer.js'
import { bracketGeometry, MarkLayer } from './marks.js'
import { EffectManager } from './effects.js'
import { DEFAULT_BUDGET, hostReason, labelScale, layoutLabels } from './labelLayout.js'
import { applyArrangement, emptyArrangement, zoneMembers } from './arrange.js'
import { effectsFor } from '../logic/effects.js'

/** Height of each network device (labels and effects sit above it). */
const INFRA_TOP = { internet: 3.75, firewall: 3.1, router: 0.95, switch: 0.5 }
const UNIT_TOP = 0.42
/** Networks this small name every host all the time. */
const NAME_ALL = 12
/** The label rules were written for a 50 degree lens: distances are converted, so they mean the same size on screen. */
const LENS = Math.tan(THREE.MathUtils.degToRad(25))

export class World {
  constructor(engine, colors, { onLabelClick } = {}) {
    this.engine = engine
    this.colors = colors
    this.light = Boolean(colors.light)
    // Every theme-dependent rendering choice (blending, lighting, material response, state gains).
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
    this._lodTimer = 1
    this.shared = modelUniforms(colors, this.theme)
    // How high each side's walls stand, by WALLS index; sides that face the camera go down to 0.
    this.walls = [1, 1, 1, 1, 1]
    // Frames run before the first network arrives, so everything update() walks over starts empty.
    this.gates = {}
    this.marks = {}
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
    this.breachLights = Array.from({ length: 2 }, (_, i) => {
      const light = new THREE.PointLight(c.happened, 0, 11, 1.5)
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
      ground = new Reflector(geometry, { clipBias: 0.003, textureWidth: 512, textureHeight: 512, multisample: 0, color: new THREE.Color(1, 1, 1), shader })
      // The mirror image is blurred anyway: half the frames and a small buffer are enough for it.
      const mirror = ground.onBeforeRender
      let turn = 0
      ground.onBeforeRender = (...args) => { turn += 1; if (turn % 2) mirror.apply(ground, args) }
      ground.material.uniforms.uGround.value.copy(this.colors.ground)
      ground.material.uniforms.uGrid.value.copy(this.colors.grid)
      ground.material.uniforms.uReflect.value = this.theme.reflect
    } else {
      ground = new THREE.Mesh(geometry, groundMaterial(this.colors))
    }
    ground.rotation.x = -Math.PI / 2
    ground.position.y = GROUND_LEVEL
    ground.name = 'ground'
    ground.receiveShadow = true
    this.engine.scene.add(ground)
    this.ground = ground
    // Separate shadow catcher so the custom ground shader stays simple.
    if (!this.shadowCatcher) {
      this.shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShadowMaterial({ opacity: this.theme.shadowOpacity }))
      this.shadowCatcher.rotation.x = -Math.PI / 2
      this.shadowCatcher.position.y = GROUND_LEVEL + 0.01
      this.shadowCatcher.receiveShadow = true
      this.shadowCatcher.name = 'shadow-catcher'
      this.engine.scene.add(this.shadowCatcher)
    }
  }

  _onQuality() {
    this._buildGround()
    this.particles.material.uniforms.uPixelRatio.value = this.engine.renderer.getPixelRatio()
    this._lodTimer = 1
    this._refreshLabels()
  }

  // ---------- build ----------
  build(network) {
    this.clearNetwork()
    this._towards = null
    this.network = network
    this.baseLayout = computeLayout(network)
    // The user's own placement (Arrange mode); drawing only, never the simulation.
    this.layout = applyArrangement(this.baseLayout, this.arrangement)
    this.hostsById = Object.fromEntries(network.hosts.map((h) => [h.id, h]))
    this.infraById = Object.fromEntries((network.infra || []).map((i) => [i.id, i]))
    this._buildRooms()
    this._buildModels()
    this._buildCables()
    this._buildGates()
    this._buildMarkers()
    const { minX, maxX, minZ, maxZ } = this.layout.bounds
    const span = Math.max(maxX - minX, maxZ - minZ)
    const cam = this.keyLight.shadow.camera
    cam.left = -span * 0.66
    cam.right = span * 0.66
    cam.top = span * 0.6
    cam.bottom = -span * 0.6
    cam.near = 1
    cam.far = 260
    cam.updateProjectionMatrix()
    const c = this.layout.bounds.center
    this.keyLight.position.set(c[0] + 45, 80, c[2] + 35)
    this.keyLight.target.position.set(c[0], 0, c[2])
    this.engine.scene.fog.density = Math.min(0.004, 0.62 / Math.max(span, 60)) * this.theme.fogScale
    this._lodTimer = 1
    this.engine.touchShadows()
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
   * Live feedback while dragging in Arrange mode: moves the host (or the district and its members) and its label, and
   * draws straight guide lines for the links that touch what moved. The drop rebuilds the site properly.
   * previewMove(null) puts everything back.
   */
  previewMove(kind, id, to) {
    const moves = {}
    const restore = !kind
    if (restore) {
      for (const nid of Object.keys(this._previewed || {})) moves[nid] = this.groundPosition(nid)
      this.zoneShift.forEach((v) => v.set(0, 0))
    } else if (kind === 'node') moves[id] = to
    else {
      const i = this.layout.districts.findIndex((it) => it.id === id)
      if (i < 0) return
      const d = this.layout.districts[i]
      const dx = to[0] - d.center[0]
      const dz = to[1] - d.center[1]
      for (const nid of zoneMembers(this.layout, id)) {
        const p = this.layout.nodes[nid].position
        moves[nid] = [p[0] + dx, p[2] + dz]
      }
      this.zoneShift[i].set(dx, dz)
      for (const n of Object.values(this.layout.nodes)) if (n.zone === id && n.rackBase) this.models.move(`rack:${n.rack}`, n.rackBase[0] + dx, n.rackBase[2] + dz)
    }
    if (restore) for (const n of Object.values(this.layout.nodes)) if (n.rackBase) this.models.move(`rack:${n.rack}`, n.rackBase[0], n.rackBase[2])
    for (const [nid, ground] of Object.entries(moves)) {
      if (!ground) continue
      const n = this.layout.nodes[nid]
      this.models.move(nid, ground[0], ground[1])
      const gate = this.gates[nid]
      if (gate) gate.mesh.position.set(ground[0], GATE.height, ground[1])
      for (const key of [`host:${nid}`, `infra:${nid}`]) {
        const label = this.labels.get(key)
        if (!label) continue
        label.userData.home = label.userData.home || label.position.clone()
        label.position.set(ground[0] + (label.userData.home.x - n.position[0]), label.userData.home.y, ground[1] + (label.userData.home.z - n.position[2]))
        if (restore) { label.position.copy(label.userData.home); delete label.userData.home }
      }
    }
    this._previewed = restore ? null : { ...(this._previewed || {}), ...Object.fromEntries(Object.keys(moves).map((k) => [k, true])) }
    this.engine.touchShadows()
    // Guide lines for every link that touches a moved node.
    this.previewLines?.removeFromParent()
    this.previewLines?.geometry.dispose()
    this.previewLines?.material.dispose()
    this.previewLines = null
    this.cables?.dim(!restore)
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
    this._clearForecast()
    this._forecastKey = undefined
    this.models?.dispose()
    this.models = null
    this.cables?.dispose()
    this.cables = null
    for (const layer of Object.values(this.marks || {})) layer.dispose()
    this.marks = {}
    this.names?.material.uniforms.uMap.value.dispose()
    this.names = null
    this.gates = {}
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
  }

  get linkPaths() { return this.cables?.paths || new Map() }

  /** World position of a node; lift 0 is its base, 1 the top of its model. */
  nodePosition(id, lift = 0) {
    const n = this.layout?.nodes[id]
    if (!n) return null
    const top = n.kind === 'host' ? (n.rack ? UNIT_TOP : hostHeight(this.hostsById[id]?.type)) : INFRA_TOP[n.type] ?? 0.5
    // A rack server is seen from the front: its marks and effects sit at its face, not inside the rack.
    return [n.position[0], n.position[1] + top * lift, n.position[2] + (n.rack && lift ? 0.8 : 0)]
  }

  _buildRooms() {
    const c = this.colors
    const rooms = buildRooms(this.layout, c)
    this.slab = rooms.slab
    this.zoneShift = rooms.zones.map(() => new THREE.Vector2(0, 0))
    this.zoneShift.push(new THREE.Vector2(0, 0)) // the platform
    const material = modelMaterial(this.shared, this.theme, { kind: 'room', shift: this.zoneShift, walls: this.walls, model: this.materialModel })
    this.roomMaterial = material
    const solid = new THREE.Mesh(rooms.solid, material)
    solid.name = 'rooms'
    solid.castShadow = solid.receiveShadow = true
    this.static.add(solid)
    if (rooms.frame) {
      const frame = new THREE.Mesh(rooms.frame, material)
      frame.name = 'room-frames'
      frame.receiveShadow = true
      this.static.add(frame)
    }
    if (rooms.glass) {
      const glass = new THREE.Mesh(rooms.glass, glassMaterial(c.glass, this.theme, this.zoneShift, this.walls))
      glass.name = 'room-glass'
      glass.renderOrder = 2
      this.static.add(glass)
    }
    this._buildNames()
    if (document.fonts && document.fonts.status !== 'loaded') {
      const { layout } = this
      document.fonts.ready.then(() => { if (this.layout === layout && this.names) this._buildNames() })
    }
    // Flat invisible targets for picking a district.
    this.pickZones = this.layout.districts.map((d) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.size[0], d.size[1]).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial())
      mesh.position.set(d.center[0], 0.02, d.center[1])
      mesh.visible = false
      mesh.updateMatrixWorld()
      mesh.name = `district-${d.id}`
      mesh.userData = { kind: 'zone', id: d.id }
      this.static.add(mesh)
      return mesh
    })
  }

  /** The room names, drawn with the interface's font. */
  _buildNames() {
    if (this.names) {
      this.names.removeFromParent()
      this.names.geometry.dispose()
      this.names.material.uniforms.uMap.value.dispose()
      this.names.material.dispose()
    }
    const { geometry, texture, boxes } = buildNames(this.layout)
    this.nameBoxes = boxes
    this.names = new THREE.Mesh(geometry, namesMaterial(texture, this.colors.label, this.zoneShift))
    this.names.name = 'district-names'
    this.names.frustumCulled = false
    this.names.renderOrder = 3
    this.static.add(this.names)
  }

  _zoneColor(zone) { return this.colors[`zone_${zone}`] || this.colors.conduit }

  /** How a host looks in its state: accent colour and [tint, alarm, powered down, highlighted]. */
  _hostLook(id, state) {
    const c = this.colors
    const st = state?.state || 'normal'
    const lit = this.selection?.kind === 'host' && this.selection.id === id ? 1 : this.hover?.kind === 'host' && this.hover.id === id ? 0.6 : 0
    if (st === 'compromised') return [c.happened, [1, 1, 0, lit]]
    if (st === 'contained') return [c.defended, [0.85, 0, 1, lit]]
    if (st === 'shadowed') return [c.shadow, [0.75, 0, 0, lit]]
    return [this._zoneColor(this.hostsById[id]?.zone), [0, 0, 0, lit]]
  }

  _infraLook(item) {
    const c = this.colors
    const lit = this.selection?.kind === 'infra' && this.selection.id === item.id ? 1 : this.hover?.kind === 'infra' && this.hover.id === item.id ? 0.6 : 0
    const closed = item.type === 'firewall' && this.gates[item.id]?.closed
    const color = closed ? c.defended : item.type === 'firewall' ? c.hazard : item.type === 'switch' ? this._zoneColor(item.zone) : item.type === 'router' ? c.zone_core : c.conduit
    return [color, [0, 0, 0, lit]]
  }

  _buildModels() {
    const entries = []
    for (const host of this.network.hosts) {
      const node = this.layout.nodes[host.id]
      if (host.decoy || !node) continue
      entries.push({ id: host.id, kind: 'host', key: node.rack ? `unit:${host.type}` : `host:${host.type}`, position: node.position })
    }
    const racks = new Map()
    for (const node of Object.values(this.layout.nodes)) if (node.rack && node.rackBase) racks.set(node.rack, node)
    for (const [rack, node] of racks) entries.push({ id: `rack:${rack}`, kind: 'rack', key: 'rack', zone: node.zone, position: [node.rackBase[0], 0, node.rackBase[2]] })
    for (const item of this.network.infra || []) {
      const node = this.layout.nodes[item.id]
      if (node) entries.push({ id: item.id, kind: 'infra', key: `infra:${item.type}`, position: node.position, rotation: node.rotation })
    }
    const { center, radius } = this.layout.bounds
    this.models = new ModelLayer(this.static, entries, {
      instancing: this.instancing,
      material: modelMaterial(this.shared, this.theme, { model: this.materialModel }),
      makeSingle: () => modelMaterial(this.shared, this.theme, { model: this.materialModel, kind: 'single' }),
      sphere: new THREE.Sphere(new THREE.Vector3(center[0], 2, center[2]), radius + 8),
    })
    for (const [rack, node] of racks) this.models.look(`rack:${rack}`, this._zoneColor(node.zone), [0, 0, 0, 0])
    for (const e of Object.values(this.models.entries)) if (e.kind === 'host') this.models.look(e.id, ...this._hostLook(e.id, null))
    for (const item of this.network.infra || []) {
      const node = this.layout.nodes[item.id]
      if (!node) continue
      this.models.look(item.id, ...this._infraLook(item))
      if (item.type === 'switch') continue
      const label = this._label(`<b>${escapeHtml(item.name || item.id)}</b>`, 'rng-label rng-label-infra', { kind: 'infra', id: item.id })
      label.position.set(node.position[0], node.position[1] + INFRA_TOP[item.type] + 0.25, node.position[2])
      this.static.add(label)
      this.labels.set(`infra:${item.id}`, label)
      this._smartLabel(label, { kind: 'infra', id: item.id, caption: item.type === 'internet' ? 1.8 : 0 })
    }
    // Decoys are holograms, not solid hosts.
    for (const host of this.network.hosts.filter((h) => h.decoy)) this._ensureDecoy(host)
  }

  _buildCables() {
    this.cables = new CableLayer(this.static, this.network.links || [], this.layout, this.colors, this.theme)
  }

  /** The firewalls' roller shutters: up while traffic may pass, down when the way is closed or an attack is blocked. */
  _buildGates() {
    this.gates = {}
    for (const item of this.network.infra || []) {
      const node = this.layout.nodes[item.id]
      if (item.type !== 'firewall' || !node) continue
      const material = modelMaterial(this.shared, this.theme, { model: this.materialModel, kind: 'single', accent: this.colors.defended })
      const mesh = new THREE.Mesh(gateShutterGeometry(), material)
      mesh.name = `gate-${item.id}`
      mesh.castShadow = true
      mesh.position.set(node.position[0], GATE.height, node.position[2])
      mesh.rotation.y = node.rotation || 0
      mesh.scale.y = 0.07
      this.static.add(mesh)
      this.gates[item.id] = { mesh, closed: false, until: 0 }
    }
  }

  _buildMarkers() {
    const c = this.colors
    const options = { shared: this.shared, theme: this.theme }
    const count = Math.max(4, this.network.hosts.length + 8)
    this.marks = {
      warning: new MarkLayer(this.dynamic, 'warning', c.happened, count, options),
      eye: new MarkLayer(this.dynamic, 'eye', c.detected, count, options),
      anchor: new MarkLayer(this.dynamic, 'anchor', c.happened, count, options),
      cross: new MarkLayer(this.dynamic, 'cross', c.defended, count, options),
      lock: new MarkLayer(this.dynamic, 'lock', c.defended, count, options),
      crown: new MarkLayer(this.dynamic, 'crown', c.hazard, 1, options),
      pin: new MarkLayer(this.dynamic, 'pin', c.happened, 1, options),
    }
    this.pin = { at: null, target: null }
    const crown = this.network.crown_jewel
    if (crown && this.layout.nodes[crown]) {
      const spot = this._markSpot(crown, 'crown')
      this.marks.crown.set([{ id: crown, ...spot }])
    }
    this.selectionRing = new THREE.Mesh(bracketGeometry(), modelMaterial(this.shared, this.theme, { kind: 'single', accent: c.label }))
    this.selectionRing.name = 'selection-frame'
    this.selectionRing.visible = false
    this.dynamic.add(this.selectionRing)
  }

  /** Where a sign floats: above a free-standing host, or in front of a server in a rack. */
  _markSpot(id, slot = 'centre') {
    const n = this.layout.nodes[id]
    const top = this.nodePosition(id, 1)
    if (n.rack) {
      const order = { centre: 0, crown: 0, eye: 1, cross: 2, anchor: 3 }[slot] ?? 0
      return { x: n.position[0] - 0.55 + order * 0.42, y: n.position[1] + 0.24, z: n.position[2] + 1.02, scale: 0.42 }
    }
    const [dx, dy, dz, scale] = { centre: [0, 0.62, 0.1, 1], crown: [0, 0.72, 0, 1.15], eye: [-0.98, 0.3, 0.1, 0.8], cross: [0.98, 0.3, 0.1, 0.8], anchor: [1.0, -9, 1.02, 0.9] }[slot]
    return { x: top[0] + dx, y: slot === 'anchor' ? n.position[1] + 0.62 : top[1] + dy, z: top[2] + dz, scale }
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
    const decoys = [...this.persistent.values()].filter((p) => p.kind === 'decoy').map((p) => p.mesh)
    return [...(this.models?.pickTargets || []), ...decoys, this.cables?.proxy, ...(this.pickZones || [])].filter(Boolean)
  }

  resolveHit(hit) {
    const o = hit.object
    if (o.userData?.kind === 'model') {
      const e = this.models?.resolve(hit)
      return e && e.kind !== 'rack' ? { kind: e.kind, id: e.id } : null
    }
    if (o === this.cables?.proxy) {
      const id = o.userData.segmentLinks[Math.floor(hit.index / 2)]
      return id ? { kind: 'link', id } : null
    }
    if (o.userData?.kind === 'decoy') return { kind: 'host', id: o.userData.id }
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
    if (!this.models || !session) return
    const hosts = session.hosts || {}
    for (const e of Object.values(this.models.entries)) {
      if (e.kind === 'host') {
        const look = this.debugView === 'lod' ? [e.lod === 'high' ? this.colors.conduit : this.colors.predicted, [1, 0, 0, 0]] : this._hostLook(e.id, hosts[e.id])
        this.models.look(e.id, ...look)
      }
    }
    this._syncLinks(session)
    this._syncGates(session)
    for (const item of this.network.infra || []) this.models.look(item.id, ...this._infraLook(item))
    this._syncPersistent(session)
    this._syncAttacker(session)
    this._syncForecast(this.forecastOverride || session.forecast)
    this._refreshLabels()
  }

  _syncLinks(session) {
    const hosts = session.hosts || {}
    const isolated = new Set(session.isolated_zones || [])
    const hot = this._attackLinks(session)
    const inspected = new Set(session.defender?.inspect_links || [])
    for (const link of this.network.links || []) {
      const ls = session.links?.[link.id] || {}
      const a = this.layout.nodes[link.a]
      const b = this.layout.nodes[link.b]
      // The room's own switch still works when its zone is isolated; only the way out is closed.
      const shut = [a, b].some((n) => n?.type === 'switch' && isolated.has(n.zone)) && link.kind !== 'access'
      const off = [link.a, link.b].some((id) => hosts[id]?.state === 'contained')
      const code = ls.state === 'cut' ? LINK_CODE.cut : shut || off ? LINK_CODE.blocked : ls.tampered ? LINK_CODE.tampered : ls.encrypted ? LINK_CODE.encrypted : LINK_CODE.normal
      this.cables.set(link.id, { load: Math.min(1, ls.load ?? link.base_load ?? 0.3), code, hot: code === LINK_CODE.normal || code === LINK_CODE.encrypted ? Number(hot.has(link.id)) : 0, inspected: Number(inspected.has(link.id)) })
    }
    this.cables.flush()
  }

  /** The attack path: from the Internet to every compromised host (contained hosts are off it). */
  _attackLinks(session) {
    const out = new Set()
    const held = Object.entries(session.hosts || {}).filter(([id, st]) => st.state === 'compromised' && this.layout.nodes[id]).map(([id]) => id)
    if (!held.length) return out
    const tree = this._tree()
    for (const id of held) for (let step = tree.get(id); step; step = tree.get(step[0])) out.add(step[1])
    return out
  }

  /** A gate is down while its way in is cut, or every room behind it is isolated. */
  _syncGates(session) {
    const isolated = new Set(session.isolated_zones || [])
    for (const [id, gate] of Object.entries(this.gates)) {
      const own = (this.network.links || []).filter((l) => l.a === id || l.b === id)
      const rooms = own.map((l) => this.layout.nodes[l.a === id ? l.b : l.a]).filter((n) => n?.type === 'switch')
      const inward = own.filter((l) => l.kind === 'wan' || (l.kind === 'trunk' && ![l.a, l.b].some((n) => this.layout.nodes[n]?.type === 'switch')))
      gate.closed = inward.some((l) => session.links?.[l.id]?.state === 'cut') || (rooms.length > 0 && rooms.every((n) => isolated.has(n.zone)))
    }
  }

  /** Drops a gate for a moment: an attack was stopped there. */
  slamGate(id, seconds = 2.4) {
    if (this.gates[id]) this.gates[id].until = this.time + seconds
  }

  _syncAttacker(session) {
    const where = session.attacker?.position || 'internet'
    const spot = this.layout.nodes[where] ? (where === 'internet' ? null : this._markSpot(where)) : null
    const node = this.nodePosition(where, 1)
    this.attackerTarget = node ? [node[0], node[1] + 0.4, node[2]] : null
    const show = session.status === 'active' && this.attackerTarget
    // Above the warning sign when the host has one, over the globe while the attacker is still outside.
    this.pin.target = show ? (spot ? [spot.x, spot.y + (this.layout.nodes[where].rack ? 0.55 : 0.75), spot.z] : [this.attackerTarget[0], this.attackerTarget[1] + 0.1, this.attackerTarget[2]]) : null
    this.pin.scale = this.layout.nodes[where]?.rack ? 0.7 : 1
    if (!show) { this.marks.pin.set([]); this.pin.at = null }
    else if (!this.pin.at) { this.pin.at = [...this.pin.target]; this.marks.pin.set([{ id: 'attacker', x: this.pin.at[0], y: this.pin.at[1], z: this.pin.at[2], scale: this.pin.scale }]) }
  }

  _syncPersistent(session) {
    const want = new Map()
    const signs = { warning: [], eye: [], anchor: [], cross: [], lock: [] }
    const hosts = session.hosts || {}
    for (const [id, st] of Object.entries(hosts)) {
      if (!this.layout.nodes[id]) continue
      if (st.decoy) want.set(`decoy:${id}`, () => this._decoyItem(id))
      if (st.state === 'contained') { want.set(`shield:${id}`, () => this._shieldItem(id)); signs.lock.push({ id, ...this._markSpot(id) }) }
      if (st.state === 'shadowed') want.set(`twin:${id}`, () => this._twinItem(id))
      if (st.state === 'compromised') signs.warning.push({ id, ...this._markSpot(id) })
      if (st.persistence) signs.anchor.push({ id, ...this._markSpot(id, 'anchor') })
      if (st.detected && st.state === 'compromised') signs.eye.push({ id, ...this._markSpot(id, 'eye') })
      if ((st.patched || []).length) signs.cross.push({ id, ...this._markSpot(id, 'cross') })
    }
    for (const [name, items] of Object.entries(signs)) {
      const layer = this.marks[name]
      const key = items.map((it) => it.id).join()
      if (layer.key !== key) { layer.key = key; layer.set(items) }
    }
    for (const zone of session.isolated_zones || []) want.set(`dome:${zone}`, () => this._fieldItem(zone))
    for (const [key, item] of this.persistent) {
      if (!want.has(key)) { item.dispose(); this.persistent.delete(key) }
    }
    for (const [key, make] of want) {
      if (!this.persistent.has(key)) {
        const item = make()
        if (item) this.persistent.set(key, item)
      }
    }
    // Red light spills from the two hosts compromised last; heat haze uses up to eight.
    const burning = Object.entries(hosts).filter(([id, st]) => st.state === 'compromised' && this.layout.nodes[id]).map(([id]) => id)
    this.burning = burning
    this.breachLights.forEach((light, i) => {
      const id = burning[burning.length - 1 - i]
      if (!id) { light.intensity = 0; return }
      const p = this.nodePosition(id, 1)
      light.position.set(p[0] + 0.4, p[1] + 0.9, p[2] + 1.2)
      light.intensity = this.theme.glow ? 16 : 7
    })
  }

  _persistentMesh(mesh, kind, update) {
    this.dynamic.add(mesh)
    return {
      kind, mesh,
      update,
      dispose: () => {
        mesh.removeFromParent()
        mesh.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); if (o.material) o.material.dispose() })
      },
    }
  }

  /** Runs a shield's closing animation: 0..1 over `seconds`, at once with reduced motion. */
  _closing(material, seconds) {
    const born = this.time
    material.uniforms.uReveal.value = this.engine.reducedMotion ? 1 : 0
    return (t) => {
      material.uniforms.uTime.value = t
      material.uniforms.uReveal.value = this.engine.reducedMotion ? 1 : Math.min(1, (t - born) / seconds)
    }
  }

  /** Containment: an energy shield that closes over the host from the ground up. */
  _shieldItem(id) {
    const n = this.layout.nodes[id]
    let mesh
    if (n.rack) {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.47, 1.72).translate(0, 0.235, 0), shieldMaterial(this.colors.defended, { height: 0.47, cells: [12, 4], base: 0.4 }))
      mesh.position.set(n.position[0], n.position[1] - 0.03, n.position[2] + 0.06)
    } else {
      const h = hostHeight(this.hostsById[id]?.type) + 0.45
      mesh = new THREE.Mesh(new THREE.CapsuleGeometry(1.62, 0.6, 10, 36), shieldMaterial(this.colors.defended, { height: h, cells: [16, 10], base: 0.26 }))
      // A capsule cut by the floor: straight sides, a round top just above the model.
      mesh.geometry.translate(0, 0.3, 0).scale(1, h / (0.6 + 1.62), 1)
      const p = mesh.geometry.attributes.position
      for (let i = 0; i < p.count; i += 1) if (p.getY(i) < 0) p.setY(i, 0)
      mesh.position.set(n.position[0], n.position[1] + 0.02, n.position[2])
    }
    mesh.name = `shield-${id}`
    mesh.renderOrder = 8
    const step = this._closing(mesh.material, n.rack ? 0.5 : 0.95)
    return this._persistentMesh(mesh, 'shield', (dt, t) => step(t))
  }

  hitShield(id) {
    const item = this.persistent.get(`shield:${id}`)
    if (item) { item.mesh.material.uniforms.uHit.value = this.time; item.mesh.material.uniforms.uHitDir.value.set(0.3, 0.6, 0.5) }
  }

  /** A see-through model that hides its own far side: depth first, then colour. */
  _hologram(geometry, color) {
    const group = new THREE.Group()
    const depth = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false }))
    depth.renderOrder = 6
    const body = new THREE.Mesh(geometry, hologramMaterial(color))
    body.material.uniforms.uGlitch.value = 0
    body.renderOrder = 7
    group.add(depth, body)
    group.userData.body = body
    return group
  }

  /** Shadowing: the attacker is led into a copy of the host, drawn as a hologram above the real one. */
  _twinItem(id) {
    const host = this.hostsById[id]
    const n = this.layout.nodes[id]
    const color = this.colors.shadow
    const scale = 0.56
    const group = new THREE.Group()
    const twin = this._hologram(hostGeometry(host?.type || 'app_server', 'high'), color)
    twin.scale.setScalar(scale)
    const lift = n.rack ? 0.5 : hostHeight(host?.type) + 0.35
    twin.position.y = lift
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9 * scale, 0.35, 0.5, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }))
    beam.position.y = lift - 0.28
    group.add(twin, beam)
    group.position.set(n.position[0], n.position[1], n.position[2] + (n.rack ? 1.9 : 0))
    group.name = `twin-${id}`
    return this._persistentMesh(group, 'twin', (dt, t) => {
      twin.userData.body.material.uniforms.uTime.value = t
      twin.rotation.y = Math.sin(t * 0.5) * 0.45
      twin.position.y = lift + Math.sin(t * 1.4) * 0.07
    })
  }

  glitchTwin(id) {
    const material = this.persistent.get(`twin:${id}`)?.mesh.children[0].userData.body.material
    if (!material) return
    material.uniforms.uGlitch.value = 3
    setTimeout(() => { material.uniforms.uGlitch.value = 0 }, 1200)
  }

  /** Zone isolation: a wall of energy around the room. */
  _fieldItem(zone) {
    const d = this.layout.districts.find((z) => z.id === zone)
    if (!d) return null
    const [w, dd] = d.size
    const h = 2.7
    const corners = [[-w / 2, -dd / 2], [w / 2, -dd / 2], [w / 2, dd / 2], [-w / 2, dd / 2], [-w / 2, -dd / 2]]
    const position = []
    const normal = []
    const uv = []
    let run = 0
    for (let i = 0; i < 4; i += 1) {
      const [a, b] = [corners[i], corners[i + 1]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const nx = (b[1] - a[1]) / len
      const nz = -(b[0] - a[0]) / len
      for (const [p, y] of [[a, 0], [b, 0], [b, h], [a, 0], [b, h], [a, h]]) {
        position.push(p[0], y, p[1])
        normal.push(nx, 0, nz)
        uv.push(run + (p === b ? len : 0), y)
      }
      run += len
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    const mesh = new THREE.Mesh(geometry, shieldMaterial(this.colors.defended, { height: h, cells: [1.5, 1.5], base: 0.3 }))
    mesh.position.set(d.center[0], 0.01, d.center[1])
    mesh.name = `isolation-field-${zone}`
    mesh.renderOrder = 9
    const step = this._closing(mesh.material, 1.2)
    return this._persistentMesh(mesh, 'dome', (dt, t) => step(t))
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
    const group = this._hologram(hostGeometry(host.type, 'high'), this.colors.defended)
    const body = group.userData.body
    group.position.set(p[0], p[1], p[2])
    group.name = `decoy-${id}`
    body.userData = { kind: 'decoy', id }
    const label = this._label(`<b>${escapeHtml(host.name)}</b><span>honeypot</span>`, 'rng-label rng-label-twin', { kind: 'host', id })
    label.position.set(0, hostHeight(host.type) + 0.3, 0)
    group.add(label)
    this._smartLabel(label, { kind: 'decoy', id })
    const item = this._persistentMesh(group, 'decoy', (dt, t) => { body.material.uniforms.uTime.value = t })
    // Picking casts rays at the body only.
    item.mesh = body
    return item
  }

  // ---------- forecast ----------
  setForecastOverride(forecast) {
    this.forecastOverride = forecast
    this._syncForecast(forecast || this.session?.forecast)
  }

  _clearForecast() {
    if (!this.forecastGroup) return
    this.forecastGroup.traverse((o) => { if (o.isCSS2DObject) o.element.remove(); o.geometry?.dispose(); o.material?.dispose() })
    this.forecastGroup.removeFromParent()
    this.forecastGroup = null
    this.arcs = null
  }

  /** Precog's forecast: violet arcs from the attacker's host to the likely next targets, each with a target ring. */
  _syncForecast(forecast) {
    const key = forecast ? `${forecast.forecast_id}:${forecast.status}` : null
    if (this._forecastKey === key) return
    this._forecastKey = key
    this._clearForecast()
    if (!forecast || !this.layout || (forecast.status !== 'pending' && !this.forecastOverride)) return
    const from = this.nodePosition(forecast.from_host, 1)
    if (!from) return
    const group = new THREE.Group()
    group.name = `forecast-${forecast.forecast_id}`
    this.arcs = []
    const violet = this.colors.predicted
    for (const target of forecast.targets || []) {
      const to = this.nodePosition(target.host_id, 1)
      const conf = target.confidence
      if (!to || conf < 0.005) continue // a target rounded to 0% is not a prediction worth drawing
      const rack = Boolean(this.layout.nodes[target.host_id].rack)
      const a = new THREE.Vector3(from[0], from[1] + 0.15, from[2])
      const b = new THREE.Vector3(to[0], to[1] + (rack ? 0 : 0.75), to[2] + (rack ? 0.35 : 0))
      const mid = a.clone().add(b).multiplyScalar(0.5)
      // Low arcs: they stay inside the view, whatever they connect.
      mid.y = Math.max(a.y, b.y) + 1.2 + a.distanceTo(b) * 0.2
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
      const length = curve.getLength()
      const arc = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.045 + 0.09 * conf, 7, false), forecastArcMaterial(violet, conf, length))
      arc.renderOrder = 7
      arc.name = `forecast-arc-${target.rank}`
      // Arrow head pointing down the end of the arc.
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.17 + 0.14 * conf, 0.48, 14).translate(0, -0.24, 0), new THREE.MeshBasicMaterial({ color: violet, transparent: true, opacity: 0.5 + 0.5 * conf }))
      head.position.copy(b)
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), curve.getTangent(1))
      head.visible = false
      group.add(arc, head)
      const base = this.layout.nodes[target.host_id].position
      const ring = new THREE.Mesh(targetRing(rack ? 0.62 : 1.78, 0.05 + 0.07 * conf), new THREE.MeshBasicMaterial({ color: violet, transparent: true, opacity: 0.45 + conf * 0.55, side: THREE.DoubleSide, depthWrite: false }))
      if (rack) ring.position.set(base[0], base[1] + 0.2, base[2] + 0.92)
      else { ring.rotation.x = -Math.PI / 2; ring.position.set(base[0], base[1] + 0.07, base[2]) }
      ring.renderOrder = 4
      group.add(ring)
      this.arcs.push({ arc, head, ring })
      const host = this.hostsById[target.host_id]
      const label = this._label(`<b>${Math.round(conf * 100)}%</b><span>#${target.rank} ${escapeHtml(host?.name || target.host_id)}</span>`, `rng-label rng-label-forecast rank-${target.rank}`, { kind: 'host', id: target.host_id })
      label.position.set(b.x, b.y + 0.5, b.z)
      group.add(label)
      this._smartLabel(label, { kind: 'forecast', id: target.host_id, rank: target.rank })
    }
    this.forecastGroup = group
    this.forecastBorn = this.time
    this.dynamic.add(group)
  }

  // ---------- routes ----------
  /** Every node's way toward the Internet: [next node, link]. The network is a tree of switches, so it is unique. */
  _tree() {
    if (this._towards) return this._towards
    const next = new Map()
    for (const link of this.network.links || []) for (const [p, q] of [[link.a, link.b], [link.b, link.a]]) { if (!next.has(p)) next.set(p, []); next.get(p).push([q, link.id]) }
    this._towards = new Map([['internet', null]])
    const queue = ['internet']
    while (queue.length) {
      const at = queue.shift()
      for (const [to, id] of next.get(at) || []) if (!this._towards.has(to)) { this._towards.set(to, [at, id]); queue.push(to) }
    }
    return this._towards
  }

  /** Nodes and links between two nodes, whether or not the way is open. */
  routeBetween(a, b) {
    const tree = this._tree()
    const up = (id) => { const out = [[id, null]]; for (let step = tree.get(id); step; step = tree.get(step[0])) out.push(step); return out }
    const [left, right] = [up(a), up(b)]
    const meet = left.findIndex(([id]) => right.some(([other]) => other === id))
    if (meet < 0 || !tree.has(a) || !tree.has(b)) return { nodes: [], links: [] }
    const down = right.findIndex(([id]) => id === left[meet][0])
    const back = right.slice(0, down + 1).reverse()
    return {
      nodes: [...left.slice(0, meet + 1).map(([id]) => id), ...back.slice(1).map(([id]) => id)],
      links: [...left.slice(1, meet + 1).map(([, link]) => link), ...back.slice(0, -1).map(([, link]) => link)],
    }
  }

  /** The points along a path of nodes, following the cables, a little above them. */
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
        pts = lp.path.points.map((p) => [p[0], p[1] + 0.2, p[2]])
        if (lp.a !== a) pts.reverse()
      } else {
        pts = arcPoints(this.nodePosition(a, 0.6), this.nodePosition(b, 0.6), 0.2, 4)
      }
      if (out.length) pts.shift()
      out.push(...pts)
    }
    return out
  }

  // ---------- events ----------
  /**
   * An attack that found no open way (a cut cable, an isolated room): the trail runs to the place where it is stopped
   * and ends there; a gate on that spot slams shut. Returns false when the event is not of that kind.
   */
  _stoppedOnTheWay(event) {
    if (event.actor !== 'attacker' || event.result !== 'blocked' || (event.path || []).length > 1 || !event.source || !event.target) return false
    const { nodes, links } = this.routeBetween(event.source, event.target)
    if (links.length < 2) return false
    const session = this.session
    const isolated = new Set(session?.isolated_zones || [])
    const shut = (id) => {
      const lp = this.linkPaths.get(id)
      if (!lp) return false
      if (session?.links?.[id]?.state === 'cut') return true
      return lp.kind !== 'access' && [lp.a, lp.b].some((n) => this.layout.nodes[n]?.type === 'switch' && isolated.has(this.layout.nodes[n].zone))
    }
    const stop = links.findIndex(shut)
    if (stop < 0) return false
    const seen = nodes.slice(0, stop + 1)
    const gate = [...seen, nodes[stop + 1]].reverse().find((id) => this.gates[id])
    const until = gate && seen.includes(gate) ? nodes.indexOf(gate) + 1 : stop + 1
    const points = this.pointsFor({ path: nodes.slice(0, until), links })
    const end = points[points.length - 1] || this.nodePosition(nodes[stop], 0)
    if (points.length > 1) this.effects.trail(points, { color: 'happened', result: 'blocked' })
    if (gate) this.slamGate(gate)
    this.effects.shockwave(end, { color: 'defended', size: 3.2 })
    this.effects.burst(end, { kind: KIND.shield, count: 40, speed: 3 })
    return true
  }

  playEvent(event) {
    if (!this.layout) return
    if (this._stoppedOnTheWay(event)) return
    for (const fx of effectsFor(event)) {
      const at = fx.at ? this.nodePosition(fx.at, 1) : null
      const base = fx.at ? this.nodePosition(fx.at, 0) : null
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
        case 'anchor': if (base) this.effects.rings(base, { color: 'happened', count: 2 }); break
        case 'shield': if (at) this.effects.burst(at, { kind: KIND.shield, count: 60, speed: 3 }); break
        case 'twin': if (base) { this.effects.rings(base, { color: 'shadow' }); this.engine.pulseAberration(0.7) } break
        case 'cut': (fx.links || []).forEach((lid) => { const lp = this.linkPaths.get(lid); if (lp) this.effects.burst(lp.path.point(0.5), { count: 40, kind: KIND.spark }) }); this.engine.pulseAberration(0.7); break
        case 'dome': this.engine.pulseAberration(0.6); break
        case 'rotate': (fx.links || []).slice(0, 12).forEach((lid) => { const lp = this.linkPaths.get(lid); if (lp) this.effects.packet(lp.path.points.map((p) => [p[0], p[1] + 0.25, p[2]]), { encrypted: true }) }); break
        case 'patch': if (base) this.effects.rings(base, { color: 'defended' }); break
        case 'decoy': this.engine.emit('needs-network', fx.at); break
        case 'inspect': if (base) this.effects.rings(base, { color: 'defended', count: 2 }); break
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
    const node = selection?.kind === 'host' || selection?.kind === 'infra' ? this.layout?.nodes[selection.id] : null
    this.selectionRing.visible = Boolean(node)
    if (node) {
      const [x, y, z] = node.position
      this.selectionRing.position.set(x, node.rack ? y : y + 0.03, z)
      const wide = { internet: 1.28, firewall: 1.3, router: 1.06, switch: 0.76 }[node.type]
      this.selectionRing.scale.set(node.rack ? 0.68 : node.kind === 'infra' ? wide : 1, 1, node.rack ? 0.62 : node.type === 'switch' ? 0.48 : node.kind === 'infra' ? (node.type === 'firewall' ? 0.66 : wide) : 1)
      this.selectionRing.rotation.y = node.rotation || 0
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

  /** Keeps one label per host with current text; which ones show is decided each frame by afterRender. */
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
        const { rack } = this.layout.nodes[host.id]
        label.position.set(p[0], p[1] + (rack ? 0.05 : 0.3), p[2])
        this.dynamic.add(label)
        this.labels.set(key, label)
        this._smartLabel(label, { kind: 'host', id: host.id, caption: rack ? 0 : 1.32 })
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
        // The label hangs under the model. When that is taken it goes above, clear of a sign or the crown.
        const signed = stateText === 'compromised' || stateText === 'contained' || host.crown_jewel
        const p = this.nodePosition(host.id, 1)
        if (!this.layout.nodes[host.id].rack) label.position.y = p[1] + (stateText === 'shadowed' ? 0.5 + hostHeight(host.type) * 0.56 : signed ? 1.6 : 0.3)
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

  /** A small network has room for every name; larger ones keep to about six. */
  get labelBudget() {
    return (this.network?.hosts.length || 0) <= NAME_ALL ? 16 : DEFAULT_BUDGET
  }

  _labelReason(info, distance, forecastIds) {
    const mode = this.labelMode
    const sel = this.selection
    const hov = this.hover
    const near = this.labelBudget > DEFAULT_BUDGET || distance < 34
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

  /** Screen boxes of the host models (base to top): tags are never placed over a host. */
  _hostFootprints(width, height) {
    const camera = this.engine.camera
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const out = []
    for (const e of Object.values(this.models?.entries || {})) {
      if (e.kind !== 'host') continue
      const id = e.id
      const top = this.nodePosition(id, 1)
      const n = this.layout.nodes[id]
      if (!top || !n) continue
      a.set(top[0], top[1], top[2])
      const dist = a.distanceTo(camera.position)
      a.project(camera)
      b.set(n.position[0], n.position[1], n.position[2]).project(camera)
      if (a.z < -1 || a.z > 1) continue
      const ppu = height / (2 * Math.max(dist, 1) * tanHalf)
      const r = Math.max(5, Math.min(90, (n.rack ? 0.7 : 0.9) * ppu))
      const x = (a.x + 1) / 2 * width
      const yTop = (1 - a.y) / 2 * height
      const yBottom = (1 - b.y) / 2 * height
      out.push({ x: x - r, y: yTop, w: 2 * r, h: Math.max(4, yBottom - yTop + r * 0.35) })
    }
    return out
  }

  /** Screen boxes of the room names, which labels keep clear of. */
  _nameFootprints(width, height) {
    const camera = this.engine.camera
    const tilt = this.names.material.uniforms.uTilt.value
    const v = new THREE.Vector3()
    return (this.nameBoxes || []).map(({ zone, hinge, w, h }) => {
      const s = this.zoneShift[zone]
      // A name runs at an angle across the screen: four short boxes follow it, one long box would block too much.
      return [0, 1, 2, 3].map((part) => {
        const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
        for (const [a, b] of [[part, 0.15], [part + 1, 0.15], [part, 0.82], [part + 1, 0.82]]) {
          v.set(hinge[0] + (a / 4) * w + s.x, hinge[1] + b * h * Math.cos(tilt), hinge[2] - b * h * Math.sin(tilt) + s.y).project(camera)
          const x = (v.x + 1) / 2 * width
          const y = (1 - v.y) / 2 * height
          box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y)
        }
        return { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 }
      })
    }).flat()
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
    const lens = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / LENS
    const v = new THREE.Vector3()
    const q = new THREE.Vector3()
    // The way on the ground that points down the screen: where a caption hangs under its model, from any angle.
    const e = camera.matrixWorld.elements
    const below = q.set(e[8] - e[4], 0, e[10] - e[6]).normalize().clone()
    const items = []
    for (const obj of [...this.smart]) {
      if (!obj.parent) { this.smart.delete(obj); continue }
      let shown = true
      for (let p = obj.parent; p; p = p.parent) if (!p.visible) { shown = false; break }
      obj.getWorldPosition(v)
      const distance = v.distanceTo(camera.position) * lens
      const reason = shown ? this._labelReason(obj.userData.smart, distance, forecastIds) : null
      obj.visible = Boolean(reason)
      if (!reason) continue
      const info = obj.userData.smart
      if (info.caption) q.set(v.x, this.layout.nodes[info.id]?.position[1] || 0, v.z).addScaledVector(below, info.caption).project(camera)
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
      const item = { key: obj.id, obj, reason, scale, order: info.rank ?? 0, x: (v.x + 1) / 2 * width, y: (1 - v.y) / 2 * height, w: obj.userData.size.w * scale, h: obj.userData.size.h * scale }
      item.home = [item.x, item.y]
      if (info.caption) {
        const edge = (1 - q.y) / 2 * height
        item.x = (q.x + 1) / 2 * width
        item.y = edge + item.h + 2
        item.lift = item.y - item.home[1]
        item.lead = [item.x, edge - (edge - item.home[1]) * 0.35]
      }
      items.push(item)
    }
    const placed = layoutLabels(items, { width, height, mode: this.labelMode, budget: this.labelBudget, obstacles: [...this._obstacles, ...this._hostFootprints(width, height), ...this._nameFootprints(width, height)] })
    let markup = ''
    for (const item of items) {
      const p = placed.get(item.key)
      const el = item.obj.element
      if (!p?.visible) { el.classList.add('is-culled'); continue }
      el.classList.remove('is-culled')
      // Scale about the anchor (the label's bottom centre), then move to the free spot.
      const [hx, hy] = item.home
      el.style.transformOrigin = `${hx.toFixed(1)}px ${hy.toFixed(1)}px`
      el.style.scale = item.scale.toFixed(3)
      el.style.translate = `${(p.dx + item.x - hx).toFixed(1)}px ${(p.dy + item.y - hy).toFixed(1)}px`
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
    const mats = this.models ? [this.models.material, ...this.models.individual.map((m) => m.material), this.roomMaterial, ...Object.values(this.gates).map((g) => g.mesh.material)] : []
    for (const m of mats) {
      const base = m?.userData.base
      if (!base) continue
      if (m.isMeshPhongMaterial) m.specular.copy(view === 'diffuse-only' ? new THREE.Color(0, 0, 0) : base.specular)
      if (m.isMeshStandardMaterial) {
        m.metalness = view === 'diffuse-only' || view === 'specular-only' ? 0 : base.metalness
        m.roughness = view === 'diffuse-only' ? 1 : view === 'specular-only' ? 0.22 : base.roughness
        m.envMapIntensity = view === 'diffuse-only' ? 0 : base.envMapIntensity
      }
      m.color.copy(view === 'specular-only' ? new THREE.Color(0, 0, 0) : base.color)
      m.needsUpdate = true
    }
    const directOn = view !== 'ambient-only'
    this.keyLight.visible = directOn
    this.rimLight.visible = directOn
    this.breachLights.forEach((l) => { l.visible = directOn })
    this.ambient.intensity = view === 'ambient-only' ? this.theme.hemisphere * 2 : view === 'specular-only' ? 0 : this.theme.hemisphere
    this.engine.scene.environment = view === 'diffuse-only' || view === 'ambient-only' ? null : this.envMap
    if (this.session) this.sync(this.session)
  }

  setShowBounds(on) {
    this.showBounds = on
    this.boundsLines?.removeFromParent()
    this.boundsLines?.geometry.dispose()
    this.boundsLines?.material.dispose()
    this.boundsLines = null
    if (!on || !this.models) return
    const verts = []
    const box = new THREE.Box3()
    for (const e of Object.values(this.models.entries)) {
      if (e.kind !== 'host') continue
      box.copy(e.mesh.geometry.boundingBox).translate(new THREE.Vector3(...e.position))
      const { min, max } = box
      const c = [[min.x, min.y, min.z], [max.x, min.y, min.z], [max.x, max.y, min.z], [min.x, max.y, min.z], [min.x, min.y, max.z], [max.x, min.y, max.z], [max.x, max.y, max.z], [min.x, max.y, max.z]]
      const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
      for (const [a, b] of edges) verts.push(...c[a], ...c[b])
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    this.boundsLines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: this.colors.detected, toneMapped: false }))
    this.boundsLines.name = 'bounding-volumes'
    this.dynamic.add(this.boundsLines)
  }

  /** Model matrix of the selected host for the live MVP readout. */
  modelMatrixOf(id) {
    const m = this.models?.matrixOf(id)
    if (m) return m
    const n = this.layout?.nodes[id]
    return n ? new THREE.Matrix4().makeTranslation(...n.position) : null
  }

  // ---------- frame ----------
  update(dt, time) {
    this.time = time
    const still = this.engine.reducedMotion
    // With reduced motion the models' clock stands still: nothing blinks, spins or scrolls.
    if (!still) this.shared.uTime.value = time
    this.cables?.update(still ? 0.35 : time)
    this.sky.material.uniforms.uTime.value = time
    if (this.ground?.material?.uniforms?.uTime) this.ground.material.uniforms.uTime.value = time
    for (const item of this.persistent.values()) item?.update?.(dt, time)
    this.effects.update(dt)
    this.particles.update(dt)
    this._updateView(dt)
    this._updateGates(dt, time)
    this._updatePin(dt)
    if (this.arcs) {
      const reveal = still ? 1 : Math.min(1, (time - (this.forecastBorn || 0)) / 0.9)
      for (const { arc, head } of this.arcs) {
        arc.material.uniforms.uTime.value = still ? 0 : time
        arc.material.uniforms.uReveal.value = reveal
        head.visible = reveal >= 0.98
      }
    }
    this._lodTimer += dt
    if (this._lodTimer > 0.25) { this._lodTimer = 0; this._updateLod() }
    this._updateHeat()
  }

  /**
   * Things that depend on where the camera is: walls in the way sink, signs and names turn toward it. From straight
   * above every wall is low, like a floor plan; standing walls would cover the room names.
   */
  _updateView(dt) {
    if (!this.layout) return
    const f = this.engine.camera.getWorldDirection(this._dir ||= new THREE.Vector3())
    const flat = Math.hypot(f.x, f.z)
    const k = this.engine.reducedMotion ? 1 : 1 - Math.exp(-dt * 7)
    for (const { index, normal } of Object.values(WALLS)) {
      // Positive when we look at the outside of this wall, so it stands between us and the room.
      const facing = flat > 0.3 ? -(f.x * normal[0] + f.z * normal[1]) / flat : 1
      const to = facing > 0.1 ? 0 : 1
      this.walls[index] += (to - this.walls[index]) * k
    }
    const yaw = Math.atan2(-f.x, -f.z)
    for (const layer of Object.values(this.marks)) layer.face(yaw)
    if (this.names) this.names.material.uniforms.uTilt.value = Math.asin(Math.min(1, Math.max(0, -f.y)))
  }

  _updateGates(dt, time) {
    for (const [id, gate] of Object.entries(this.gates)) {
      const down = gate.closed || time < gate.until
      const to = down ? 1 : 0.07
      const y = gate.mesh.scale.y
      if (Math.abs(y - to) > 0.001) {
        gate.mesh.scale.y = this.engine.reducedMotion ? to : y + (to - y) * (1 - Math.exp(-dt * (down ? 14 : 5)))
        this.engine.touchShadows()
      }
      if (gate.down !== down) {
        gate.down = down
        const item = this.infraById[id]
        const [color, state] = this._infraLook(item)
        this.models.look(id, down ? this.colors.defended : color, state)
      }
    }
  }

  _updatePin(dt) {
    const { at, target } = this.pin || {}
    if (!at || !target) return
    const d = Math.hypot(target[0] - at[0], target[1] - at[1], target[2] - at[2])
    if (d < 0.004) return
    const k = this.engine.reducedMotion ? 1 : 1 - Math.pow(0.03, dt)
    for (let i = 0; i < 3; i += 1) at[i] += (target[i] - at[i]) * k
    this.marks.pin.set([{ id: 'attacker', x: at[0], y: at[1], z: at[2], scale: this.pin.scale }])
  }

  _updateLod() {
    if (!this.models) return
    const changed = this.models.updateLod(this.engine.camera.position, this.engine.quality.lodNear)
    this.lodCounts = this.models.counts()
    if (changed) this.engine.touchShadows()
    if (changed && this.debugView === 'lod' && this.session) this.sync(this.session)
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
        list.push([s.x / w, 1 - s.y / h, Math.min(0.16, 5 / Math.max(dist, 1))])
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
    this.ground?.removeFromParent()
    this.ground?.dispose?.()
    this.root.removeFromParent()
  }
}

/** Target ring: four arcs with a tick between them, in the x/y plane. */
function targetRing(radius, width) {
  const parts = []
  for (let i = 0; i < 4; i += 1) {
    parts.push(new THREE.RingGeometry(radius - width, radius + width, 20, 1, (i * Math.PI) / 2 + 0.2, Math.PI / 2 - 0.4))
    parts.push(new THREE.PlaneGeometry(width * 1.8, radius * 0.3).translate(0, radius, 0).rotateZ((i * Math.PI) / 2))
  }
  const out = mergeGeometries(parts, false)
  parts.forEach((g) => g.dispose())
  return out
}

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}
