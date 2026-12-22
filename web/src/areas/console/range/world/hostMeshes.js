// The console's 3D models: every host type is a recognisable, animated icon (a database is a stack of disks with
// light climbing it, a mail server carries an envelope, a file server opens a drawer...). Each model is built from the
// kit's parts and merged into ONE geometry, so it is one draw call per type when instanced; blinking, live screens and
// motion run in the shader (engine/modelMaterial.js). Every type has a detailed version and a light one (LOD) with the
// same outline. Models face +z (the default camera), stand on y = 0 and fit a 2.5 x 2.5 tile.
import * as THREE from 'three'
import { assemble, at, ball, block, box, cylinder, drum, face, gearShape, groundFrame, hoop, part, plate, polygon, ring, roundedRect } from './kit.js'
import { GATE, RACK_BASE, RACK_SLOTS, UNIT_HEIGHT } from './scale.js'

export const TILE = 2.5
const TOP = 0.16 // top of the tile: where a model's own parts start

// ---------- shared pieces ----------

/** A flat slab from an outline: its underside at y, h thick. */
function slab(shape, h, y = 0, { bevel = 0.02, curve = 5 } = {}) {
  return at(plate(shape, h, { bevel, curve }), 0, y + h / 2, 0, { rx: -Math.PI / 2 })
}

/** The tile every free-standing host stands on. Its frame is lit in the host's state colour. */
function tile(lo, size = TILE) {
  return [
    part(slab(roundedRect(size - 0.04, size - 0.04, 0.4), TOP, 0, { curve: lo ? 2 : 5 }), 'dark', { tone: 1.35 }),
    part(at(groundFrame(size - 0.2, size - 0.2, 0.09, 0.33, 0.035), 0, TOP - 0.01, 0), 'glow', { glow: 0.85 }),
  ]
}

/** Server tower with a dark front, drive slots and blinking lights. */
function tower(w, h, d, x, z, { lo = false, y = TOP, rows = 4, tone = 1 } = {}) {
  const zf = z + d / 2
  const out = [
    part(block(w, h, d, x, y, z, 0.07), 'body', { tone }),
    part(box(w - 0.16, h - 0.18, 0.04, x, y + 0.09, zf), 'dark'),
  ]
  const step = (h - 0.34) / rows
  for (let i = 0; i < rows; i += 1) {
    const yy = y + 0.18 + i * step
    if (!lo) out.push(part(box(w - 0.4, step * 0.42, 0.05, x - 0.06, yy, zf + 0.015), 'metal', { tone: 0.55 }))
    out.push(part(box(0.075, 0.075, 0.03, x + w / 2 - 0.17, yy + step * 0.1, zf + 0.025), 'led', { phase: i * 0.37 + x, glow: 1.3 }))
  }
  out.push(part(box(w - 0.3, 0.035, 0.03, x, y + h - 0.15, zf + 0.02), 'glow', { glow: 0.9 }))
  if (!lo) for (let i = 0; i < 4; i += 1) out.push(part(box(0.02, h * 0.5, 0.06, x + w / 2 + 0.005, y + h * 0.28, z - d * 0.28 + i * 0.12), 'dark', { tone: 0.7 }))
  return out
}

/** Wire globe with a dark core, turning on its axis. */
function globe(r, x, y, z, { lo = false, speed = 0.55, glow = 1, amount = 0.05, tube = 0.028 } = {}) {
  const move = { type: 'spinBob', speed, amount, pivot: [x, y, z] }
  const seg = lo ? 14 : 30
  const wires = []
  for (let i = 0; i < 3; i += 1) wires.push(at(hoop(r, tube, 0, 0, 0, { seg, sides: lo ? 3 : 5 }), 0, 0, 0, { ry: (i * Math.PI) / 3 }))
  for (const k of [-0.52, 0, 0.52]) wires.push(ring(r * Math.sqrt(1 - k * k), tube, 0, k * r, 0, { seg, sides: lo ? 3 : 5 }))
  return [
    part(ball(r * 0.86, x, y, z, lo ? 10 : 22), 'dark', { tone: 1.5, move }),
    ...wires.map((g) => part(at(g, x, y, z), 'glow', { glow, move })),
  ]
}

function arrow(length, width, head = 0.42) {
  const h = length * head
  return polygon([[-width / 2, 0], [width / 2, 0], [width / 2, length - h], [width * 1.25, length - h], [0, length], [-width * 1.25, length - h], [-width / 2, length - h]])
}

/** Padlock standing up: body, shackle, keyhole. (x, y) is the bottom centre of the body. */
function padlock(w, x, y, z, { move = null, lo = false } = {}) {
  const h = w * 0.78
  return [
    part(block(w, h, w * 0.42, x, y, z, 0.06), 'glow', { glow: 0.42, move }),
    part(hoop(w * 0.31, w * 0.085, x, y + h, z, { seg: lo ? 10 : 20, sides: lo ? 4 : 8, arc: Math.PI }), 'metal', { move }),
    part(at(new THREE.CylinderGeometry(w * 0.1, w * 0.1, 0.04, lo ? 8 : 14), x, y + h * 0.56, z + w * 0.215, { rx: Math.PI / 2 }), 'dark', { move }),
    part(box(w * 0.075, h * 0.3, 0.04, x, y + h * 0.22, z + w * 0.215), 'dark', { move }),
  ]
}

// ---------- host models ----------

