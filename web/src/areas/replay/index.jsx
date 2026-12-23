import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, apiGet } from '../../shared/api.js'
import { useAuth } from '../../shared/AuthContext.jsx'
import { Icon } from '../../shared/icons.jsx'
import { EmptyState } from '../../shared/components.jsx'
import { PageIntro, RecordHead } from '../../shared/PageHead.jsx'
import { blankScenario, resequence, timelineLanes } from './logic.js'
import './replay.css'

function ErrorLine({ children }) {
  return children ? <p className="replay-error" role="alert">{children}</p> : null
}

// A ratio from the backend, or the reason there is none (no forecast resolved yet).
function ratio(value) {
  return value === null || value === undefined ? 'n/a' : `${(value * 100).toFixed(1)}%`
}

const METRIC_ROWS = [
  ['forecasts_resolved', 'Forecasts resolved', (v) => (v ?? 0)],
  ['hits', 'Hits (top 3)', (v) => (v ?? 0)],
  ['precision_at_1', 'Precision @ 1', ratio],
  ['precision_at_3', 'Precision @ 3', ratio],
  ['containment_success_rate', 'Containment success', ratio],
]

// Session metrics of two runs, row by row; a changed value is marked.
function MetricDiff({ left = {}, right = {} }) {
  return <table className="run-calibration compare-metric-table"><thead><tr><th scope="col">Metric</th><th scope="col">Left run</th><th scope="col">Right run</th></tr></thead><tbody>
    {METRIC_ROWS.map(([key, label, show]) => {
      const a = show(left?.[key])
      const b = show(right?.[key])
      return <tr key={key} className={a === b ? '' : 'is-changed'}><th scope="row">{label}</th><td>{a}</td><td>{b}{a === b ? '' : ' ●'}</td></tr>
    })}
  </tbody></table>
}

function RunMetrics({ metrics }) {
  if (!metrics) return <p className="replay-lede">This run recorded no Precog metrics.</p>
  const bins = Array.isArray(metrics.calibration_bins) ? metrics.calibration_bins : []
  return <div className="run-metrics">
    <div className="replay-metric-grid">
      <Metric label="Forecasts resolved" value={metrics.forecasts_resolved ?? 0} />
      <Metric label="Hits (top 3)" value={metrics.hits ?? 0} />
      <Metric label="Precision @ 1" value={ratio(metrics.precision_at_1)} />
      <Metric label="Precision @ 3" value={ratio(metrics.precision_at_3)} />
      <Metric label="Containment success" value={ratio(metrics.containment_success_rate)} />
    </div>
    {metrics.forecasts_resolved ? null : <p className="replay-lede">No forecast was resolved in this run, so the rates are not defined (n/a) rather than zero.</p>}
    {bins.length > 0 && <table className="run-calibration"><caption>Calibration by confidence bin</caption><thead><tr><th scope="col">Confidence</th><th scope="col">Predictions</th><th scope="col">Mean confidence</th><th scope="col">Observed</th></tr></thead><tbody>
      {bins.map((bin) => <tr key={bin.bin_low}><td>{Math.round(bin.bin_low * 100)}–{Math.round(bin.bin_high * 100)}%</td><td>{bin.count}</td><td>{ratio(bin.mean_confidence)}</td><td>{ratio(bin.observed_rate)}</td></tr>)}
    </tbody></table>}
  </div>
}

function Metric({ label, value }) {
  return <div className="replay-metric"><span>{label}</span><strong>{value ?? '—'}</strong></div>
}

