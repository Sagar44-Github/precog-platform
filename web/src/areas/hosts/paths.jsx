// Hosts, Paths: the ways an attacker could reach a host over the allowed connections, and what cutting one would change.
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../shared/api.js'
import { LoadingState } from '../../shared/components.jsx'
import { PageIntro } from '../../shared/PageHead.jsx'
import { useWorldState } from '../../shared/usePolling.js'
import LiteMap from '../console/range/hud/LiteMap.jsx'
import { floorPlan, sceneState } from '../console/replay/floorPlan.js'
import { defaultReachablePair, hasFeasibleRoute } from './workspace-defaults.js'
import '../../shared/ops-pages.css'
import '../console/range/tokens.css'
import '../console/range/range.css'
import './hosts.css'

export default function PathsPage() {
  const { state } = useWorldState()
  const [params, setParams] = useSearchParams()
  const [topology, setTopology] = useState(null)
  const [found, setFound] = useState(null)
  const [shown, setShown] = useState(0)
  const [cut, setCut] = useState('')
  const [effect, setEffect] = useState(null)
  const [error, setError] = useState('')
  const fail = (reason) => setError(reason.message || 'The network could not be read.')

  useEffect(() => { api.topology().then(setTopology, fail) }, [])
  const network = useMemo(() => floorPlan(topology), [topology])
  const hosts = topology?.hosts || []
  const edges = topology?.feasible_edges || []
  const nameOf = (id) => hosts.find((h) => h.host_id === id)?.name || id

  // The address holds the two hosts, so a link from a host page opens its question.
  const pair = useMemo(() => {
    const known = (id) => (hosts.some((h) => h.host_id === id) ? id : '')
    const [from, to] = [known(params.get('from')), known(params.get('to'))]
    if (from && to) return { from, to }
    if (to) return { from: hosts.find((h) => h.host_id !== to && hasFeasibleRoute(h.host_id, to, edges))?.host_id || hosts[0].host_id, to }
    return defaultReachablePair(hosts, edges)
  }, [topology, params])
  const choose = (change) => setParams({ ...pair, ...change }, { replace: true })

  useEffect(() => {
    if (!topology) return undefined
    let alive = true
    setFound(null)
    setShown(0)
    api.topologyPaths(pair.from, pair.to, 10).then((reply) => { if (alive) { setFound(reply); setError('') } }, (reason) => { if (alive) fail(reason) })
    return () => { alive = false }
  }, [topology, pair.from, pair.to])

  const route = found?.paths?.[shown]?.hosts || []
  const steps = route.slice(1).map((id, i) => `${route[i]}>${id}`)
  const removed = steps.includes(cut) ? cut : steps[0] || ''
  useEffect(() => { setEffect(null) }, [removed, pair.from])
  const preview = () => { const [from, to] = removed.split('>'); api.segmentationPreview(pair.from, from, to).then((reply) => { setEffect(reply); setError('') }, fail) }

  if (!topology) return <div className="ops-page">{error ? <p className="ops-error" role="alert">{error}</p> : <LoadingState />}</div>
  return (
    <div className="ops-page">
      <PageIntro>Which ways lead from one host to another, and which one link to cut. This only calculates; it changes nothing.</PageIntro>
      {error && <p className="ops-error" role="alert">{error}</p>}
      <div className="paths-grid">
        <section className="ops-card paths-map replay-map" aria-label="Network plan">
          <LiteMap network={network} session={sceneState(state)} selection={{ kind: 'host', id: pair.to }} route={route} cut={effect ? removed : ''} onSelect={(item) => { if (item?.kind === 'host' && item.id !== pair.from) choose({ to: item.id }) }} />
        </section>
        <div className="paths-side">
          <section className="ops-card hosts-card">
            <h3>Ways in</h3>
            <div className="paths-pair">
              <label className="ops-field">From<select value={pair.from} onChange={(e) => choose({ from: e.target.value })}>{hosts.map((h) => <option key={h.host_id} value={h.host_id}>{h.name}</option>)}</select></label>
              <label className="ops-field">To<select value={pair.to} onChange={(e) => choose({ to: e.target.value })}>{hosts.map((h) => <option key={h.host_id} value={h.host_id}>{h.name}</option>)}</select></label>
            </div>
            {!found ? <p className="hosts-muted">Looking for ways…</p> : !found.paths.length ? <p>No allowed connection leads from {nameOf(pair.from)} to {nameOf(pair.to)}.</p> : (
              <ol className="paths-list" aria-label="Ways, most likely first">
                {found.paths.map((path, i) => (
                  <li key={path.hosts.join('>')}><button type="button" className="paths-way" aria-pressed={shown === i} onClick={() => setShown(i)}>
                    <b>{path.hosts.map(nameOf).join(' → ')}</b><small>{Math.round(path.likelihood * 100)}% likely, {path.hosts.length - 1} {path.hosts.length === 2 ? 'step' : 'steps'}</small>
                  </button></li>
                ))}
              </ol>
            )}
            {found && <p className="hosts-basis">{found.basis}</p>}
          </section>
          <section className="ops-card hosts-card">
            <h3>What if one link were cut?</h3>
            <div className="paths-cut">
              <label className="ops-field">Link on this way<select value={removed} disabled={!steps.length} onChange={(e) => setCut(e.target.value)}>{steps.map((step) => <option key={step} value={step}>{step.split('>').map(nameOf).join(' → ')}</option>)}</select></label>
              <button type="button" className="ops-button" disabled={!removed} onClick={preview}>Show the effect</button>
            </div>
            {effect && (
              <div className="paths-effect" role="status">
                <p>{effect.newly_unreachable.length ? <>From {nameOf(pair.from)}, <b>{effect.newly_unreachable.length}</b> {effect.newly_unreachable.length === 1 ? 'host is' : 'hosts are'} no longer reachable:</> : <>Nothing changes: every host is still reachable from {nameOf(pair.from)} another way.</>}</p>
                {effect.newly_unreachable.length > 0 && <ul>{effect.newly_unreachable.map((id) => <li key={id}>{nameOf(id)}</li>)}</ul>}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