const MODELS = {
  // The database icon: three disks, light climbing the gaps between them, records dropping in from above.
  database(lo) {
    const seg = lo ? 16 : 40
    const r = 0.9
    const out = [part(drum(r + 0.1, 0.1, 0, TOP, 0, { seg, bevel: 0.03 }), 'dark')]
    for (let i = 0; i < 3; i += 1) {
      const y = 0.36 + i * 0.68
      const move = { type: 'bob', speed: 1.7, amount: 0.032, phase: i * 0.85 }
      out.push(part(cylinder(r - 0.09, r - 0.09, 0.22, 0, y - 0.18, 0, seg, true), 'wave', { phase: i * 0.24, glow: 1.25 }))
      out.push(part(drum(r, 0.5, 0, y, 0, { seg, bevel: lo ? 0.05 : 0.08 }), 'body', { tone: 0.94 + i * 0.05, move }))
      if (lo) continue
      for (let k = 0; k < 4; k += 1) {
        const a = -0.62 + k * 0.19
        out.push(part(at(new THREE.BoxGeometry(0.085, 0.085, 0.04), Math.sin(a) * r, y + 0.25, Math.cos(a) * r, { ry: a }), 'led', { phase: i * 0.31 + k * 0.17, glow: 1.4, move }))
      }
      for (let k = 0; k < 5; k += 1) {
        const a = 0.3 + k * 0.1
        out.push(part(at(new THREE.BoxGeometry(0.1, 0.06, 0.04), Math.sin(a) * r, y + 0.25, Math.cos(a) * r, { ry: a }), 'glow', { glow: 0.55, move }))
      }
    }
    const top = 0.36 + 2 * 0.68 + 0.5
    out.push(part(ring(r * 0.6, 0.03, 0, top + 0.01, 0, { seg: lo ? 14 : 32, sides: 4 }), 'glow', { glow: 0.8, move: { type: 'bob', speed: 1.7, amount: 0.032, phase: 1.7 } }))
    if (!lo) for (let i = 0; i < 3; i += 1) {
      const p = [Math.sin(i * 2.1) * 0.24, top + 0.1, Math.cos(i * 2.1) * 0.24]
      out.push(part(block(0.17, 0.17, 0.17, p[0], p[1] - 0.085, p[2], 0.03), 'glow', { glow: 1.1, move: { type: 'drop', speed: 0.32, amount: 0.95, phase: i / 3, pivot: p } }))
    }
    return out
  },

  // Desk, large live screen, tower, keyboard and chair.
  workstation(lo) {
    const out = [
      part(block(2.2, 0.09, 1.16, 0, 0.84, -0.18, 0.03), 'paper', { tone: 0.82 }),
      part(box(0.09, 0.7, 1.0, -1.0, TOP, -0.18), 'dark', { tone: 1.2 }),
      part(box(0.09, 0.7, 1.0, 1.0, TOP, -0.18), 'dark', { tone: 1.2 }),
      part(block(1.56, 0.98, 0.1, -0.2, 1.1, -0.42, 0.045), 'dark'),
      part(face(1.44, 0.85, -0.2, 1.6, -0.362), 'screen', { phase: 0.2, glow: 1.15 }),
      part(block(0.36, 0.74, 0.76, 0.86, 0.93, -0.2, 0.05), 'body'),
      part(box(0.05, 0.4, 0.03, 0.86, 1.1, 0.19), 'glow', { glow: 1 }),
    ]
    if (lo) return out
    return [...out,
      part(box(0.13, 0.22, 0.08, -0.2, 0.92, -0.46), 'metal'),
      part(block(0.56, 0.035, 0.32, -0.2, 0.93, -0.42, 0.015), 'metal'),
      part(block(0.86, 0.045, 0.27, -0.22, 0.93, 0.16, 0.015), 'dark', { tone: 1.6 }),
      part(box(0.78, 0.012, 0.03, -0.22, 0.975, 0.09), 'glow', { glow: 0.7 }),
      part(box(0.78, 0.012, 0.03, -0.22, 0.975, 0.17), 'glow', { glow: 0.45 }),
      part(block(0.13, 0.045, 0.2, 0.38, 0.93, 0.17, 0.02), 'dark', { tone: 1.6 }),
      part(box(0.07, 0.07, 0.03, 0.86, 1.52, 0.19), 'led', { phase: 0.5, glow: 1.4 }),
      part(block(0.62, 0.11, 0.56, -0.2, 0.58, 0.86, 0.04), 'body', { tone: 0.8 }),
      part(at(block(0.58, 0.62, 0.09, 0, 0, 0, 0.04), -0.2, 0.7, 1.12, { rx: 0.1 }), 'body', { tone: 0.8 }),
      part(cylinder(0.04, 0.04, 0.4, -0.2, 0.2, 0.86, 8), 'metal'),
      part(cylinder(0.3, 0.34, 0.05, -0.2, TOP, 0.86, 12), 'dark', { tone: 1.3 }),
    ]
  },

  // Open laptop with a live screen on a round table.
  laptop(lo) {
    const tilt = { rx: -0.3 }
    const out = [
      part(drum(1.02, 0.09, 0, 0.72, 0, { seg: lo ? 14 : 32, bevel: 0.03 }), 'paper', { tone: 0.82 }),
      part(cylinder(0.09, 0.13, 0.58, 0, TOP, 0, 12), 'metal'),
      part(cylinder(0.42, 0.5, 0.06, 0, TOP, 0, lo ? 10 : 20), 'dark', { tone: 1.3 }),
      part(block(1.42, 0.075, 0.94, 0, 0.81, 0.24, 0.03), 'body'),
      part(at(block(1.42, 0.98, 0.07, 0, 0, 0, 0.03), 0, 0.86, -0.24, tilt), 'body'),
      part(at(face(1.28, 0.82, 0, 0.5, 0.04), 0, 0.86, -0.24, tilt), 'screen', { phase: 0.6, glow: 1.15 }),
    ]
    if (lo) return out
    return [...out,
      ...[0, 1, 2].map((i) => part(box(1.18, 0.012, 0.09, 0, 0.885, 0.03 + i * 0.13), 'dark', { tone: 1.2 })),
      part(box(0.42, 0.012, 0.22, 0, 0.885, 0.54), 'metal', { tone: 0.8 }),
      part(box(0.05, 0.02, 0.05, 0.62, 0.885, 0.62), 'led', { phase: 0.3, glow: 1.4 }),
    ]
  },

  // Office printer: a sheet slides out of the front again and again.
  printer(lo) {
    const out = [
      part(block(1.6, 0.42, 1.2, 0, TOP, -0.08, 0.06), 'body', { tone: 0.86 }),
      part(block(1.6, 0.36, 1.2, 0, 0.74, -0.08, 0.07), 'body'),
      part(box(1.36, 0.17, 1.0, 0, 0.58, -0.08), 'dark', { tone: 0.6 }),
      part(block(1.36, 0.06, 0.94, 0, 1.1, -0.12, 0.025), 'dark', { tone: 1.6 }),
      part(at(box(1.0, 0.74, 0.03, 0, 0, 0), 0, 1.02, -0.62, { rx: -0.35 }), 'paper'),
      part(box(0.98, 0.012, 0.62, 0, 0.64, 0.34), 'paper', { tone: 1.05, move: { type: 'feed', speed: 0.34, amount: 0.5 } }),
      part(at(face(0.42, 0.24, 0, 0, 0), 0.5, 1.03, 0.53, { rx: -0.3 }), 'screen', { phase: 0.4, glow: 1.2 }),
    ]
    if (lo) return out
    return [...out,
      part(block(1.1, 0.04, 0.5, 0, 0.55, 0.66, 0.02), 'dark', { tone: 1.3 }),
      part(box(1.3, 0.03, 0.02, 0, 0.36, 0.53), 'dark', { tone: 0.6 }),
      part(box(0.32, 0.05, 0.04, 0, 0.27, 0.535), 'metal'),
      part(box(0.07, 0.05, 0.03, -0.62, 0.92, 0.535), 'led', { phase: 0.2, glow: 1.5 }),
      part(box(0.07, 0.05, 0.03, -0.5, 0.92, 0.535), 'led', { phase: 0.7, glow: 1.5 }),
    ]
  },

  // Server tower with a turning globe.
  web_server(lo) {
    return [...tower(0.95, 1.95, 1.25, -0.52, -0.2, { lo, rows: 5 }),
      part(drum(0.42, 0.07, 0.52, TOP, 0.32, { seg: lo ? 12 : 24 }), 'dark', { tone: 1.6 }),
      part(ring(0.36, 0.025, 0.52, TOP + 0.08, 0.32, { seg: lo ? 12 : 24, sides: 4 }), 'glow'),
      ...globe(0.6, 0.52, 1.22, 0.32, { lo })]
  },

  // Server tower with a floating envelope.
  mail_server(lo) {
    const c = [0.44, 1.32, 0.5]
    const move = { type: 'bob', speed: 1.5, amount: 0.08 }
    const line = (x0, y0, x1, y1) => {
      const len = Math.hypot(x1 - x0, y1 - y0)
      return part(at(new THREE.BoxGeometry(len, 0.045, 0.03), c[0] + (x0 + x1) / 2, c[1] + (y0 + y1) / 2, c[2] + 0.075, { rz: Math.atan2(y1 - y0, x1 - x0) }), 'glow', { glow: 0.95, move })
    }
    return [...tower(0.95, 1.95, 1.2, -0.52, -0.25, { lo, rows: 5 }),
      part(at(plate(roundedRect(1.3, 0.88, 0.07), 0.13, { curve: lo ? 2 : 4 }), ...c), 'paper', { move }),
      line(-0.62, 0.4, 0, -0.06), line(0, -0.06, 0.62, 0.4),
      ...(lo ? [] : [line(-0.62, -0.38, -0.2, 0.03), line(0.62, -0.38, 0.2, 0.03)]),
      part(drum(0.42, 0.07, 0.44, TOP, 0.4, { seg: lo ? 12 : 24 }), 'dark', { tone: 1.6 }),
      part(ring(0.36, 0.025, 0.44, TOP + 0.08, 0.4, { seg: lo ? 12 : 24, sides: 4 }), 'glow')]
  },

  // Blade chassis with two gears turning against each other.
  app_server(lo) {
    const out = [
      part(block(1.9, 1.24, 1.2, 0, TOP, -0.12, 0.07), 'body'),
      part(box(1.72, 1.02, 0.04, 0, TOP + 0.11, 0.48), 'dark'),
    ]
    for (let i = 0; i < 6; i += 1) {
      const x = -0.71 + i * 0.284
      if (!lo) out.push(part(box(0.235, 0.92, 0.05, x, TOP + 0.16, 0.5), 'metal', { tone: 0.5 }))
      out.push(part(box(0.14, 0.05, 0.03, x, TOP + 0.9, 0.535), 'led', { phase: i * 0.29, glow: 1.4 }))
      out.push(part(box(0.045, 0.42, 0.03, x, TOP + 0.34, 0.535), 'glow', { glow: 0.5 }))
    }
    const gear = (r, x, y, teeth, speed, surface) => part(at(plate(gearShape(r, teeth), 0.2, { bevel: 0.02, curve: lo ? 6 : 14 }), x, y, 0.1), surface, { glow: 0.55, move: { type: 'fan', speed, pivot: [x, y, 0.1] } })
    return [...out, gear(0.56, -0.3, 2.02, 10, 0.7, 'body'), gear(0.36, 0.55, 1.83, 7, -1, 'glow'),
      part(box(0.1, 0.7, 0.08, -0.3, 1.36, 0.02), 'metal'), part(box(0.1, 0.5, 0.08, 0.55, 1.36, 0.02), 'metal')]
  },

  // Gateway box with antennas and a padlock.
  vpn_gateway(lo) {
    const out = [
      part(block(2.0, 0.52, 1.2, 0, TOP, -0.1, 0.08), 'body'),
      part(box(1.8, 0.3, 0.04, 0, TOP + 0.11, 0.5), 'dark'),
      ...padlock(0.92, 0, 0.86, 0.05, { lo, move: { type: 'bob', speed: 1.4, amount: 0.05 } }),
    ]
    for (const x of [-0.84, 0.84]) {
      out.push(part(cylinder(0.035, 0.05, 1.25, x, 0.68, -0.5, 8), 'dark', { tone: 1.5 }))
      out.push(part(ball(0.075, x, 1.97, -0.5, 10), 'led', { phase: x, glow: 1.6 }))
    }
    for (let i = 0; i < 6; i += 1) out.push(part(box(0.13, 0.13, 0.03, -0.72 + i * 0.22, TOP + 0.19, 0.525), i < 4 ? 'metal' : 'led', { tone: 0.5, phase: i * 0.4, glow: 1.4 }))
    if (!lo) for (let i = 0; i < 3; i += 1) out.push(part(hoop(0.78 + i * 0.16, 0.025, 0, 1.25, -0.42, { arc: 1.9, start: Math.PI / 2 - 0.95, seg: 20, sides: 5 }), 'wave', { phase: i * 0.22, glow: 1 }))
    return out
  },

  // Filing cabinet: the middle drawer opens; a folder floats above.
  file_server(lo) {
    const out = [part(block(1.42, 1.72, 1.2, 0, TOP, -0.22, 0.06), 'body', { tone: 0.92 })]
    for (let i = 0; i < 3; i += 1) {
      const y = TOP + 0.1 + i * 0.53
      const move = i === 1 ? { type: 'slide', speed: 0.8, amount: 0.46 } : null
      out.push(part(block(1.24, 0.46, 0.09, 0, y, 0.4, 0.03), 'body', { tone: 1.1, move }))
      out.push(part(box(0.44, 0.06, 0.06, 0, y + 0.13, 0.465), 'metal', { move }))
      out.push(part(box(0.4, 0.09, 0.02, 0, y + 0.28, 0.45), 'glow', { glow: 0.75, move }))
      if (!lo) out.push(part(box(0.06, 0.06, 0.02, 0.5, y + 0.3, 0.45), 'led', { phase: i * 0.4, glow: 1.5, move }))
      if (i === 1) {
        out.push(part(box(1.12, 0.36, 0.6, 0, y + 0.02, 0.06), 'dark', { move }))
        if (!lo) for (let k = 0; k < 5; k += 1) out.push(part(box(0.98, 0.3, 0.03, 0, y + 0.12, 0.3 - k * 0.11), 'paper', { tone: 1 - k * 0.05, move }))
      }
    }
    const lift = { type: 'bob', speed: 1.4, amount: 0.06, phase: 0.5 }
    const folder = polygon([[-0.52, -0.34], [0.52, -0.34], [0.52, 0.26], [0.02, 0.26], [-0.08, 0.38], [-0.52, 0.38]])
    out.push(part(at(plate(folder, 0.09), 0, 2.42, -0.12), 'glow', { glow: 0.5, move: lift }))
    out.push(part(at(plate(roundedRect(0.86, 0.5, 0.03), 0.04), 0.03, 2.46, -0.04), 'paper', { move: lift }))
    out.push(part(at(plate(polygon([[-0.52, -0.34], [0.52, -0.34], [0.6, 0.14], [-0.44, 0.14]]), 0.05), 0, 2.42, 0.05), 'glow', { glow: 0.8, move: lift }))
    return out
  },

  // Disk array: a wall of drive bays under an open, spinning disk.
  storage(lo) {
    const out = [
      part(block(1.96, 1.42, 1.25, 0, TOP, -0.12, 0.06), 'body'),
      part(box(1.8, 1.24, 0.04, 0, TOP + 0.09, 0.505), 'dark'),
    ]
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 4; c += 1) {
      const x = -0.66 + c * 0.44
      const y = TOP + 0.15 + r * 0.4
      const move = r === 1 && c === 2 ? { type: 'slide', speed: 0.7, amount: 0.3 } : null
      if (!lo || (r + c) % 2 === 0) out.push(part(block(0.39, 0.34, 0.09, x, y, 0.53, 0.02), 'metal', { tone: 0.5, move }))
      out.push(part(box(0.06, 0.06, 0.02, x + 0.12, y + 0.23, 0.585), 'led', { phase: r * 0.31 + c * 0.17, glow: 1.4, move }))
      if (!lo) out.push(part(box(0.2, 0.05, 0.03, x - 0.05, y + 0.1, 0.585), 'dark', { move }))
    }
    const y = TOP + 1.42
    const spin = { type: 'spin', speed: 2.6, pivot: [-0.2, y, -0.1] }
    out.push(part(block(1.6, 0.12, 1.02, 0, y, -0.1, 0.04), 'dark', { tone: 1.7 }))
    out.push(part(drum(0.44, 0.06, -0.2, y + 0.16, -0.1, { seg: lo ? 14 : 32, bevel: 0.02 }), 'metal', { tone: 1.1, move: spin }))
    out.push(part(box(0.3, 0.02, 0.05, 0.02, y + 0.215, -0.1), 'glow', { glow: 1, move: spin }))
    out.push(part(cylinder(0.09, 0.09, 0.14, -0.2, y + 0.12, -0.1, 12), 'dark', { tone: 1.2 }))
    if (!lo) {
      out.push(part(box(0.58, 0.05, 0.09, 0.34, y + 0.24, 0.12), 'metal', { move: { type: 'sway', speed: 2.2, amount: 0.24, pivot: [0.6, y, 0.12] } }))
      out.push(part(cylinder(0.11, 0.11, 0.22, 0.6, y + 0.1, 0.12, 12), 'body'))
    }
    return out
  },

  // Certificate server: tower with a turning key.
  pki_server(lo) {
    const c = [0.52, 1.3, 0.4]
    const move = { type: 'spinBob', speed: 0.9, amount: 0.06, pivot: c }
    const seg = lo ? 12 : 24
    return [...tower(0.95, 1.85, 1.2, -0.52, -0.25, { lo, rows: 4 }),
      part(hoop(0.27, 0.085, c[0], c[1] + 0.38, c[2], { seg, sides: lo ? 5 : 8 }), 'glow', { glow: 0.75, move }),
      part(cylinder(0.075, 0.075, 0.86, c[0], c[1] - 0.72, c[2], 10), 'glow', { glow: 0.75, move }),
      part(box(0.28, 0.09, 0.09, c[0] + 0.15, c[1] - 0.66, c[2]), 'glow', { glow: 0.75, move }),
      part(box(0.22, 0.09, 0.09, c[0] + 0.12, c[1] - 0.44, c[2]), 'glow', { glow: 0.75, move }),
      part(drum(0.42, 0.07, c[0], TOP, c[2], { seg }), 'dark', { tone: 1.6 }),
      part(ring(0.36, 0.025, c[0], TOP + 0.08, c[2], { seg, sides: 4 }), 'glow')]
  },

  // Identity server: the tallest tower, on steps, with a swaying ID badge.
  domain_controller(lo) {
    const c = [0.5, 1.42, 0.52]
    const move = { type: 'sway', speed: 1.1, amount: 0.38, pivot: c }
    const b = (g, surface, o = {}) => part(at(g, ...c), surface, { move, ...o })
    return [
      part(slab(roundedRect(2.2, 2.2, 0.3), 0.12, TOP, { curve: lo ? 2 : 4 }), 'body', { tone: 0.8 }),
      ...tower(1.0, 2.3, 1.25, -0.5, -0.25, { lo, y: 0.28, rows: 6 }),
      part(ring(0.4, 0.045, -0.5, 2.68, -0.25, { seg: lo ? 14 : 28, sides: 5 }), 'glow', { glow: 1.1 }),
      part(cylinder(0.3, 0.36, 0.1, -0.5, 2.56, -0.25, lo ? 10 : 20), 'dark', { tone: 1.5 }),
      b(plate(roundedRect(1.0, 1.32, 0.13), 0.1, { curve: lo ? 2 : 5 }), 'paper'),
      b(at(plate(roundedRect(0.36, 0.08, 0.04), 0.13), 0, 0.53, 0), 'dark'),
      b(ball(0.19, 0, 0.18, 0.06, lo ? 10 : 18), 'glow', { glow: 0.65 }),
      b(at(plate((() => { const s = new THREE.Shape(); s.moveTo(-0.34, -0.36); s.lineTo(0.34, -0.36); s.absarc(0, -0.36, 0.34, 0, Math.PI, false); return s })(), 0.12, { curve: lo ? 6 : 14 }), 0, 0, 0.06), 'glow', { glow: 0.65 }),
      b(box(0.62, 0.05, 0.02, 0, -0.5, 0.06), 'dark', { tone: 1.6 }),
      part(drum(0.42, 0.07, c[0], 0.28, c[2], { seg: lo ? 12 : 24 }), 'dark', { tone: 1.6 }),
      part(cylinder(0.035, 0.035, 0.46, c[0], 0.33, c[2], 8), 'metal'),
    ]
  },

  // Half-height rack with three servers.
  rack_server(lo) {
    const out = [
      part(block(1.9, 0.1, 1.5, 0, TOP, -0.1, 0.03), 'dark', { tone: 1.4 }),
      part(block(1.9, 0.1, 1.5, 0, 1.94, -0.1, 0.03), 'dark', { tone: 1.4 }),
      ...[[-0.89, -0.79], [0.89, -0.79], [-0.89, 0.59], [0.89, 0.59]].map(([x, z]) => part(box(0.1, 1.7, 0.1, x, 0.25, z), 'metal', { tone: 0.7 })),
    ]
    for (let i = 0; i < 3; i += 1) out.push(...unitParts('rack_server', lo, 0.3 + i * 0.54).map((g) => g.translate(0, 0, -0.12)))
    return out
  },

  // Security camera panning from side to side.
  iot_camera(lo) {
    const pivot = [0, 1.62, -0.35]
    const move = { type: 'sway', speed: 0.75, amount: 0.75, pivot }
    const zc = 0.1
    return [
      part(cylinder(0.4, 0.5, 0.1, 0, TOP, -0.35, lo ? 10 : 20), 'dark', { tone: 1.5 }),
      part(cylinder(0.075, 0.095, 1.3, 0, 0.24, -0.35, 12), 'metal'),
      part(ball(0.17, 0, 1.6, -0.35, lo ? 8 : 16), 'dark', { tone: 1.5 }),
      part(block(0.62, 0.52, 1.15, 0, 1.5, zc, 0.1), 'body', { move }),
      part(block(0.74, 0.07, 1.34, 0, 2.02, zc + 0.06, 0.03), 'body', { tone: 1.12, move }),
      part(at(cylinder(0.24, 0.24, 0.2, 0, 0, 0, lo ? 12 : 24), 0, 1.76, zc + 0.52, { rx: Math.PI / 2 }).translate(0, 0, 0), 'dark', { move }),
      part(at(new THREE.CircleGeometry(0.15, lo ? 10 : 20), 0, 1.76, zc + 0.727), 'glow', { glow: 0.8, move }),
      part(hoop(0.21, 0.03, 0, 1.76, zc + 0.72, { seg: lo ? 12 : 24, sides: 5 }), 'metal', { move }),
      part(box(0.07, 0.07, 0.03, 0.22, 1.93, zc + 0.575), 'led', { phase: 0.3, glow: 1.6, move }),
    ]
  },

  // Sensor puck sending signal arcs.
  iot_sensor(lo) {
    const seg = lo ? 10 : 22
    const out = [
      part(cylinder(0.34, 0.44, 0.1, 0, TOP, 0, lo ? 10 : 20), 'dark', { tone: 1.5 }),
      part(cylinder(0.09, 0.11, 0.62, 0, 0.24, 0, 12), 'metal'),
      part(drum(0.52, 0.32, 0, 0.82, 0, { seg: lo ? 14 : 28, bevel: 0.08 }), 'body'),
      part(ring(0.52, 0.03, 0, 0.98, 0, { seg: lo ? 14 : 28, sides: 5 }), 'glow'),
      part(ball(0.12, 0, 1.3, 0, 12), 'glow', { glow: 1.4 }),
    ]
    for (let i = 0; i < 3; i += 1) out.push(part(hoop(0.34 + i * 0.26, 0.052, 0, 1.28, 0, { arc: 1.7, start: Math.PI / 2 - 0.85, seg, sides: lo ? 4 : 7 }), 'wave', { phase: i * 0.2, glow: 1.5 }))
    return out
  },

  // Message hub: topics orbiting a core.
  mqtt_broker(lo) {
    const c = [0, 1.2, 0]
    const move = { type: 'spin', speed: 0.45, pivot: c }
    const out = [
      part(cylinder(0.42, 0.56, 0.5, 0, TOP, 0, 6), 'dark', { tone: 1.5 }),
      part(cylinder(0.1, 0.1, 0.4, 0, 0.6, 0, 10), 'metal'),
      part(drum(0.5, 0.46, 0, 0.97, 0, { seg: 6, bevel: 0.07 }), 'body'),
      part(ring(0.33, 0.035, 0, 1.44, 0, { seg: lo ? 10 : 20, sides: 5 }), 'glow'),
    ]
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2
      out.push(part(at(new THREE.BoxGeometry(0.62, 0.05, 0.05), Math.cos(a) * 0.68, 1.2, Math.sin(a) * 0.68, { ry: -a }), 'wave', { phase: i * 0.2, glow: 1.1, move }))
      out.push(part(ball(0.2, Math.cos(a) * 1.02, 1.2, Math.sin(a) * 1.02, lo ? 8 : 16), i % 2 ? 'body' : 'glow', { glow: 0.7, move }))
    }
    return out
  },

  // Control cabinet: modules, a small display and a signal tower.
  plc(lo) {
    const out = [
      part(block(2.1, 1.5, 0.56, 0, TOP, -0.2, 0.05), 'body', { tone: 0.9 }),
      part(box(1.94, 1.3, 0.04, 0, TOP + 0.1, 0.08), 'dark'),
      part(at(face(0.6, 0.4, 0, 0, 0), 0.58, 1.22, 0.115), 'screen', { phase: 0.8, glow: 1.2 }),
    ]
    for (let i = 0; i < 4; i += 1) {
      const x = -0.76 + i * 0.32
      out.push(part(block(0.28, 0.76, 0.16, x, 0.72, 0.15, 0.02), 'metal', { tone: 0.6 }))
      for (let k = 0; k < (lo ? 1 : 4); k += 1) out.push(part(box(0.06, 0.06, 0.02, x + (k % 2 ? 0.05 : -0.05), 1.32 - Math.floor(k / 2) * 0.12, 0.235), 'led', { phase: i * 0.23 + k * 0.37, glow: 1.5 }))
    }
    if (!lo) for (let i = 0; i < 9; i += 1) out.push(part(box(0.12, 0.16, 0.12, -0.8 + i * 0.2, 0.36, 0.14), i % 3 === 2 ? 'glow' : 'metal', { tone: 0.8, glow: 0.4 }))
    out.push(part(cylinder(0.05, 0.05, 0.2, 0.7, 1.66, -0.2, 8), 'metal'))
    for (let i = 0; i < 3; i += 1) out.push(part(cylinder(0.13, 0.13, 0.17, 0.7, 1.84 + i * 0.19, -0.2, lo ? 8 : 16), i === 0 ? 'glow' : 'led', { phase: i * 0.5, glow: 1.2 }))
    return out
  },
}

