// 3D Stego Lab: cover and stego images as height fields (height = luma), the changed-pixel mask as a glowing
// overlay, the 8 bit-planes as a stacked volume with a selected plane, and the extraction byte stream.
// All pixels come from the PNGs the server returns (/api/x/lab/stego/*); bit-planes are computed from them here.
import * as THREE from 'three'
import { glowBlending } from '../engine/sceneTheme.js'
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { KIND } from '../engine/particles.js'

export const STEGO_ORIGIN = [0, 150, 120]

export function decodePng(base64) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0)
      resolve({ width: img.width, height: img.height, data: ctx.getImageData(0, 0, img.width, img.height).data, img })
    }
    img.onerror = () => reject(new Error('Could not decode the PNG.'))
    img.src = `data:image/png;base64,${base64}`
  })
}

/** Bit-plane k of an RGBA buffer: 1 where any of R, G, B has bit k set. Pure; unit tested. */
export function bitPlane(data, width, height, k) {
  const out = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i += 1) {
    const r = (data[i * 4] >> k) & 1
    const g = (data[i * 4 + 1] >> k) & 1
    const b = (data[i * 4 + 2] >> k) & 1
    out[i] = r | g | b
  }
  return out
}

/** Positions where two RGBA buffers differ in plane k (the LSB changes for k = 0). */
export function planeDiff(a, b, width, height, k = 0) {
  const out = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i += 1) {
    let d = 0
    for (let ch = 0; ch < 3; ch += 1) d |= ((a[i * 4 + ch] >> k) & 1) ^ ((b[i * 4 + ch] >> k) & 1)
    out[i] = d
  }
  return out
}

function planeTexture(bits, width, height, onColor, offColor) {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i += 1) {
    const c = bits[i] ? onColor : offColor
    data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = bits[i] ? 255 : c[3]
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat)
  tex.flipY = true
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

const toBytes = (color) => {
  const c = color.clone().convertLinearToSRGB()
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), 30]
}

