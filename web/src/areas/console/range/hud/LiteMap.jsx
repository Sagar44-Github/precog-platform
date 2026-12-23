// Lite 2D view: the same floor plan as the 3D scene, for devices without WebGL2 or by choice. Every host has its own
// icon and every cable runs where it runs in 3D. Shapes carry the state as well as colour: a diamond for compromised,
// a square for contained, a dashed double frame for shadowed.
import { useMemo } from 'react'
import { computeLayout } from '../world/layout.js'
import { applyArrangement } from '../world/arrange.js'
import { routeLinks } from '../world/cables.js'
import { iconPath } from './hostIcons.jsx'

const Icon = ({ type, size }) => <path className="lite-icon" d={iconPath(type)} transform={`scale(${size / 24}) translate(-12 -12)`} />

const MARK = 0.95 // radius of a letter
/** Gives every letter a free place beside its host. Hosts in one rack stand closer together than their letters are wide. */
function placeMarks(marks) {
  const taken = []
  return marks.map((m) => {
    const far = m.size / 2 + MARK * 0.72
    const spots = [1, 1.7, 2.4, 3.1].flatMap((k) => [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1.3, 0], [1.3, 0], [0, -1.3]].map(([dx, dz]) => [m.x + dx * far * k, m.z + dz * far * k]))
    const at = spots.find(([x, z]) => taken.every(([a, b]) => Math.hypot(a - x, b - z) > MARK * 2.1)) || spots[0]
    taken.push(at)
    const near = m.size / 2 / Math.hypot(at[0] - m.x, at[1] - m.z) // the line ends at the host's edge, not on its icon
    return { ...m, at, from: [m.x + (at[0] - m.x) * near, m.z + (at[1] - m.z) * near] }
  })
}