// ---------- rack-mounted servers ----------

/** A server as it looks in a rack: a flat unit whose front shows what it is. Its bottom is at y. */
function unitParts(type, lo, y = 0) {
  const zf = 0.72
  const out = [
    part(block(1.66, 0.41, 1.42, 0, y, 0, 0.03), 'body', { tone: 0.95 }),
    part(box(1.58, 0.33, 0.03, 0, y + 0.04, zf), 'dark'),
    part(box(0.05, 0.3, 0.07, -0.8, y + 0.055, zf + 0.01), 'metal'),
    part(box(0.05, 0.3, 0.07, 0.8, y + 0.055, zf + 0.01), 'metal'),
  ]
  const led = (x, yy, i) => part(box(0.06, 0.05, 0.02, x, y + yy, zf + 0.02), 'led', { phase: i * 0.29, glow: 1.4 })
  if (type === 'database') {
    for (let i = 0; i < 3; i += 1) {
      out.push(part(cylinder(0.17, 0.17, 0.075, -0.52, y + 0.07 + i * 0.1, zf + 0.06, lo ? 8 : 18), 'glow', { glow: 0.75 }))
      if (!lo) out.push(part(cylinder(0.15, 0.15, 0.03, -0.52, y + 0.14 + i * 0.1, zf + 0.06, 18, true), 'wave', { phase: i * 0.24, glow: 1.2 }))
    }
    for (let i = 0; i < (lo ? 3 : 6); i += 1) out.push(led(-0.12 + (i % 3) * 0.13, i < 3 ? 0.24 : 0.12, i))
    out.push(part(box(0.44, 0.05, 0.02, 0.5, y + 0.18, zf + 0.02), 'glow', { glow: 0.6 }))
  } else if (type === 'app_server') {
    for (let i = 0; i < 9; i += 1) {
      const x = -0.64 + i * 0.16
      if (!lo) out.push(part(box(0.13, 0.27, 0.03, x, y + 0.07, zf + 0.015), 'metal', { tone: 0.5 }))
      if (!lo || i % 2 === 0) out.push(led(x, 0.27, i))
    }
  } else if (type === 'storage' || type === 'file_server') {
    for (let i = 0; i < 6; i += 1) {
      const x = -0.58 + i * 0.2
      out.push(part(box(0.17, 0.25, 0.03, x, y + 0.08, zf + 0.015), 'metal', { tone: 0.55 }))
      if (!lo || i % 2 === 0) out.push(led(x + 0.04, 0.1, i))
    }
    out.push(part(box(0.16, 0.05, 0.02, 0.66, y + 0.2, zf + 0.02), 'glow', { glow: 0.8 }))
  } else {
    if (!lo) for (let i = 0; i < 4; i += 1) out.push(part(box(0.86, 0.025, 0.02, -0.24, y + 0.09 + i * 0.065, zf + 0.018), 'metal', { tone: 0.6 }))
    for (let i = 0; i < (lo ? 2 : 4); i += 1) out.push(led(0.36 + i * 0.1, 0.2, i))
    out.push(part(box(0.36, 0.03, 0.02, 0.52, y + 0.11, zf + 0.02), 'glow', { glow: 0.7 }))
  }
  return out
}

