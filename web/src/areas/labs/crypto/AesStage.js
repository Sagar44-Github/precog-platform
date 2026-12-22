// Inside AES: one 16-byte block on its way through the 14 rounds, as sixteen byte tiles. Step n shows operation n of the
// server's trace: SubBytes turns every tile over, ShiftRows slides the rows, MixColumns presses each column together,
// AddRoundKey lays the round key on top. The round key's tiles are blank: its bytes are the key and never leave the server.
import * as THREE from 'three'
import { block, part, assemble, drum } from '../../console/range/world/kit.js'
import { floorGeometry, keyGeometry } from '../stage/props.js'
import { LabScene, lerp, mix3, pulse, seg } from '../stage/LabScene.js'
import { hexGlyph, TileSet } from '../stage/tiles.js'
import { statesOf, traceSteps } from './logic.js'

const PITCH = 1.12
const SIZE = 1.02
const HOME = [-2.6, 3.05, 0]
const KEY_HOME = [4.6, 3.05, -0.6]
const BLANK = 256 // an empty cell of the tile texture

export class AesStage extends LabScene {
  constructor(container, options) {
    super(container, options)
    const c = this.colors
    this.steps = []
    this.states = []
    this.model(floorGeometry(17.5, 7.2), c.conduit)
    const tray = this.model(assemble([part(block(5.4, 0.24, 1.5, 0, 0, 0, 0.08), 'dark', { tone: 1.4 }), part(block(5.0, 0.06, 1.1, 0, 0.22, 0, 0.02), 'glow', { glow: 0.35 })]), c.encrypted)
    tray.position.set(HOME[0], 0.2, HOME[2])
    this.keyTray = this.model(assemble([part(block(5.0, 0.24, 1.3, 0, 0, 0, 0.08), 'dark', { tone: 1.4 })]), c.encrypted)
    this.keyTray.position.set(KEY_HOME[0], 0.2, KEY_HOME[2])
    this.key = new THREE.Mesh(keyGeometry(), this.metal(c.encrypted))
    this.key.castShadow = true
    this.root.add(this.key)
    this.beads = Array.from({ length: 15 }, (_, i) => {
      const bead = this.model(assemble([part(drum(0.27, 0.16, 0, 0, 0, { seg: 26 }), 'dark', { tone: 1.5 }), part(drum(0.17, 0.05, 0, 0.15, 0, { seg: 22, bevel: 0.01 }), 'glow', { glow: 0.9 })]), c.muted)
      bead.position.set(-7 + i, 0, 2.75)
      return bead
    })
    this.tiles = new TileSet(this, 32)
    this.tag = this.label(['Start', 'the counter block'], 'is-row')
    this.tag.center.set(0.5, 1)
    this.keyTag = this.label('Round key', 'is-gold')
    this.roundTag = this.label('Round 0', 'is-quiet')
    this.goto(-1, { instant: true })
  }

  setTrace(trace) {
    this.steps = traceSteps(trace)
    this.states = statesOf(trace)
  }

  duration(step) { return step < 0 ? 0.6 : { SubBytes: 1.35, ShiftRows: 1.25, MixColumns: 1.35, AddRoundKey: 1.6 }[this.steps[step]?.op] || 1.3 }

  viewFor() { return { target: [0.3, 2.5, 0.4], width: 15.4, height: 7.5, pitch: 0.22, yaw: -0.02 } }

  _at(row, col, z = 0) { return [HOME[0] + (col - 1.5) * PITCH, HOME[1] + (1.5 - row) * PITCH, HOME[2] + z] }

  _keyAt(row, col) { return [KEY_HOME[0] + (col - 1.5) * PITCH * 0.82, KEY_HOME[1] + (1.5 - row) * PITCH * 0.82, KEY_HOME[2]] }

