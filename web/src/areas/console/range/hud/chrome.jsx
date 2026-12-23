// HUD chrome around the 3D view: top bar, tool palette, timeline, minimap, radial menu and dialogs.
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { actionsFor, sidesFor } from '../logic/actions.js'
import { tone } from '../logic/effects.js'
import { CAMERA_MODES } from '../engine/cameraRig.js'
import { QUALITY_ORDER, QUALITY_PRESETS } from '../engine/quality.js'
import { LABEL_MODES } from '../world/labelLayout.js'
import { fmt, Glyph } from './bits.jsx'
import { groupEvents } from '../logic/simple.js'
import { UiToggle } from './simple.jsx'

const MODE_NAMES = { sandbox: 'Sandbox', red: 'Red team', blue: 'Blue team', auto: 'Auto-adversary' }
const SPEEDS = [1, 2, 4]

/** Threat level for the top bar, with the same words and glyphs as the replay console. */
export function threatOf(session) {
  if (!session) return null
  const hosts = Object.values(session.hosts || {})
  const count = (state) => hosts.filter((h) => h.state === state).length
  if (session.status === 'attacker_won') return { key: 'attack', icon: '⬣', word: 'Breached' }
  if (session.status === 'defender_won') return { key: 'contained', icon: '⛨', word: 'Defended' }
  const compromised = count('compromised')
  if (compromised) return { key: 'attack', icon: '⬣', word: compromised > 1 ? `Under attack · ${compromised} hosts` : 'Under attack' }
  if (count('shadowed')) return { key: 'shadowed', icon: '◈', word: 'Shadowed' }
  if (count('contained')) return { key: 'contained', icon: '⛨', word: 'Contained' }
  if (hosts.some((h) => h.detected)) return { key: 'watching', icon: '◆', word: 'Watching' }
  return { key: 'calm', icon: '○', word: 'Calm' }
}

function statusWord(session, running, busy) {
  if (!session) return 'No session'
  if (session.status === 'attacker_won') return 'Attacker wins'
  if (session.status === 'defender_won') return 'Defender wins'
  if (session.status !== 'active') return 'Session over'
  if (busy) return 'Working…'
  if (running) return `Running · tick ${session.tick}/${session.max_ticks}`
  return `Your move · tick ${session.tick}/${session.max_ticks}`
}

/**
 * Console top bar, two zones: the scenario (network, mode, Start, step, run or pause, reset, speed) and one compact
 * status strip (threat, clock, scores, connection). The SIMULATION badge stays at the left.
 */
