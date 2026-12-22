// The guided tour of one encrypted message in 3D. Six steps: agree on a secret, make the key, scramble, seal, send,
// check and open. The bytes on the tiles are the real ones from the server's trace.
import * as THREE from 'three'
import { hostGeometry } from '../../console/range/world/hostMeshes.js'
import { roundedRect } from '../../console/range/world/kit.js'
import { markGeometry } from '../../console/range/world/marks.js'
import { cableGeometry, crossGeometry, Flask, floorGeometry, frameGeometry, keyGeometry, listenerGeometry, pressGeometry, sealGeometry, tickGeometry } from '../stage/props.js'
import { LabScene, lerp, mix3, pulse, seg } from '../stage/LabScene.js'
import { charGlyph, hexGlyph, TileSet } from '../stage/tiles.js'

export const JOURNEY_BYTES = 32
const DURATION = [7.6, 5.4, 6.6, 4.4, 4.8, 6]
const HOME = 7.7 // where each side keeps its flask, its press and its key (Alice at -HOME, Bob at +HOME)
const KEY_AT = 8.05
const ROW = { x: -7.7, y: 2.05, z: 2.7, pitch: 0.69, size: 0.63 }
const ABOVE = 1.95 // the key stream lines up this far above the message
const PARCEL = { pitch: 0.5, size: 0.46, cols: 8, rows: 4 }
const FROM = [-4.4, 2.75, 2.1]
const TO = [4.4, 2.75, 2.1]

