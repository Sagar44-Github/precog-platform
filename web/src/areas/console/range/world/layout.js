// Where everything stands. The network is drawn as one compact building plan: a road runs through the middle with the
// core router on it; user-facing rooms (office, DMZ yard) are in front of the road, server rooms behind it. The two
// guarded rooms (data centre, domain core) share a brick wall with the DC firewall as its only gate, the edge firewall
// closes the road at the right end, and the Internet stands outside. Rooms are sized to their hosts, so the plan fills
// the view at any network size.
// Pure and deterministic: the same network always gives the same positions. Units: a host tile is 2.5 wide.
//   x runs left to right, z runs from the back (negative) to the front; floors are at y = 0.
import { RACK_BASE, UNIT_HEIGHT } from './scale.js'

export const ZONE_ORDER = ['core', 'campus', 'dmz', 'servers', 'datacenter', 'iot']
/** Zones behind the DC firewall. */
export const GUARDED = ['datacenter', 'core']

export const SPACING = 3.6 // between free-standing hosts in a row
export const ROW = 3.5 // between rows of hosts
export const ROAD = 4 // width of the road
export const GUARD = 1.55 // strip between the guarded rooms and their wall
const RACK_X = 2.26
const RACK_Z = 3.1
const VAULT = { width: 5.3, depth: 4.4 }
export const DAIS = 0.24 // height of the vault's round platform, where the crown jewel stands
const PAD = 0.5
const GAP = 1.1 // between rooms in a row
const BACK = { head: 0.45, foot: 1.75 } // free strip behind the first row; cables and switch in front of the last
const FRONT = { head: 1.45, foot: 0.6 } // switch and cables at the road; the caption of the last row
export const SIGN = 1.15 // strip of the platform in front of the front rooms, for their names
const MIN_WIDTH = 5.4
const OUTSIDE = 7.1 // gate and Internet, to the right of the rooms
const ASPECT = 1.78 // of the free part of a typical view

/** Splits a zone's hosts into the crown jewel (its own vault), rack-mounted and free-standing groups (decoys last). */
export function zoneGroups(hosts) {
  const racks = new Map()
  const free = []
  let vault = null
  for (const host of hosts) {
    if (host.crown_jewel && !host.decoy && !vault) vault = host
    else if (host.rack && !host.decoy) {
      if (!racks.has(host.rack)) racks.set(host.rack, [])
      racks.get(host.rack).push(host)
    } else free.push(host)
  }
  const rackList = [...racks.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([id, list]) => ({ id, hosts: list.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0)) }))
  return { vault, racks: rackList, free: free.sort((a, b) => Number(Boolean(a.decoy)) - Number(Boolean(b.decoy)) || a.id.localeCompare(b.id)) }
}

/** Width a room needs for its hosts when it is `rows` deep, and how they are divided. */
function roomFor(group, rows, { decoys = true } = {}) {
  const free = decoys ? group.free : group.free.filter((h) => !h.decoy)
  const cols = Math.ceil(free.length / rows)
  const rackRows = Math.max(1, Math.floor((rows * ROW + 0.4) / RACK_Z))
  const rackCols = Math.ceil(group.racks.length / rackRows)
  const racks = rackCols ? rackCols * RACK_X + 0.3 : 0
  const vault = group.vault ? VAULT.width : 0
  const content = racks + cols * SPACING + vault
  return { cols, rackRows, rackCols, racks, vault, content, width: Math.max(MIN_WIDTH, content + PAD * 2) }
}

const rowWidth = (rooms) => rooms.reduce((s, r) => s + r.width, 0) + Math.max(0, rooms.length - 1) * GAP

/** Picks how deep the two rows of rooms are, and where the IoT room goes, so the whole plan is largest on screen. */
function plan(groups) {
  const zones = Object.keys(groups)
  const fixedBack = zones.filter((z) => !['campus', 'dmz', 'iot'].includes(z))
  const fixedFront = zones.filter((z) => ['campus', 'dmz'].includes(z))
  const options = zones.includes('iot') ? ['back', 'front'] : ['back']
  let best = null
  for (const iot of options) {
    const back = iot === 'back' && zones.includes('iot') ? ['iot', ...fixedBack] : fixedBack
    const front = iot === 'front' ? [...fixedFront, 'iot'] : fixedFront
    for (let rb = 1; rb <= 7; rb += 1) for (let rf = 1; rf <= 8; rf += 1) {
      const wb = rowWidth(back.map((z) => roomFor(groups[z], rb, { decoys: false })))
      const wf = rowWidth(front.map((z) => roomFor(groups[z], rf, { decoys: false })))
      const depth = (back.length ? rb * ROW + BACK.head + BACK.foot : 0) + GUARD + ROAD + (front.length ? rf * ROW + FRONT.head + FRONT.foot : 0)
      const width = Math.max(wb, wf) + OUTSIDE
      const score = Math.max((width * 1.1) / ASPECT, depth * 0.66 + 2.5) + Math.abs(wb - wf) * 0.06
      if (!best || score < best.score - 1e-9) best = { score, back, front, rb, rf }
    }
  }
  return best
}