export function TopBar({ session, network, presets, busy, running, onRun, onStep, onStart, onReset, speed, onSpeed, stale, readOnly, ui = 'advanced', onUi }) {
  const simple = ui === 'simple'
  const level = threatOf(session)
  const [preset, setPreset] = useState(session?.preset || 'office-40')
  const [mode, setMode] = useState(session?.mode || 'sandbox')
  useEffect(() => { if (session?.preset) setPreset(session.preset) }, [session?.preset])
  useEffect(() => { if (session?.mode) setMode(session.mode) }, [session?.mode])
  const active = session?.status === 'active'
  const presetList = presets?.presets || (session ? [{ id: session.preset, name: network?.name || session.preset }] : [])
  const waiting = active && !running && !busy
  return (
    <header className="c-top rng-top">
      <div className="c-top-state">
        <span className="sim-badge rng-sim" title="Every attack, defence and packet here is simulated. No real systems are scanned or touched.">SIMULATION</span>
      </div>
      <div className="c-replay rng-session-control" role="group" aria-label="Session control">
        <span className="c-control-label">Session</span>
        <select className="c-select-scenario" aria-label="Network" title="Network to build" value={preset} onChange={(e) => setPreset(e.target.value)} disabled={readOnly || busy}>
          {presetList.map((p) => <option key={p.id} value={p.id}>{p.id}</option>)}
        </select>
        <select aria-label="Mode" title="Who plays: both sides, red team, blue team or an automated attacker" value={mode} onChange={(e) => setMode(e.target.value)} disabled={readOnly || busy}>
          {Object.entries(MODE_NAMES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" className={`c-btn c-btn-start ${simple ? 'is-big' : ''}`} disabled={readOnly || busy} onClick={() => onStart(preset, mode, session?.seed ?? 1337)} title="Build this network and start a new session">Start</button>
        <button type="button" className="c-btn c-btn-icon" aria-label="Advance one tick" title="Advance one tick (Space)" disabled={!active || readOnly} onClick={onStep}><Glyph name="step" size={16} /></button>
        <button type="button" className="c-btn c-btn-icon" aria-label={running ? 'Pause' : 'Run'} aria-pressed={running} title={running ? 'Pause the clock' : 'Run the clock: the automated side moves every tick'} disabled={!active || readOnly} onClick={onRun}><Glyph name={running ? 'pause' : 'play'} /></button>
        <button type="button" className="c-btn c-btn-icon" aria-label="Reset session" title="Reset: same network and seed, from tick 0" disabled={!session || readOnly || busy} onClick={onReset}><Glyph name="reset" /></button>
        {!simple ? (
          <select aria-label="Speed" title="Clock speed" value={speed} onChange={(e) => onSpeed(Number(e.target.value))}>
            {SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}
          </select>
        ) : null}
      </div>
      <div className="c-top-actions rng-status" role="group" aria-label="Status">
        {level ? <span className={`c-threat c-threat-${level.key}`} aria-label={`Threat: ${level.word}`} aria-live="polite" title={`Threat: ${level.word}`}><span aria-hidden="true">{level.icon}</span><b>{level.word}</b></span> : null}
        <span className={waiting ? 'c-replay-word c-waiting' : 'c-replay-word'} title={statusWord(session, running, busy)}><i aria-hidden="true" />{statusWord(session, running, busy)}</span>
        {readOnly ? <span className="c-replay-word">Viewer · read only</span> : null}
        {session && !simple ? (
          <span className="rng-scores" aria-label={`Score: attacker ${session.score.attacker}, defender ${session.score.defender}`}>
            <span className="rng-score side-attacker" title="Attacker score">Attack <b>{session.score.attacker}</b></span>
            <span className="rng-score side-defender" title="Defender score">Defend <b>{session.score.defender}</b></span>
            {['blue', 'auto'].includes(session.mode) ? <span className="rng-score" title="Defender action points this tick">AP <b>{session.defender.ap}/{session.defender.ap_max}</b></span> : null}
          </span>
        ) : null}
        <span className="c-conn" role="status" title={stale ? 'The backend is not answering; the view shows the last data' : 'Connected to the simulation backend'}><i aria-hidden="true" />{stale ? 'Offline · stale data' : 'Connected'}</span>
      </div>
    </header>
  )
}

// The console and the two lab pages beside it. The session waits on the server while a lab is open.
const VIEWS = [['/console', 'Network', 'map'], ['/console/crypto', 'Crypto Lab', 'lock'], ['/console/stego', 'Stego Lab', 'image']]

/** A small popover for the rarely used controls. Esc or a click outside closes it. */
export function MoreMenu({ label = 'More options', title, children }) {
  const [at, setAt] = useState(null)
  const wrap = useRef(null)
  const button = useRef(null)
  useEffect(() => {
    if (!at) return undefined
    const close = (e) => { if (!wrap.current?.contains(e.target)) setAt(null) }
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setAt(null); button.current?.focus() } }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', onKey, true) }
  }, [at])
  const toggle = () => {
    if (at) { setAt(null); return }
    const r = button.current.getBoundingClientRect()
    setAt({ top: Math.round(r.bottom + 6), right: Math.max(8, Math.round(window.innerWidth - r.right)) })
  }
  return (
    <div className="rng-more" ref={wrap}>
      <button ref={button} type="button" className="c-btn c-btn-icon" aria-label={label} aria-haspopup="true" aria-expanded={Boolean(at)} title={title || label} onClick={toggle}><Glyph name="more" /></button>
      {at ? <div className="rng-more-pop" role="group" aria-label={label} style={{ top: at.top, right: at.right }}>{children(() => setAt(null))}</div> : null}
    </div>
  )
}

/**
 * The view bar, two zones: where you are (Network, links to the Crypto Lab and Stego Lab, the camera mode) and the tools (quality,
 * Lite 2D, session, screenshot, Focus view, help). Labels, the guided demo and the Replay console sit under More.
 */
