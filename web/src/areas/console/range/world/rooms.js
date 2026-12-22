// The building the network stands in. Each district is a real place: a carpeted office with glass partitions, a fenced
// DMZ yard, a server room and a data centre with raised floors and cooling units, a stone domain core with columns, a
// steel IoT deck. The crown jewel has its own vault. All of it is three draw calls: solid parts, thin wall frames and
// glass. Walls that would stand between the camera and the room sink into the floor (uWall, driven by World), so the
// view into a room is always open. aZone + uShift move one room while the user drags it in Arrange mode.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { assemble, at, ball, block, box, cylinder, drum, groundFrame, hoop, part, plate, ring, roundedRect } from './kit.js'
import { DAIS, SIGN } from './layout.js'

export const SLAB_TOP = -0.03
export const SLAB_DEPTH = 0.55
export const GROUND_LEVEL = SLAB_TOP - SLAB_DEPTH - 0.02

/** Walls by side: index into uWall and outward direction on the ground. */
export const WALLS = Object.freeze({ north: { index: 1, normal: [0, -1] }, east: { index: 2, normal: [1, 0] }, south: { index: 3, normal: [0, 1] }, west: { index: 4, normal: [-1, 0] } })

const STYLE = {
  campus: { floor: 1, tone: 1.05, knee: 0.38, look: 'paper', kneeTone: 0.72, top: 1.4, post: 2.2, fill: 'glass' },
  servers: { floor: 2, tone: 1.05, knee: 0.16, look: 'metal', kneeTone: 0.7, top: 1.9, post: 1.75, fill: 'glass' },
  datacenter: { floor: 2, tone: 0.92, knee: 0.16, look: 'metal', kneeTone: 0.55, top: 1.9, post: 1.75, fill: 'glass' },
  dmz: { floor: 3, tone: 1.08, knee: 0.1, look: 'metal', kneeTone: 0.5, top: 1.2, post: 1.6, fill: 'fence' },
  core: { floor: 4, tone: 1.12, knee: 0.24, look: 'paper', kneeTone: 0.66, top: 2.05, post: 1.9, fill: 'columns' },
  iot: { floor: 5, tone: 0.95, knee: 0.1, look: 'metal', kneeTone: 0.45, top: 0.95, post: 1.6, fill: 'rail' },
}
export const styleOf = (zone) => STYLE[zone] || STYLE.servers

/** Collects parts and tags every piece with its room, its accent colour and the wall it belongs to. */
function collector() {
  const items = []
  return {
    add(parts, { zone, color, wall = null, low = 0 }) {
      const list = [parts].flat(4).filter(Boolean)
      if (!list.length) return
      const g = assemble(list)
      const n = g.attributes.position.count
      const c = new Float32Array(n * 3)
      for (let i = 0; i < n; i += 1) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
      g.setAttribute('aZone', new THREE.BufferAttribute(new Float32Array(n).fill(zone), 1))
      // Side number plus the height the wall sinks to, packed in one number: 2.038 = east, down to 0.38.
      g.setAttribute('aWall', new THREE.BufferAttribute(new Float32Array(n).fill(wall ? WALLS[wall].index + low / 10 : 0), 1))
      items.push(g)
    },
    merge() {
      if (!items.length) return null
      const g = mergeGeometries(items, false)
      items.forEach((it) => it.dispose())
      g.computeBoundingSphere()
      return g
    },
  }
}

/** Stretches of a wall that is `length` long, leaving out the openings [from, to]. t = 0 is the middle. */
export function wallRuns(length, openings = []) {
  const out = []
  let from = -length / 2
  for (const [a, b] of [...openings].sort((p, q) => p[0] - q[0])) {
    if (a - from > 0.3) out.push([from, a])
    from = Math.max(from, b)
  }
  if (length / 2 - from > 0.3) out.push([from, length / 2])
  return out
}

/** Moves a piece built along +x (its inside facing +z) onto one side of a room. */
function onSide(g, d, side, inset = 0.12) {
  const [cx, cz] = d.center
  const [w, dd] = d.size
  if (side === 'north') return g.translate(cx, 0, cz - dd / 2 + inset)
  if (side === 'south') return g.translate(cx, 0, cz + dd / 2 - inset)
  if (side === 'east') return g.rotateY(-Math.PI / 2).translate(cx + w / 2 - inset, 0, cz)
  return g.rotateY(Math.PI / 2).translate(cx - w / 2 + inset, 0, cz)
}