/** Rack cabinet: frame, side panels, a dark back and a light strip along the top. */
function rackParts(slots = RACK_SLOTS) {
  const h = RACK_BASE + slots * UNIT_HEIGHT + 0.22
  return [
    part(block(2.02, 0.26, 1.72, 0, 0, 0, 0.04), 'dark', { tone: 1.5 }),
    part(block(2.02, 0.16, 1.72, 0, h - 0.16, 0, 0.04), 'dark', { tone: 1.5 }),
    ...[[-0.95, -0.8], [0.95, -0.8], [-0.95, 0.8], [0.95, 0.8]].map(([x, z]) => part(box(0.11, h - 0.3, 0.11, x, 0.2, z), 'dark', { tone: 1.9 })),
    part(box(0.03, h - 0.5, 1.4, -0.97, 0.3, -0.06), 'dark', { tone: 1.1 }),
    part(box(0.03, h - 0.5, 1.4, 0.97, 0.3, -0.06), 'dark', { tone: 1.1 }),
    part(box(1.8, h - 0.5, 0.03, 0, 0.3, -0.8), 'dark', { tone: 0.7 }),
    part(box(1.7, 0.05, 0.03, 0, h - 0.1, 0.86), 'glow', { glow: 1.1 }),
    part(box(0.03, h - 0.6, 0.03, -0.88, 0.32, 0.84), 'glow', { glow: 0.35 }),
    part(box(0.03, h - 0.6, 0.03, 0.88, 0.32, 0.84), 'glow', { glow: 0.35 }),
  ]
}

