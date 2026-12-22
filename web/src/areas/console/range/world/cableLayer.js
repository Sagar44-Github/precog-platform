// The cables between devices and the data moving through them. All cables are one mesh and all packets another. What a
// link is doing (load, encrypted, tampered, cut, blocked, part of the attack) sits in a small data texture both read,
// so a state change is one texel, not a rebuild. Routes come from world/cables.js.
import * as THREE from 'three'
import { createPath } from '../engine/curves.js'
import { routeLinks } from './cables.js'

const RADIUS = { wan: 0.095, trunk: 0.08, uplink: 0.068, access: 0.042 }
const SAMPLES = 64
/** Link codes in the state texture's green channel. */
export const LINK_CODE = Object.freeze({ normal: 0, cut: 1, encrypted: 2, tampered: 3, blocked: 4 })

/** A tube along a polyline. The ring turns with the line (no twist), so it works for vertical drops too. */
export function sweep(points, radius, sides = 6) {
  const n = points.length
  const position = new Float32Array(n * (sides + 1) * 3)
  const normal = new Float32Array(n * (sides + 1) * 3)
  const along = new Float32Array(n * (sides + 1))
  const p = points.map((q) => new THREE.Vector3(...q))
  const dir = (i) => p[Math.min(n - 1, i + 1)].clone().sub(p[Math.max(0, i - 1)]).normalize()
  let tangent = dir(0)
  let u = new THREE.Vector3(0, 1, 0)
  if (Math.abs(tangent.y) > 0.9) u.set(0, 0, 1)
  u = u.addScaledVector(tangent, -u.dot(tangent)).normalize()
  let length = 0
  for (let i = 0; i < n; i += 1) {
    if (i) length += p[i].distanceTo(p[i - 1])
    const next = dir(i)
    u.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(tangent, next)).normalize()
    tangent = next
    const v = new THREE.Vector3().crossVectors(tangent, u)
    for (let k = 0; k <= sides; k += 1) {
      const a = (k / sides) * Math.PI * 2
      const j = i * (sides + 1) + k
      const nx = u.x * Math.cos(a) + v.x * Math.sin(a)
      const ny = u.y * Math.cos(a) + v.y * Math.sin(a)
      const nz = u.z * Math.cos(a) + v.z * Math.sin(a)
      normal.set([nx, ny, nz], j * 3)
      position.set([p[i].x + nx * radius, p[i].y + ny * radius, p[i].z + nz * radius], j * 3)
      along[j] = length
    }
  }
  const index = []
  for (let i = 0; i < n - 1; i += 1) for (let k = 0; k < sides; k += 1) {
    const a = i * (sides + 1) + k
    index.push(a, a + sides + 1, a + 1, a + 1, a + sides + 1, a + sides + 2)
  }
  return { position, normal, along, index, length }
}

export class CableLayer {
  constructor(parent, links, layout, colors, theme) {
    this.parent = parent
    this.links = links
    this.paths = new Map()
    this.index = new Map()
    this.clock = { value: 0 }
    const routes = routeLinks(links, layout)
    const count = Math.max(1, links.length)
    this.data = new Float32Array(count * 4)
    this.texture = new THREE.DataTexture(this.data, count, 1, THREE.RGBAFormat, THREE.FloatType)
    const samples = new Float32Array(SAMPLES * count * 4)
    const pieces = []
    const packets = []
    links.forEach((link, i) => {
      const points = routes[link.id]
      if (!points) return
      const path = createPath(points, { kind: 'linear', samples: 2 })
      path.points = points
      this.paths.set(link.id, { path, a: link.a, b: link.b, kind: link.kind })
      this.index.set(link.id, i)
      this.data[i * 4] = link.base_load ?? 0.3
      path.sample(SAMPLES).forEach((q, k) => samples.set([q[0], q[1], q[2], path.length], (i * SAMPLES + k) * 4))
      pieces.push({ i, ...sweep(points, RADIUS[link.kind] || 0.05, link.kind === 'access' ? 5 : 7) })
      // More traffic on busier and longer links; both directions.
      const n = Math.max(1, Math.min(link.kind === 'access' ? 3 : 9, Math.round((path.length / 3.4) * (0.5 + (link.base_load ?? 0.3)))))
      for (let k = 0; k < n; k += 1) packets.push([i, (k + ((i * 0.37) % 1)) / n, k % 3 === 2 ? -1 : 1, 1.5 + ((i * 7 + k * 3) % 5) * 0.22])
    })
    this.texture.needsUpdate = true
    this.pathTexture = new THREE.DataTexture(samples, SAMPLES, count, THREE.RGBAFormat, THREE.FloatType)
    this.pathTexture.needsUpdate = true
    if (!pieces.length) return
    this._buildTubes(pieces, colors, theme)
    this._buildPackets(packets, colors, theme)
    this._buildProxy(links)
  }