export function ViewRail({ camera, onCamera, quality, onQuality, labels = 'smart', onLabels, fps, lite, onLite, onMenu, ui = 'advanced', onUi, focus = null, flights = true, onFlights = null }) {
  const advanced = ui !== 'simple'
  return (
    <nav className="c-rail rng-rail" aria-label="Console views">
      {onUi ? <UiToggle ui={ui} onUi={onUi} /> : null}
      <div className="rng-rail-zone" role="group" aria-label="View">
        {VIEWS.map(([to, label, glyph], i) => (
          <Link key={to} to={to} className="c-rail-btn" aria-current={i ? undefined : 'page'} aria-label={label} title={label}>
            <span className="c-rail-icon" aria-hidden="true"><Glyph name={glyph} size={16} /></span><span className="c-rail-label">{label}</span>
          </Link>
        ))}
        {!lite && advanced ? (
          <select className="rng-select" aria-label="Camera mode" title={`Camera: ${CAMERA_MODES.find((m) => m.id === camera)?.text || ''}`} value={camera} onChange={(e) => onCamera(e.target.value)}>{CAMERA_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
        ) : null}
      </div>
      <span className="rng-rail-fill" />
      <div className="rng-rail-zone" role="group" aria-label="Rendering and help">
        {!lite && advanced ? (
          <span className="rng-quality" title="Rendering quality">
            <select className="rng-select" aria-label="Quality" value={quality} onChange={(e) => onQuality(e.target.value)}>{QUALITY_ORDER.map((q) => <option key={q} value={q}>{QUALITY_PRESETS[q].label}</option>)}</select>
            <b className="c-conn">{fmt(fps, 0)} FPS</b>
          </span>
        ) : null}
        <button type="button" className="c-btn" onClick={onLite} title="Switch between the 3D view and the 2D lite map (L)">{lite ? '3D view' : 'Lite 2D'}</button>
        <button type="button" className="c-btn c-btn-icon" onClick={() => onMenu('session')} aria-label="Session menu" title="New session, save, load, reset"><Glyph name="layers" size={16} /></button>
        {advanced ? <button type="button" className="c-btn c-btn-icon" onClick={() => onMenu('screenshot')} aria-label="Screenshot" title="Save a PNG of the 3D view (P)" disabled={lite}><Glyph name="camera" size={16} /></button> : null}
        {focus}
        <button type="button" className="c-btn c-btn-icon" onClick={() => onMenu('tours')} aria-label="Help and tours" aria-haspopup="dialog" title="Tours, presenter mode and shortcuts (? opens the shortcuts)"><Glyph name="help" size={16} /></button>
        <MoreMenu title="More: labels, guided demo, Replay console">
          {(close) => (
            <>
              {!lite && onLabels && advanced ? (
                <label className="rng-more-row" title={LABEL_MODES.find((m) => m.id === labels)?.text}>
                  <span>Labels</span>
                  <select className="rng-select" aria-label="Labels" value={labels} onChange={(e) => onLabels(e.target.value)}>{LABEL_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
                </label>
              ) : null}
              {!lite && onFlights ? (
                <label className="rng-more-row" title="The camera flies to a host the moment it is breached, then returns">
                  <span>Fly to breached hosts</span>
                  <input type="checkbox" checked={flights} onChange={(e) => onFlights(e.target.checked)} />
                </label>
              ) : null}
              <button type="button" className="rng-more-item" onClick={() => { close(); onMenu('guide') }} aria-label="Guided demo"><Glyph name="guide" /> Guided demo</button>
              <Link to="/console-classic" className="rng-more-item c-action-link" onClick={close}><Glyph name="exit" /> Replay console</Link>
            </>
          )}
        </MoreMenu>
      </div>
    </nav>
  )
}

/** Attack and defend tools, docked on the left edge of the network view. It folds to a strip of icons. */
export function ToolPalette({ session, network, selection, readOnly, onAction, recommended = null, children = null, collapsed = false, onCollapse = null }) {
  const context = { session, network, selection, readOnly }
  const sides = session ? sidesFor(session.mode) : []
  if (!sides.length) return null
  return (
    <nav className={`rng-tools ${collapsed ? 'is-collapsed' : ''}`} aria-label="Tools">
      {onCollapse ? (
        <button type="button" className="rng-dock-toggle" onClick={onCollapse} aria-expanded={!collapsed} aria-label="Actions" title={collapsed ? 'Show the action names' : 'Fold the actions to icons'}>
          <Glyph name="panelLeft" />{collapsed ? null : <span>Actions</span>}
        </button>
      ) : null}
      {sides.map((side) => (
        <div key={side} className={`rng-tool-group side-${side}`} role="group" aria-label={side === 'attacker' ? 'Attacker actions' : 'Defender actions'}>
          <h3>{side === 'attacker' ? 'Attack' : 'Defend'}</h3>
          {actionsFor(side, context).map((a) => (
            <button key={a.id} type="button" className={`rng-tool side-${side} ${recommended === a.id ? 'is-recommended' : ''}`} disabled={!a.enabled} onClick={() => onAction(a.id, a)} title={`${a.label} (${side === 'attacker' ? a.key : `Shift+${a.key}`}) — ${a.enabled ? a.text : a.reason}`} aria-keyshortcuts={side === 'attacker' ? a.key : `Shift+${a.key}`}>
              <Glyph name={a.glyph} size={16} /><span>{a.label}</span>{recommended === a.id ? <em className="rng-dot" title="Suggested next step" aria-label="suggested" /> : null}<kbd>{side === 'attacker' ? a.key : `⇧${a.key}`}</kbd>
            </button>
          ))}
        </div>
      ))}
      {collapsed ? null : children}
    </nav>
  )
}

const ACTOR_GLYPH = { attacker: 'bolt', defender: 'shield', precog: 'target', system: 'cycle' }

/** Event timeline along the bottom, as in the replay console, plus the audit-chain check. */
export function Timeline({ session, events, onVerify, verify, onPickEvent, picked, network, ui = 'advanced' }) {
  const listRef = useRef(null)
  useEffect(() => { if (listRef.current) listRef.current.scrollLeft = listRef.current.scrollWidth }, [events.length])
  const name = (id) => network?.hosts?.find((h) => h.id === id)?.name || id
  // Repeats fold into one entry ("Exfiltrate internet ×6"); the newest entry is drawn larger.
  const groups = groupEvents(events)
  const visible = groups.slice(ui === 'simple' ? -10 : -60)
  return (
    <footer className="c-timeline rng-timeline" aria-label="Event timeline and audit chain">
      <div className="c-timeline-label rng-clock">
        <span className="c-eyebrow">Timeline</span>
        <small>{visible.length ? `${events.filter((e) => e.action !== 'tick').length} events · tick ${session?.tick ?? 0}` : 'No events yet'}</small>
        <button type="button" className="c-btn rng-verify" onClick={onVerify} disabled={!session} title="Recompute the SHA-256 hash chain of every event">
          <Glyph name="chain" size={16} /> Verify chain
        </button>
        {verify ? <span className={verify.ok ? 'rng-good' : 'rng-bad'} role="status">{verify.ok ? `chain OK · ${verify.entries} events` : `broken at ${verify.broken_index}`}</span> : null}
      </div>
      <ol className="rng-events" ref={listRef}>
        {visible.map((g, i) => {
          const e = g.last
          const latest = i === visible.length - 1
          return (
            <li key={g.first.seq} className={latest ? 'is-latest' : ''}>
              <button type="button" className={`rng-event tone-${tone(e)} result-${e.result} ${g.seqs.includes(picked) ? 'is-active' : ''} ${latest ? 'is-latest' : ''}`} onClick={() => onPickEvent(e.seq)}
                title={g.count > 1 ? `${e.summary} (${g.count} times, ticks ${g.first.tick}–${e.tick})` : e.summary} aria-current={latest ? 'true' : undefined}>
                <Glyph name={ACTOR_GLYPH[e.actor] || 'spark'} size={16} />
                <span><b>{e.action.replace(/_/g, ' ')}</b> {e.target ? name(e.target) : ''}{g.count > 1 ? <em className="rng-count" aria-label={`${g.count} times`}>×{g.count}</em> : null}</span>
                <small>{g.count > 1 ? `t${g.first.tick}–${e.tick}` : `t${e.tick}`} · {e.result}{latest ? ' · latest' : ''}</small>
              </button>
            </li>
          )
        })}
        {!visible.length ? <li className="c-timeline-empty">Events appear here as the simulation runs.</li> : null}
      </ol>
    </footer>
  )
}

export function EventDetail({ event, network, onClose }) {
  if (!event) return null
  const name = (id) => network?.hosts?.find((h) => h.id === id)?.name || id
  return (
    <div className={`rng-event-detail tone-${tone(event)}`} role="dialog" aria-label="Event detail">
      <button type="button" className="rng-btn icon ghost close" onClick={onClose} aria-label="Close"><Glyph name="close" /></button>
      <h3>#{event.seq} {event.actor} · {event.action.replace(/_/g, ' ')} <small>{event.result}</small></h3>
      <p>{event.summary}</p>
      {event.path?.length ? <p className="rng-muted">Path: {event.path.map(name).join(' → ')}</p> : null}
      <dl className="rng-kv">
        <dt>Tick</dt><dd>{event.tick} · {event.ts}</dd>
        <dt>Hash</dt><dd><code className="rng-wrap">{event.hash}</code></dd>
        <dt>Previous</dt><dd><code className="rng-wrap">{event.prev_hash}</code></dd>
        {Object.keys(event.score_delta || {}).length ? <><dt>Score</dt><dd>{Object.entries(event.score_delta).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ')}</dd></> : null}
      </dl>
    </div>
  )
}

/** Top-down 2D minimap: districts, host states, the camera's ground position; click to fly there. */
export function Minimap({ layout, session, camera, onJump, tickKey, open = true, onToggle }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !layout) return
    const ctx = canvas.getContext('2d')
    const { minX, maxX, minZ, maxZ } = layout.bounds
    const w = canvas.width
    const h = canvas.height
    const pad = 6
    const s = Math.min((w - pad * 2) / (maxX - minX || 1), (h - pad * 2) / (maxZ - minZ || 1))
    const X = (x) => pad + (x - minX) * s
    const Z = (z) => pad + (z - minZ) * s
    const css = getComputedStyle(canvas)
    const v = (n) => css.getPropertyValue(n)
    ctx.clearRect(0, 0, w, h)
    for (const d of layout.districts) {
      ctx.strokeStyle = v(`--range-zone-${d.id}`) || v('--range-conduit')
      ctx.lineWidth = 1.2
      ctx.strokeRect(X(d.center[0] - d.size[0] / 2), Z(d.center[1] - d.size[1] / 2), d.size[0] * s, d.size[1] * s)
    }
    for (const n of Object.values(layout.nodes)) {
      const st = session?.hosts?.[n.id]?.state
      ctx.fillStyle = st === 'compromised' ? v('--range-happened') : st === 'contained' ? v('--range-defended') : st === 'shadowed' ? v('--range-shadow') : n.kind === 'infra' ? v('--range-hud-muted') : v('--range-host-trim')
      const r = st && st !== 'normal' ? 2.6 : 1.5
      ctx.beginPath()
      ctx.arc(X(n.position[0]), Z(n.position[2]), r, 0, Math.PI * 2)
      ctx.fill()
    }
    if (camera) {
      ctx.strokeStyle = v('--range-hud-text')
      ctx.beginPath()
      ctx.arc(X(camera.x), Z(camera.z), 4, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(X(camera.x), Z(camera.z))
      ctx.lineTo(X(camera.x + camera.dx * 14), Z(camera.z + camera.dz * 14))
      ctx.stroke()
    }
    canvas.onclick = (e) => {
      const rect = canvas.getBoundingClientRect()
      const x = ((e.clientX - rect.left) / rect.width) * w
      const z = ((e.clientY - rect.top) / rect.height) * h
      onJump([(x - pad) / s + minX, 0, (z - pad) / s + minZ])
    }
  }, [layout, session, camera, onJump, tickKey, open])
  return (
    <div className={`rng-minimap-wrap${open ? '' : ' is-collapsed'}`}>
      <button type="button" className="rng-minimap-toggle" aria-expanded={open} aria-label={open ? 'Hide minimap' : 'Map: show the minimap'} title={open ? 'Hide the minimap' : 'Show the minimap'} onClick={onToggle}>
        <Glyph name="map" size={16} /><span>{open ? 'Hide' : 'Map'}</span>
      </button>
      {open ? <canvas ref={ref} className="rng-minimap" width={120} height={120} aria-label="Minimap: click to fly the camera there" /> : null}
    </div>
  )
}

/** Map camera buttons, beside the minimap: zoom, fit, top-down, reset. */
export function CameraControls({ onZoom, onFit, onTop, onReset, top, arrange, onArrange, locked }) {
  return (
    <div className="rng-camctl" role="group" aria-label="Camera controls">
      <button type="button" onClick={() => onZoom(0.7)} aria-label="Zoom in" title="Zoom in (+)"><Glyph name="plus" size={16} /></button>
      <button type="button" onClick={() => onZoom(1.45)} aria-label="Zoom out" title="Zoom out (-)"><Glyph name="minus" size={16} /></button>
      <button type="button" onClick={onFit} aria-label="Fit view" title="Fit view: every district on screen (F or Home)"><Glyph name="fit" size={16} /></button>
      <button type="button" onClick={onTop} aria-label="Top-down" aria-pressed={Boolean(top)} title="Top-down: look straight down (T)"><Glyph name="topdown" size={16} /></button>
      <button type="button" onClick={onReset} aria-label="Reset camera" title="Reset camera: back to the default map view"><Glyph name="reset" size={16} /></button>
      {onArrange ? <button type="button" className="rng-camctl-arrange" onClick={onArrange} aria-label="Arrange layout" aria-pressed={Boolean(arrange)} title={locked ? 'Arrange: the layout is locked (unlock it in the Arrange bar)' : 'Arrange: drag hosts and districts to new places'}><Glyph name="move" size={16} /></button> : null}
    </div>
  )
}

/** Arrange mode toolbar: snap, undo/redo, auto-tidy, lock, reset. Moving things never touches the simulation. */
export function ArrangeBar({ snap, locked, canUndo, canRedo, custom, onSnap, onUndo, onRedo, onTidy, onLock, onReset, onDone }) {
  return (
    <div className="rng-arrange" role="toolbar" aria-label="Arrange layout">
      <p className="rng-arrange-note"><b>Arrange</b> {locked ? 'The layout is locked.' : 'Drag a host or a district floor to move it. This changes the picture only, not the simulation.'}</p>
      <label className="rng-arrange-snap"><input type="checkbox" checked={snap} disabled={locked} onChange={(e) => onSnap(e.target.checked)} /> Snap to grid</label>
      <button type="button" className="rng-btn" onClick={onUndo} disabled={locked || !canUndo} title="Undo the last move (Ctrl+Z)">Undo</button>
      <button type="button" className="rng-btn" onClick={onRedo} disabled={locked || !canRedo} title="Redo (Ctrl+Shift+Z)">Redo</button>
      <button type="button" className="rng-btn" onClick={onTidy} disabled={locked} title="Push districts apart and put every host back on its district grid">Auto-tidy</button>
      <button type="button" className="rng-btn" onClick={onLock} aria-pressed={locked} title={locked ? 'Allow moving again' : 'Stop accidental moves'}>{locked ? 'Unlock' : 'Lock layout'}</button>
      <button type="button" className="rng-btn" onClick={onReset} disabled={locked || !custom} title="Back to the original layout">Reset layout</button>
      <button type="button" className="rng-btn primary" onClick={onDone}>Done</button>
    </div>
  )
}

/** First-visit note on moving around the map. Dismissed once, remembered. */
export function CameraHint({ onClose }) {
  return (
    <aside className="rng-hint" aria-label="Map controls">
      <b>Moving around the map</b>
      <ul>
        <li><kbd>Drag</kbd> moves the map. <kbd>Wheel</kbd> zooms where you point.</li>
        <li><kbd>Right-drag</kbd> or <kbd>Alt</kbd>+drag rotates. <kbd>Q</kbd> <kbd>E</kbd> too.</li>
        <li><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows move. <kbd>F</kbd> fits everything.</li>
        <li>Double-click a host to focus it.</li>
      </ul>
      <button type="button" className="c-btn" onClick={onClose}>Got it</button>
    </aside>
  )
}

/** Radial action ring anchored at a host's screen position. */
export function RadialMenu({ menu, session, network, readOnly, onAction, onClose }) {
  useEffect(() => {
    if (!menu) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      const n = Number(e.key)
      if (n >= 1 && n <= 9) {
        const item = menuActions()[n - 1]
        if (item) { e.preventDefault(); onAction(item.id, item); onClose() }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (!menu) return null
  function menuActions() {
    const context = { session, network, selection: menu.selection, readOnly }
    return sidesFor(session.mode).flatMap((side) => actionsFor(side, context)).filter((a) => a.enabled && a.target !== 'none' && a.target !== 'zone').slice(0, 9)
  }
  const items = menuActions()
  const radius = Math.max(64, 16 + items.length * 9)
  const hostName = network?.hosts?.find((h) => h.id === menu.selection?.id)?.name || menu.selection?.id
  const x = Math.min(Math.max(menu.x, radius + 40), window.innerWidth - radius - 40)
  const y = Math.min(Math.max(menu.y, radius + 40), window.innerHeight - radius - 40)
  return (
    <div className="rng-radial" style={{ left: x, top: y }} role="menu" aria-label={`Actions for ${hostName}`}>
      <div className="rng-radial-ring" style={{ width: radius * 2, height: radius * 2 }} aria-hidden="true" />
      <button type="button" className="rng-radial-center" onClick={onClose} aria-label="Close menu">
        <b>{hostName}</b>
        <span data-radial-label>{items.length ? 'Pick an action (1–9)' : 'Nothing to do here'}</span>
      </button>
      {items.map((a, i) => {
        const angle = (i / items.length) * Math.PI * 2 - Math.PI / 2
        const show = (event) => { const label = event.currentTarget.parentElement.querySelector('[data-radial-label]'); if (label) label.textContent = `${a.label}: ${a.text}` }
        return (
          <button key={a.id} type="button" role="menuitem" className={`rng-radial-item side-${a.side}`} aria-label={`${i + 1}. ${a.label}`} title={a.text}
            style={{ left: Math.round(Math.cos(angle) * radius), top: Math.round(Math.sin(angle) * radius), animationDelay: `${i * 18}ms` }}
            onMouseEnter={show} onFocus={show} onClick={() => { onAction(a.id, a); onClose() }}>
            <Glyph name={a.glyph} size={20} /><kbd>{i + 1}</kbd>
          </button>
        )
      })}
    </div>
  )
}

export function ConfirmDialog({ pending, onConfirm, onCancel }) {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!pending) return undefined
    const end = pending.receivedAt + pending.expires_in * 1000
    const id = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 250)
    setLeft(pending.expires_in)
    return () => clearInterval(id)
  }, [pending])
  if (!pending) return null
  return (
    <div className="rng-modal" role="alertdialog" aria-modal="true" aria-labelledby="rng-confirm-title">
      <div className="rng-dialog">
        <h2 id="rng-confirm-title"><Glyph name="shield" /> Confirm {pending.action.replace(/_/g, ' ')}</h2>
        <p>{pending.summary}</p>
        <p className="rng-muted">Simulation only. This token expires in {left}s.</p>
        <div className="rng-buttons">
          <button type="button" className="rng-btn primary" onClick={onConfirm} disabled={left <= 0} autoFocus>Confirm</button>
          <button type="button" className="rng-btn" onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

export function SessionDialog({ open, presets, current, onStart, onClose, onSave, onLoad, onReset, canClose }) {
  const [preset, setPreset] = useState(current?.preset || 'office-40')
  const [mode, setMode] = useState(current?.mode || 'sandbox')
  const [seed, setSeed] = useState(current?.seed ?? 1337)
  const fileRef = useRef(null)
  if (!open) return null
  return (
    <div className="rng-modal" role="dialog" aria-modal="true" aria-labelledby="rng-session-title">
      <div className="rng-dialog wide">
        <h2 id="rng-session-title">Cyber range session</h2>
        <p className="rng-muted">Generate a network, pick who you play, and start. The same preset and seed always build the same city.</p>
        <div className="rng-preset-grid">
          {(presets?.presets || []).map((p) => (
            <button key={p.id} type="button" className={`rng-preset ${preset === p.id ? 'is-on' : ''}`} aria-pressed={preset === p.id} onClick={() => setPreset(p.id)}>
              <b>{p.name}</b>
              <span>{p.counts.hosts} hosts · {p.counts.links} links · {p.counts.attack_edges} attack edges · {p.zones.length} zones</span>
            </button>
          ))}
        </div>
        <div className="rng-preset-grid modes">
          {(presets?.modes || []).map((m) => (
            <button key={m.id} type="button" className={`rng-preset ${mode === m.id ? 'is-on' : ''}`} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>
              <b>{m.name}</b><span>You play {m.you}. {m.text}</span>
            </button>
          ))}
        </div>
        <div className="rng-row">
          <label>Seed<input type="number" min={0} value={seed} onChange={(e) => setSeed(e.target.value)} /></label>
          <button type="button" className="rng-btn primary" onClick={() => onStart(preset, mode, Number(seed) || 0)}>Start session</button>
        </div>
        {current ? (
          <div className="rng-buttons">
            <button type="button" className="rng-btn" onClick={onSave}><Glyph name="save" /> Save JSON</button>
            <button type="button" className="rng-btn" onClick={() => fileRef.current?.click()}><Glyph name="load" /> Load JSON</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onLoad(f); e.target.value = '' }} />
            <button type="button" className="rng-btn" onClick={onReset}><Glyph name="reset" /> Reset</button>
          </div>
        ) : null}
        {canClose ? <button type="button" className="rng-btn ghost icon close" onClick={onClose} aria-label="Close"><Glyph name="close" /></button> : null}
      </div>
    </div>
  )
}

export function HelpDialog({ open, onClose }) {
  if (!open) return null
  return (
    <div className="rng-modal" role="dialog" aria-modal="true" aria-labelledby="rng-help-title" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="rng-dialog wide">
        <h2 id="rng-help-title">How to read and drive the range</h2>
        <div className="rng-help-grid">
          <section>
            <h3>Colours and shapes</h3>
            <ul>
              <li><i className="sw happened" /> red: what happened (attacker activity, compromised hosts with a floating breach crystal and heat haze)</li>
              <li><i className="sw predicted" /> violet: what Precog predicts (forecast beams with % labels)</li>
              <li><i className="sw defended" /> teal: what the defender did (hex shields, isolation domes, honeypot holograms)</li>
              <li><i className="sw shadow" /> steel blue: shadowed host with its holographic decoy twin</li>
              <li><i className="sw encrypted" /> gold: encrypted traffic (lock-shaped particles)</li>
              <li><i className="sw detected" /> amber: DETECT flagged it (rotating ring)</li>
            </ul>
          </section>
          <section>
            <h3>Mouse</h3>
            <ul>
              <li>Click: select · Double-click: focus · Right-click a host: action ring</li>
              <li>Drag: orbit · Right-drag: pan · Wheel: zoom · Shift+drag: box select</li>
            </ul>
            <h3>Keys</h3>
            <ul>
              <li>1–9 attacker actions · Shift+C/S/X/Z/R/P/D/I defender actions</li>
              <li>O orbit · V fly (WASD, Q/E) · G follow attacker · T tactical · K tour</li>
              <li>Space advance a tick · F focus selection · P screenshot · L lite 2D · Esc close</li>
              <li>Shift+F Focus view: only the 3D console, full screen (Shift+F, Esc or Exit focus view leaves)</li>
            </ul>
          </section>
        </div>
        <p className="rng-muted">Everything is a labelled simulation: no real scans, attacks or enforcement. Numbers come from the server: real AES-256-GCM, real LSB embedding, real Precog model.</p>
        <button type="button" className="rng-btn primary" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}

export function Toasts({ toasts, onDismiss }) {
  return (
    <div className="rng-toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`rng-toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span>{t.text}</span>
          <button type="button" className="rng-btn icon ghost" onClick={() => onDismiss(t.id)} aria-label="Dismiss"><Glyph name="close" size={16} /></button>
        </div>
      ))}
    </div>
  )
}