/** `route` draws a way from host to host, `cut` ("a>b") marks one step of it as removed, `marks` puts a letter on hosts. */
export default function LiteMap({ network, session, selection, onSelect, arrangement = null, route = [], cut = '', marks = {} }) {
  const layout = useMemo(() => (network ? applyArrangement(computeLayout(network), arrangement) : null), [network, arrangement])
  const routes = useMemo(() => (layout ? routeLinks(network.links || [], layout) : {}), [network, layout])
  if (!layout) return <div className="rng-lite"><p className="rng-empty">No network yet.</p></div>
  const { minX, maxX, minZ, maxZ } = layout.bounds
  const pad = 1.4
  const view = `${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}`
  const pos = (id) => layout.nodes[id]?.position
  // A target rounded to 0% is not worth drawing (the 3D view skips it too).
  const targets = (session?.forecast?.status === 'pending' ? session.forecast.targets : []).filter((t) => t.confidence >= 0.005)
  const forecastTargets = new Map(targets.map((t) => [t.host_id, t]))
  // Servers in a rack share one spot on the floor: they are drawn side by side in rows of three, inside their rack.
  const spot = (id) => {
    const n = layout.nodes[id]
    if (!n?.rack) return { x: n?.position[0] ?? 0, z: n?.position[2] ?? 0, size: 2.3 }
    return { x: n.position[0] + ((n.slot % 3) - 1) * 0.72, z: n.position[2] + (Math.floor(n.slot / 3) - 1) * 0.95, size: 0.66 }
  }
  const small = network.hosts.length <= 12
  return (
    <div className="rng-lite">
      <svg viewBox={view} role="img" aria-label="Two-dimensional plan of the simulated network">
        {layout.districts.map((d) => (
          <g key={d.id} data-zone={d.id} className={`lite-zone zone-${d.id} ${session?.isolated_zones?.includes(d.id) ? 'is-isolated' : ''}`} style={{ '--zone': `var(--range-zone-${d.id}, var(--range-conduit))` }} onClick={() => onSelect({ kind: 'zone', id: d.id })}>
            <rect x={d.center[0] - d.size[0] / 2} y={d.center[1] - d.size[1] / 2} width={d.size[0]} height={d.size[1]} rx="0.4" />
            <text x={d.center[0] - d.size[0] / 2 + 0.25} y={d.side === 'front' ? d.center[1] + d.size[1] / 2 + 0.8 : d.center[1] - d.size[1] / 2 - 0.3}>{d.name}</text>
          </g>
        ))}
        {(network.links || []).map((l) => {
          const route = routes[l.id]
          if (!route) return null
          const st = session?.links?.[l.id]
          const d = route.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[2].toFixed(2)}`).join('')
          return (
            <g key={l.id} data-link={l.id} className={`lite-link kind-${l.kind} ${st?.state === 'cut' ? 'is-cut' : ''} ${st?.encrypted ? 'is-enc' : ''} ${selection?.kind === 'link' && selection.id === l.id ? 'is-selected' : ''}`} onClick={() => onSelect({ kind: 'link', id: l.id })}>
              <path className="hit" d={d} /><path d={d} />
            </g>
          )
        })}
        {targets.map((t) => {
          if (!pos(session.forecast.from_host) || !pos(t.host_id)) return null
          const [a, b] = [spot(session.forecast.from_host), spot(t.host_id)]
          return <line key={`f-${t.host_id}`} className="lite-forecast" x1={a.x} y1={a.z} x2={b.x} y2={b.z} strokeOpacity={0.3 + t.confidence * 0.7} />
        })}
        {Object.values(layout.nodes).filter((n) => n.kind === 'infra').map((n) => (
          <g key={n.id} className={`lite-infra type-${n.type} ${selection?.kind === 'infra' && selection.id === n.id ? 'is-selected' : ''}`} transform={`translate(${n.position[0]} ${n.position[2]})`} onClick={() => onSelect({ kind: 'infra', id: n.id })}>
            <rect x={n.type === 'switch' ? -0.75 : -1.05} y={n.type === 'switch' ? -0.5 : -1.05} width={n.type === 'switch' ? 1.5 : 2.1} height={n.type === 'switch' ? 1 : 2.1} rx={n.type === 'internet' || n.type === 'router' ? 1.05 : 0.2} />
            <Icon type={n.type} size={n.type === 'switch' ? 0.95 : 1.5} />
          </g>
        ))}
        {route.slice(1).map((id, i) => {
          if (!pos(route[i]) || !pos(id)) return null
          const [a, b] = [spot(route[i]), spot(id)]
          const [dx, dz] = [b.x - a.x, b.z - a.z]
          const length = Math.hypot(dx, dz) || 1
          // An arc, so a step does not run through the hosts that stand between its two ends.
          const bend = (dx < 0 ? -1 : 1) * Math.min(3, length * 0.24)
          const [cx, cz] = [a.x + dx / 2 + (dz / length) * bend, a.z + dz / 2 - (dx / length) * bend]
          const edge = (n, room) => { const far = Math.hypot(cx - n.x, cz - n.z) || 1; return [n.x + ((cx - n.x) / far) * n.size * room, n.z + ((cz - n.z) / far) * n.size * room] }
          const [[sx, sz], [ex, ez]] = [edge(a, 0.66), edge(b, 0.76)]
          const gone = cut === `${route[i]}>${id}`
          return (
            <g key={`${route[i]}>${id}`} className={`lite-route ${gone ? 'is-cut' : ''}`}>
              <path d={`M${sx} ${sz}Q${cx} ${cz} ${ex} ${ez}`} />
              {gone ? <path d="M-0.5 -0.5L0.5 0.5M0.5 -0.5L-0.5 0.5" transform={`translate(${(sx + 2 * cx + ex) / 4} ${(sz + 2 * cz + ez) / 4})`} /> : <path className="tip" d="M0 0L-0.9 -0.42L-0.9 0.42Z" transform={`translate(${ex} ${ez}) rotate(${(Math.atan2(ez - cz, ex - cx) * 180) / Math.PI})`} />}
            </g>
          )
        })}
        {network.hosts.map((h) => {
          if (!pos(h.id)) return null
          const st = session?.hosts?.[h.id]?.state || 'normal'
          const selected = selection?.kind === 'host' && selection.id === h.id
          const f = forecastTargets.get(h.id)
          const { x, z, size } = spot(h.id)
          const r = size / 2
          const badge = `translate(${r * 0.86} ${-r * 0.86}) scale(${size > 1 ? 1 : 0.55})`
          return (
            <g key={h.id} data-host={h.id} className={`lite-host state-${st} ${selected ? 'is-selected' : ''} ${h.decoy ? 'is-decoy' : ''} ${h.crown_jewel ? 'is-crown' : ''}`} transform={`translate(${x} ${z})`} onClick={(e) => { e.stopPropagation(); onSelect({ kind: 'host', id: h.id }) }} role="button" aria-label={`${marks[h.id] ? `${marks[h.id]} ` : ''}${f ? `${Math.round(f.confidence * 100)}% ` : ''}${h.name}: ${st}${f ? ', forecast' : ''}`}>
              {st === 'shadowed' ? <rect className="ring" x={-r - 0.22} y={-r - 0.22} width={size + 0.44} height={size + 0.44} rx={r * 0.4} /> : null}
              <rect className="tile" x={-r} y={-r} width={size} height={size} rx={r * 0.28} />
              <Icon type={h.type} size={size * 0.68} />
              {st === 'compromised' ? <path className="badge" d="M0 -0.48L0.48 0L0 0.48L-0.48 0Z" transform={badge} /> : st === 'contained' ? <rect className="badge" x="-0.36" y="-0.36" width="0.72" height="0.72" transform={badge} /> : null}
              {f ? <text y={-r - 0.3} textAnchor="middle" className="lite-pct">{Math.round(f.confidence * 100)}%</text> : null}
              {small || marks[h.id] || selected || st !== 'normal' || h.crown_jewel || f ? <text y={r + 0.75} textAnchor="middle">{h.name}</text> : null}
            </g>
          )
        })}
        {placeMarks(Object.entries(marks).filter(([id]) => pos(id)).map(([id, letter]) => ({ id, letter, ...spot(id) }))).map((m) => (
          <g key={`mark-${m.id}`} className="lite-mark" aria-hidden="true"><path d={`M${m.from[0]} ${m.from[1]}L${m.at[0]} ${m.at[1]}`} /><g transform={`translate(${m.at[0]} ${m.at[1]})`}><circle r={MARK} /><text y="0.42" textAnchor="middle">{m.letter}</text></g></g>
        ))}
      </svg>
    </div>
  )
}
