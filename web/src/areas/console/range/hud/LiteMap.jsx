// Lite 2D fallback: the same city as an SVG plan for devices without WebGL2 or by choice.
// Shapes carry the state as well as colour: diamond = compromised, square = contained, double ring = shadowed.
import { useMemo } from 'react'
import { computeLayout } from '../world/layout.js'
import { applyArrangement } from '../world/arrange.js'

export default function LiteMap({ network, session, selection, onSelect, arrangement = null }) {
  const layout = useMemo(() => (network ? applyArrangement(computeLayout(network), arrangement) : null), [network, arrangement])
  if (!layout) return <div className="rng-lite"><p className="rng-empty">No network yet.</p></div>
  const { minX, maxX, minZ, maxZ } = layout.bounds
  const pad = 4
  const view = `${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}`
  const pos = (id) => layout.nodes[id]?.position
  const forecastTargets = new Map((session?.forecast?.targets || []).map((t) => [t.host_id, t]))
  return (
    <div className="rng-lite">
      <svg viewBox={view} role="img" aria-label="Two-dimensional plan of the simulated network">
        {layout.districts.map((d) => (
          <g key={d.id} data-zone={d.id} className={`lite-zone zone-${d.id} ${session?.isolated_zones?.includes(d.id) ? 'is-isolated' : ''}`} onClick={() => onSelect({ kind: 'zone', id: d.id })}>
            <rect x={d.center[0] - d.size[0] / 2} y={d.center[1] - d.size[1] / 2} width={d.size[0]} height={d.size[1]} rx="1.4" />
            <text x={d.center[0]} y={d.center[1] + d.size[1] / 2 + 1.6} textAnchor="middle">{d.name}</text>
          </g>
        ))}
        {(network.links || []).map((l) => {
          const a = pos(l.a)
          const b = pos(l.b)
          if (!a || !b) return null
          const st = session?.links?.[l.id]
          return <line key={l.id} data-link={l.id} className={`lite-link kind-${l.kind} ${st?.state === 'cut' ? 'is-cut' : ''} ${st?.encrypted ? 'is-enc' : ''}`} x1={a[0]} y1={a[2]} x2={b[0]} y2={b[2]} onClick={() => onSelect({ kind: 'link', id: l.id })} />
        })}
        {session?.forecast ? session.forecast.targets.map((t) => {
          const a = pos(session.forecast.from_host)
          const b = pos(t.host_id)
          if (!a || !b) return null
          return <line key={`f-${t.host_id}`} className="lite-forecast" x1={a[0]} y1={a[2]} x2={b[0]} y2={b[2]} strokeOpacity={0.3 + t.confidence * 0.7} />
        }) : null}
        {network.hosts.map((h) => {
          const p = pos(h.id)
          if (!p) return null
          const st = session?.hosts?.[h.id]?.state || 'normal'
          const selected = selection?.kind === 'host' && selection.id === h.id
          const f = forecastTargets.get(h.id)
          return (
            <g key={h.id} data-host={h.id} className={`lite-host state-${st} ${selected ? 'is-selected' : ''} ${h.decoy ? 'is-decoy' : ''}`} transform={`translate(${p[0]} ${p[2]})`} onClick={() => onSelect({ kind: 'host', id: h.id })} role="button" aria-label={`${h.name}: ${st}`}>
              {st === 'compromised' ? <path d="M0 -1.1 L1.1 0 L0 1.1 L-1.1 0 Z" /> : st === 'contained' ? <rect x="-0.9" y="-0.9" width="1.8" height="1.8" /> : <circle r="0.85" />}
              {st === 'shadowed' ? <circle r="1.35" className="ring" /> : null}
              {f ? <text y="-1.6" textAnchor="middle" className="lite-pct">{Math.round(f.confidence * 100)}%</text> : null}
              {selected || st !== 'normal' || h.crown_jewel ? <text y="2.3" textAnchor="middle">{h.name}</text> : null}
            </g>
          )
        })}
        {Object.values(layout.nodes).filter((n) => n.kind === 'infra').map((n) => (
          <rect key={n.id} className="lite-infra" x={n.position[0] - 0.7} y={n.position[2] - 0.4} width="1.4" height="0.8" onClick={() => onSelect({ kind: 'infra', id: n.id })} />
        ))}
      </svg>
    </div>
  )
}