export function buildRooms(layout, colors) {
  const solid = collector()
  const frame = collector()
  const glass = []
  const zones = layout.districts.map((d) => d.id)
  const last = zones.length // the slab, the road and the guard wall: never dragged
  const slabColor = colors.slab
  // ---- the platform everything stands on, and the road ----
  const s = slabRect(layout)
  const width = s.maxX - s.minX
  const depth = s.maxZ - s.minZ
  const [sx, sz] = [(s.minX + s.maxX) / 2, (s.minZ + s.maxZ) / 2]
  const lying = (shape, h, y, options) => at(plate(shape, h, options), 0, y - h / 2, 0, { rx: -Math.PI / 2 })
  solid.add(part(lying(roundedRect(width, depth, 1.1), SLAB_DEPTH, SLAB_TOP, { bevel: 0.05, curve: 8 }).translate(sx, 0, sz), 'paint'), { zone: last, color: slabColor })
  solid.add(part(at(groundFrame(width - 0.24, depth - 0.24, 0.05, 1, 0.012), sx, SLAB_TOP, sz), 'glow', { glow: 0.42 }), { zone: last, color: colors.conduit })
  if (layout.guard) {
    // Lane lines beside the cable run.
    const from = s.minX + 0.9
    const to = s.maxX - 1.1
    for (const z of [-1.62, 1.62]) solid.add(part(box(to - from, 0.012, 0.04, (from + to) / 2, SLAB_TOP, z), 'paint', { tone: 0.62 }), { zone: last, color: colors.muted })
    guardWall(layout.guard, solid, { zone: last, color: colors.conduit })
  }
  const net = Object.values(layout.nodes).find((n) => n.type === 'internet')
  if (net && net.position[0] - 1.7 > s.maxX && Math.abs(net.position[2] - sz) < depth / 2) {
    const from = s.maxX - 0.15
    const to = net.position[0] - 1.5
    solid.add(part(block(to - from, 0.2, 1.3, (from + to) / 2, SLAB_TOP - 0.2, net.position[2], 0.03), 'dark', { tone: 1.5 }), { zone: last, color: slabColor })
  }
  // ---- rooms ----
  layout.districts.forEach((d, zone) => {
    const color = colors[`zone_${d.id}`] || colors.conduit
    const style = styleOf(d.id)
    const [w, dd] = d.size
    const put = (parts, extra = {}) => solid.add(parts, { zone, color, ...extra })
    put(part(lying(roundedRect(w, dd, 0.28), 0.12, 0, { bevel: 0.01, curve: 4 }).translate(d.center[0], 0, d.center[1]), 'floor', { phase: style.floor, tone: style.tone }))
    put(part(at(groundFrame(w - 0.02, dd - 0.02, 0.07, 0.27, 0.03), d.center[0], 0, d.center[1]), 'glow', { glow: 0.5 }))
    for (const side of Object.keys(WALLS)) roomWall(d, side, style, { solid, frame, glass, zone, color, colors })
    furnish(d, layout, put, colors)
  })
  if (layout.vault) buildVault(layout, solid, zones.indexOf(layout.vault.zone), colors)
  const out = { zones, solid: solid.merge(), frame: frame.merge(), glass: null, slab: s }
  if (glass.length) {
    out.glass = mergeGeometries(glass, false)
    glass.forEach((g) => g.dispose())
    out.glass.computeBoundingSphere()
  }
  return out
}

/** The platform's outline: rooms, road and the edge gate; the Internet stays outside. */
function slabRect(layout) {
  const xs = []
  const zs = []
  for (const d of layout.districts) { xs.push(d.center[0] - d.size[0] / 2, d.center[0] + d.size[0] / 2); zs.push(d.center[1] - d.size[1] / 2, d.center[1] + d.size[1] / 2) }
  for (const n of Object.values(layout.nodes)) {
    if (n.type === 'internet') continue
    const r = n.kind === 'infra' ? 1.1 : 1.25
    xs.push(n.position[0] - r, n.position[0] + r)
    zs.push(n.position[2] - r, n.position[2] + r)
  }
  return { minX: Math.min(...xs) - 0.75, maxX: Math.max(...xs) + 0.55, minZ: Math.min(...zs) - 0.75, maxZ: Math.max(...zs) + SIGN + 0.2 }
}