  _buildTubes(pieces, colors, theme) {
    const total = pieces.reduce((s, q) => s + q.along.length, 0)
    const position = new Float32Array(total * 3)
    const normal = new Float32Array(total * 3)
    const link = new Float32Array(total * 3) // link number, distance along it, its length
    const index = []
    let at = 0
    for (const q of pieces) {
      position.set(q.position, at * 3)
      normal.set(q.normal, at * 3)
      for (let k = 0; k < q.along.length; k += 1) link.set([q.i, q.along[k], q.length], (at + k) * 3)
      for (const v of q.index) index.push(v + at)
      at += q.along.length
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
    geometry.setAttribute('aLink', new THREE.BufferAttribute(link, 3))
    geometry.setIndex(index)
    this.tubes = new THREE.Mesh(geometry, cableMaterial(colors, theme, this.texture, this.clock))
    this.tubes.name = 'cables'
    this.tubes.frustumCulled = false
    this.parent.add(this.tubes)
  }

  _buildPackets(packets, colors, theme) {
    const box = new THREE.BoxGeometry(0.17, 0.12, 0.34)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.index = box.index
    geometry.setAttribute('position', box.attributes.position)
    geometry.setAttribute('normal', box.attributes.normal)
    geometry.setAttribute('aPacket', new THREE.InstancedBufferAttribute(new Float32Array(packets.flat()), 4))
    geometry.instanceCount = packets.length
    this.packets = new THREE.Mesh(geometry, packetMaterial(colors, theme, this.texture, this.pathTexture, this.clock))
    this.packets.name = 'packets'
    this.packets.frustumCulled = false
    this.packetCount = packets.length
    this.parent.add(this.packets)
  }

  /** Thin invisible lines for picking: cheaper to ray-cast than the tubes. */
  _buildProxy(links) {
    const points = []
    const owner = []
    for (const link of links) {
      const p = this.paths.get(link.id)?.path.points
      if (!p) continue
      for (let i = 0; i < p.length - 1; i += 1) { points.push(...p[i], ...p[i + 1]); owner.push(link.id) }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    this.proxy = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ visible: false }))
    this.proxy.name = 'link-pick-proxy'
    this.proxy.userData.segmentLinks = owner
    this.parent.add(this.proxy)
  }

  /** One link's looks: load 0..1, code from LINK_CODE, hot = part of the attack, inspected. */
  set(id, { load = 0, code = 0, hot = 0, inspected = 0 }) {
    const i = this.index.get(id)
    if (i === undefined) return
    this.data.set([load, code, hot, inspected], i * 4)
  }

  flush() { this.texture.needsUpdate = true }

  /** Dims the cables while something is being dragged (straight guide lines show the links instead). */
  dim(on) {
    if (this.tubes) this.tubes.material.uniforms.uDim.value = on ? 0.35 : 1
    if (this.packets) this.packets.visible = !on
  }

  update(time) { this.clock.value = time }

  dispose() {
    for (const mesh of [this.tubes, this.packets, this.proxy]) { if (!mesh) continue; mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose() }
    this.texture.dispose()
    this.pathTexture.dispose()
  }
}

const OUTPUT = '#include <tonemapping_fragment>\n#include <colorspace_fragment>'
/** Colour of a link from its state; shared by the cables and the packets. */
const LINK_COLOR = /* glsl */ `
  uniform vec3 uBase; uniform vec3 uHappened; uniform vec3 uDefended; uniform vec3 uEncrypted; uniform vec3 uMuted; uniform float uTime;
  vec3 linkColor(vec4 st) {
    float code = floor(st.g + 0.5);
    vec3 c = uBase;
    if (code > 0.5 && code < 1.5 || code > 3.5) c = uMuted;
    else if (code > 1.5 && code < 2.5) c = uEncrypted;
    else if (code > 2.5 && code < 3.5) c = uHappened * (0.6 + 0.4 * step(0.5, fract(uTime * 6.0)));
    c = mix(c, uHappened, st.b);
    return mix(c, uDefended, st.a * (0.45 + 0.45 * sin(uTime * 4.0)) * (1.0 - st.b));
  }
`
const palette = (colors, clock) => ({
  uTime: clock,
  uBase: { value: colors.conduit.clone() }, uHappened: { value: colors.happened.clone() }, uDefended: { value: colors.defended.clone() },
  uEncrypted: { value: colors.encrypted.clone() }, uMuted: { value: colors.muted.clone() },
})