export class StegoStage {
  constructor(world) {
    this.world = world
    this.engine = world.engine
    this.colors = world.colors
    this.group = new THREE.Group()
    this.group.name = 'stego-stage'
    this.group.position.set(...STEGO_ORIGIN)
    this.group.visible = false
    this.engine.scene.add(this.group)
    this.surfaces = []
    this.planes = []
    this.labels = []
    this.plane = 0
    this.stream = null
    const c = this.colors
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(26, 27, 0.6, 72), new THREE.MeshStandardMaterial({ color: c.ground.clone().lerp(c.predicted, 0.06).multiplyScalar(this.world.light ? 1 : 2), metalness: 0.7, roughness: 0.35 }))
    deck.position.y = -0.3
    deck.name = 'stego-deck'
    const rim = new THREE.Mesh(new THREE.TorusGeometry(26.6, 0.12, 8, 96), new THREE.MeshBasicMaterial({ color: c.predicted, toneMapped: false }))
    rim.rotation.x = Math.PI / 2
    this.group.add(deck, rim)
    this.capacityBack = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8, 0.8), new THREE.MeshStandardMaterial({ color: c.hostBody, transparent: true, opacity: 0.35 }))
    this.capacityBack.position.set(16, 4, -6)
    this.capacityFill = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1, 0.7), new THREE.MeshStandardMaterial({ color: c.encrypted, emissive: c.encrypted, emissiveIntensity: 1.2 }))
    this.capacityFill.geometry.translate(0, 0.5, 0)
    this.capacityFill.position.set(16, 0, -6)
    this.capacityFill.scale.y = 0.001
    this.group.add(this.capacityBack, this.capacityFill)
    this.capLabel = this._label('<b>Capacity</b><span>—</span>')
    this.capLabel.position.set(16, 9.2, -6)
    this.group.add(this.capLabel)
    this.streamLabel = this._label('<b>Extraction</b><span>run Extract to read the hidden bytes</span>', 'rng-label rng-label-lab rng-label-step')
    this.streamLabel.position.set(0, 13.5, 0)
    this.group.add(this.streamLabel)
    const light = new THREE.PointLight(c.predicted, 30, 40, 1.4)
    light.position.set(0, 14, 6)
    this.group.add(light)
  }

  _label(html, className = 'rng-label rng-label-lab') {
    const el = document.createElement('div')
    el.className = className
    el.innerHTML = html
    const obj = new CSS2DObject(el)
    obj.center.set(0.5, 1)
    this.labels.push(obj)
    return obj
  }

  show(on) { this.group.visible = on }

  _clearSurfaces() {
    for (const o of [...this.surfaces, ...this.planes]) {
      o.removeFromParent()
      o.traverse((x) => { if (x.isCSS2DObject) x.element.remove(); x.geometry?.dispose(); if (x.material) { x.material.map?.dispose(); x.material.alphaMap?.dispose(); x.material.dispose() } })
    }
    this.surfaces = []
    this.planes = []
  }

  _heightField(image, x, title, size = 11, heightScale = 2.4) {
    const { width, height, data, img } = image
    const geo = new THREE.PlaneGeometry(size, size * (height / width), width - 1, height - 1)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position
    for (let i = 0; i < pos.count; i += 1) {
      const luma = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255
      pos.setY(i, luma * heightScale)
    }
    geo.computeVertexNormals()
    const tex = new THREE.Texture(img)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.generateMipmaps = false
    tex.needsUpdate = true
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }))
    mesh.position.set(x, 0.2, 0)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = `height-field-${title}`
    const label = this._label(`<b>${title}</b><span>${width}×${height} · height = luma</span>`)
    label.position.set(0, 4.2, size / 2 + 0.6)
    mesh.add(label)
    this.group.add(mesh)
    this.surfaces.push(mesh)
    return mesh
  }

  async setEmbed(result) {
    this.result = result
    this._clearSurfaces()
    const [cover, stego, mask] = await Promise.all([decodePng(result.cover_png), decodePng(result.stego_png), decodePng(result.mask_png)])
    this.cover = cover
    this.stego = stego
    this._heightField(cover, -13, 'Cover')
    const stegoMesh = this._heightField(stego, 13, 'Stego')
    // Changed-pixel mask as a glowing, slightly raised overlay above the stego surface.
    const maskTex = new THREE.Texture(mask.img)
    maskTex.magFilter = THREE.NearestFilter
    maskTex.minFilter = THREE.NearestFilter
    maskTex.generateMipmaps = false
    maskTex.needsUpdate = true
    const overlay = new THREE.Mesh(new THREE.PlaneGeometry(11, 11 * (mask.height / mask.width)), new THREE.MeshBasicMaterial({ color: this.colors.happened, alphaMap: maskTex, transparent: true, blending: glowBlending(), depthWrite: false, toneMapped: false }))
    overlay.rotation.x = -Math.PI / 2
    overlay.position.set(0, 3.0, 0)
    overlay.name = 'changed-pixels-overlay'
    stegoMesh.add(overlay)
    this.overlay = overlay
    // Bit-plane volume: 8 stacked planes computed from the stego image; plane 0 also marks LSB flips.
    const on = toBytes(this.colors.predicted)
    const off = toBytes(this.colors.hostBody)
    const diff = planeDiff(cover.data, stego.data, stego.width, stego.height, 0)
    for (let k = 0; k < 8; k += 1) {
      const bits = bitPlane(stego.data, stego.width, stego.height, k)
      const tex = planeTexture(bits, stego.width, stego.height, on, off)
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(8, 8 * (stego.height / stego.width)), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }))
      plane.rotation.x = -Math.PI / 2
      plane.position.set(0, 1.2 + k * 1.05, 0)
      plane.name = `bit-plane-${k}`
      plane.userData.plane = k
      if (k === 0) {
        const diffTex = planeTexture(diff, stego.width, stego.height, toBytes(this.colors.happened), [0, 0, 0, 0])
        const marks = new THREE.Mesh(plane.geometry.clone(), new THREE.MeshBasicMaterial({ map: diffTex, transparent: true, depthWrite: false, toneMapped: false, blending: glowBlending() }))
        marks.position.z = 0.01
        marks.name = 'lsb-flips'
        plane.add(marks)
      }
      this.group.add(plane)
      this.planes.push(plane)
    }
    const lp = this._label('<b>Bit-planes 0–7</b><span>plane 0 = least significant</span>')
    lp.position.set(0, 10.4, 4.6)
    this.group.add(lp)
    this.planes.push(lp)
    this.setPlane(this.plane)
    const cap = result.capacity
    this.capacityFill.scale.y = Math.max(0.001, 8 * cap.utilisation)
    this.capLabel.element.innerHTML = `<b>Capacity ${(cap.utilisation * 100).toFixed(1)}%</b><span>${cap.used_bytes} / ${cap.bytes} bytes</span>`
  }

  setPlane(k) {
    this.plane = k
    this.planes.forEach((p) => {
      if (!p.isMesh) return
      const active = p.userData.plane === k
      p.material.opacity = active ? 0.95 : 0.1
      p.scale.setScalar(active ? 1.12 : 1)
    })
  }

  /** Particles rise from the stego surface into the byte column; a wrong key shatters them red. */
  extract(result) {
    const ok = Boolean(result?.ok)
    const origin = this.group.position
    const points = []
    for (let i = 0; i < 24; i += 1) points.push([origin.x + 13 - i * 0.5, origin.y + 2 + i * 0.45, origin.z])
    this.world.particles.stream(points, { count: 80, duration: 1.6, life: 0.6, size: 0.35, kind: ok ? KIND.lock : KIND.shard })
    if (!ok) this.world.particles.burst([origin.x, origin.y + 12, origin.z], { count: 70, speed: 4, kind: KIND.shard })
    const header = (result?.steps || []).find((s) => s.bytes)?.bytes || ''
    const text = ok ? String(result.message || '').slice(0, 64) : `${result?.stage || 'authenticate'} failed: ${result?.error || 'wrong passphrase'}`
    this.streamLabel.element.innerHTML = `<b>${ok ? 'Recovered' : 'Rejected'}</b><span>header ${escape(header.slice(0, 16))} · ${escape(text)}</span>`
    this.streamLabel.element.classList.toggle('is-bad', !ok)
  }

  update(dt, time) {
    if (!this.group.visible) return
    if (this.overlay) this.overlay.material.opacity = 0.55 + 0.45 * Math.sin(time * 3)
  }

  dispose() {
    this._clearSurfaces()
    this.labels.forEach((l) => l.element.remove())
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose() })
    this.group.removeFromParent()
  }
}

function escape(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}