function roomWall(d, side, style, { solid, frame, glass, zone, color, colors }) {
  const length = (side === 'north' || side === 'south' ? d.size[0] : d.size[1]) - 0.3
  // The side facing the road stays open where the cables come in; the side facing the viewer has no solid wall.
  const road = d.side === 'front' ? 'north' : 'south'
  const openings = side === road && d.switchX !== undefined ? [[d.switchX - d.center[0] - 1.2, d.switchX - d.center[0] + 1.2]] : []
  const knee = side === 'south' ? 0 : style.knee
  for (const [a, b] of wallRuns(length, openings)) {
    const len = b - a
    const mid = (a + b) / 2
    if (knee) solid.add(part(onSide(box(len, knee, 0.1, mid, 0, 0), d, side), style.look, { tone: style.kneeTone }), { zone, color })
    const thin = []
    const count = Math.max(1, Math.round(len / style.post))
    const railColor = style.fill === 'rail' ? colors.hazard : color
    for (let i = 0; i <= count; i += 1) {
      const x = a + (len * i) / count
      if (style.fill === 'columns') {
        thin.push(part(onSide(cylinder(0.13, 0.15, style.top - 0.2, x, 0.06, 0, 12), d, side), 'paper', { tone: 0.82 }))
        thin.push(part(onSide(box(0.4, 0.1, 0.36, x, 0, 0), d, side), 'paper', { tone: 0.7 }))
      } else if (style.fill === 'glass') thin.push(part(onSide(box(0.06, style.top, 0.08, x, 0, 0), d, side), 'metal', { tone: 0.62 }))
      else thin.push(part(onSide(cylinder(0.04, 0.04, style.top, x, 0, 0, 6), d, side), style.fill === 'rail' ? 'paint' : 'metal', { tone: 0.8 }))
    }
    if (style.fill === 'columns') thin.push(part(onSide(block(len + 0.3, 0.2, 0.4, mid, style.top - 0.16, 0, 0.03), d, side), 'paper', { tone: 0.78 }), part(onSide(box(len + 0.1, 0.05, 0.42, mid, style.top - 0.09, 0), d, side), 'glow', { glow: 0.5 }))
    else if (style.fill === 'glass') thin.push(part(onSide(box(len + 0.06, 0.06, 0.1, mid, style.top, 0), d, side), 'metal', { tone: 0.8 }))
    else for (const k of style.fill === 'rail' ? [0.52, 1] : [0.34, 0.67, 1]) thin.push(part(onSide(box(len, 0.045, 0.045, mid, style.top * k - 0.045, 0), d, side), style.fill === 'rail' ? 'paint' : 'metal', { tone: k === 1 ? 0.95 : 0.7 }))
    frame.add(thin, { zone, color: railColor, wall: side, low: knee })
    if (style.fill === 'glass' || style.fill === 'fence') {
      const pane = onSide(new THREE.PlaneGeometry(len, style.top - knee).translate(mid, knee + (style.top - knee) / 2, 0), d, side).toNonIndexed()
      const n = pane.attributes.position.count
      pane.setAttribute('aZone', new THREE.BufferAttribute(new Float32Array(n).fill(zone), 1))
      pane.setAttribute('aWall', new THREE.BufferAttribute(new Float32Array(n).fill(WALLS[side].index + knee / 10), 1))
      glass.push(pane)
    }
  }
}

/** Low brick wall in front of the guarded rooms, with battlements; the DC firewall is its only gate. */
function guardWall({ z, x0, x1, gateX }, solid, extra) {
  const parts = []
  for (const [a, b] of [[x0, gateX - 1.72], [gateX + 1.72, x1]]) {
    const len = b - a
    if (len < 0.4) continue
    parts.push(part(box(len, 0.4, 0.36, (a + b) / 2, SLAB_TOP, z), 'brick'))
    const n = Math.max(1, Math.round(len / 0.72))
    for (let i = 0; i < n; i += 1) parts.push(part(box(0.36, 0.16, 0.36, a + ((i + 0.5) * len) / n, SLAB_TOP + 0.4, z), 'brick', { tone: 1.08 }))
  }
  solid.add(parts, extra)
}