export function computeLayout(network) {
  if (!network || !Array.isArray(network.hosts)) throw new Error('computeLayout needs a generated network.')
  const names = Object.fromEntries((network.zones || []).map((z) => [z.id, z.name]))
  const byZone = new Map()
  for (const host of network.hosts) {
    if (!byZone.has(host.zone)) byZone.set(host.zone, [])
    byZone.get(host.zone).push(host)
  }
  const groups = Object.fromEntries([...byZone.entries()].map(([z, hosts]) => [z, zoneGroups(hosts)]))
  const p = plan(groups)
  // Left to right: unguarded rooms, then the data centre, then the core. In front: office, IoT, DMZ next to the edge gate.
  const rank = (z) => ({ iot: 1, servers: 2, datacenter: 8, core: 9 }[z] ?? 5)
  const back = [...p.back].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const frontRank = { campus: 1, iot: 2, dmz: 3 }
  const front = [...p.front].sort((a, b) => frontRank[a] - frontRank[b])

  const rooms = {}
  for (const z of back) rooms[z] = roomFor(groups[z], p.rb)
  for (const z of front) rooms[z] = roomFor(groups[z], p.rf)
  const total = Math.max(rowWidth(back.map((z) => rooms[z])), rowWidth(front.map((z) => rooms[z])), 12)
  const districts = []
  const nodes = {}
  const placeRow = (list, z0, depth, side, rows) => {
    if (!list.length) return
    // The shorter row is stretched: rooms grow up to a third, the rest widens the passages between them.
    const natural = list.reduce((s, z) => s + rooms[z].width, 0)
    const grow = Math.min(0.32, Math.max(0, (total - rowWidth(list.map((z) => rooms[z]))) / natural))
    const width = natural * (1 + grow)
    const gap = list.length > 1 ? Math.min(3.4, (total - width) / (list.length - 1)) : 0
    let x = -(width + gap * (list.length - 1)) / 2
    for (const zone of list) {
      const w = rooms[zone].width * (1 + grow)
      const d = { id: zone, name: names[zone] || zone, center: [round(x + w / 2), round(z0 + depth / 2)], size: [round(w), round(depth)], hostCount: byZone.get(zone).length, side, guarded: GUARDED.includes(zone) }
      districts.push(d)
      placeHosts(d, groups[zone], rooms[zone], rows, nodes)
      x += w + gap
    }
  }
  const backDepth = p.rb * ROW + BACK.head + BACK.foot
  const frontDepth = p.rf * ROW + FRONT.head + FRONT.foot
  placeRow(back, -ROAD / 2 - GUARD - backDepth, backDepth, 'back', p.rb)
  placeRow(front, ROAD / 2, frontDepth, 'front', p.rf)
  const district = Object.fromEntries(districts.map((d) => [d.id, d]))

  // ---- network equipment ----
  const guarded = back.filter((z) => GUARDED.includes(z)).map((z) => district[z])
  const open = back.filter((z) => !GUARDED.includes(z)).map((z) => district[z])
  const left = (d) => d.center[0] - d.size[0] / 2
  const right = (d) => d.center[0] + d.size[0] / 2
  const wallZ = -ROAD / 2 - 0.3
  const gateX = guarded.length > 1 ? (right(guarded[0]) + left(guarded[1])) / 2 : guarded.length ? guarded[0].center[0] : total / 4
  const routerX = round(open.length && guarded.length ? Math.min(gateX - 4.4, (right(open[open.length - 1]) + left(guarded[0])) / 2) : -total / 6)
  const edgeX = round(total / 2 + 1.5)
  const spots = {
    'core-rtr': { position: [routerX, 0, 0] },
    'dc-fw': { position: [round(gateX), 0, round(wallZ)] },
    // Turned a little toward the viewer, so the gate reads as a gate although the road runs across the view.
    'edge-fw': { position: [edgeX, 0, 0], rotation: 0.9 },
  }
  let spare = 0
  for (const item of network.infra || []) {
    const d = district[item.zone]
    let spot = spots[item.id]
    if (item.type === 'switch' && d) {
      const near = d.guarded ? gateX : d.id === 'dmz' ? edgeX : routerX
      // Clear of the DC firewall, which would hide a switch right behind it.
      const inset = Math.min(d.guarded ? (near > d.center[0] ? 2.5 : 1.7) : 1.05, d.size[0] / 2 - 0.9)
      const x = Math.max(left(d) + inset, Math.min(right(d) - inset, near))
      spot = { position: [round(x), 0, round(d.side === 'back' ? d.center[1] + d.size[1] / 2 - 0.62 : d.center[1] - d.size[1] / 2 + 0.62)] }
      d.switchX = spot.position[0]
    } else if (item.type === 'internet') spot = { position: [round(edgeX + 3.9), 0, 0] }
    else if (!spot) { spot = { position: [round(routerX - 3.2 - spare * 2.8), 0, 0] }; spare += 1 }
    nodes[item.id] = { id: item.id, kind: 'infra', zone: item.zone, type: item.type, position: spot.position, rotation: spot.rotation || 0 }
  }
  const layout = { districts, nodes }
  const crown = network.hosts.find((h) => h.crown_jewel && !h.decoy && nodes[h.id])
  layout.vault = crown ? { host: crown.id, zone: crown.zone, center: [nodes[crown.id].position[0], nodes[crown.id].position[2]], size: [VAULT.width, VAULT.depth] } : null
  layout.guard = guarded.length && nodes['dc-fw'] ? { z: round(wallZ), x0: round(left(guarded[0])), x1: round(right(guarded[guarded.length - 1])), back: round(-ROAD / 2 - GUARD), gateX: round(gateX) } : null
  layout.bounds = computeBounds(layout)
  return layout
}

