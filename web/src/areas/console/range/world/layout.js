// Digital-twin city layout: each network zone becomes a district around the domain-core plaza,
// hosts sit on a street grid (racks stack servers vertically), and infrastructure sits on the boundaries.
// Pure and deterministic: the same network always gives the same positions.

export const ZONE_ORDER = ['core', 'campus', 'dmz', 'servers', 'datacenter', 'iot']

// Compass placement (x east, z south). Datacenter is north, the internet is east beyond the DMZ.
const ZONE_ANGLE = { datacenter: -90, servers: -150, iot: -30, campus: 150, dmz: 30 }

export const SPACING = 3.4
const RACK_SPACING = 2.4
const SLOT_HEIGHT = 0.62

function gridFootprint(count, spacing = SPACING) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count * 1.4)))
  const rows = Math.max(1, Math.ceil(count / cols))
  return { cols, rows, width: cols * spacing + 2.6, depth: rows * spacing + 2.6 }
}

function rackFootprint(racks, perRow = 4) {
  const cols = Math.min(perRow, Math.max(1, racks))
  const rows = Math.max(1, Math.ceil(racks / perRow))
  return { cols, rows, width: cols * RACK_SPACING * 1.6 + 3, depth: rows * RACK_SPACING * 2 + 3 }
}

/** Splits a zone's hosts into rack-mounted and free-standing groups (decoys always stand on the street). */
export function zoneGroups(hosts) {
  const racks = new Map()
  const free = []
  for (const host of hosts) {
    if (host.rack && !host.decoy) {
      if (!racks.has(host.rack)) racks.set(host.rack, [])
      racks.get(host.rack).push(host)
    } else {
      free.push(host)
    }
  }
  const rackList = [...racks.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([id, list]) => ({ id, hosts: list.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0)) }))
  return { racks: rackList, free: free.sort((a, b) => Number(Boolean(a.decoy)) - Number(Boolean(b.decoy)) || a.id.localeCompare(b.id)) }
}