const PLANT = (x, z, s = 1) => {
  const leaves = []
  for (let i = 0; i < 6; i += 1) {
    const a = i * 1.05
    leaves.push(part(at(new THREE.ConeGeometry(0.13 * s, 0.75 * s, 5).translate(0, 0.38 * s, 0), x, 0.36 * s, z, { rz: Math.cos(a) * 0.5, rx: Math.sin(a) * 0.5 }), 'paint', { tone: 0.85 + (i % 3) * 0.14 }))
  }
  return leaves
}
const POT = (x, z, s = 1) => part(cylinder(0.24 * s, 0.17 * s, 0.38 * s, x, 0, z, 12), 'paper', { tone: 0.8 })

/** Small things that make a room read as a real place. */
function furnish(d, layout, put, colors) {
  const [cx, cz] = d.center
  const [w, dd] = d.size
  const left = cx - w / 2
  const right = cx + w / 2
  const top = cz - dd / 2
  const bottom = cz + dd / 2
  const taken = (x, z, r = 1.9) => Object.values(layout.nodes).some((n) => Math.hypot(n.position[0] - x, n.position[2] - z) < r)
  if (d.id === 'campus') {
    for (const [x, z] of [[right - 0.5, bottom - 0.5], [left + 0.5, top + 0.55]]) {
      if (taken(x, z, 1.5)) continue
      put(POT(x, z))
      put(PLANT(x, z), { color: colors.plant })
    }
  } else if (d.id === 'servers' || d.id === 'datacenter') {
    // Cooling units on the back wall, each with a turning fan.
    const free = layout.vault?.zone === d.id ? w - layout.vault.size[0] : w
    const n = Math.max(1, Math.floor(free / 3.4))
    if (free > 2.4) for (let i = 0; i < n; i += 1) {
      const x = left + (free * (i + 0.5)) / n
      const z = top + 0.3
      const y = 1.18
      put([
        part(block(1.15, 0.72, 0.3, x, y, z, 0.05), 'body', { tone: 1.12 }),
        part(at(hoop(0.27, 0.025, 0, 0, 0, { seg: 18, sides: 4 }), x - 0.22, y + 0.36, z + 0.16), 'metal'),
        ...[0, 1, 2].map((k) => part(at(box(0.44, 0.09, 0.02, 0, -0.045, 0).rotateZ((k * Math.PI) / 3), x - 0.22, y + 0.36, z + 0.165), 'dark', { tone: 1.8, move: { type: 'fan', speed: 5, pivot: [x - 0.22, y + 0.36, z + 0.165] } })),
        ...[0, 1, 2, 3].map((k) => part(box(0.34, 0.03, 0.02, x + 0.32, y + 0.2 + k * 0.1, z + 0.155), 'dark', { tone: 1.3 })),
        part(box(0.05, 0.05, 0.02, x + 0.45, y + 0.6, z + 0.155), 'led', { phase: i * 0.4, glow: 1.4 }),
      ])
    }
  } else if (d.id === 'dmz') {
    // Bollards at the entrance and a floodlight in the far corner.
    const g = d.switchX ?? cx
    for (const s of [-1, 1]) {
      const x = g + s * 1.42
      if (x > left + 0.2 && x < right - 0.2) put([part(cylinder(0.09, 0.11, 0.6, x, 0, top + 0.12, 10), 'hazard'), part(ball(0.09, x, 0.61, top + 0.12, 10), 'metal')])
    }
    put(part(box(w - 0.6, 0.016, 0.16, cx, 0, bottom - 0.24), 'hazard'))
  } else if (d.id === 'iot') {
    const x = left + 0.5
    const z = top + 0.6
    if (!taken(x, z, 1.5)) {
      put([
        part(cylinder(0.3, 0.3, 1.1, x, 0.1, z, 14), 'metal', { tone: 0.85 }), part(ball(0.3, x, 1.2, z, 14), 'metal', { tone: 0.85 }),
        part(ring(0.305, 0.03, x, 0.75, z, { seg: 16, sides: 4 }), 'glow', { glow: 0.7 }), part(cylinder(0.36, 0.36, 0.1, x, 0, z, 14), 'dark', { tone: 1.4 }),
      ])
    }
  }
}