export class JourneyStage extends LabScene {
  constructor(container, options) {
    super(container, options)
    const c = this.colors
    this.data = { plain: [], stream: [], cipher: [] }
    this.tampered = false
    this.root.add(this.model(floorGeometry(27.5, 9.6), c.conduit))
    this.alice = this.model(hostGeometry('workstation', 'high'), c.conduit, { seed: 0.21 })
    this.alice.position.set(-10.7, 0, -1.5)
    this.alice.rotation.y = 0.3
    this.bob = this.model(hostGeometry('app_server', 'high'), c.conduit, { seed: 0.63 })
    this.bob.position.set(10.7, 0, -1.5)
    this.bob.rotation.y = -0.3
    for (const host of [this.alice, this.bob]) host.scale.setScalar(1.6)
    this.cable = this.model(cableGeometry(12.6), c.conduit)
    this.cable.position.set(0, 0, 0.7)
    this.listener = this.model(listenerGeometry(), c.muted)
    this.listener.position.set(0, 0, -1.9)
    this.listener.scale.setScalar(1.35)
    this.eye = this.model(markGeometry('eye'), c.detected)
    this.eye.scale.setScalar(1.7)

    // Mixing paint: two secrets, a lighter public mix of each, and one shared result.
    const warm = c.brick.clone().multiplyScalar(1.5)
    const pale = (color) => color.clone().lerp(c.hostPaper, 0.55)
    const deep = this.theme.glow ? 0.62 : 1 // the dark theme's light blue would wash out to white in a lit glass
    this.paint = { a: c.conduit.clone().multiplyScalar(deep), b: warm, aPublic: pale(c.conduit), bPublic: pale(warm), shared: c.encrypted.clone().multiplyScalar(this.theme.glow ? 0.8 : 1) }
    this.flasks = { a: new Flask(this, this.paint.a), b: new Flask(this, warm), aPublic: new Flask(this, this.paint.aPublic), bPublic: new Flask(this, this.paint.bPublic), aCopy: new Flask(this, this.paint.aPublic), bCopy: new Flask(this, this.paint.bPublic) }
    this.presses = [-1, 1].map((side) => {
      const press = this.model(pressGeometry(), c.encrypted, { seed: 0.4 })
      press.position.set(side * 5.1, 0, 0.9)
      return press
    })
    const gold = this.metal(c.encrypted)
    const keyShape = keyGeometry()
    this.keys = [0, 1].map(() => this._solid(keyShape, gold))
    const sealShape = sealGeometry()
    this.seal = this._solid(sealShape, this.metal(c.encrypted))
    this.expected = this._solid(sealShape, this.metal(c.hostTrim))
    this.frame = this.model(frameGeometry(PARCEL.cols * PARCEL.pitch + 0.1, PARCEL.rows * PARCEL.pitch + 0.1), c.encrypted)
    this.tick = this.model(tickGeometry(), c.defended)
    this.cross = this.model(crossGeometry(), c.happened)
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 56), new THREE.MeshBasicMaterial({ color: c.encrypted, transparent: true, depthWrite: false }))
    this.root.add(this.ring)
    this.tiles = new TileSet(this, JOURNEY_BYTES * 2)
    // A calm board behind the rows of letters.
    this.board = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(11.7, 1.72, 0.2), 8), new THREE.MeshBasicMaterial({ color: this.theme.glow ? c.slab.clone().multiplyScalar(0.35) : c.hostPaper.clone(), transparent: true, opacity: 0.86, depthWrite: false }))
    this.boardTop = this.board.clone()
    this.root.add(this.board, this.boardTop)

    this.tags = {
      alice: this.label('Alice'), bob: this.label('Bob'), listener: this.label(['Listener', 'copies everything on the cable']),
      aSecret: this.label('secret a', 'is-quiet'), bSecret: this.label('secret b', 'is-quiet'),
      aPublic: this.label(['A', 'public'], 'is-quiet'), bPublic: this.label(['B', 'public'], 'is-quiet'),
      aKey: this.label('Key', 'is-gold'), bKey: this.label('Key', 'is-gold'),
      top: this.label('Key stream', 'is-row'), row: this.label('Message', 'is-row'), seal: this.label('Tag', 'is-gold'), expected: this.label("Bob's own tag", 'is-quiet'),
    }
    this.tags.alice.position.set(-10.7, 3.25, -1.5)
    this.tags.bob.position.set(10.7, 4.5, -1.5)
    this.tags.listener.position.set(0, 4.65, -1.6)
    for (const row of [this.tags.top, this.tags.row]) row.center.set(0, 1)
    this.goto(0, { instant: true })
  }

  _solid(geometry, material) {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.castShadow = true
    this.root.add(mesh)
    return mesh
  }

  /** trace: the answer of /lab/crypto/encrypt. */
  setTrace(trace) {
    const bytes = (hex) => (String(hex || '').match(/../g) || []).slice(0, JOURNEY_BYTES).map((h) => parseInt(h, 16))
    this.data = { plain: bytes(trace.plaintext_hex), cipher: bytes(trace.ciphertext), stream: bytes((trace.aes?.blocks || []).map((b) => b.keystream).join('')) }
    this.names = { key: trace.key_fingerprint?.slice(0, 8), tag: trace.tag?.slice(0, 8), secret: trace.stages?.find((s) => s.id === 'exchange')?.values.shared_secret_fingerprint?.slice(0, 8), seen: trace.ciphertext?.slice(0, 16).match(/../g)?.join(' ') }
  }

  setTampered(on) { this.tampered = on }

  duration(step) { return DURATION[step] }

  viewFor(step) {
    return [
      { target: [0, 2.5, 0], width: 25.5, height: 7.4, pitch: 0.2 },
      { target: [0, 2.5, 0], width: 23, height: 7, pitch: 0.18 },
      { target: [-3.75, 2.6, 2.7], width: 15.8, height: 5.5, pitch: 0.12, yaw: -0.03 },
      { target: [-3.8, 2.75, 1.4], width: 12.4, height: 5.4, pitch: 0.12, yaw: -0.16 },
      { target: [0, 2.6, 0.4], width: 19, height: 6.2, pitch: 0.17 },
      { target: [3.5, 2.75, 1.6], width: 14.6, height: 5.6, pitch: 0.13, yaw: 0.05 },
    ][step]
  }

  _hideAll() {
    for (const f of Object.values(this.flasks)) f.pose([0, 0, 0], { size: 0 })
    for (const o of [...this.presses, ...this.keys, this.seal, this.expected, this.frame, this.tick, this.cross, this.ring, this.board, this.boardTop]) o.visible = false
    for (const [name, tag] of Object.entries(this.tags)) tag.visible = name === 'alice' || name === 'bob'
    this.tiles.clear()
  }

  pose(step, t) {
    this._hideAll()
    const time = this.reducedMotion ? 0 : this.engine.time
    const watched = step === 0 || step === 1 || step === 4 // elsewhere the listener would only stand behind the bytes
    this.eye.position.set(0, step === 4 ? 4.35 : 3.95, -1.6)
    this.eye.visible = this.listener.visible = this.tags.listener.visible = watched
    this.tags.listener.position.y = step === 4 ? 5.1 : 4.65
    this.eye.scale.setScalar(1.7)
    if (step === 4 && this.tampered) this.tags.listener.userData.set('Mallory', 'changes one bit')
    else this.tags.listener.userData.set('Listener', step === 4 ? `sees ${this.names?.seen || 'only noise'}` : 'copies everything on the cable')
    ;[this._exchange, this._derive, this._scramble, this._sealUp, this._send, this._open][step]?.call(this, t, time)
    this.tiles.commit()
  }

  _key(side, position, { size = 1, spin = 0 } = {}) {
    const key = this.keys[side < 0 ? 0 : 1]
    key.visible = size > 0.002
    if (!key.visible) return
    key.position.set(...position)
    key.rotation.set(0, spin, 0)
    key.scale.setScalar(Math.max(0.001, size))
  }

  /** The finished keys hang over their owners from step 3 on. */
  _keysAtHome(time, glow = 0) {
    for (const side of [-1, 1]) this._key(side, [side * KEY_AT, 4.45 + Math.sin(time * 1.4 + side) * 0.06, 0.6], { spin: Math.sin(time * 0.8 + side) * 0.35, size: 0.95 + glow * 0.12 })
    this.keys[0].material.emissiveIntensity = (this.theme.glow ? 0.12 : 0.1) + glow * 0.5
    for (const [name, side] of [['aKey', -1], ['bKey', 1]]) {
      this.tags[name].visible = true
      this.tags[name].position.set(side * KEY_AT, 3.6, 0.6)
      this.tags[name].userData.set('Key', this.names?.key ? `fingerprint ${this.names.key}` : '')
    }
  }

  _exchange(t, time) {
    const { a, b, aPublic, bPublic, aCopy, bCopy } = this.flasks
    const size = 1.45
    const born = seg(t, 0.1, 0.7)
    const mixed = seg(t, 5.6, 1.1)
    const colour = (from) => from.clone().lerp(this.paint.shared, mixed)
    for (const [side, home, away, from] of [[-1, a, bPublic, this.paint.a], [1, b, aPublic, this.paint.b]]) {
      home.pose([side * HOME, 0.05, 0.4], { size: born * size, fill: lerp(0.72, 1.12, mixed), color: colour(from) })
      // Leaves the other side, crosses over the cable and pours into this side's flask.
      const leave = seg(t, 1, 0.9)
      const cross = seg(t, 2.1, 2.5)
      const lift = seg(t, 4.7, 0.7)
      const start = [-side * 5.7, 0.3, 0.9]
      const end = [side * 5.7, 0.3, 0.9]
      const over = [side * (HOME - 1.55), 3.05, 0.5]
      let p = mix3([-side * HOME, 0.4, 0.4], start, leave)
      if (cross > 0) p = mix3(start, end, cross)
      p[1] += Math.sin(cross * Math.PI) * (side > 0 ? 2.5 : 0.25)
      if (lift > 0) p = mix3(end, over, lift)
      const gone = seg(t, 6.7, 0.6)
      away.pose(p, { size: leave * size * 0.8 * (1 - gone), tilt: -side * seg(t, 5.2, 0.7) * 1.95, fill: 0.9 * (1 - seg(t, 5.7, 0.9)) + 0.02 })
    }
    const copied = seg(t, 3.2, 0.6)
    aCopy.pose([-1.5, 0.05, -1.1], { size: copied * 0.72 })
    bCopy.pose([1.5, 0.05, -1.1], { size: copied * 0.72 })
    this.eye.scale.setScalar(1.7 + pulse(t, 3, 0.9) * 0.4)
    const done = t > 6.5
    this._tag('aSecret', [-HOME, 2.2, 0.4], t > 0.5, done ? 'Shared secret' : 'secret a', done ? this.names?.secret : 'never sent')
    this._tag('bSecret', [HOME, 2.2, 0.4], t > 0.5, done ? 'Shared secret' : 'secret b', done ? this.names?.secret : 'never sent')
    this._tag('aPublic', [-1.5, 1.12, -1.1], copied > 0.5, 'A', 'public')
    this._tag('bPublic', [1.5, 1.12, -1.1], copied > 0.5, 'B', 'public')
    void time
  }

  _tag(name, position, visible, title, note) {
    const tag = this.tags[name]
    tag.visible = Boolean(visible)
    tag.position.set(...position)
    if (title !== undefined) tag.userData.set(title, note || '')
  }

  _derive(t, time) {
    const rise = seg(t, 0, 0.7)
    for (const [i, side] of [[0, -1], [1, 1]]) {
      const press = this.presses[i]
      const work = pulse(t, 2.1, 1.7)
      this.grow(press, rise, 1.12)
      press.position.set(side * 5.1 + Math.sin(t * 46) * 0.018 * work, 0, 0.9 + Math.cos(t * 39) * 0.012 * work)
      const flask = side < 0 ? this.flasks.a : this.flasks.b
      const go = seg(t, 0.5, 1)
      const p = mix3([side * HOME, 0.05, 0.4], [side * 6.75, 2.6, 0.9], go)
      p[1] += Math.sin(go * Math.PI) * 0.5
      flask.pose(p, { size: 1.45 * (1 - seg(t, 2.6, 0.5)), tilt: side * seg(t, 1.4, 0.6) * 1.95, fill: 1.12 * (1 - seg(t, 1.8, 0.7)) + 0.02, color: this.paint.shared })
      const out = seg(t, 3.3, 0.8)
      const up = seg(t, 4, 1)
      const key = mix3(mix3([side * 5.1, 0.45, 1.5], [side * 5.1, 0.45, 2.7], out), [side * KEY_AT, 4.45 + Math.sin(time * 1.4 + side) * 0.06, 0.6], up)
      this._key(side, key, { size: seg(t, 3.2, 0.4) * lerp(0.8, 0.95, up), spin: up * Math.sin(time * 0.8 + side) * 0.35 })
      this._tag(side < 0 ? 'aKey' : 'bKey', [side * KEY_AT, 3.6, 0.6], up > 0.9, 'Key', this.names?.key ? `fingerprint ${this.names.key}` : '')
      this._tag(side < 0 ? 'aSecret' : 'bSecret', [side * 5.1, 2.65, 0.9], rise > 0.8 && t < 4, 'HKDF', 'hash to a clean key')
    }
  }

  _rowSpot(i, y = ROW.y, x0 = ROW.x) {
    return [x0 + (i % 16) * ROW.pitch, y - Math.floor(i / 16) * ROW.pitch * 1.02, ROW.z]
  }

  _parcelSpot(i, centre) {
    const col = i % PARCEL.cols
    const row = Math.floor(i / PARCEL.cols)
    return [centre[0] + (col - (PARCEL.cols - 1) / 2) * PARCEL.pitch, centre[1] - (row - (PARCEL.rows - 1) / 2) * PARCEL.pitch, centre[2] + 0.02]
  }

  _panel(board, x0, y, k, rows) {
    board.visible = k > 0.01
    board.position.set(x0 + 7.5 * ROW.pitch, y - (ROW.pitch * 1.02 * (rows - 1)) / 2, ROW.z - 0.22)
    board.scale.set(1, (rows === 1 ? 0.56 : 1) * Math.max(0.01, k), 1)
  }

  _scramble(t, time) {
    const { plain, stream, cipher } = this.data
    const n = plain.length
    const rows = n > 16 ? 2 : 1
    this._keysAtHome(time, pulse(t, 1.1, 2.4))
    const forward = seg(t, 0.2, 0.8) // Alice's key comes to the front, beside the row it makes
    this._key(-1, mix3([-KEY_AT, 4.45, 0.6], [-9.75, ROW.y + ABOVE - 0.36, ROW.z], forward), { size: 0.95 - forward * 0.12, spin: (1 - forward) * Math.sin(time * 0.8 - 1) * 0.35 })
    this.tags.aKey.position.set(-9.75, ROW.y + ABOVE + 0.2, ROW.z)
    this._panel(this.board, ROW.x, ROW.y, seg(t, 0, 0.5), rows)
    this._panel(this.boardTop, ROW.x, ROW.y + ABOVE, seg(t, 0.8, 0.4) * (1 - seg(t, 4.2 + n * 0.045, 0.5)), rows)
    for (let i = 0; i < n; i += 1) {
      const appear = seg(t, 0.05 + i * 0.022, 0.4)
      const [x, y, z] = this._rowSpot(i)
      const flip = seg(t, 4 + i * 0.045, 0.55)
      this.tiles.set(i, { x, y: y + (1 - appear) * 0.8, z, s: ROW.size * appear * (1 + 0.14 * Math.sin(flip * Math.PI)), glyph: charGlyph(plain[i]), look: 'plain', flip: { k: flip, to: hexGlyph(cipher[i]), look: 'cipher' } })
      // The key stream leaves the key, lines up above, then drops onto its letter.
      const fly = seg(t, 1.1 + i * 0.04, 0.8)
      const drop = seg(t, 3.55 + i * 0.045, 0.5)
      const above = this._rowSpot(i, ROW.y + ABOVE)
      const p = mix3(mix3([-8.9, ROW.y + ABOVE - 0.36, ROW.z], above, fly), [x, y, z + 0.16], drop)
      p[1] += Math.sin(fly * Math.PI) * 0.35 * (1 - drop)
      this.tiles.set(JOURNEY_BYTES + i, fly > 0 && flip < 0.5 ? { x: p[0], y: p[1], z: p[2], s: ROW.size * Math.min(1, fly * 1.6), glyph: hexGlyph(stream[i]), look: 'key', rx: flip * Math.PI } : null)
    }
    const end = 4 + n * 0.045 + 0.3
    const labelX = ROW.x - 0.35
    this._tag('row', [labelX, ROW.y + 0.46, ROW.z], t > 0.3, t > end ? 'Ciphertext' : 'Message', t > end ? 'what leaves the computer' : `${n}${n === JOURNEY_BYTES ? ' bytes shown' : ' bytes'}`)
    this._tag('top', [labelX, ROW.y + ABOVE + 0.46, ROW.z], t > 1.5 && t < 4.2, 'Key stream', 'AES of the key and a counter')
  }

  _parcel(centre, { size = 1, light = null, tilt = 0, shift = 0 } = {}) {
    const { cipher } = this.data
    this.grow(this.frame, size)
    this.frame.position.set(...centre)
    this.frame.rotation.set(0, 0, tilt)
    cipher.forEach((byte, i) => {
      let [x, y, z] = this._parcelSpot(i, centre)
      if (tilt) {
        const dx = x - centre[0]
        const dy = y - centre[1]
        x = centre[0] + dx * Math.cos(tilt) - dy * Math.sin(tilt)
        y = centre[1] + dx * Math.sin(tilt) + dy * Math.cos(tilt)
      }
      const bad = this.hit && i === this._hitTile()
      this.tiles.set(i, { x, y, z: z + shift, rz: tilt, s: PARCEL.size * (bad ? 1.08 : 1), glyph: hexGlyph(bad ? byte ^ 1 : byte), look: bad ? 'bad' : 'cipher', light: light ? light(i) : 1 })
    })
  }

  _hitTile() { return Math.min(this.data.cipher.length - 1, 11) }

  _sealAt(centre, k = 1) { return [centre[0] + 2.05 * k, centre[1] - 1.1 * k, centre[2] + 0.36] }

  _sealUp(t, time) {
    const { cipher } = this.data
    this.hit = false
    this._keysAtHome(time, pulse(t, 1.6, 1.6))
    const wave = (i) => 1 + 1.5 * pulse(t, 1.7 + i * 0.028, 0.45)
    this._parcel(FROM, { size: seg(t, 0.9, 0.7), light: wave })
    cipher.forEach((byte, i) => {
      const k = seg(t, 0.1 + i * 0.016, 0.9)
      if (k >= 1) return
      const p = mix3(this._rowSpot(i), this._parcelSpot(i, FROM), k)
      this.tiles.set(i, { x: p[0], y: p[1], z: p[2] + Math.sin(k * Math.PI) * 0.7, s: lerp(ROW.size, PARCEL.size, k), glyph: hexGlyph(byte), look: 'cipher' })
    })
    const come = seg(t, 2.5, 0.75)
    const spot = this._sealAt(FROM)
    if (come > 0) {
      const p = mix3([spot[0] + 1.6, spot[1] + 2.6, spot[2] + 3], spot, come)
      this.seal.visible = true
      this.seal.position.set(...p)
      this.seal.rotation.set(0, 0, (1 - come) * 2.4)
      this.seal.scale.setScalar(lerp(1.5, 1, come))
    }
    const stamp = seg(t, 3.2, 0.7)
    if (stamp > 0 && stamp < 1) {
      this.ring.visible = true
      this.ring.position.set(spot[0], spot[1], spot[2] + 0.2)
      this.ring.scale.setScalar(0.6 + stamp * 1.5)
      this.ring.material.opacity = 1 - stamp
    }
    this._tag('seal', [spot[0] + 0.1, spot[1] - 1.25, spot[2]], t > 3.3, 'Tag', this.names?.tag ? `${this.names.tag}...` : '')
    this._tag('row', [FROM[0] - 2, FROM[1] + 1.45, FROM[2]], t > 1.5 && t < 3.2, 'Every byte counts toward the tag', '')
  }

  _sealOn(centre, tilt = 0) {
    const spot = this._sealAt(centre)
    const dx = spot[0] - centre[0]
    const dy = spot[1] - centre[1]
    this.seal.visible = true
    this.seal.position.set(centre[0] + dx * Math.cos(tilt) - dy * Math.sin(tilt), centre[1] + dx * Math.sin(tilt) + dy * Math.cos(tilt), spot[2])
    this.seal.rotation.set(0, 0, tilt)
    this.seal.scale.setScalar(1)
    return [this.seal.position.x, this.seal.position.y, spot[2]]
  }

  _send(t, time) {
    this._keysAtHome(time)
    const go = seg(t, 0.4, 3.6)
    const centre = mix3(FROM, TO, go)
    centre[1] += Math.sin(go * Math.PI) * 0.25
    const past = 2.05
    this.hit = this.tampered && t > past
    if (this.hit) centre[0] += Math.sin(t * 60) * 0.05 * (1 - seg(t, past, 0.5))
    this._parcel(centre)
    this._sealOn(centre)
    this.eye.scale.setScalar(1.7 + pulse(t, 1.4, 1.5) * 0.45)
    if (this.hit) {
      const spark = seg(t, past, 0.7)
      const [x, y, z] = this._parcelSpot(this._hitTile(), centre)
      this.cross.visible = t < past + 1.4
      this.cross.position.set(x, y + 1.6 - spark * 0.4, z + 0.5)
      this.cross.scale.setScalar(0.55 * pulse(t, past, 1.4))
    }
  }

  _open(t, time) {
    this._keysAtHome(time, pulse(t, 0.2, 1.2))
    const { plain, cipher } = this.data
    this.hit = this.tampered
    const bad = this.tampered
    const verdict = seg(t, 2, 0.5)
    const fall = bad ? seg(t, 2.6, 0.7) : 0
    const centre = [TO[0], TO[1] - fall * 0.95, TO[2]]
    const tilt = -fall * 0.1
    const leave = bad ? 0 : seg(t, 2.9, 0.7)
    this._parcel(centre, { size: 1 - leave, tilt, light: bad && fall > 0 ? (i) => (i === this._hitTile() ? 1 : lerp(1, 0.55, fall)) : null })
    const spot = this._sealOn(centre, tilt)
    this.grow(this.seal, 1 - leave)
    // Bob works out the tag himself and lays it next to the one that arrived.
    const own = seg(t, 0.4, 0.6)
    const meet = seg(t, 1.1, 0.8)
    const next = [spot[0] + 1.35, spot[1], spot[2]]
    const p = mix3([KEY_AT - 1.2, 4.3, 1.2], next, meet)
    this.grow(this.expected, own * (1 - leave))
    this.expected.position.set(...p)
    this.expected.rotation.set(0, 0, (1 - meet) * 1.6 + (bad ? 0.5 * verdict : 0))
    const sign = bad ? this.cross : this.tick
    this.grow(sign, verdict * (1 - leave), 0.95)
    sign.position.set(spot[0] + 0.68, spot[1] + 1.3 + (1 - verdict) * 0.4, spot[2] + 0.35)
    this._tag('expected', [next[0] + 0.15, next[1] - 1.25, next[2]], meet > 0.6 && leave < 0.3, "Bob's own tag", '')
    this._tag('seal', [spot[0] - 0.25, spot[1] - 1.25, spot[2]], leave < 0.3, 'Tag', 'received')
    if (bad) {
      this._tag('row', [centre[0] - 2, centre[1] + 1.6, centre[2]], fall > 0.6, 'Refused', 'the tags differ, nothing is opened')
      return
    }
    this._panel(this.board, -1.55, ROW.y + 0.3, seg(t, 3, 0.5), plain.length > 16 ? 2 : 1)
    plain.forEach((byte, i) => {
      const k = seg(t, 2.9 + i * 0.03, 0.8)
      if (k <= 0) return
      const p2 = mix3(this._parcelSpot(i, TO), this._rowSpot(i, ROW.y + 0.3, -1.55), k)
      const flip = seg(t, 3.5 + i * 0.03, 0.55)
      this.tiles.set(i, { x: p2[0], y: p2[1], z: p2[2] + Math.sin(k * Math.PI) * 0.6, s: lerp(PARCEL.size, ROW.size, k), glyph: hexGlyph(cipher[i]), look: 'cipher', flip: { k: flip, to: charGlyph(byte), look: 'plain' } })
    })
    this._tag('row', [-1.9, ROW.y + 0.76, ROW.z], t > 4.3, 'Opened', 'the message is back, unchanged')
  }
}
