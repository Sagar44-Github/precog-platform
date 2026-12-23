// The replay's "Steps" view: start a scenario paused, go through it one event at a time, stop after chosen events, and
// go back to a recorded position. The server owns all of it (api.*Replay, /api/x/replay/studio).
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../shared/api.js'
import { EmptyState } from '../../../shared/components.jsx'
import { eventLabel } from '../../replay/logic.js'

const ACTIVE = ['running', 'paused', 'waiting_for_decision']
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`

export default function StepsPanel({ replay, canOperate = true, canReplace = false, scenarioId: wanted = '', client = api }) {
  const [scenarios, setScenarios] = useState([])
  const [chosen, setChosen] = useState(wanted)
  const [events, setEvents] = useState([])
  const [run, setRun] = useState(null)
  const [snapshots, setSnapshots] = useState([])
  const [stops, setStops] = useState([])
  const [speed, setSpeed] = useState(1)
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const status = replay || { state: 'idle', position: 0 }
  const active = ACTIVE.includes(status.state)
  const scenarioId = active && status.scenario_id ? status.scenario_id : chosen
  const own = scenarios.find((s) => s.scenario_id === scenarioId)?.source === 'user'
  const fail = (reason) => setError(reason.message || 'The replay did not accept that.')

  useEffect(() => {
    client.scenarios().then((reply) => { setScenarios(reply.items || []); setChosen((now) => now || reply.items?.[0]?.scenario_id || '') }, fail)
  }, [client])
  useEffect(() => {
    if (!scenarioId) return undefined
    let alive = true
    client.scenario(scenarioId).then((reply) => { if (alive) setEvents(reply.scenario.events || []) }, (reason) => { if (alive) fail(reason) })
    return () => { alive = false }
  }, [client, scenarioId])
  const refresh = useCallback(async () => {
    try {
      const studio = await client.studioStatus()
      const current = studio.active_run
      setRun(current || null)
      setSnapshots(current ? (await client.runSnapshots(current.run_id)).items || [] : [])
    } catch (reason) { fail(reason) }
  }, [client])
  useEffect(() => { refresh() }, [refresh, status.position, status.state])
  useEffect(() => { if (!active) setStops([]) }, [active])

  const act = async (call) => {
    setBusy(true)
    setError('')
    try { await call(); await refresh() } catch (reason) { fail(reason) } finally { setBusy(false) }
  }
  const toggleStop = (seq) => {
    const next = stops.includes(seq) ? stops.filter((s) => s !== seq) : [...stops, seq]
    setStops(next)
    client.setBreakpoints(next).catch(fail)
  }
  const last = snapshots.at(-1)?.position || 0
  const at = Math.min(target ?? status.position, last)
  const off = !canOperate || busy

  return (
    <div className="c-panel c-steps">
      <h2 className="c-panel-title">Steps</h2>
      <p className="c-muted">Go through a scenario one event at a time.</p>
      {error && <p className="c-error" role="alert">{error}</p>}
      {!active && (
        <div className="c-steps-start">
          <label>Scenario
            <select value={chosen} onChange={(e) => setChosen(e.target.value)}>{scenarios.map((s) => <option key={s.scenario_id} value={s.scenario_id}>{s.scenario_id}</option>)}</select>
          </label>
          <button type="button" className="c-btn c-btn-start" disabled={off || !chosen} onClick={() => act(() => client.startStudio(chosen, speed))}>Start paused</button>
        </div>
      )}
      {active && wanted && wanted !== status.scenario_id && (
        <div className="c-steps-other" role="status">
          <p><b>{status.scenario_id}</b> is still running, so <b>{wanted}</b> has not started.{canReplace ? '' : ' Wait for it to finish, or ask an administrator.'}</p>
          {canReplace && <button type="button" className="c-btn" disabled={off} onClick={() => act(() => client.startStudio(wanted, speed, true))}>End it and start {wanted}</button>}
        </div>
      )}
      {active && (
        <div className="c-steps-buttons" role="group" aria-label="Step through the scenario">
          <button type="button" className="c-btn" disabled={off || status.state !== 'paused' || !status.position} onClick={() => act(() => client.stepBackReplay())}>Step back</button>
          <button type="button" className="c-btn c-btn-start" disabled={off || status.state !== 'paused'} onClick={() => act(() => client.stepReplay())}>Next step</button>
          {status.state === 'running' && <button type="button" className="c-btn" disabled={off} onClick={() => act(() => client.pauseReplay())}>Pause</button>}
          {status.state === 'paused' && <button type="button" className="c-btn" disabled={off} onClick={() => act(() => client.resumeReplay())}>Play on</button>}
          {status.state === 'waiting_for_decision' && <button type="button" className="c-btn" disabled={off} onClick={() => act(() => client.resumeReplay())}>Continue without a response</button>}
        </div>
      )}
      <label className="c-steps-speed">Speed <output>{speed}×</output>
        <input type="range" min="0.25" max="8" step="0.25" value={speed} disabled={!canOperate} onChange={(e) => setSpeed(Number(e.target.value))}
          onPointerUp={() => active && act(() => client.setReplaySpeed(speed))} onKeyUp={() => active && act(() => client.setReplaySpeed(speed))} />
      </label>
      {!canOperate && <p className="c-muted">Your role can watch, but not control the replay.</p>}

      {events.length > 0 ? (
        <ol className="c-steps-list" aria-label={`Events of ${scenarioId}`}>
          {events.map((event, i) => {
            const place = !active || i > status.position ? '' : i < status.position ? 'is-done' : 'is-next'
            return (
              <li key={event.seq} className={place} aria-current={place === 'is-next' ? 'step' : undefined}>
                <b>{i + 1}</b>
                <span>{eventLabel(event)}<small>{seconds(event.offset_ms)}{event.pause_for_decision ? ', waits for your decision' : ''}{place === 'is-done' ? ', done' : place === 'is-next' ? ', next' : ''}</small></span>
                <label title="Pause after this event"><input type="checkbox" checked={stops.includes(event.seq)} disabled={off || !active} aria-label={`Pause after event ${i + 1}`} onChange={() => toggleStop(event.seq)} />Stop</label>
              </li>
            )
          })}
        </ol>
      ) : <EmptyState>Choose a scenario to see its events.</EmptyState>}

      {active && last > 0 && (
        <div className="c-steps-jump">
          <label>Go back to event {at} of {last}
            <input type="range" min="0" max={last} step="1" value={at} onChange={(e) => setTarget(Number(e.target.value))} />
          </label>
          <button type="button" className="c-btn" disabled={off || at === status.position} onClick={() => act(() => client.seekReplay(at)).then(() => setTarget(null))}>Go there</button>
        </div>
      )}
      <p className="c-steps-links">
        {run && <Link to={`/reports/runs/${encodeURIComponent(run.run_id)}`}>This run's record</Link>}
        <Link to={own ? `/scenarios/${encodeURIComponent(scenarioId)}/edit` : '/scenarios'}>{own ? 'Edit this scenario' : 'All scenarios'}</Link>
      </p>
    </div>
  )
}