// ---------- network equipment ----------

const INFRA = {
  // The router symbol: a flat drum with four arrows, two in and two out.
  router(lo) {
    const seg = lo ? 20 : 48
    const out = [
      part(drum(1.42, TOP, 0, 0, 0, { seg, bevel: 0.03 }), 'dark', { tone: 1.35 }),
      part(ring(1.31, 0.03, 0, TOP, 0, { seg, sides: 4 }), 'glow', { glow: 0.8 }),
      part(drum(1.16, 0.62, 0, TOP, 0, { seg, bevel: 0.09 }), 'body'),
      part(cylinder(1.165, 1.165, 0.1, 0, 0.42, 0, seg, true), 'wave', { phase: 0, glow: 0.8 }),
      part(drum(0.98, 0.02, 0, 0.775, 0, { seg, bevel: 0.005 }), 'dark'),
    ]
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2 + Math.PI / 4
      const out0 = i % 2 === 0
      const g = plate(arrow(0.62, 0.15), 0.05, { bevel: 0.01 })
      if (!out0) g.rotateZ(Math.PI).translate(0, 0.62, 0)
      out.push(part(at(g.translate(0, 0.2, 0).rotateX(-Math.PI / 2), 0, 0.82, 0, { ry: a }), 'wave', { phase: out0 ? 0 : 0.5, glow: 1.5 }))
    }
    return out
  },
  // Switch: a port box with two opposite arrows on top.
  switch(lo) {
    const out = [
      part(block(1.76, 0.36, 0.86, 0, 0.02, 0, 0.05), 'body', { tone: 0.95 }),
      part(box(1.62, 0.22, 0.03, 0, 0.09, 0.43), 'dark'),
      part(box(1.5, 0.02, 0.62, 0, 0.375, 0), 'dark'),
      ...[1, -1].map((s) => part(at(plate(arrow(0.95, 0.09), 0.03, { bevel: 0.005 }).translate(0, -0.475, 0).rotateZ(s > 0 ? -Math.PI / 2 : Math.PI / 2).rotateX(-Math.PI / 2), 0, 0.41, s * 0.14), 'wave', { phase: s > 0 ? 0 : 0.5, glow: 1.2 })),
    ]
    for (let i = 0; i < 8; i += 1) {
      const x = -0.7 + i * 0.2
      if (!lo) out.push(part(box(0.13, 0.09, 0.02, x, 0.11, 0.445), 'metal', { tone: 0.4 }))
      if (!lo || i % 2 === 0) out.push(part(box(0.06, 0.035, 0.02, x, 0.235, 0.447), 'led', { phase: i * 0.37, glow: 1.5 }))
    }
    return out
  },
  // Firewall: a brick gate the cables run through, with a flame above the opening.
  firewall(lo) {
    const w = GATE.width / 2 + 0.42
    const out = [part(slab(roundedRect(3.5, 1.5, 0.2), 0.05, 0, { curve: 2, bevel: 0.01 }), 'dark', { tone: 1.3 })]
    for (const s of [-1, 1]) {
      out.push(part(box(0.84, GATE.height, GATE.depth, s * w, 0.03, 0), 'brick'))
      out.push(part(block(0.96, 0.12, GATE.depth + 0.14, s * w, GATE.top + 0.1, 0, 0.03), 'metal', { tone: 0.7 }))
      out.push(part(box(0.06, GATE.height - 0.3, 0.03, s * (GATE.width / 2 + 0.05), 0.2, GATE.depth / 2 + 0.01), 'glow', { glow: 1 }))
      if (!lo) out.push(part(cylinder(0.09, 0.12, 0.16, s * w, GATE.top + 0.22, 0, 12), 'metal'), part(ball(0.12, s * w, GATE.top + 0.44, 0, 12), 'led', { phase: s, glow: 1.5 }))
    }
    out.push(part(box(GATE.width + 1.68, GATE.top - GATE.height + 0.08, GATE.depth, 0, GATE.height + 0.03, 0), 'brick'))
    const flame = new THREE.Shape()
    flame.moveTo(0, -0.36)
    flame.bezierCurveTo(0.34, -0.34, 0.38, 0.0, 0.2, 0.16)
    flame.bezierCurveTo(0.2, 0.05, 0.12, 0.02, 0.09, 0.06)
    flame.bezierCurveTo(0.14, 0.26, 0.02, 0.38, -0.08, 0.46)
    flame.bezierCurveTo(-0.04, 0.24, -0.2, 0.2, -0.27, 0.0)
    flame.bezierCurveTo(-0.34, -0.2, -0.22, -0.34, 0, -0.36)
    for (const s of [-1, 1]) {
      out.push(part(at(plate(roundedRect(0.92, 0.94, 0.14), 0.06, { curve: 3 }), 0, GATE.top - 0.28, s * (GATE.depth / 2 + 0.03)), 'dark'))
      out.push(part(at(plate(flame, 0.05, { bevel: 0.01, curve: lo ? 4 : 10 }), 0, GATE.top - 0.33, s * (GATE.depth / 2 + 0.08), { ry: s < 0 ? Math.PI : 0 }), 'glow', { glow: 1.25 }))
    }
    return out
  },
  // The Internet: a large wire globe with satellites over its own round pad.
  internet(lo) {
    const y = 2.85
    const orbit = { type: 'spin', speed: 0.5, pivot: [0, y, 0] }
    const seg = lo ? 20 : 48
    const wires = []
    for (let i = 0; i < 5; i += 1) wires.push(at(hoop(1.75, 0.022, 0, 0, 0, { seg, sides: 4 }), 0, y, 0, { ry: (i * Math.PI) / 5 }))
    for (const k of [-0.75, -0.42, 0, 0.42, 0.75]) wires.push(ring(1.75 * Math.sqrt(1 - k * k), 0.022, 0, y + k * 1.75, 0, { seg, sides: 4 }))
    const move = { type: 'spin', speed: 0.22, pivot: [0, y, 0] }
    return [
      part(drum(2.2, 0.26, 0, -0.26, 0, { seg, bevel: 0.06 }), 'dark', { tone: 1.5 }),
      part(ring(1.95, 0.035, 0, 0.01, 0, { seg, sides: 4 }), 'glow', { glow: 0.8 }),
      part(cylinder(0.5, 0.85, 0.34, 0, 0, 0, lo ? 12 : 28), 'body', { tone: 0.8 }),
      part(cylinder(0.3, 0.3, 0.1, 0, 0.34, 0, lo ? 12 : 28), 'glow', { glow: 1.1 }),
      part(ball(1.5, 0, y, 0, lo ? 14 : 32), 'dark', { tone: 1.7, move }),
      ...wires.map((g) => part(g, 'glow', { glow: 0.85, move })),
      ...[0, 1, 2].map((i) => {
        const a = i * 2.1
        const h = [0.5, -0.35, 0.95][i]
        return part(block(0.2, 0.14, 0.2, Math.cos(a) * 2.15, y + h, Math.sin(a) * 2.15, 0.03), 'glow', { glow: 1.2, move: { ...orbit, speed: 0.4 + i * 0.13 } })
      }),
    ]
  },
}

