// Byte tiles: small 3D blocks that show one byte each, as a letter or as two hexadecimal digits. All tiles are two
// draw calls (the blocks and their faces). The characters come from one texture that holds all 256 hexadecimal pairs,
// the printable ASCII letters and, for stages that ask for them, the numbers 0 to 255.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const COLS = 32
const CELL = 64
export const TILE_DEPTH = 0.26

/** Atlas cell of a byte shown as hexadecimal. */
export const hexGlyph = (byte) => byte & 255
/** Atlas cell of a byte shown as a letter; anything unprintable is a dot, and a space stays empty. */
export const charGlyph = (byte) => (byte > 32 && byte < 127 ? 256 + byte - 32 : byte === 32 ? 256 : 352)
/** Atlas cell of a byte shown as a decimal number; only in a TileSet made with { numbers: true }. */
export const numberGlyph = (byte) => 512 + (byte & 255)

function atlas(font, rows) {
  const canvas = document.createElement('canvas')
  canvas.width = COLS * CELL
  canvas.height = rows * CELL
  const g = canvas.getContext('2d')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'white'
  const put = (index, text, size) => {
    g.font = `600 ${size}px ${font}`
    g.fillText(text, (index % COLS) * CELL + CELL / 2, Math.floor(index / COLS) * CELL + CELL / 2 + 2)
  }
  for (let i = 0; i < 256; i += 1) put(i, i.toString(16).padStart(2, '0'), 35)
  for (let i = 33; i < 127; i += 1) put(256 + i - 32, String.fromCharCode(i), 45)
  put(352, '\u00b7', 45)
  if (rows > 16) for (let i = 0; i < 256; i += 1) put(512 + i, String(i), i > 99 ? 31 : 37)
  const texture = new THREE.CanvasTexture(canvas)
  texture.anisotropy = 4
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export class TileSet {
  constructor(scene, count, { numbers = false } = {}) {
    const { colors: c, theme } = scene
    const rows = numbers ? 24 : 16
    this.count = count
    const light = !theme.glow
    // Paper with ink = readable, dark with gold = encrypted, gold with ink = key stream. The surfaces differ in
    // brightness, so the three kinds read without colour.
    const ink = c.screen.clone()
    this.looks = {
      plain: [light ? c.hostPaper.clone() : c.hostPaper.clone().multiplyScalar(1.25), ink],
      cipher: [c.hostDark.clone().multiplyScalar(light ? 1 : 1.5), c.encrypted.clone().multiplyScalar(light ? 1.9 : 1.05)],
      key: [c.encrypted.clone().multiplyScalar(light ? 1.25 : 0.42), ink],
      bad: [c.happened.clone().multiplyScalar(light ? 1 : 0.42), c.hostPaper.clone().multiplyScalar(light ? 1 : 1.9)],
      good: [c.defended.clone().multiplyScalar(light ? 1 : 0.75), ink],
      hot: [c.conduit.clone().multiplyScalar(light ? 1 : 0.85), light ? c.hostPaper.clone() : ink],
    }
    const body = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, TILE_DEPTH, 2, 0.09), new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.05, envMapIntensity: theme.host.envMapIntensity }), count)
    body.name = 'byte-tiles'
    body.castShadow = body.receiveShadow = true
    this.map = atlas(getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace', rows)
    const faceGeometry = new THREE.PlaneGeometry(0.94, 0.94)
    this.glyphs = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage)
    faceGeometry.setAttribute('aGlyph', this.glyphs)
    const faceMaterial = new THREE.MeshBasicMaterial({ map: this.map, transparent: true, depthWrite: false })
    faceMaterial.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlyph;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n vMapUv = (vec2(mod(aGlyph, ${COLS}.0), ${rows - 1}.0 - floor(aGlyph / ${COLS}.0)) + vMapUv) / vec2(${COLS}.0, ${rows}.0);`)
    }
    const face = new THREE.InstancedMesh(faceGeometry, faceMaterial, count)
    face.name = 'byte-tile-faces'
    face.renderOrder = 2
    for (const mesh of [body, face]) {
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      for (let i = 0; i < count; i += 1) mesh.setColorAt(i, ink)
      scene.root.add(mesh)
    }
    this.body = body
    this.face = face
    this._m = new THREE.Matrix4()
    this._f = new THREE.Matrix4().makeTranslation(0, 0, TILE_DEPTH / 2 + 0.004)
    this._o = new THREE.Object3D()
    this._c = new THREE.Color()
    this.clear()
  }

  clear() { for (let i = 0; i < this.count; i += 1) this.set(i, null) }

  /**
   * Places tile i, or hides it (null). glyph: atlas cell. look: a name from `looks`, or [block, sign] colours. flip: { to, look, k } turns the
   * tile over (k 0 to 1) and shows the new face on the other side.
   */
  set(i, tile) {
    const o = this._o
    if (!tile || !(tile.s > 0.001)) {
      this._m.makeScale(0, 0, 0)
      this.body.setMatrixAt(i, this._m)
      this.face.setMatrixAt(i, this._m)
      return
    }
    let { glyph, look } = tile
    let rx = tile.rx || 0
    if (tile.flip && tile.flip.k > 0) {
      const k = tile.flip.k
      if (k >= 0.5) { glyph = tile.flip.to; look = tile.flip.look }
      rx += k < 0.5 ? k * Math.PI : (k - 1) * Math.PI
    }
    o.position.set(tile.x, tile.y, tile.z)
    o.rotation.set(rx, tile.ry || 0, tile.rz || 0)
    o.scale.setScalar(tile.s)
    o.updateMatrix()
    this.body.setMatrixAt(i, o.matrix)
    this.face.setMatrixAt(i, this._m.multiplyMatrices(o.matrix, this._f))
    const [back, front] = this.looks[look] || look
    const light = tile.light ?? 1
    this.body.setColorAt(i, this._c.copy(back).multiplyScalar(light))
    this.face.setColorAt(i, this._c.copy(front).multiplyScalar(light))
    this.glyphs.array[i] = glyph
  }

  commit() {
    for (const mesh of [this.body, this.face]) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor.needsUpdate = true
    }
    this.glyphs.needsUpdate = true
  }
}
