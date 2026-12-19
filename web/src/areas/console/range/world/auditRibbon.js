// 3D audit timeline: the session's hash-chained events as beads on a B-spline ribbon arching behind the city.
// Bead colour follows who acted (red attacker, violet Precog, teal defender); size marks the chain head.
import * as THREE from 'three'
import { glowBlending } from '../engine/sceneTheme.js'
import { createPath } from '../engine/curves.js'
import { ribbonGeometry } from './effects.js'
import { tone } from '../logic/effects.js'

const MAX_BEADS = 64

export class AuditRibbon {
  constructor(world) {
    this.world = world
    this.group = new THREE.Group()
    this.group.name = 'audit-ribbon'
    world.engine.scene.add(this.group) // outside world.dynamic so a city rebuild keeps it
    this.beads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.32, 1), new THREE.MeshStandardMaterial({ emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.1 }), MAX_BEADS)
    this.beads.name = 'audit-beads'
    this.beads.count = 0
    this.beads.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor;\n#endif')
    }
    this.group.add(this.beads)
    this.events = []
    this.visible = true
  }

  layout(bounds) {
    const y = 9
    const z = bounds.minZ - 9
    const pts = [
      [bounds.minX - 4, y - 2, z + 6], [bounds.minX + (bounds.maxX - bounds.minX) * 0.25, y + 1.5, z],
      [bounds.minX + (bounds.maxX - bounds.minX) * 0.5, y + 3, z - 3], [bounds.minX + (bounds.maxX - bounds.minX) * 0.75, y + 1.5, z],
      [bounds.maxX + 4, y - 2, z + 6],
    ]
    this.path = createPath(pts, { kind: 'bspline', samples: 30 })
    this.band?.removeFromParent()
    this.band?.geometry.dispose()
    this.band?.material.dispose()
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: this.world.colors.conduit.clone() }, uTime: { value: 0 }, uWidth: { value: 0.32 } },
      vertexShader: /* glsl */ `
        attribute vec3 aTangent; attribute float aSide; attribute float aU; uniform float uWidth; varying float vU; varying float vSide;
        void main() { vU = aU; vSide = aSide; vec4 w = modelMatrix * vec4(position, 1.0); vec3 side = normalize(cross(aTangent, normalize(cameraPosition - w.xyz))); w.xyz += side * aSide * uWidth; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime; varying float vU; varying float vSide;
        void main() { float flow = 0.35 + 0.65 * smoothstep(0.7, 1.0, fract(vU * 30.0 - uTime * 0.6)); float edge = 1.0 - abs(vSide);
          gl_FragColor = vec4(uColor * (0.5 + flow), 0.22 * edge + 0.12 * flow);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: glowBlending(), side: THREE.DoubleSide,
    })
    this.band = new THREE.Mesh(ribbonGeometry(this.path, 160), material)
    this.band.name = 'audit-band'
    this.band.frustumCulled = false
    this.group.add(this.band)
    this.setEvents(this.events)
  }

  setEvents(events) {
    this.events = (events || []).filter((e) => e.action !== 'tick').slice(-MAX_BEADS)
    if (!this.path) return
    const n = this.events.length
    const m = new THREE.Matrix4()
    const c = this.world.colors
    this.events.forEach((e, i) => {
      const s = n <= 1 ? 0.5 : 0.04 + (0.92 * i) / (n - 1)
      const p = this.path.point(s)
      const head = i === n - 1
      m.compose(new THREE.Vector3(...p), new THREE.Quaternion(), new THREE.Vector3().setScalar(head ? 1.7 : 1))
      this.beads.setMatrixAt(i, m)
      const t = tone(e)
      const color = t === 'happened' ? c.happened : t === 'predicted' ? c.predicted : t === 'defended' ? c.defended : c.muted
      this.beads.setColorAt(i, color.clone().multiplyScalar(e.result === 'failure' ? 0.5 : 1.4))
    })
    this.beads.count = n
    this.beads.instanceMatrix.needsUpdate = true
    if (this.beads.instanceColor) this.beads.instanceColor.needsUpdate = true
    this.beads.computeBoundingSphere()
  }

  resolve(hit) {
    if (hit.object !== this.beads) return null
    const e = this.events[hit.instanceId]
    return e ? { kind: 'event', id: e.seq } : null
  }

  update(dt, time) {
    if (this.band) this.band.material.uniforms.uTime.value = time
  }

  dispose() {
    this.group.removeFromParent()
    this.beads.geometry.dispose()
    this.beads.material.dispose()
    this.band?.geometry.dispose()
    this.band?.material.dispose()
  }
}