/** The gate's roller shutter: hangs from y = 0 down to the floor (World scales it to roll it up). */
function shutterParts() {
  const { width: w, height: h } = GATE
  const out = []
  const slats = 9
  for (let i = 0; i < slats; i += 1) out.push(part(block(w - 0.04, h / slats - 0.02, 0.14, 0, -h + (i * h) / slats + 0.01, 0, 0.025), 'metal', { tone: i % 2 ? 0.62 : 0.74 }))
  for (const s of [-1, 1]) {
    out.push(part(box(w - 0.04, 0.2, 0.01, 0, -h + 0.05, s * 0.085), 'hazard'))
    // A shield on each side: closed by the defence, not broken.
    const shield = new THREE.Shape()
    shield.moveTo(0, 0.34)
    shield.quadraticCurveTo(0.16, 0.24, 0.3, 0.24)
    shield.quadraticCurveTo(0.32, -0.14, 0, -0.36)
    shield.quadraticCurveTo(-0.32, -0.14, -0.3, 0.24)
    shield.quadraticCurveTo(-0.16, 0.24, 0, 0.34)
    out.push(part(at(plate(shield, 0.05, { bevel: 0.01, curve: 6 }), 0, -h * 0.46, s * 0.1), 'glow', { glow: 1.1 }))
  }
  return out
}