function cableMaterial(colors, theme, state, clock) {
  return new THREE.ShaderMaterial({
    uniforms: { ...palette(colors, clock), uState: { value: state }, uJacket: { value: colors.hostDark.clone() }, uDim: { value: 1 }, uGain: { value: theme.glow ? 0.62 : 0.86 }, uHotGain: { value: theme.glow ? 1.5 : 1.05 } },
    vertexShader: /* glsl */ `
      attribute vec3 aLink; uniform sampler2D uState; varying vec3 vN; varying vec4 vState; varying vec2 vAlong;
      void main() {
        vState = texelFetch(uState, ivec2(int(aLink.x + 0.5), 0), 0); vAlong = aLink.yz; vN = normal;
        // The attack path is thicker and lies on top of its neighbours.
        vec3 p = position + normal * 0.085 * vState.b; p.y += 0.09 * vState.b;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uJacket; uniform float uDim; uniform float uGain; uniform float uHotGain; varying vec3 vN; varying vec4 vState; varying vec2 vAlong;
      ${LINK_COLOR}
      void main() {
        float code = floor(vState.g + 0.5);
        float middle = abs(vAlong.x - vAlong.y * 0.5);
        if (code > 0.5 && code < 1.5 && middle < min(0.55, vAlong.y * 0.2)) discard;
        vec3 n = normalize(vN);
        float light = 0.62 + 0.38 * clamp(dot(n, vec3(0.42, 0.78, 0.46)), 0.0, 1.0);
        float top = smoothstep(-0.1, 0.45, n.y);
        float run = vState.b * smoothstep(0.55, 1.0, fract(vAlong.x * 0.35 - uTime * 1.6));
        vec3 c = linkColor(vState) * mix(uGain * (0.75 + 0.5 * vState.r), uHotGain * (0.8 + 0.7 * run), vState.b);
        // Bare ends where a cable is cut.
        if (code > 0.5 && code < 1.5 && middle < min(0.75, vAlong.y * 0.26)) c = uHappened * 1.2;
        gl_FragColor = vec4(mix(uJacket, c, top) * light * mix(1.0, uDim, 0.8), 1.0);
        ${OUTPUT}
      }`,
  })
}

function packetMaterial(colors, theme, state, paths, clock) {
  return new THREE.ShaderMaterial({
    uniforms: { ...palette(colors, clock), uState: { value: state }, uPath: { value: paths }, uGain: { value: theme.glow ? 1.25 : 1 }, uLift: { value: theme.glow ? 0.35 : 0.12 } },
    vertexShader: /* glsl */ `
      attribute vec4 aPacket; uniform sampler2D uState; uniform sampler2D uPath; uniform float uTime; varying vec3 vN; varying vec4 vState;
      vec3 at(float s) {
        float x = clamp(s, 0.0, 1.0) * ${(SAMPLES - 1).toFixed(1)}; float i = floor(min(x, ${(SAMPLES - 2).toFixed(1)})); int row = int(aPacket.x + 0.5);
        return mix(texelFetch(uPath, ivec2(int(i), row), 0).xyz, texelFetch(uPath, ivec2(int(i) + 1, row), 0).xyz, x - i);
      }
      void main() {
        int link = int(aPacket.x + 0.5);
        vState = texelFetch(uState, ivec2(link, 0), 0);
        float len = texelFetch(uPath, ivec2(0, link), 0).w; float code = floor(vState.g + 0.5);
        float t = fract(uTime * aPacket.w * (0.7 + vState.r + 0.8 * vState.b) / len + aPacket.y);
        float size = smoothstep(0.0, 0.5 / len, t) * (1.0 - smoothstep(1.0 - 0.5 / len, 1.0, t)) * (1.0 + 0.6 * vState.b);
        float s = t;
        // On a cut or blocked link the data piles up at the break and is lost.
        if (code > 0.5 && code < 1.5 || code > 3.5) s = 0.46 * (1.0 - pow(1.0 - t, 1.8));
        if (aPacket.z < 0.0) s = 1.0 - s;
        vec3 p = at(s); vec3 f = at(s + aPacket.z * 0.012) - at(s - aPacket.z * 0.012);
        f = length(f) > 1e-5 ? normalize(f) : vec3(0.0, 0.0, 1.0);
        vec3 up = abs(f.y) > 0.8 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
        vec3 side = normalize(cross(up, f)); up = cross(f, side);
        vN = side * normal.x + up * normal.y + f * normal.z;
        p += (side * position.x + up * (position.y + 0.07) + f * position.z) * size;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uGain; uniform float uLift; varying vec3 vN; varying vec4 vState;
      ${LINK_COLOR}
      void main() {
        float light = 0.6 + 0.4 * clamp(dot(normalize(vN), vec3(0.42, 0.78, 0.46)), 0.0, 1.0);
        gl_FragColor = vec4(mix(linkColor(vState), vec3(1.0), uLift) * uGain * light, 1.0);
        ${OUTPUT}
      }`,
  })
}
