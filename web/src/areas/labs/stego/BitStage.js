// How a message gets into a picture, in 3D: the picture, its pixels, their numbers, the bits of those numbers, the first
// letter of the message, and the swap. Every pixel, number and bit is a real one of this picture and this message.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { floorGeometry, frameGeometry } from '../stage/props.js'
import { LabScene, lerp, mix3, pulse, seg } from '../stage/LabScene.js'
import { charGlyph, numberGlyph, TileSet } from '../stage/tiles.js'
import { bitsOf } from './logic.js'
import { FIRST_PIXEL } from './howSteps.js'

const DURATION = [5, 4.6, 4.6, 4.2, 6.6, 5.2]
const COLS = 12 // the piece of the picture that is enlarged
const ROWS = 8
const PIECE = { x: 3.75, y: 2.72, z: 0.3, pitch: 0.47, size: 0.445 }
const GROUPS = [-4.95, 0, 4.95] // the three pixels that carry the first letter
const LINES = [3.0, 2.38, 1.76] // red, green, blue
const NUMBER = -1.93
const BIT = { from: -1.27, pitch: 0.49, size: 0.455 }
const LETTER = { y: 5.22, x: -2.2, pitch: 0.66, size: 0.6 }
const PHOTO = { width: 5.7, height: 3.7, y: 2.75 }
const FLYING = 81 // tiles 0 to 71 are the bits, 72 to 80 the numbers, then the letter's bits, the letter and its number