// ---------- cached geometry ----------

export const HOST_TYPES = Object.keys(MODELS)
const cache = new Map()

function cached(key, make, scale = 1) {
  if (!cache.has(key)) {
    const geometry = assemble(make())
    if (scale !== 1) {
      geometry.scale(scale, scale, scale)
      const pivots = geometry.attributes.aPivot.array
      for (let i = 0; i < pivots.length; i += 1) pivots[i] *= scale
    }
    geometry.name = key
    geometry.userData.shared = true
    cache.set(key, geometry)
  }
  return cache.get(key)
}

/** Geometry for a host type at a level of detail ('high' | 'low'). Shared and cached; callers must not dispose it. */
export function hostGeometry(type, lod = 'high') {
  const lo = lod === 'low'
  if (type.startsWith('unit:')) return cached(`${type}:${lod}`, () => unitParts(type.slice(5), lo))
  const model = MODELS[type] || MODELS.app_server
  return cached(`${type}:${lod}`, () => [tile(lo), model(lo)])
}

/** Network equipment: 'router' | 'switch' | 'firewall' | 'internet'. */
export function infraGeometry(type, lod = 'high') {
  // The globe was modelled large; it stands outside the building and should not take the view from it.
  return cached(`infra:${type}:${lod}`, () => (INFRA[type] || INFRA.switch)(lod === 'low'), type === 'internet' ? 0.78 : 1)
}

export function gateShutterGeometry() {
  return cached('gate-shutter', () => shutterParts())
}

export function rackGeometry(slots = RACK_SLOTS) {
  return cached(`rack:${slots}`, () => rackParts(slots))
}

export function disposeHostGeometries() {
  for (const g of cache.values()) g.dispose()
  cache.clear()
}

/** Height of a type's model (labels and effects sit above it). */
export function hostHeight(type) {
  return hostGeometry(type, 'high').boundingBox.max.y
}
