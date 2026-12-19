// Arrange mode: the user's own placement of hosts and districts on the ground. Pure (no DOM, no three.js).
// An arrangement only changes where things are drawn; the simulation, its state and its scores never see it.
//
// Format (version 1):
//   { version: 1, zones: { zoneId: [x, z] }, nodes: { nodeId: [x, z] }, locked: false }
// zones move a whole district (its hosts, racks and switch follow); nodes are absolute positions applied after.

export const ARRANGE_VERSION = 1
export const GRID = 1
export const TIDY_SPACING = 3.2
export const DISTRICT_GAP = 4
export const HISTORY_LIMIT = 50

export function emptyArrangement() {
  return { version: ARRANGE_VERSION, zones: {}, nodes: {}, locked: false }
}

/** Accepts anything (stored JSON, a saved session); returns a valid arrangement or an empty one. */
export function normalizeArrangement(value) {
  const out = emptyArrangement()
  if (!value || typeof value !== 'object' || value.version !== ARRANGE_VERSION) return out
  const pairs = (obj) => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {})
    .filter(([, p]) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) < 1e4))
    .map(([k, p]) => [k, [Number(p[0]), Number(p[1])]]))
  out.zones = pairs(value.zones)
  out.nodes = pairs(value.nodes)
  out.locked = Boolean(value.locked)
  return out
}

export function isEmptyArrangement(arr) {
  return !arr || (!Object.keys(arr.zones || {}).length && !Object.keys(arr.nodes || {}).length)
}

export function snap(value, grid = GRID) {
  return Math.round(value / grid) * grid
}

/** Storage key per pack and scenario seed. */
export function layoutKey(network) {
  return `precog.range.layout.${network?.preset || 'custom'}.${network?.seed ?? 0}`
}

function cloneLayout(layout) {
  return {
    districts: layout.districts.map((d) => ({ ...d, center: [...d.center], size: [...d.size] })),
    nodes: Object.fromEntries(Object.entries(layout.nodes).map(([id, n]) => [id, { ...n, position: [...n.position], rackBase: n.rackBase ? [...n.rackBase] : n.rackBase }])),
    bounds: { ...layout.bounds, center: [...layout.bounds.center] },
  }
}