export function computeLayout(network) {
  if (!network || !Array.isArray(network.hosts)) throw new Error('computeLayout needs a generated network.')
  const zonesById = Object.fromEntries((network.zones || []).map((z) => [z.id, z]))
  const byZone = new Map()
  for (const host of network.hosts) {
    if (!byZone.has(host.zone)) byZone.set(host.zone, [])
    byZone.get(host.zone).push(host)
  }
  const footprints = {}
  for (const [zone, hosts] of byZone) {
    const { racks, free } = zoneGroups(hosts)
    const freeFp = gridFootprint(free.length)
    const rackFp = racks.length ? rackFootprint(racks.length) : { width: 0, depth: 0, cols: 0, rows: 0 }
    footprints[zone] = {
      racks, free, freeFp, rackFp,
      width: Math.max(freeFp.width, rackFp.width, 8),
      depth: (free.length ? freeFp.depth : 0) + (racks.length ? rackFp.depth : 0) + (free.length && racks.length ? 1 : 0) + 1,
    }
    footprints[zone].depth = Math.max(footprints[zone].depth, 8)
  }
  const core = footprints.core || { width: 8, depth: 8 }
  const coreRadius = Math.hypot(core.width, core.depth) / 2
  const districts = []
  const nodes = {}
  const place = (zone, cx, cz) => {
    const fp = footprints[zone]
    districts.push({ id: zone, name: zonesById[zone]?.name || zone, center: [cx, cz], size: [fp.width, fp.depth], hostCount: (byZone.get(zone) || []).length })
    let z0 = cz - fp.depth / 2 + 1.8
    if (fp.free.length) {
      const { cols } = fp.freeFp
      fp.free.forEach((host, i) => {
        const col = i % cols
        const row = Math.floor(i / cols)
        const x = cx - ((cols - 1) * SPACING) / 2 + col * SPACING
        const z = z0 + row * SPACING + 0.4
        nodes[host.id] = { id: host.id, kind: 'host', zone, position: [x, 0, z], rack: null, slot: null }
      })
      z0 += fp.freeFp.depth
    }
    if (fp.racks.length) {
      const { cols } = fp.rackFp
      fp.racks.forEach((rack, r) => {
        const col = r % cols
        const row = Math.floor(r / cols)
        const x = cx - ((cols - 1) * RACK_SPACING * 1.6) / 2 + col * RACK_SPACING * 1.6
        const z = z0 + row * RACK_SPACING * 2 + 0.6
        rack.hosts.forEach((host, s) => {
          nodes[host.id] = { id: host.id, kind: 'host', zone, position: [x, 0.35 + s * SLOT_HEIGHT, z], rack: rack.id, slot: s, rackBase: [x, 0, z] }
        })
      })
    }
  }
  if (byZone.has('core')) place('core', 0, 0)
  for (const zone of ZONE_ORDER.slice(1)) {
    if (!byZone.has(zone)) continue
    const fp = footprints[zone]
    const radius = coreRadius + Math.hypot(fp.width, fp.depth) / 2 + 7
    const angle = (ZONE_ANGLE[zone] * Math.PI) / 180
    place(zone, round(Math.cos(angle) * radius), round(Math.sin(angle) * radius))
  }
  // Any zone the generator adds later gets a slot on an outer ring so nothing is lost.
  const extra = [...byZone.keys()].filter((z) => !ZONE_ORDER.includes(z)).sort()
  extra.forEach((zone, i) => {
    const angle = (2 * Math.PI * (i + 0.5)) / Math.max(extra.length, 1)
    const fp = footprints[zone]
    const radius = coreRadius * 2 + Math.hypot(fp.width, fp.depth) + 16
    place(zone, round(Math.cos(angle) * radius), round(Math.sin(angle) * radius))
  })
  const districtOf = Object.fromEntries(districts.map((d) => [d.id, d]))
  // Infrastructure: zone switches on the edge facing the core, firewalls and router on the boundaries.
  for (const item of network.infra || []) {
    let position
    if (item.type === 'switch' && districtOf[item.zone]) {
      const d = districtOf[item.zone]
      const toCore = normalize2([-d.center[0], -d.center[1]])
      const edge = item.zone === 'core' ? [d.center[0], d.center[1] + d.size[1] / 2 + 1.2]
        : [d.center[0] + toCore[0] * (Math.min(d.size[0], d.size[1]) / 2 + 1.4), d.center[1] + toCore[1] * (Math.min(d.size[0], d.size[1]) / 2 + 1.4)]
      position = [edge[0], 0, edge[1]]
    } else if (item.id === 'core-rtr' || (item.type === 'router' && !nodes['core-rtr'])) {
      const d = districtOf.core
      position = d ? [d.center[0] + d.size[0] / 2 + 3.2, 0, d.center[1] + d.size[1] / 2 + 3.2] : [0, 0, 0]
    } else if (item.id === 'dc-fw') {
      const d = districtOf.datacenter || districtOf.servers
      position = d ? [d.center[0] * 0.55, 0, d.center[1] * 0.55 + 2] : [0, 0, -12]
    } else if (item.id === 'edge-fw') {
      const d = districtOf.dmz
      position = d ? [d.center[0] + d.size[0] / 2 + 5, 0, d.center[1] - 1] : [20, 0, 0]
    } else if (item.type === 'internet') {
      const d = districtOf.dmz
      position = d ? [d.center[0] + d.size[0] / 2 + 18, 4.5, d.center[1] - 6] : [40, 4.5, 0]
    } else {
      position = [0, 0, 0]
    }
    nodes[item.id] = { id: item.id, kind: 'infra', zone: item.zone, type: item.type, position: position.map(round) }
  }
  const xs = Object.values(nodes).map((n) => n.position[0]).concat(districts.flatMap((d) => [d.center[0] - d.size[0] / 2, d.center[0] + d.size[0] / 2]))
  const zs = Object.values(nodes).map((n) => n.position[2]).concat(districts.flatMap((d) => [d.center[1] - d.size[1] / 2, d.center[1] + d.size[1] / 2]))
  const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }
  bounds.center = [(bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2]
  bounds.radius = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2
  return { districts, nodes, bounds }
}

/** Ordered physical route between two nodes through the link graph (for drawing a path as a list of node ids). */
export function linkAdjacency(links) {
  const adj = new Map()
  for (const link of links || []) {
    if (!adj.has(link.a)) adj.set(link.a, [])
    if (!adj.has(link.b)) adj.set(link.b, [])
    adj.get(link.a).push({ to: link.b, id: link.id })
    adj.get(link.b).push({ to: link.a, id: link.id })
  }
  return adj
}

function normalize2(v) {
  const l = Math.hypot(v[0], v[1])
  return l > 1e-9 ? [v[0] / l, v[1] / l] : [0, 1]
}

function round(v) {
  return Math.round(v * 1000) / 1000
}