export function ScenarioLibraryPage() {
  const { role } = useAuth()
  const canEdit = role !== 'viewer'
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const navigate = useNavigate()
  const refresh = useCallback(async () => {
    try { const result = await api.scenarios(); setItems(result.items || []) } catch (issue) { setError(issue.message) } finally { setLoading(false) }
  }, [])
  useEffect(() => { refresh() }, [refresh])
  async function remove(id) {
    try { await api.deleteScenario(id); await refresh() } catch (issue) { setError(issue.message) }
  }
  return <main className="replay-page">
    <PageIntro actions={canEdit && <Link to="/scenarios/new" className="replay-primary-button">Build a scenario</Link>}>Scripted attacks, the same every time. Play one, or write your own.{canEdit ? '' : ' Your role can play and read them.'}</PageIntro>
    <ErrorLine>{error}</ErrorLine>
    {loading ? <p className="replay-copy">Loading scenario library…</p> : <div className="scenario-card-grid">{items.map((item) => <article className="replay-panel scenario-card" key={item.scenario_id}>
      <div className="scenario-card-top"><span className={`scenario-source source-${item.source}`}>{item.source === 'user' ? 'Yours' : 'Included'}</span><span>{item.events} events</span></div>
      <h2>{item.scenario_id}</h2><p>{item.description}</p><p>{item.has_decision_point ? 'Stops once for your decision.' : 'Runs without stopping.'}</p>
      <div className="scenario-card-actions"><button className="replay-primary-button" type="button" onClick={() => navigate('/scenarios/replay', { state: { scenarioId: item.scenario_id } })}><Icon name="play" size={14} /> Play</button>{canEdit && item.editable && <><Link className="replay-secondary-button" to={`/scenarios/${encodeURIComponent(item.scenario_id)}/edit`}>Edit</Link><button className="replay-text-button" type="button" onClick={() => remove(item.scenario_id)}>Delete</button></>}</div>
    </article>)}</div>}
  </main>
}

function EventEditor({ event, index, hosts, techniques, onChange, onDelete, disabled }) {
  const hostOptions = hosts.map((host) => <option value={host.host_id} key={host.host_id}>{host.name} · {host.host_id}</option>)
  const update = (key, value) => onChange(index, { ...event, [key]: value })
  const updatePacket = (key, value) => update('packets', [{ ...event.packets[0], [key]: value }])
  return <article className="scenario-event-editor">
    <header><span className="replay-event-number">{String(index + 1).padStart(2, '0')}</span><b>{event.kind} event</b>{!disabled && <button type="button" className="replay-text-button" aria-label={`Remove event ${index + 1}`} onClick={() => onDelete(index)}>Remove</button>}</header>
    <div className="scenario-event-fields">
      <label>Offset (ms)<input type="number" min="0" max="7200000" step="100" value={event.offset_ms} onChange={(e) => update('offset_ms', Number(e.target.value))} disabled={disabled} /></label>
      {event.kind === 'technique' && <>
        <label>Host<select value={event.host} onChange={(e) => update('host', e.target.value)} disabled={disabled}>{hostOptions}</select></label>
        <label>ATT&amp;CK technique<select value={event.technique_id} onChange={(e) => update('technique_id', e.target.value)} disabled={disabled}>{techniques.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
        <label>Evidence note<input value={event.note || ''} maxLength="200" onChange={(e) => update('note', e.target.value)} disabled={disabled} /></label>
        <label className="scenario-checkbox"><input type="checkbox" checked={Boolean(event.compromise)} onChange={(e) => update('compromise', e.target.checked)} disabled={disabled} /> Marks host compromised</label>
      </>}
      {event.kind === 'attempt' && <>
        <label>From host<select value={event.from_host} onChange={(e) => update('from_host', e.target.value)} disabled={disabled}>{hostOptions}</select></label>
        <label>Target host<select value={event.to_host} onChange={(e) => update('to_host', e.target.value)} disabled={disabled}>{hostOptions}</select></label>
        <label>ATT&amp;CK technique<select value={event.technique_id} onChange={(e) => update('technique_id', e.target.value)} disabled={disabled}>{techniques.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.name}</option>)}</select></label>
        <label>Evidence note<input value={event.note || ''} maxLength="200" onChange={(e) => update('note', e.target.value)} disabled={disabled} /></label>
      </>}
      {event.kind === 'traffic' && <>
        <label>Source host<select value={event.packets[0].src_host} onChange={(e) => updatePacket('src_host', e.target.value)} disabled={disabled}>{hostOptions}</select></label>
        <label>Destination host<select value={event.packets[0].dst_host} onChange={(e) => updatePacket('dst_host', e.target.value)} disabled={disabled}>{hostOptions}</select></label>
        <label>Protocol<select value={event.packets[0].protocol} onChange={(e) => updatePacket('protocol', e.target.value)} disabled={disabled}>{['TCP', 'UDP', 'ICMP'].map((value) => <option key={value}>{value}</option>)}</select></label>
        <label>Destination port<input type="number" min="0" max="65535" value={event.packets[0].dst_port} onChange={(e) => updatePacket('dst_port', Number(e.target.value))} disabled={disabled} /></label>
        <label>Packet size<input type="number" min="1" max="65535" value={event.packets[0].size} onChange={(e) => updatePacket('size', Number(e.target.value))} disabled={disabled} /></label>
        <label>Repeat count<input type="number" min="1" max="50" value={event.packets[0].repeat || 1} onChange={(e) => updatePacket('repeat', Number(e.target.value))} disabled={disabled} /></label>
      </>}
      <label className="scenario-checkbox"><input type="checkbox" checked={Boolean(event.pause_for_decision)} onChange={(e) => update('pause_for_decision', e.target.checked)} disabled={disabled} /> Pause for analyst decision</label>
    </div>
  </article>
}