export function computeBounds(layout) {
  const xs = Object.values(layout.nodes).map((n) => n.position[0]).concat(layout.districts.flatMap((d) => [d.center[0] - d.size[0] / 2, d.center[0] + d.size[0] / 2]))
  const zs = Object.values(layout.nodes).map((n) => n.position[2]).concat(layout.districts.flatMap((d) => [d.center[1] - d.size[1] / 2, d.center[1] + d.size[1] / 2]))
  const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }
  bounds.center = [(bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2]
  bounds.radius = Math.hypot(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2
  return bounds
}

/** Nodes that travel with a district: its hosts (racks included) and its zone switch. */
export function zoneMembers(layout, zoneId) {
  return Object.values(layout.nodes).filter((n) => n.zone === zoneId && (n.kind === 'host' || n.type === 'switch')).map((n) => n.id)
}

/** Returns a new layout with the arrangement applied (the input is not changed). */
export function applyArrangement(layout, arrangement) {
  const out = cloneLayout(layout)
  if (isEmptyArrangement(arrangement)) return out
  for (const d of out.districts) {
    const to = arrangement.zones?.[d.id]
    if (!to) continue
    const dx = to[0] - d.center[0]
    const dz = to[1] - d.center[1]
    d.center = [to[0], to[1]]
    for (const id of zoneMembers(out, d.id)) {
      const n = out.nodes[id]
      n.position[0] += dx
      n.position[2] += dz
      if (n.rackBase) { n.rackBase[0] += dx; n.rackBase[2] += dz }
    }
  }
  for (const [id, to] of Object.entries(arrangement.nodes || {})) {
    const n = out.nodes[id]
    if (!n || n.rack) continue
    n.position[0] = to[0]
    n.position[2] = to[1]
  }
  out.bounds = computeBounds(out)
  return out
}

/** Moving one node: an absolute position, snapped if asked. Rack-mounted hosts move only with their district. */
export function moveNode(arrangement, layout, id, [x, z], { grid = 0 } = {}) {
  const n = layout.nodes[id]
  if (!n || n.rack) return arrangement
  const next = normalizeArrangement(arrangement)
  next.nodes[id] = grid ? [snap(x, grid), snap(z, grid)] : [round(x), round(z)]
  return next
}

/** Moving a district: its centre moves, and any of its members the user placed by hand move with it. */
export function moveZone(arrangement, baseLayout, zoneId, [x, z], { grid = 0 } = {}) {
  const current = applyArrangement(baseLayout, arrangement)
  const d = current.districts.find((it) => it.id === zoneId)
  if (!d) return arrangement
  const to = grid ? [snap(x, grid), snap(z, grid)] : [round(x), round(z)]
  const dx = to[0] - d.center[0]
  const dz = to[1] - d.center[1]
  const next = normalizeArrangement(arrangement)
  next.zones[zoneId] = to
  for (const id of zoneMembers(current, zoneId)) {
    if (next.nodes[id]) next.nodes[id] = [round(next.nodes[id][0] + dx), round(next.nodes[id][1] + dz)]
  }
  return next
}

function rectsOverlap(a, b, gap) {
  return Math.abs(a.center[0] - b.center[0]) < (a.size[0] + b.size[0]) / 2 + gap
    && Math.abs(a.center[1] - b.center[1]) < (a.size[1] + b.size[1]) / 2 + gap
}

/**
 * Auto-tidy: keeps each district where the user put it, pushes overlapping districts apart, and puts every host
 * back on its district's grid. Deterministic: districts are processed in id order and pushed along the axis that
 * needs the smaller move. Infrastructure the user moved stays where it is.
 */
export function autoTidy(baseLayout, arrangement) {
  const current = applyArrangement(baseLayout, arrangement)
  const districts = current.districts.map((d) => ({ id: d.id, center: [...d.center], size: d.size })).sort((a, b) => a.id.localeCompare(b.id))
  // Sequential placement: each district (in id order) moves clear of those already placed, along the axis
  // that needs the smaller move; if it is boxed in, it slides along +x until it is clear (always terminates).
  const placed = []
  for (const d of districts) {
    for (let k = 0; k < 400; k += 1) {
      const hit = placed.find((p) => rectsOverlap(p, d, DISTRICT_GAP))
      if (!hit) break
      const needX = (hit.size[0] + d.size[0]) / 2 + DISTRICT_GAP - Math.abs(hit.center[0] - d.center[0])
      const needZ = (hit.size[1] + d.size[1]) / 2 + DISTRICT_GAP - Math.abs(hit.center[1] - d.center[1])
      if (k >= 40) d.center[0] = hit.center[0] + (hit.size[0] + d.size[0]) / 2 + DISTRICT_GAP + 0.01
      else if (needX <= needZ) d.center[0] += (d.center[0] >= hit.center[0] ? 1 : -1) * (needX + 0.01)
      else d.center[1] += (d.center[1] >= hit.center[1] ? 1 : -1) * (needZ + 0.01)
    }
    placed.push(d)
  }
  const next = emptyArrangement()
  next.locked = Boolean(arrangement?.locked)
  for (const d of districts) next.zones[d.id] = [round(d.center[0]), round(d.center[1])]
  // Hosts go back to the grid (no node entry); infrastructure the user placed is kept, except zone switches.
  for (const [id, p] of Object.entries(arrangement?.nodes || {})) {
    const n = baseLayout.nodes[id]
    if (n && n.kind === 'infra' && n.type !== 'switch') next.nodes[id] = [...p]
  }
  return next
}

/** Undo/redo over arrangement snapshots (at least HISTORY_LIMIT steps). */
export function createHistory(initial = emptyArrangement(), limit = HISTORY_LIMIT) {
  let stack = [JSON.stringify(normalizeArrangement(initial))]
  let index = 0
  return {
    push(arr) {
      const s = JSON.stringify(normalizeArrangement(arr))
      if (s === stack[index]) return false
      stack = stack.slice(0, index + 1)
      stack.push(s)
      if (stack.length > limit + 1) stack = stack.slice(stack.length - (limit + 1))
      index = stack.length - 1
      return true
    },
    undo() { if (index > 0) index -= 1; return JSON.parse(stack[index]) },
    redo() { if (index < stack.length - 1) index += 1; return JSON.parse(stack[index]) },
    reset(arr) { stack = [JSON.stringify(normalizeArrangement(arr))]; index = 0 },
    get canUndo() { return index > 0 },
    get canRedo() { return index < stack.length - 1 },
    get size() { return stack.length - 1 },
  }
}

function round(v) {
  return Math.round(v * 100) / 100
}