/** The vault around the crown jewel: a thick steel wall, an open round door and a gold-inlaid platform. */
function buildVault(layout, solid, zone, colors) {
  const { center: [x, z], size: [w, dd] } = layout.vault
  const d = layout.districts.find((it) => it.id === layout.vault.zone)
  const gold = colors.hazard
  const put = (parts, color = gold) => solid.add(parts, { zone, color })
  const right = Math.min(x + w / 2, d.center[0] + d.size[0] / 2 - 0.1)
  const left = x - w / 2 + 0.05
  const back = Math.max(z - dd / 2 + 0.1, d.center[1] - d.size[1] / 2 + 0.12)
  const h = 2.35
  const len = right - left
  const mid = (left + right) / 2
  put([
    part(block(len, h, 0.34, mid, 0, back + 0.1, 0.05), 'metal', { tone: 0.5 }),
    ...[0.42, 1.12, 1.82].map((y) => part(box(len - 0.1, 0.05, 0.02, mid, y, back + 0.275), 'metal', { tone: 0.95 })),
    part(box(len, 0.07, 0.38, mid, h, back + 0.1), 'glow', { glow: 0.75 }),
    ...[-1, 1].flatMap((s) => [0.24, 0.94, 1.64].map((y) => part(at(drum(0.06, 0.05, 0, 0, 0, { seg: 8, bevel: 0.01 }), s > 0 ? right - 0.2 : left + 0.2, y, back + 0.27, { rx: Math.PI / 2 }), 'metal', { tone: 1.1 }))),
    part(block(0.3, 1.5, 1.5, right - 0.1, 0, back + 1, 0.05), 'metal', { tone: 0.45 }),
    part(block(0.3, 1.5, 0.9, left + 0.1, 0, back + 0.6, 0.05), 'metal', { tone: 0.45 }),
  ])
  // Platform with two gold rings.
  put([
    part(drum(1.92, DAIS / 2, x, 0, z, { seg: 44, bevel: 0.03 }), 'metal', { tone: 0.42 }),
    part(drum(1.72, DAIS / 2, x, DAIS / 2, z, { seg: 44, bevel: 0.03 }), 'metal', { tone: 0.56 }),
    part(ring(1.82, 0.025, x, DAIS / 2 + 0.01, z, { seg: 48, sides: 4 }), 'glow', { glow: 1 }),
    part(ring(2.14, 0.03, x, 0.02, z, { seg: 48, sides: 4 }), 'glow', { glow: 0.6 }),
  ])
  // The round door, swung open at the front left.
  const r = 0.98
  const door = [
    part(drum(r, 0.26, 0, 0, 0, { seg: 40, bevel: 0.05 }), 'metal', { tone: 0.66 }),
    part(ring(r * 0.8, 0.045, 0, 0.27, 0, { seg: 40, sides: 5 }), 'glow', { glow: 0.8 }),
    part(drum(r * 0.62, 0.06, 0, 0.26, 0, { seg: 32, bevel: 0.02 }), 'metal', { tone: 0.5 }),
    ...Array.from({ length: 8 }, (_, i) => part(drum(0.055, 0.05, Math.cos((i * Math.PI) / 4) * r * 0.9, 0.26, Math.sin((i * Math.PI) / 4) * r * 0.9, { seg: 8, bevel: 0.01 }), 'metal', { tone: 1.15 })),
    ...[0, 1, 2].map((i) => part(at(box(r * 0.86, 0.05, 0.07), 0, 0.4, 0, { ry: (i * Math.PI) / 3 }), 'metal', { tone: 1.15 })),
    part(ring(r * 0.4, 0.035, 0, 0.42, 0, { seg: 24, sides: 5 }), 'metal', { tone: 1.2 }),
    part(cylinder(0.1, 0.1, 0.2, 0, 0.3, 0, 12), 'metal', { tone: 1.2 }),
  ]
  const hinge = [left + 0.62, r + 0.14, z + dd * 0.16]
  const turn = new THREE.Matrix4().makeRotationY(0.62).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).setPosition(...hinge)
  put(door.map((g) => g.applyMatrix4(turn)))
  put([part(box(0.5, 0.14, 0.4, hinge[0], 0, hinge[2]), 'dark', { tone: 1.6 })])
}

