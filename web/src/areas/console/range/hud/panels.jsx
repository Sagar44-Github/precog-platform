// Right-hand inspector tabs: Host, Forecast, Results and Graphics.
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { api } from '../../../../shared/api.js'
import { actionsFor, sidesFor } from '../logic/actions.js'
import { ChartCanvas, download, fmt, Glyph, pct } from './bits.jsx'
import { WhyTarget } from '../../../../shared/why.jsx'
import { DEBUG_VIEWS } from '../engine/Engine.js'
import { QUALITY_ORDER, QUALITY_PRESETS } from '../engine/quality.js'

const STATE_WORDS = { normal: 'Normal', compromised: 'Compromised', contained: 'Contained', shadowed: 'Shadowed (decoy twin active)' }

export function HostPanel({ selection, session, network, onAction, readOnly, active }) {
  const host = selection?.kind === 'host' ? network?.hosts?.find((h) => h.id === selection.id) : null
  const infra = selection?.kind === 'infra' ? network?.infra?.find((i) => i.id === selection.id) : null
  const link = selection?.kind === 'link' ? network?.links?.find((l) => l.id === selection.id) : null
  const zone = selection?.kind === 'zone' ? network?.zones?.find((z) => z.id === selection.id) : null
  const st = host ? session?.hosts?.[host.id] : null
  const forecastTarget = host ? session?.forecast?.targets?.find((t) => t.host_id === host.id) : null
  const context = { session, network, selection, readOnly }
  const sides = session ? sidesFor(session.mode) : []
  return (
    <div className="rng-panel" data-panel="host" hidden={!active}>
      {!selection ? <p className="rng-empty"><Glyph name="target" /> Click a host, link or district in the 3D city. Right-click a host for the action ring. Shift+drag selects several.</p> : null}
      {host ? (
        <>
          <header className="rng-panel-head">
            <h2>{host.name}</h2>
            <p><code>{host.id}</code> · {host.address} · {host.os}</p>
          </header>
          <div className={`rng-state state-${st?.state || 'normal'}`}><Glyph name={st?.state === 'compromised' ? 'bolt' : st?.state === 'contained' ? 'shield' : st?.state === 'shadowed' ? 'twin' : 'check'} /> {STATE_WORDS[st?.state || 'normal']}</div>
          <ul className="rng-tags">
            <li>{host.role}</li>
            <li>zone: {host.zone}</li>
            <li>criticality {host.criticality}/5</li>
            {host.crown_jewel ? <li className="is-gold">crown jewel</li> : null}
            {host.entry_point ? <li>entry point</li> : null}
            {host.weak_credentials ? <li>weak credentials</li> : null}
            {st?.scanned ? <li>scanned by attacker</li> : null}
            {st?.detected ? <li className="is-amber">detected by DETECT</li> : null}
            {st?.persistence ? <li className="is-red">persistence planted</li> : null}
            {st?.decoy ? <li className="is-teal">honeypot</li> : null}
          </ul>
          {forecastTarget ? <p className="rng-forecast-note"><Glyph name="target" /> Precog ranks this host #{forecastTarget.rank} next target at {pct(forecastTarget.confidence)}.</p> : null}
          <section className="rng-section">
            <h3>Services</h3>
            <p>{host.services.map((s) => `${s.name}/${s.port}`).join(', ') || 'none'}</p>
            <h3>Weaknesses <small>simulated identifiers</small></h3>
            <table className="rng-table">
              <thead><tr><th>id</th><th>service</th><th>CVSS</th><th>exploitability</th><th></th></tr></thead>
              <tbody>{host.vulns.map((v) => <tr key={v.id}><td><code>{v.id}</code></td><td>{v.service}/{v.port}</td><td>{v.cvss}</td><td>{pct(v.exploitability)}</td><td>{(st?.patched || []).includes(v.id) ? 'patched' : 'open'}</td></tr>)}</tbody>
            </table>
          </section>
        </>
      ) : null}
      {infra ? <header className="rng-panel-head"><h2>{infra.name || infra.id}</h2><p>{infra.type} · {infra.zone}</p></header> : null}
      {link ? (
        <header className="rng-panel-head">
          <h2>Link {link.a} ↔ {link.b}</h2>
          <p>{link.kind} · {link.bandwidth_mbps} Mbit/s · load {pct(session?.links?.[link.id]?.load ?? link.base_load)} · {session?.links?.[link.id]?.state || 'normal'}{session?.links?.[link.id]?.encrypted ? ' · carried encrypted C2' : ''}{session?.links?.[link.id]?.tampered ? ' · tampered packet seen' : ''}</p>
        </header>
      ) : null}
      {zone ? <header className="rng-panel-head"><h2>{zone.name}</h2><p>{zone.host_count} hosts{session?.isolated_zones?.includes(zone.id) ? ' · ISOLATED' : ''}</p></header> : null}
      {selection && session ? sides.map((side) => (
        <section className="rng-section" key={side}>
          <h3 className={`side-${side}`}>{side === 'attacker' ? 'Attacker actions' : 'Defender actions'}</h3>
          <div className="rng-action-grid">
            {actionsFor(side, context).filter((a) => a.enabled || a.target !== 'none').map((a) => (
              <button key={a.id} type="button" className={`rng-action side-${side}`} disabled={!a.enabled} title={a.enabled ? a.text : a.reason} onClick={() => onAction(a.id, a)}>
                <Glyph name={a.glyph} /> <span>{a.label}</span>{!a.enabled ? <small>{a.reason}</small> : null}
              </button>
            ))}
          </div>
        </section>
      )) : null}
    </div>
  )
}

export function ForecastPanel({ session, network, active, onScrub, scrubbed }) {
  const forecasts = session?.forecasts || []
  const shown = scrubbed ? forecasts.find((f) => f.forecast_id === scrubbed) : session?.forecast
  const metrics = session?.metrics || {}
  const name = (id) => network?.hosts?.find((h) => h.id === id)?.name || id
  const index = scrubbed ? forecasts.findIndex((f) => f.forecast_id === scrubbed) : forecasts.length - 1
  return (
    <div className="rng-panel" data-panel="forecast" hidden={!active}>
      <header className="rng-panel-head">
        <h2><Glyph name="target" /> Precog forecast</h2>
        <p>{session?.model?.kind} · trained on {session?.model?.routes} routes in {fmt(session?.model?.train_ms, 2)} ms (α = {session?.model?.alpha}).</p>
      </header>
      {forecasts.length ? (
        <section className="rng-section">
          <h3>Time scrubber <small>{index + 1} / {forecasts.length}</small></h3>
          <input type="range" min={0} max={forecasts.length - 1} value={Math.max(0, index)} aria-label="Forecast history"
            onChange={(e) => { const f = forecasts[Number(e.target.value)]; onScrub(f && Number(e.target.value) !== forecasts.length - 1 ? f.forecast_id : null) }} />
          {scrubbed ? <button type="button" className="rng-link" onClick={() => onScrub(null)}>Back to live</button> : null}
        </section>
      ) : null}
      {shown ? (
        <section className="rng-section">
          <h3>From {name(shown.from_host)} <small>tick {shown.tick} · {shown.status}</small></h3>
          <ul className="rng-bars forecast">
            {shown.targets.map((t) => (
              <li key={t.host_id}><span>#{t.rank} {name(t.host_id)}</span><i style={{ inlineSize: `${t.confidence * 100}%` }} /><b>{pct(t.confidence)}</b></li>
            ))}
            <li className="baseline"><span>uniform chance ({shown.candidates} candidates)</span><i style={{ inlineSize: `${shown.uniform * 100}%` }} /><b>{pct(shown.uniform)}</b></li>
          </ul>
          <p className="rng-muted">Entropy {fmt(shown.entropy_bits, 3)} bits · computed in {fmt(shown.compute_ms, 3)} ms{shown.outcome ? ` · attacker went to ${name(shown.outcome.attempted_host)} (${shown.outcome.rank_hit ? `rank ${shown.outcome.rank_hit} hit` : 'miss'}${shown.outcome.blocked ? ', blocked' : ''}${shown.outcome.shadowed ? ', shadowed' : ''})` : ''}.</p>
        </section>
      ) : <p className="rng-empty">No open forecast. Precog forecasts after the attacker takes a host.</p>}
      {shown ? <section className="rng-section"><WhyTarget key={shown.forecast_id} forecast={shown} name={name} /></section> : null}
      <section className="rng-section">
        <h3>Accuracy this session</h3>
        <div className="rng-metrics">
          <div><b>{metrics.forecasts_resolved ?? 0}/{metrics.forecasts_made ?? 0}</b><span>resolved</span></div>
          <div><b>{pct(metrics.precision_at_1)}</b><span>precision@1</span></div>
          <div><b>{pct(metrics.precision_at_3)}</b><span>precision@3</span></div>
          <div><b>{pct(metrics.uniform_baseline_p1)}</b><span>chance @1</span></div>
          <div><b>{fmt(metrics.ece, 3)}</b><span>ECE</span></div>
          <div><b>{pct(metrics.containment_success_rate)}</b><span>contain success</span></div>
        </div>
        {(metrics.calibration_bins || []).length ? (
          <ChartCanvas label="Calibration: predicted confidence versus observed hit rate" deps={[metrics.forecasts_resolved]} height={150} build={(t) => ({
            type: 'scatter',
            data: { datasets: [
              { label: 'observed', data: metrics.calibration_bins.map((b) => ({ x: (b.bin_low + b.bin_high) / 2, y: b.observed_rate })), backgroundColor: t.predicted, pointRadius: 5 },
              { label: 'perfect', type: 'line', data: [{ x: 0, y: 0 }, { x: 1, y: 1 }], borderColor: t.muted, borderDash: [4, 4], pointRadius: 0 },
            ] },
            options: { scales: { x: { type: 'linear', min: 0, max: 1, title: { text: 'predicted confidence' } }, y: { min: 0, max: 1, title: { text: 'observed hit rate' } } } },
          })} />
        ) : null}
      </section>
      <section className="rng-section">
        <h3>History</h3>
        <ol className="rng-history">
          {[...forecasts].reverse().slice(0, 20).map((f) => (
            <li key={f.forecast_id}><button type="button" className={scrubbed === f.forecast_id ? 'is-active' : ''} onClick={() => onScrub(f.forecast_id)}>
              <code>{f.forecast_id}</code> {name(f.from_host)} → {name(f.targets[0]?.host_id)} {pct(f.targets[0]?.confidence)} <em className={`st-${f.status}`}>{f.status}</em>
            </button></li>
          ))}
        </ol>
      </section>
    </div>
  )
}

export function ResultsPanel({ active, session }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = () => api.results().then(setData).catch((e) => setError(e.message))
  useEffect(() => { if (active) load() }, [active, session?.last_seq])
  const groups = {}
  for (const row of data?.rows || []) (groups[row.group] ||= []).push(row)
  return (
    <div className="rng-panel" data-panel="results" hidden={!active}>
      <header className="rng-panel-head">
        <h2><Glyph name="layers" /> Results</h2>
        <p>Every measured number from the crypto and stego labs, DETECT and this range session. Nothing here is typed in by hand.</p>
      </header>
      <div className="rng-buttons">
        <button type="button" className="rng-btn" onClick={load}>Refresh</button>
        <a className="rng-btn" href={api.resultsUrl('csv')} download="precog-results.csv">CSV</a>
        <a className="rng-btn" href={api.resultsUrl('latex')} download="precog-results.tex">LaTeX</a>
        <button type="button" className="rng-btn" onClick={() => data && download('precog-results.json', JSON.stringify(data, null, 2))}>JSON</button>
      </div>
      {error ? <p className="rng-bad">{error}</p> : null}
      {Object.entries(groups).map(([group, rows]) => (
        <section className="rng-section" key={group}>
          <h3>{group}</h3>
          <table className="rng-table">
            <tbody>{rows.map((r, i) => <tr key={i}><td>{r.metric}</td><td className="num">{typeof r.value === 'number' ? fmt(r.value, 4) : String(r.value ?? '—')}</td><td>{r.unit}</td><td className="src">{r.source}</td></tr>)}</tbody>
          </table>
        </section>
      ))}
      {data && !data.rows.length ? <p className="rng-empty">Run the labs or play a session to collect results.</p> : null}
    </div>
  )
}

function Mat({ m, label }) {
  if (!m) return null
  const e = m.elements
  const rows = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => e[c * 4 + r]))
  return (
    <figure className="rng-mat">
      <figcaption>{label}</figcaption>
      <table><tbody>{rows.map((row, r) => <tr key={r}>{row.map((v, c) => <td key={c}>{v.toFixed(2)}</td>)}</tr>)}</tbody></table>
    </figure>
  )
}