export function ScenarioBuilderPage() {
  const { scenarioId } = useParams()
  const { role } = useAuth()
  const canEdit = role !== 'viewer'
  const navigate = useNavigate()
  const [scenario, setScenario] = useState(() => blankScenario())
  const [hosts, setHosts] = useState([])
  const [techniques, setTechniques] = useState([])
  const [templates, setTemplates] = useState([])
  const [validation, setValidation] = useState(null)
  const [dryRun, setDryRun] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const editing = Boolean(scenarioId)
  const hostList = hosts.length ? hosts : [{ host_id: 'host-a', name: 'Workstation A' }]
  const techniqueList = techniques.length ? techniques : [{ id: 'T1046', name: 'Network Service Discovery' }]

  useEffect(() => {
    let alive = true
    Promise.all([api.scenarios(), api.graph(), apiGet('/api/x/scenarios/options')]).then(async ([catalog, graph, options]) => {
      if (!alive) return
      setTemplates(catalog.items || [])
      setHosts(options.hosts || graph.hosts || [])
      setTechniques(options.techniques || [])
      if (editing) {
        const draft = await api.scenario(scenarioId)
        if (!alive) return
        if (!draft.editable) throw new Error('Shipped templates are read-only. Create a user copy to edit one.')
        setScenario(draft.scenario)
      }
      setLoaded(true)
    }).catch((issue) => { if (alive) { setError(issue.message); setLoaded(true) } })
    return () => { alive = false }
  }, [editing, scenarioId])

  const lanes = useMemo(() => timelineLanes(scenario.events, hostList), [scenario.events, hostList])
  function updateEvent(index, event) { setScenario((current) => ({ ...current, events: resequence(current.events.map((item, i) => i === index ? event : item)) })); setValidation(null); setDryRun(null) }
  function deleteEvent(index) { setScenario((current) => ({ ...current, events: resequence(current.events.filter((_, i) => i !== index)) })); setValidation(null); setDryRun(null) }
  function addEvent(kind) {
    const seq = scenario.events.length + 1
    const hostA = hostList[0]?.host_id || 'host-a'
    const hostB = hostList.find((host) => host.host_id !== hostA)?.host_id || 'server-b'
    const event = kind === 'technique'
      ? { seq, offset_ms: (scenario.events.at(-1)?.offset_ms || 0) + 1000, kind, host: hostA, technique_id: techniqueList[0]?.id || 'T1046', compromise: false, note: '' }
      : kind === 'attempt'
        ? { seq, offset_ms: (scenario.events.at(-1)?.offset_ms || 0) + 1000, kind, from_host: hostA, to_host: hostB, technique_id: techniqueList.find((item) => item.id === 'T1021.004')?.id || techniqueList[0]?.id || 'T1046', note: '' }
        : { seq, offset_ms: (scenario.events.at(-1)?.offset_ms || 0) + 1000, kind, packets: [{ src_host: hostA, dst_host: hostB, protocol: 'TCP', dst_port: 445, size: 600, repeat: 1 }] }
    setScenario((current) => ({ ...current, events: [...current.events, event] })); setValidation(null); setDryRun(null)
  }
  async function validate() { setBusy(true); setError(''); try { setValidation(await api.validateScenario(scenario)) } catch (issue) { setError(issue.message) } finally { setBusy(false) } }
  async function runDry() { setBusy(true); setError(''); try { setDryRun(await api.dryRunScenario(scenario)) } catch (issue) { setError(issue.message) } finally { setBusy(false) } }
  async function save() {
    setBusy(true); setError('')
    try {
      const checked = await api.validateScenario(scenario); setValidation(checked)
      if (!checked.valid) return
      await api.saveScenario(scenario)
      navigate('/scenarios')
    } catch (issue) { setError(issue.message) } finally { setBusy(false) }
  }
  function loadTemplate(id) {
    api.scenario(id).then((result) => {
      const copy = { ...result.scenario, scenario_id: `user-${id.replace(/[^a-z0-9-]/g, '-')}` }
      setScenario(copy); setValidation(null); setDryRun(null)
    }).catch((issue) => setError(issue.message))
  }
  function importJson(file) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try { setScenario(JSON.parse(String(reader.result))); setValidation(null); setDryRun(null); setError('') }
      catch { setError('Could not import the file: check that it contains valid scenario JSON.') }
    }
    reader.readAsText(file)
  }
  function exportJson() {
    const blob = new Blob([`${JSON.stringify(scenario, null, 2)}\n`], { type: 'application/json' })
    const href = URL.createObjectURL(blob)
    const anchor = document.createElement('a'); anchor.href = href; anchor.download = `${scenario.scenario_id || 'scenario'}.json`; anchor.click(); URL.revokeObjectURL(href)
  }

  return <main className="replay-page scenario-builder">
    <RecordHead back="/scenarios" backLabel="Scenarios" title={editing ? 'Edit scenario' : 'Build a scenario'}>Put techniques, traffic and movement attempts on a timeline.</RecordHead>
    <ErrorLine>{error}</ErrorLine>
    {!loaded ? <p className="replay-copy">Loading hosts and ATT&amp;CK techniques…</p> : <>
      <section className="replay-panel scenario-meta-panel">
        <div className="scenario-meta-fields"><label>Scenario id<input value={scenario.scenario_id} maxLength="64" onChange={(e) => { setScenario((item) => ({ ...item, scenario_id: e.target.value })); setValidation(null) }} disabled={!canEdit} aria-describedby="scenario-id-hint" /></label><label>Description<input value={scenario.description} maxLength="500" onChange={(e) => setScenario((item) => ({ ...item, description: e.target.value }))} disabled={!canEdit} /></label><p id="scenario-id-hint">Saved ids must start with <code>user-</code>. They are identifiers and never treated as file paths.</p></div>
        <div className="scenario-tool-row"><label className="replay-file-button">Import JSON<input aria-label="Import scenario JSON" type="file" accept="application/json,.json" onChange={(e) => importJson(e.target.files?.[0])} disabled={!canEdit} /></label><button type="button" className="replay-secondary-button" onClick={exportJson}>Export JSON</button><label className="replay-label scenario-template-picker">Template<select defaultValue="" disabled={!canEdit} onChange={(e) => { if (e.target.value) loadTemplate(e.target.value); e.target.value = '' }}><option value="" disabled>Load a shipped template…</option>{templates.map((item) => <option key={item.scenario_id} value={item.scenario_id}>{item.scenario_id}</option>)}</select></label></div>
      </section>

      <section className="replay-panel scenario-timeline-panel"><div className="replay-panel-head"><div><h2>Host lanes <span>{scenario.events.length} / 200 events</span></h2></div>{canEdit && <div className="scenario-add-actions"><button type="button" onClick={() => addEvent('technique')}>＋ Technique</button><button type="button" onClick={() => addEvent('traffic')}>＋ Traffic</button><button type="button" onClick={() => addEvent('attempt')}>＋ Attempt</button></div>}</div>
        <div className="scenario-lanes" aria-label="Scenario timeline lanes" tabIndex={0}>{lanes.map((lane) => <div className="scenario-lane" key={lane.host_id}><b>{lane.name}</b><div>{lane.items.map((item) => <span key={`${item.seq}-${item.offset_ms}`} title={`Event ${item.seq} at ${item.offset_ms} milliseconds`} className={`lane-event lane-${item.kind}`}><small>{item.offset_ms}ms</small><strong>{item.label}</strong></span>)}</div></div>)}{!lanes.length && <p className="replay-copy">Add a scripted event to begin.</p>}</div>
        <div className="scenario-editor-list">{scenario.events.map((event, index) => <EventEditor key={`${event.seq}-${index}`} event={event} index={index} hosts={hostList} techniques={techniqueList} onChange={updateEvent} onDelete={deleteEvent} disabled={!canEdit} />)}</div>
      </section>

      <div className="scenario-validation-actions"><button className="replay-secondary-button" type="button" disabled={!canEdit || busy} onClick={validate}>Validate scenario</button><button className="replay-secondary-button" type="button" disabled={!canEdit || busy} onClick={runDry}>Dry-run estimate</button><button className="replay-primary-button" type="button" disabled={!canEdit || busy || validation?.valid === false} onClick={save}>Save scenario</button>{!canEdit && <span className="replay-role-note">Viewer access is read-only.</span>}</div>
      {validation && <section className={`replay-panel validation-panel ${validation.valid ? 'validation-valid' : 'validation-invalid'}`} aria-live="polite"><h2>{validation.valid ? 'Scenario valid' : 'Fix these validation errors'}</h2><p>{validation.event_count} events · {(validation.duration_ms / 1000).toFixed(1)} seconds maximum duration</p>{validation.errors.map((item, index) => <p className="validation-error-row" key={`${item.path}-${index}`}><code>{item.path}</code><span>{item.message}</span></p>)}</section>}
      {dryRun && <section className="replay-panel dryrun-panel"><h2>Dry-run projection</h2><p>{dryRun.basis}</p><div className="dryrun-hosts">{Object.entries(dryRun.host_states).map(([host, state]) => <span key={host}><b>{host}</b><i>{state}</i></span>)}</div>{dryRun.forecasts.map((forecast, index) => <div className="dryrun-forecast" key={`${forecast.from_host}-${index}`}><b>From {forecast.from_host}</b>{forecast.targets.map((target) => <span key={target.host_id}>#{target.rank} {target.host_id} · {(target.confidence * 100).toFixed(1)}%</span>)}{forecast.outcome && <small>{forecast.outcome.blocked ? 'blocked' : forecast.outcome.rank_hit ? `hit at rank ${forecast.outcome.rank_hit}` : 'miss'}</small>}</div>)}</section>}
    </>}
  </main>
}

export function RunListPage() {
  const [runs, setRuns] = useState([])
  const [selected, setSelected] = useState([])
  const [error, setError] = useState('')
  const navigate = useNavigate()
  useEffect(() => { api.runs().then(setRuns).catch((issue) => setError(issue.message)) }, [])
  return <main className="replay-page"><PageIntro>The last 50 finished runs. Choose two to compare them.</PageIntro><ErrorLine>{error}</ErrorLine>
    {!runs.length ? <section className="replay-panel"><EmptyState>No finished runs yet.</EmptyState><Link to="/scenarios/replay" className="replay-primary-button">Play a scenario</Link></section> : <><div className="runs-toolbar"><span>Select two runs to compare</span><button className="replay-primary-button" type="button" disabled={selected.length !== 2} onClick={() => navigate(`/reports/runs/compare?a=${encodeURIComponent(selected[0])}&b=${encodeURIComponent(selected[1])}`)}>Compare selected runs</button></div><div className="runs-table-wrap"><table className="runs-table"><thead><tr><th>Select</th><th>Run</th><th>Scenario</th><th>Outcome</th><th>Alerts</th><th>Incidents</th><th>Forecasts</th><th>Actions</th><th>Speed</th><th>Report</th></tr></thead><tbody>{runs.map((run) => <tr key={run.run_id}><td><input type="checkbox" aria-label={`Select ${run.run_id}`} checked={selected.includes(run.run_id)} onChange={(e) => setSelected((value) => e.target.checked ? [...value.filter((id) => id !== run.run_id).slice(-1), run.run_id] : value.filter((id) => id !== run.run_id))} /></td><td><code>{run.run_id}</code></td><td>{run.scenario_id}</td><td><span className="run-outcome">{run.outcome}</span></td><td>{run.alerts_count}</td><td>{run.incidents_count}</td><td>{run.forecasts_count}</td><td>{run.actions_count}</td><td>{run.speed}×</td><td><Link to={`/reports/runs/${run.run_id}`}>Open ↗</Link></td></tr>)}</tbody></table></div></>}
  </main>
}

export function RunDetailPage() {
  const { runId } = useParams()
  const [detail, setDetail] = useState(null)
  const [index, setIndex] = useState([])
  const [snapshot, setSnapshot] = useState(null)
  const [version, setVersion] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    Promise.all([api.run(runId), api.runSnapshots(runId)]).then(([run, snapshots]) => {
      if (!alive) return
      setDetail(run); setIndex(snapshots.items || [])
      setVersion(snapshots.items?.at(-1)?.version || 0)
    }).catch((issue) => { if (alive) setError(issue.message) })
    return () => { alive = false }
  }, [runId])
  useEffect(() => { if (index.length) api.runSnapshot(runId, version).then(setSnapshot).catch((issue) => setError(issue.message)) }, [index, runId, version])
  const state = snapshot?.state || detail?.final_state
  const summary = detail?.summary
  return <main className="replay-page"><RecordHead back="/reports/runs" backLabel="Runs" title={summary?.scenario_id || 'Run'}>{summary?.description || 'Loading the saved run…'} <code>{runId}</code></RecordHead><ErrorLine>{error}</ErrorLine>
    {summary && <><div className="replay-metric-grid replay-report-metrics"><Metric label="Outcome" value={summary.outcome} /><Metric label="Alerts" value={summary.alerts_count} /><Metric label="Incidents" value={summary.incidents_count} /><Metric label="Actions" value={summary.actions_count} /></div><section className="replay-panel run-snapshot-panel"><div className="replay-panel-head"><div><h2>Recorded snapshots <span>{version} / {Math.max(0, index.at(-1)?.version || 0)}</span></h2></div></div><label className="replay-scrubber"><span>Scrub event history</span><input type="range" min="0" max={Math.max(0, index.at(-1)?.version || 0)} value={version} onChange={(e) => setVersion(Number(e.target.value))} /><b>Position {version}</b></label>{state && <div className="snapshot-state-grid"><Metric label="Graph hosts" value={state.graph?.hosts?.length || 0} /><Metric label="Alerts at this point" value={state.alerts?.length || 0} /><Metric label="Forecasts" value={state.forecasts?.length || 0} /><Metric label="Incidents" value={state.incidents?.length || 0} /><div className="snapshot-hosts">{(state.graph?.hosts || []).map((host) => <span key={host.host_id}><b>{host.name}</b><i>{host.state}</i></span>)}</div></div>}</section><section className="replay-panel run-data-panel"><h2>Precog metrics</h2><RunMetrics metrics={summary.metrics} /><h2>Forecasts and outcomes</h2>{(detail.final_state?.forecasts || []).map((forecast) => <article key={forecast.forecast_id}><b>{forecast.forecast_id}</b><span>{forecast.status}{forecast.outcome?.blocked ? ' · blocked hit' : ''}</span><p>{forecast.targets?.map((target) => `${target.rank}. ${target.host_id} ${(target.confidence * 100).toFixed(1)}%`).join(' · ')}</p></article>)}</section></>}
  </main>
}

export function RunComparePage() {
  const [params] = useSearchParams()
  const [comparison, setComparison] = useState(null)
  const [error, setError] = useState('')
  const first = params.get('a') || ''
  const second = params.get('b') || ''
  useEffect(() => { if (first && second) api.compareRuns(first, second).then(setComparison).catch((issue) => setError(issue.message)) }, [first, second])
  return <main className="replay-page"><RecordHead back="/reports/runs" backLabel="Runs" title="Two runs side by side">Times are left out, because they always differ.</RecordHead><ErrorLine>{error}</ErrorLine>
    {comparison && <><div className="compare-identity"><span>{comparison.left_run_id}</span><b aria-hidden="true">↔</b><span>{comparison.right_run_id}</span><strong>{comparison.identical ? 'Same result' : 'Different results'}</strong></div><p className="replay-copy">{comparison.simulation_note}</p><div className="compare-grid">{['outcome', 'alerts', 'incidents', 'forecasts', 'actions', 'metrics'].map((key) => <section className="replay-panel compare-card" key={key}><h2>{key[0].toUpperCase() + key.slice(1)}</h2>{key === 'metrics' ? null : <p className="compare-count">{key === 'outcome' ? `${comparison.changes.outcome.left} → ${comparison.changes.outcome.right}` : `${comparison.changes[key].left_count} → ${comparison.changes[key].right_count}`}</p>}{key === 'metrics' ? <MetricDiff left={comparison.changes.metrics.left} right={comparison.changes.metrics.right} /> : key === 'outcome' ? <p>How the two runs ended.</p> : <><p>{comparison.changes[key].added.length} added · {comparison.changes[key].removed.length} removed</p>{comparison.changes[key].added.slice(0, 5).map((item, index) => <pre className="compare-diff-added" key={`added-${index}`}>+ {JSON.stringify(item, null, 2)}</pre>)}{comparison.changes[key].removed.slice(0, 5).map((item, index) => <pre className="compare-diff-removed" key={`removed-${index}`}>− {JSON.stringify(item, null, 2)}</pre>)}</>}</section>)}</div></>}
  </main>
}