function placeHosts(d, group, room, rows, nodes) {
  const strips = d.side === 'back' ? BACK : FRONT
  const top = d.center[1] - d.size[1] / 2 + strips.head
  const inner = d.size[0] - PAD * 2
  // Free hosts spread a little when the room is wider than they need.
  const step = room.cols ? Math.min(SPACING * 1.35, (inner - room.racks - room.vault) / room.cols) : 0
  const used = room.racks + room.cols * step + room.vault
  let x = d.center[0] - used / 2
  group.racks.forEach((rack, i) => {
    const col = i % room.rackCols
    const row = Math.floor(i / room.rackCols)
    const rx = round(x + (col + 0.5) * RACK_X)
    const rz = round(top + (rows * ROW * (row + 0.5)) / room.rackRows)
    rack.hosts.forEach((host, s) => {
      nodes[host.id] = { id: host.id, kind: 'host', zone: d.id, position: [rx, round(RACK_BASE + s * UNIT_HEIGHT), rz], rack: rack.id, slot: s, rackBase: [rx, 0, rz] }
    })
  })
  x += room.racks
  group.free.forEach((host, i) => {
    const col = i % room.cols
    const row = Math.floor(i / room.cols)
    // The last, shorter row is centred like the others start: hosts keep their column.
    nodes[host.id] = { id: host.id, kind: 'host', zone: d.id, position: [round(x + (col + 0.5) * step), 0, round(top + (row + 0.5) * ROW)], rack: null, slot: null }
  })
  x += room.cols * step
  if (group.vault) {
    nodes[group.vault.id] = { id: group.vault.id, kind: 'host', zone: d.id, position: [round(x + VAULT.width / 2), DAIS, round(top + (rows - 0.5) * ROW)], rack: null, slot: null, vault: true }
  }
}

/** Ground rectangle around everything, with room for the models that stand outside the rooms. */
export function computeBounds(layout) {
  const xs = []
  const zs = []
  for (const d of layout.districts) {
    xs.push(d.center[0] - d.size[0] / 2, d.center[0] + d.size[0] / 2)
    zs.push(d.center[1] - d.size[1] / 2, d.center[1] + d.size[1] / 2 + (d.side === 'front' ? SIGN : 0))
  }
  for (const n of Object.values(layout.nodes)) {
    const r = n.type === 'internet' ? 1.75 : n.type === 'firewall' ? 1.6 : n.type === 'router' ? 1.5 : 1.25
    xs.push(n.position[0] - r, n.position[0] + r)
    zs.push(n.position[2] - r, n.position[2] + r)
  }
  const bounds = { minX: round(Math.min(...xs)), maxX: round(Math.max(...xs)), minZ: round(Math.min(...zs)), maxZ: round(Math.max(...zs)) }
  bounds.center = [(bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2]
  bounds.radius = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2
  bounds.height = 3.4
  return bounds
}

function round(v) {
  return Math.round(v * 1000) / 1000
}