// ---------- district names ----------

const NAME_ROW = 96
const NAME_WIDTH = 1024

/**
 * The districts' names as signs on the platform in front of each room. The shader tilts them toward the camera
 * (uTilt), so they are readable at any angle and lie flat from straight above. They fade when the camera is close.
 */
export function buildNames(layout) {
  const canvas = document.createElement('canvas')
  canvas.width = NAME_WIDTH
  canvas.height = NAME_ROW * Math.max(1, layout.districts.length)
  const ctx = canvas.getContext('2d')
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-ui').trim() || 'sans-serif'
  ctx.textBaseline = 'middle'
  const position = []
  const local = []
  const uv = []
  const zone = []
  const boxes = []
  layout.districts.forEach((d, i) => {
    const y = i * NAME_ROW
    ctx.fillStyle = 'white'
    ctx.font = `600 62px ${font}`
    ctx.fillText(String(d.name), 6, y + NAME_ROW / 2 + 2, NAME_WIDTH * 0.8)
    const nameWidth = Math.min(ctx.measureText(String(d.name)).width, NAME_WIDTH * 0.8)
    const [left, right] = [d.center[0] - d.size[0] / 2, d.center[0] + d.size[0] / 2]
    // Right of the DC firewall the name keeps to the right end of its room, where the gate does not hide it. In the
    // back row it also stays clear of the room's switch, and leaves out the count when there is no room for it.
    const toRight = d.guarded && layout.guard && d.center[0] > layout.guard.gateX
    const free = d.side === 'front' || d.switchX === undefined ? d.size[0] - 0.3 : toRight ? right - d.switchX - 0.95 : d.switchX - left - 0.95
    ctx.font = `400 46px ${font}`
    const count = `${d.hostCount} host${d.hostCount === 1 ? '' : 's'}`
    const full = Math.min(NAME_WIDTH, nameWidth + ctx.measureText(count).width + 40)
    const withCount = (full / NAME_ROW) * 0.8 <= free
    const px = withCount ? full : nameWidth + 12
    if (withCount) {
      ctx.globalAlpha = 0.68
      ctx.fillText(count, 6 + nameWidth + 26, y + NAME_ROW / 2 + 5)
      ctx.globalAlpha = 1
    }
    const h = Math.min(0.9, (free * NAME_ROW) / px)
    const w = (px / NAME_ROW) * h
    const x = toRight ? right - 0.1 - w : left + 0.1
    // In front of the room; behind the brick wall just high enough to look over it.
    const hinge = [x, 0.02, d.center[1] + d.size[1] / 2 + (d.side === 'front' ? 1 : d.guarded ? 0.3 : 0.85)]
    boxes.push({ zone: i, hinge, w, h })
    const [u1, v0, v1] = [px / NAME_WIDTH, 1 - (y + NAME_ROW) / canvas.height, 1 - y / canvas.height]
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      position.push(...hinge)
      local.push(a * w, b * h)
      uv.push(a * u1, b ? v1 : v0)
      zone.push(i)
    }
  })
  const texture = new THREE.CanvasTexture(canvas)
  texture.anisotropy = 4
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 2))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('aZone', new THREE.Float32BufferAttribute(zone, 1))
  return { geometry, texture, boxes }
}

export function namesMaterial(texture, color, shift) {
  return new THREE.ShaderMaterial({
    defines: { MODEL_ZONES: shift.length },
    uniforms: { uMap: { value: texture }, uColor: { value: color.clone() }, uTilt: { value: 0.7 }, uShift: { value: shift }, uOpacity: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute vec2 aLocal; attribute float aZone; uniform float uTilt; uniform vec2 uShift[MODEL_ZONES]; varying vec2 vUv; varying float vFade;
      void main() {
        vUv = uv; vec3 p = position + vec3(aLocal.x, aLocal.y * cos(uTilt), -aLocal.y * sin(uTilt));
        p.xz += uShift[int(aZone + 0.5)]; vFade = smoothstep(9.0, 16.0, distance(cameraPosition, p));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; varying float vFade;
      void main() {
        gl_FragColor = vec4(uColor, texture2D(uMap, vUv).a * uOpacity * vFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  })
}