  pose(index, t) {
    const step = this.steps[index]
    const before = this.states[Math.max(0, index)] || this.states[0]
    const after = this.states[index + 1] || before
    const round = step?.round ?? 0
    this.beads.forEach((bead, i) => {
      const uniforms = bead.material.userData.own
      const done = i < round
      const now = i === round && step
      uniforms.uAccent.value.copy(now ? this.colors.encrypted : done ? this.colors.conduit : this.colors.muted)
      bead.scale.setScalar(now ? 1.3 + 0.1 * Math.sin(this.engine.time * 4) * (this.reducedMotion ? 0 : 1) : 1)
      bead.position.y = now ? 0.06 : 0
    })
    this.roundTag.position.set(-7 + round, 0.62, 2.75)
    this.roundTag.userData.set(step ? `Round ${round} of 14` : 'Not started')
    this.key.position.set(KEY_HOME[0], 5.7, KEY_HOME[2])
    this.key.rotation.y = this.reducedMotion ? 0 : Math.sin(this.engine.time * 0.7) * 0.4
    this.key.scale.setScalar(0.8)
    this.keyTag.position.set(KEY_HOME[0], 0.75, KEY_HOME[2] + 0.9)
    this.keyTag.userData.set(`Round key ${step ? round : 0}`, step?.roundKey ? `fingerprint ${step.roundKey.slice(0, 8)}` : 'bytes never shown')
    this.tag.position.set(HOME[0], 5.55, HOME[2])
    this.tag.userData.set(step ? step.op : 'Start', step ? '' : 'the counter block')
    if (!before) { this.tiles.clear(); this.tiles.commit(); return }
    for (let row = 0; row < 4; row += 1) for (let col = 0; col < 4; col += 1) {
      const i = row * 4 + col
      const old = before[row][col]
      let p = this._at(row, col)
      let tile = { glyph: hexGlyph(old), look: 'cipher', s: SIZE }
      if (step?.op === 'SubBytes') {
        const k = seg(t, 0.1 + (row + col) * 0.09, 0.5)
        p[2] += Math.sin(k * Math.PI) * 0.6
        tile.flip = { k, to: hexGlyph(after[row][col]), look: 'cipher' }
      } else if (step?.op === 'ShiftRows' && row > 0) {
        // Each row slides left; bytes that fall off come back on the right, passing behind the block.
        const k = seg(t, 0.12 + row * 0.12, 0.7)
        const to = (col - row + 4) % 4
        const wraps = to > col
        const target = this._at(row, to)
        p = mix3(p, target, k)
        p[2] += Math.sin(k * Math.PI) * (wraps ? -1.5 : 0.25)
        tile.light = 1 + 0.7 * pulse(t, 0.12 + row * 0.12, 0.8)
      } else if (step?.op === 'MixColumns') {
        const at = 0.08 + col * 0.13
        const press = pulse(t, at, 0.75)
        p[1] = lerp(p[1], HOME[1], press * 0.72)
        p[2] += (row - 1.5) * 0.3 * press
        tile = { ...tile, light: 1 + press, flip: { k: seg(t, at + 0.24, 0.3), to: hexGlyph(after[row][col]), look: 'cipher' } }
      } else if (step?.op === 'AddRoundKey') {
        const k = seg(t, 0.75 + i * 0.022, 0.45)
        tile.flip = { k, to: hexGlyph(after[row][col]), look: 'cipher' }
      }
      this.tiles.set(i, { ...tile, x: p[0], y: p[1], z: p[2] })
      // The round key waits on the right and is laid over the block in AddRoundKey.
      const home = this._keyAt(row, col)
      let q = home
      let size = SIZE * 0.8
      if (step?.op === 'AddRoundKey') {
        const go = seg(t, 0.05 + i * 0.022, 0.65)
        const gone = seg(t, 0.75 + i * 0.022, 0.25)
        q = mix3(home, this._at(row, col, 0.4), go)
        q[2] += Math.sin(go * Math.PI) * 1.1
        size = SIZE * lerp(0.8, 1, go) * (1 - gone)
        if (t > 1.35) { q = home; size = SIZE * 0.8 * seg(t, 1.35, 0.25) }
      }
      this.tiles.set(16 + i, { x: q[0], y: q[1], z: q[2], s: size, glyph: BLANK, look: 'key' })
    }
    this.tiles.commit()
  }
}