/** Blocks in the exact colours of the pixels: mostly their own light, with a little shading so they look solid. */
class PixelSet {
  constructor(scene, count) {
    const [own, lit] = scene.theme.glow ? [0.44, 0.17] : [0.7, 0.34] // the dark theme makes bright things glow
    const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0, envMapIntensity: 0.25 })
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb * ${own};\n diffuseColor.rgb *= ${lit};`)
    }
    this.mesh = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 0.55, 2, 0.05), material, count)
    this.mesh.name = 'pixels'
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this._o = new THREE.Object3D()
    this._c = new THREE.Color()
    for (let i = 0; i < count; i += 1) this.set(i, null)
    scene.root.add(this.mesh)
  }

  set(i, pixel) {
    const o = this._o
    o.scale.setScalar(pixel && pixel.s > 0.001 ? pixel.s : 0)
    if (pixel) { o.position.set(...pixel.at); o.rotation.y = pixel.ry || 0 }
    o.updateMatrix()
    this.mesh.setMatrixAt(i, o.matrix)
    this.mesh.setColorAt(i, pixel ? this._c.setRGB(pixel.rgb[0] / 255, pixel.rgb[1] / 255, pixel.rgb[2] / 255, THREE.SRGBColorSpace) : this._c)
  }

  commit() { this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true }
}

export class BitStage extends LabScene {
  constructor(container, options) {
    super(container, options)
    const c = this.colors
    this.model(floorGeometry(18.5, 6.6), c.conduit)
    this.pixels = new PixelSet(this, COLS * ROWS)
    this.tiles = new TileSet(this, FLYING + 10, { numbers: true })
    this.ink = [c.screen.clone(), c.hostPaper.clone().multiplyScalar(this.theme.glow ? 1.6 : 1)]
    this.photos = [-1, 1].map(() => {
      const group = new THREE.Group()
      const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial())
      picture.material.color.setScalar(this.theme.glow ? 0.62 : 1)
      group.add(picture)
      this.root.add(group)
      return { group, picture, frame: null }
    })
    const line = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3))
    this.rays = new THREE.LineSegments(line, new THREE.LineBasicMaterial({ color: c.conduit, transparent: true, depthWrite: false }))
    this.rays.frustumCulled = false
    const outline = new THREE.Shape([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([x, y]) => new THREE.Vector2(x, y)))
    outline.holes.push(new THREE.Path([[-0.36, -0.36], [-0.36, 0.36], [0.36, 0.36], [0.36, -0.36]].map(([x, y]) => new THREE.Vector2(x, y))))
    this.spot = new THREE.Mesh(new THREE.ShapeGeometry(outline), new THREE.MeshBasicMaterial({ color: c.conduit }))
    this.changed = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: c.happened.clone().multiplyScalar(this.theme.glow ? 1.3 : 1), transparent: true, depthWrite: false }))
    this.changed.position.z = 0.03
    this.photos[1].group.add(this.changed)
    this.root.add(this.rays, this.spot)
    this.tags = {
      left: this.label('Before'), right: this.label('After'), piece: this.label(['Enlarged', `${COLS} by ${ROWS} pixels`]),
      first: this.label('counts for 128', 'is-quiet'), last: this.label('counts for 1', 'is-quiet'), letter: this.label('First letter', 'is-quiet'),
      place: this.label('The message is here', 'is-quiet'), sum: this.label('Changed'), pixels: GROUPS.map((_, i) => this.label(`Pixel ${FIRST_PIXEL + i}`, 'is-quiet')),
    }
    this.tags.place.center.set(0, 0)
    this.goto(0, { instant: true })
  }

  /**
   * All exact values from the server. piece and row: squares of pixels, { size, before, after }: a colourful part of the
   * picture, around `spot`, and the start of its first row, where the letter's three pixels begin at `column`.
   * code: the letter's byte. first: which of the nine numbers holds its first bit. share: message length in rows.
   */
  setExample({ piece, spot, row, column, code, first, before, after, changes, width, height, share }) {
    const at = (cut, r, c, side) => cut[side].slice((r * cut.size + c) * 3, (r * cut.size + c) * 3 + 3)
    this.data = {
      cells: Array.from({ length: COLS * ROWS }, (_, i) => at(piece, Math.floor(i / COLS), i % COLS, 'before')),
      spot, column, code, first, bits: [...bitsOf(code)].map(Number), share, size: [width, height],
      old: [0, 1, 2].flatMap((p) => at(row, 0, column + p, 'before')),
      now: [0, 1, 2].flatMap((p) => at(row, 0, column + p, 'after')),
    }
    const scale = Math.min(PHOTO.width / width, PHOTO.height / height)
    this.photo = [width * scale, height * scale]
    this.photos.forEach((p, i) => {
      if (p.frame) { p.group.remove(p.frame); p.frame.geometry.dispose(); p.frame.material.dispose() }
      p.frame = this.model(frameGeometry(this.photo[0] + 0.12, this.photo[1] + 0.12, 0.14, this.theme.glow ? 0.5 : 1), this.colors.conduit, { parent: p.group })
      p.picture.scale.set(this.photo[0], this.photo[1], 1)
      p.picture.position.z = 0.02
      this._load(p.picture.material, [before, after][i])
    })
    this.changed.scale.copy(this.photos[1].picture.scale)
    this._load(this.changed.material, changes)
  }

  _load(material, source) {
    if (material.userData.source === source) return
    material.userData.source = source
    new THREE.TextureLoader().load(source, (texture) => {
      if (this.engine.disposed || material.userData.source !== source) { texture.dispose(); return }
      texture.colorSpace = THREE.SRGBColorSpace
      material.map?.dispose()
      material.map = texture
      material.needsUpdate = true
    })
  }

  duration(step) { return DURATION[step] }

  viewFor(step) {
    return [
      { target: [-0.1, 2.7, 0], width: 14.6, height: 5.9, pitch: 0.1, yaw: 0.05 },
      { target: [0, 3.05, 0.3], width: 15, height: 5.1, pitch: 0.08 },
      { target: [0, 3.0, 0.3], width: 16.6, height: 5.2, pitch: 0.07 },
      { target: [0, 3.4, 0.3], width: 16.6, height: 5.5, pitch: 0.07 },
      { target: [0, 3.4, 0.3], width: 16.6, height: 5.5, pitch: 0.07 },
      { target: [0, 2.75, 0], width: 14.4, height: 5.9, pitch: 0.1, yaw: -0.03 },
    ][step]
  }

  _cell(i) { return [PIECE.x + ((i % COLS) - (COLS - 1) / 2) * PIECE.pitch, PIECE.y + ((ROWS - 1) / 2 - Math.floor(i / COLS)) * PIECE.pitch, PIECE.z] }

  _bit(row, j) { return [GROUPS[Math.floor(row / 3)] + BIT.from + j * BIT.pitch, LINES[row % 3], 0.6] }

  _number(row) { return [GROUPS[Math.floor(row / 3)] + NUMBER, LINES[row % 3], 0.6] }

  /** A number's tile in its own colour: 174 of red is a red of that strength. */
  _lookOf(row, value) {
    const rgb = [0, 0, 0]
    rgb[row % 3] = value / 255
    const back = new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace)
    return [back.multiplyScalar(this.theme.glow ? 1.1 : 1.35), this.ink[row % 3 === 1 && value > 120 ? 0 : 1]]
  }

  _photo(i, x, k, turn) {
    const { group } = this.photos[i]
    this.grow(group, k)
    group.position.set(x, PHOTO.y, -0.5)
    group.rotation.y = turn
  }

  /** The point of photo i that shows this column and row. */
  _onPhoto(i, col, row) {
    const [w, h] = this.photo
    const p = new THREE.Vector3(((col + 0.5) / this.data.size[0] - 0.5) * w, (0.5 - (row + 0.5) / this.data.size[1]) * h, 0.08)
    return this.photos[i].group.localToWorld(p).toArray()
  }

  _hideAll() {
    this.tiles.clear()
    for (let i = 0; i < COLS * ROWS; i += 1) this.pixels.set(i, null)
    this.rays.visible = this.spot.visible = this.changed.visible = false
    for (const p of this.photos) p.group.visible = false
    for (const tag of Object.values(this.tags).flat()) tag.visible = false
  }

  _tag(tag, at, k = 1) {
    tag.visible = k > 0.5
    tag.position.set(...at)
  }

  pose(step, t) {
    this._hideAll()
    if (this.data) [this._pixels, this._numbers, this._bits, this._bits, this._bits, this._result][step].call(this, t, step)
    this.pixels.commit()
    this.tiles.commit()
  }

  _pixels(t) {
    const { cells, size, spot } = this.data
    this._photo(0, -4, 1, 0.12)
    this.photos[0].group.updateMatrixWorld()
    this._tag(this.tags.left, [-4, PHOTO.y + this.photo[1] / 2 + 0.3, -0.4])
    this.tags.left.userData.set('The picture', `${size[0]} by ${size[1]} pixels`)
    const from = this._onPhoto(0, spot[0] + COLS / 2, spot[1] + ROWS / 2)
    const k = seg(t, 0.5, 0.6)
    this.spot.visible = k > 0
    this.spot.position.set(...from)
    this.spot.rotation.y = 0.12
    this.spot.scale.setScalar(Math.max(0.3, (COLS / size[0]) * this.photo[0]) * lerp(3, 1, k))
    cells.forEach((rgb, i) => {
      const go = seg(t, 1.1 + (i % COLS) * 0.05 + Math.floor(i / COLS) * 0.04, 1.1)
      this.pixels.set(i, { at: mix3(from, this._cell(i), go), s: lerp(0.02, PIECE.size, go), rgb })
    })
    const open = seg(t, 1.1, 1.6)
    this.rays.visible = open > 0.01
    this.rays.material.opacity = 0.55 * open
    const edge = PIECE.x - (COLS / 2) * PIECE.pitch
    const high = (ROWS / 2) * PIECE.pitch
    const points = [from, mix3(from, [edge, PIECE.y + high, PIECE.z], open), from, mix3(from, [edge, PIECE.y - high, PIECE.z], open)].flat()
    this.rays.geometry.attributes.position.array.set(points)
    this.rays.geometry.attributes.position.needsUpdate = true
    this._tag(this.tags.piece, [PIECE.x, PIECE.y + high + 0.3, PIECE.z], seg(t, 2.2, 0.5))
  }

  _groupPixel(p, s, rgb) { this.pixels.set(p, { at: [GROUPS[p], 4.12, 0.6], s, rgb, ry: this.reducedMotion ? 0 : Math.sin(this.engine.time * 0.8 + p) * 0.14 }) }

  _numbers(t) {
    const { cells, column, old } = this.data
    const leave = 1 - seg(t, 0, 0.6)
    this._photo(0, -4, 1 - seg(t, 1.0, 0.6), 0.12)
    this.photos[0].group.updateMatrixWorld()
    cells.forEach((rgb, i) => { if (i > 2) this.pixels.set(i, { at: this._cell(i), s: PIECE.size * leave, rgb }) })
    for (let p = 0; p < 3; p += 1) { // the first pixels of the message come out of the top left corner of the picture
      const go = seg(t, 0.3 + p * 0.18, 1.1)
      const at = mix3(this._onPhoto(0, 16 + column + p, 0), [GROUPS[p], 4.12, 0.6], go)
      at[2] += Math.sin(go * Math.PI) * 1.2
      this.pixels.set(p, { at, s: lerp(0.04, 0.95, go), rgb: old.slice(p * 3, p * 3 + 3) })
      this._tag(this.tags.pixels[p], [GROUPS[p], 4.78, 0.6], seg(t, 1.3 + p * 0.18, 0.4))
    }
    old.forEach((value, row) => {
      const go = seg(t, 1.7 + Math.floor(row / 3) * 0.25 + (row % 3) * 0.2, 0.7)
      const [x, y, z] = mix3([GROUPS[Math.floor(row / 3)], 4.12, 0.6], [GROUPS[Math.floor(row / 3)], LINES[row % 3], 0.6], go)
      this.tiles.set(72 + row, { x, y, z, s: 0.58 * go, glyph: numberGlyph(value), look: this._lookOf(row, value) })
    })
  }

  _bits(t, step) {
    const { old, now, code, bits, first } = this.data
    for (let p = 0; p < 3; p += 1) {
      this._groupPixel(p, 0.95, old.slice(p * 3, p * 3 + 3))
      if (step === 2) this._tag(this.tags.pixels[p], [GROUPS[p], 4.78, 0.6])
    }
    const slide = step === 2 ? seg(t, 0.1, 0.6) : 1
    old.forEach((value, row) => {
      const j = row - first // which bit of the letter comes here
      const lands = 0.7 + j * 0.42 + 0.75
      const landed = step === 4 && j >= 0 && t > lands
      const different = value !== now[row]
      const at = mix3([GROUPS[Math.floor(row / 3)], LINES[row % 3], 0.6], this._number(row), slide)
      const shown = landed ? now[row] : value
      this.tiles.set(72 + row, { x: at[0], y: at[1], z: at[2], s: 0.58 * (1 + (landed && different ? 0.18 * pulse(t, lands, 0.6) : 0)), glyph: numberGlyph(shown), look: this._lookOf(row, shown) })
      ;[...bitsOf(value)].forEach((bit, b) => {
        const out = step === 2 ? seg(t, 0.5 + row * 0.11 + b * 0.06, 0.45) : 1
        const to = this._bit(row, b)
        const lift = b === 7 ? (step === 2 ? seg(t, 2.6, 0.5) : 1) : 0
        const tile = { x: lerp(at[0], to[0], out), y: to[1], z: to[2] + lift * 0.16, s: BIT.size * out * (1 + lift * 0.07), glyph: charGlyph(48 + Number(bit)), look: 'plain', light: b === 7 ? 1 + 0.12 * lift : lerp(1, 0.62, lift ? 1 : step === 2 ? seg(t, 2.6, 0.5) : 1) }
        if (b === 7 && landed) {
          if (different) tile.flip = { k: seg(t, lands, 0.4), to: charGlyph(48 + (now[row] & 1)), look: 'bad' }
          else { tile.look = 'hot'; tile.light = 1 + 0.6 * pulse(t, lands, 0.5) }
        }
        this.tiles.set(row * 8 + b, tile)
      })
    })
    const weights = step === 2 ? seg(t, 2.8, 0.3) : 0
    this._tag(this.tags.first, [this._bit(3, 0)[0], LINES[0] + 0.36, 0.8], weights)
    this._tag(this.tags.last, [this._bit(3, 7)[0], LINES[0] + 0.36, 0.8], weights)
    if (step < 3) return

    // The letter, its number and its eight bits, above the pixels.
    const enter = step === 3 ? seg(t, 0.2, 0.6) : 1
    const spread = step === 3 ? seg(t, 1.1, 0.5) : 1
    this.tiles.set(FLYING + 8, { x: LETTER.x - 1.75, y: LETTER.y, z: 0.7, s: 0.82 * enter, glyph: charGlyph(code), look: 'hot' })
    this.tiles.set(FLYING + 9, { x: lerp(LETTER.x - 1.75, LETTER.x - 0.8, spread), y: LETTER.y, z: 0.7, s: 0.66 * spread, glyph: numberGlyph(code), look: 'hot' })
    this._tag(this.tags.letter, [LETTER.x - 2.95, LETTER.y - 0.16, 0.7], enter)
    const changed = old.filter((v, row) => row >= first && v !== now[row]).length
    this.tags.sum.userData.set(`${changed} of 8 had to change`, 'red: changed, blue: was right already')
    this._tag(this.tags.sum, [GROUPS[2] - 0.2, LETTER.y - 0.3, 0.7], step === 4 ? seg(t, 4.9, 0.4) : 0)
    bits.forEach((bit, j) => {
      const out = step === 3 ? seg(t, 1.8 + j * 0.12, 0.4) : 1
      const home = [LETTER.x + j * LETTER.pitch, LETTER.y, 0.7]
      let at = mix3([LETTER.x - 0.8, LETTER.y, 0.6], home, out)
      let s = LETTER.size * out
      if (step === 4) {
        const go = seg(t, 0.7 + j * 0.42, 0.75)
        at = mix3(home, this._bit(first + j, 7), go)
        at[2] += Math.sin(go * Math.PI) * 1.3 + go * 0.2
        s = lerp(LETTER.size, BIT.size, go) * (go >= 1 ? 0 : 1)
      }
      this.tiles.set(FLYING + j, { x: at[0], y: at[1], z: at[2], s, glyph: charGlyph(48 + bit), look: 'hot' })
    })
  }

  _result(t) {
    const { now, column, share, size } = this.data
    const show = seg(t, 0.7, 0.8)
    this._photo(0, -3.55, show, 0.09)
    this._photo(1, 3.55, show, -0.09)
    this.photos[1].group.updateMatrixWorld()
    const top = PHOTO.y + this.photo[1] / 2 + 0.3
    this._tag(this.tags.left, [-3.55, top, -0.4], show)
    this._tag(this.tags.right, [3.55, top, -0.4], show)
    this.tags.left.userData.set('Before')
    this.tags.right.userData.set('After', 'with the message')
    const fold = 1 - seg(t, 0, 0.6)
    now.forEach((value, row) => {
      const p = Math.floor(row / 3)
      const back = seg(t, 0.35, 0.6)
      const at = mix3(this._number(row), [GROUPS[p], 4.12, 0.5], back)
      this.tiles.set(72 + row, { x: at[0], y: at[1], z: at[2], s: 0.58 * (1 - back), glyph: numberGlyph(value), look: this._lookOf(row, value) })
      ;[...bitsOf(value)].forEach((bit, b) => {
        const from = this._bit(row, b)
        this.tiles.set(row * 8 + b, { x: lerp(this._number(row)[0], from[0], fold), y: from[1], z: from[2], s: BIT.size * fold, glyph: charGlyph(48 + Number(bit)), look: b === 7 && row >= this.data.first ? 'hot' : 'plain' })
      })
    })
    for (let p = 0; p < 3; p += 1) {
      const go = seg(t, 1.3 + p * 0.15, 1)
      const at = mix3([GROUPS[p], 4.12, 0.6], this._onPhoto(1, 16 + column + p, 0), go)
      at[2] += Math.sin(go * Math.PI) * 1.2
      this.pixels.set(p, { at, s: go >= 1 ? 0 : lerp(0.95, 0.05, go), rgb: now.slice(p * 3, p * 3 + 3) })
    }
    // The real changed pixels, as the server compared them. A short message fills only part of the first row.
    this.changed.visible = t > 2.4
    this.changed.material.opacity = this.reducedMotion ? 1 : 0.55 + 0.45 * Math.cos((t - 2.4) * 2.6)
    const [x, y, z] = this._onPhoto(1, 0, 0)
    this._tag(this.tags.place, [x + 0.12, y - 0.12, z + 0.1], seg(t, 2.5, 0.3))
    this.tags.place.userData.set('The message is here', share <= 1 ? `the first ${Math.round(share * size[0])} pixels of row 1` : `the first ${Math.ceil(share)} rows`)
  }
}
