// How the cables run: along the floor at right angles, with rounded corners, combed side by side like a real
// installation. Pure (no three.js): from node positions to a list of points per link, so it is unit-tested in Node and
// follows any arrangement the user makes. Paths always run from link.a to link.b.

export const CABLE_Y = 0.07
const CORNER = 0.42

/** Rounds the corners of a polyline: each corner becomes a short curve that starts and ends on its two sides. */
export function roundCorners(points, radius = CORNER, steps = 4) {
  const pts = dedupe(points)
  if (pts.length < 3) return pts
  const out = [pts[0]]
  for (let i = 1; i < pts.length - 1; i += 1) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]]
    const la = dist(a, b)
    const lc = dist(b, c)
    const r = Math.min(radius, la / 2, lc / 2)
    if (r < 0.03) { out.push(b); continue }
    const p = lerp(b, a, r / la)
    const q = lerp(b, c, r / lc)
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps
      out.push([0, 1, 2].map((j) => (1 - t) * (1 - t) * p[j] + 2 * (1 - t) * t * b[j] + t * t * q[j]))
    }
  }
  out.push(pts[pts.length - 1])
  return dedupe(out)
}

/** Routes every link. Returns { linkId: [[x, y, z], ...] }. */
export function routeLinks(links, layout) {
  const nodes = layout.nodes
  const out = {}
  const usable = (links || []).filter((l) => nodes[l.a] && nodes[l.b])
  // ---- hosts to their switch: down their column to a shared cable run, along it, into the switch ----
  const bySwitch = new Map()
  for (const link of usable) {
    const [sw, host] = nodes[link.a].type === 'switch' && nodes[link.b].kind === 'host' ? [link.a, link.b] : nodes[link.b].type === 'switch' && nodes[link.a].kind === 'host' ? [link.b, link.a] : [null, null]
    if (!sw) continue
    if (!bySwitch.has(sw)) bySwitch.set(sw, [])
    bySwitch.get(sw).push({ link, host: nodes[host], reverse: link.a === host })
  }
  for (const [swId, list] of bySwitch) {
    const [sx, , sz] = nodes[swId].position
    const meanZ = list.reduce((s, it) => s + it.host.position[2], 0) / list.length
    const dir = sz >= meanZ ? 1 : -1 // the switch is in front of (1) or behind (-1) its hosts
    const sides = { left: [], right: [] }
    for (const it of list) {
      // A rack server's cable leaves at the side of the rack and runs down it.
      it.drop = it.host.rack ? 1.08 : 0
      it.x = it.host.position[0] + it.drop
      sides[it.x < sx ? 'left' : 'right'].push(it)
    }
    // Hosts in one column share it: their runs lie a finger apart.
    const columns = new Map()
    for (const it of list) {
      const key = Math.round(it.x * 2)
      if (!columns.has(key)) columns.set(key, [])
      columns.get(key).push(it)
    }
    for (const col of columns.values()) {
      col.sort((a, b) => b.host.position[2] - a.host.position[2] || (a.host.slot ?? 0) - (b.host.slot ?? 0) || a.link.id.localeCompare(b.link.id))
      const pitch = Math.min(0.13, (col[0].drop ? 0.2 : 1.1) / col.length)
      col.forEach((it, i) => { it.off = (i - (col.length - 1) / 2) * pitch })
    }
    for (const side of Object.values(sides)) {
      side.sort((a, b) => Math.abs(b.x + b.off - sx) - Math.abs(a.x + a.off - sx) || a.link.id.localeCompare(b.link.id))
      const pitch = Math.min(0.12, 0.62 / Math.max(1, side.length))
      side.forEach((it, rank) => {
        const [hx, hy, hz] = it.host.position
        const x = it.x + it.off
        const lane = sz - dir * (0.62 + rank * pitch)
        const toward = Math.sign(it.x - sx) || 1
        const end = sx + toward * Math.min(0.72, 0.08 + (side.length - 1 - rank) * pitch)
        const pts = it.drop
          ? [[hx + 0.9, hy + 0.2, hz - 0.1], [x, hy + 0.2, hz - 0.1], [x, CABLE_Y, hz - 0.1]]
          : [[hx, CABLE_Y, hz], [x, CABLE_Y, hz]]
        if (Math.abs(x - sx) < 0.5) pts.push([x, CABLE_Y, sz])
        else pts.push([x, CABLE_Y, lane], [end, CABLE_Y, lane], [end, CABLE_Y, sz])
        out[it.link.id] = roundCorners(it.reverse ? pts : pts.reverse())
      })
    }
  }
  // ---- between the network equipment: along the road, then into the room ----
  const trunks = usable.filter((l) => !out[l.id])
  const rankOf = (n) => ({ router: 0, firewall: 1, internet: 1, switch: 2 }[n.type] ?? 3)
  const lanes = new Map()
  const laneFor = (id, dz) => {
    const key = `${id}:${dz < 0 ? 'back' : 'front'}`
    const i = lanes.get(key) || 0
    lanes.set(key, i + 1)
    return (dz < 0 ? -1 : 1) * (0.34 + i * 0.26)
  }
  for (const link of [...trunks].sort((p, q) => p.id.localeCompare(q.id))) {
    const flip = rankOf(nodes[link.a]) > rankOf(nodes[link.b])
    const a = nodes[flip ? link.b : link.a]
    const b = nodes[flip ? link.a : link.b]
    const [ax, , az] = a.position
    const [bx, , bz] = b.position
    const y = CABLE_Y
    let pts
    if (a.type === 'firewall' && b.type === 'switch' && Math.abs(a.rotation || 0) < 0.4) {
      // Through the gate first, then along the wall to the room.
      const lane = az + Math.sign(bz - az) * (0.86 + 0.16 * Number(bx > ax))
      const off = Math.sign(bx - ax) * 0.22
      pts = [[ax + off, y, az], [ax + off, y, lane], [bx, y, lane], [bx, y, bz]]
    } else if (Math.abs(bz - az) < 1.1) {
      pts = [[ax, y, az], [bx, y, bz]]
    } else {
      const lane = az + laneFor(a.id, bz - az)
      if (Math.abs(bx - ax) < 0.7) pts = [[bx, y, az], [bx, y, bz]]
      else pts = [[ax, y, lane], [bx, y, lane], [bx, y, bz]]
    }
    const path = roundCorners(pts)
    out[link.id] = flip ? path.reverse() : path
  }
  return out
}

function dedupe(points) {
  const out = []
  for (const p of points) if (!out.length || dist(p, out[out.length - 1]) > 1e-4) out.push(p)
  if (out.length < 2) out.push([out[0][0], out[0][1], out[0][2] + 0.01])
  return out
}
function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) }
function lerp(a, b, t) { return a.map((v, i) => v + (b[i] - v) * t) }