export function GraphicsPanel({ active, engine, world, selection, settings, setSettings }) {
  const [tick, setTick] = useState(0)
  const graph = useRef(null)
  useEffect(() => {
    if (!active) return undefined
    const id = setInterval(() => setTick((t) => t + 1), 400)
    return () => clearInterval(id)
  }, [active])
  useEffect(() => {
    const canvas = graph.current
    if (!canvas || !engine || !active) return
    const ctx = canvas.getContext('2d')
    const frames = engine.frameTimes.slice(-120)
    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)
    const style = getComputedStyle(canvas)
    ctx.strokeStyle = style.getPropertyValue('--range-hud-border')
    ctx.beginPath()
    for (const ms of [16.7, 33.3]) { const y = h - (ms / 50) * h; ctx.moveTo(0, y); ctx.lineTo(w, y) }
    ctx.stroke()
    ctx.strokeStyle = style.getPropertyValue('--range-defended')
    ctx.beginPath()
    frames.forEach((ms, i) => { const x = (i / 119) * w; const y = h - Math.min(1, ms / 50) * h; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y) })
    ctx.stroke()
  }, [tick, engine, active])
  const stats = engine?.stats || {}
  const cam = engine?.camera
  const id = selection?.kind === 'host' || selection?.kind === 'infra' ? selection.id : null
  const model = id && world ? world.modelMatrixOf(id) : null
  let pipeline = null
  if (model && cam) {
    cam.updateMatrixWorld()
    const local = new THREE.Vector4(0, 0.8, 0, 1)
    const worldP = local.clone().applyMatrix4(model)
    const eye = worldP.clone().applyMatrix4(cam.matrixWorldInverse)
    const clip = eye.clone().applyMatrix4(cam.projectionMatrix)
    const ndc = new THREE.Vector3(clip.x / clip.w, clip.y / clip.w, clip.z / clip.w)
    const size = engine._size || { w: 1, h: 1 }
    pipeline = { local, worldP, eye, clip, ndc, screen: [(ndc.x * 0.5 + 0.5) * size.w, (-ndc.y * 0.5 + 0.5) * size.h] }
  }
  const set = (patch) => setSettings((s) => ({ ...s, ...patch }))
  const v4 = (v) => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)}, ${v.w.toFixed(2)})`
  return (
    <div className="rng-panel" data-panel="graphics" hidden={!active}>
      <header className="rng-panel-head">
        <h2><Glyph name="chip" /> Graphics Inspector</h2>
        <p>Live renderer numbers and switches. Everything here changes the 3D view immediately.</p>
      </header>
      <div className="rng-metrics">
        <div><b>{fmt(stats.fps, 0)}</b><span>FPS</span></div>
        <div><b>{fmt(stats.avgMs, 1)}</b><span>ms avg</span></div>
        <div><b>{fmt(stats.p95Ms, 1)}</b><span>ms p95</span></div>
        <div><b>{stats.calls ?? '—'}</b><span>draw calls</span></div>
        <div><b>{stats.triangles ? (stats.triangles / 1000).toFixed(1) + 'k' : '—'}</b><span>triangles</span></div>
        <div><b>{stats.geometries ?? '—'}</b><span>geometries</span></div>
        <div><b>{stats.textures ?? '—'}</b><span>textures</span></div>
        <div><b>{stats.programs ?? '—'}</b><span>shader programs</span></div>
        <div><b>{world ? world.lodCounts.high : '—'}/{world ? world.lodCounts.low : '—'}</b><span>LOD high/low</span></div>
        <div><b>{world ? world.effects.active.length : '—'}</b><span>active effects</span></div>
        <div><b>{stats.downgrades ?? 0}</b><span>auto downgrades</span></div>
      </div>
      <canvas ref={graph} className="rng-frame-graph" width={300} height={60} aria-label="Frame time graph, last 120 frames; lines at 16.7 and 33.3 ms" />
      <section className="rng-section">
        <h3>Quality</h3>
        <div className="rng-row">
          <label>Preset<select aria-label="Quality preset" value={settings.quality} onChange={(e) => set({ quality: e.target.value })}>{QUALITY_ORDER.map((q) => <option key={q} value={q}>{QUALITY_PRESETS[q].label}</option>)}</select></label>
          <label className="rng-check"><input type="checkbox" checked={settings.autoQuality} onChange={(e) => set({ autoQuality: e.target.checked })} /> auto-downgrade under 30 FPS</label>
        </div>
        <div className="rng-row">
          <label>Shading<select aria-label="Shading model" value={settings.material} onChange={(e) => set({ material: e.target.value })}><option value="pbr">PBR (metal/rough)</option><option value="phong">Blinn-Phong</option></select></label>
          <label>View<select aria-label="Debug view" value={settings.debugView} onChange={(e) => set({ debugView: e.target.value })}>{DEBUG_VIEWS.map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
        </div>
        <div className="rng-checks">
          <label className="rng-check"><input type="checkbox" checked={settings.post} onChange={(e) => set({ post: e.target.checked })} /> post-processing</label>
          <label className="rng-check"><input type="checkbox" checked={settings.instancing} onChange={(e) => set({ instancing: e.target.checked })} /> instancing</label>
          <label className="rng-check"><input type="checkbox" checked={settings.bounds} onChange={(e) => set({ bounds: e.target.checked })} /> bounding volumes</label>
          <label className="rng-check"><input type="checkbox" checked={settings.ribbon} onChange={(e) => set({ ribbon: e.target.checked })} /> audit chain</label>
        </div>
        <h4>Effects <small className="rng-muted">off by default; events still flash the bloom briefly</small></h4>
        <div className="rng-checks" role="group" aria-label="Cinematic effects">
          <label className="rng-check"><input type="checkbox" checked={Boolean(settings.vignette)} onChange={(e) => set({ vignette: e.target.checked })} /> vignette</label>
          <label className="rng-check"><input type="checkbox" checked={Boolean(settings.chromatic)} onChange={(e) => set({ chromatic: e.target.checked })} /> chromatic aberration</label>
          <label className="rng-check"><input type="checkbox" checked={Boolean(settings.heat)} onChange={(e) => set({ heat: e.target.checked })} /> heat distortion</label>
        </div>
        <p className="rng-muted">Passes: {engine?.passes ? Object.keys(engine.passes).join(' → ') : '—'} → output. Shadows {engine?.quality?.shadows ? `${engine.quality.shadowMapSize}² PCF soft` : 'off'} · reflections {engine?.quality?.reflections ? 'planar mirror' : 'off'}.</p>
      </section>
      <section className="rng-section">
        <h3>Transform pipeline <small>{id ? `point 0.8 above ${id}` : 'select a host'}</small></h3>
        {pipeline ? (
          <>
            <ol className="rng-pipeline">
              <li><b>object</b> {v4(pipeline.local)}</li>
              <li><b>world = M·p</b> {v4(pipeline.worldP)}</li>
              <li><b>eye = V·world</b> {v4(pipeline.eye)}</li>
              <li><b>clip = P·eye</b> {v4(pipeline.clip)}</li>
              <li><b>NDC = clip / w</b> ({pipeline.ndc.x.toFixed(3)}, {pipeline.ndc.y.toFixed(3)}, {pipeline.ndc.z.toFixed(3)})</li>
              <li><b>screen px</b> ({pipeline.screen[0].toFixed(0)}, {pipeline.screen[1].toFixed(0)})</li>
            </ol>
            <div className="rng-mats">
              <Mat m={model} label="M (instance)" />
              <Mat m={cam.matrixWorldInverse} label="V (view)" />
              <Mat m={cam.projectionMatrix} label="P (projection)" />
            </div>
          </>
        ) : null}
        {cam ? <p className="rng-muted">Camera ({cam.position.x.toFixed(1)}, {cam.position.y.toFixed(1)}, {cam.position.z.toFixed(1)}) · quaternion ({cam.quaternion.x.toFixed(3)}, {cam.quaternion.y.toFixed(3)}, {cam.quaternion.z.toFixed(3)}, {cam.quaternion.w.toFixed(3)}) · fov {cam.fov}°</p> : null}
      </section>
    </div>
  )
}
