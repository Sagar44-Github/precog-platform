import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { api } from '../../shared/api.js'
import { LoadingState, StaleBanner, ToastProvider, useToast } from '../../shared/components.jsx'
import { useWorldState } from '../../shared/usePolling.js'
import { AlertsPanel, ForecastPanel, LeftRail, NodeDetailPanel, ReportsPanel, SceneSummary, TimelineStrip, TopBar, useChannelFeed, useEngagementSession } from './panels.jsx'
import Scene3D from './Scene3D.jsx'
import { buildScene } from './sceneModel.js'
import { matchReevaluation } from './logic.js'
import { useAuth } from '../../shared/AuthContext.jsx'
import './console.css'

// The 3D console (owner: VIZ). App.jsx imports the default export.

function Console({ state, stale }) {
  const { role, permissions } = useAuth() || {}
  const canOperate = permissions && typeof permissions.can_contain === 'boolean' ? permissions.can_contain : role !== 'viewer'
  const { show } = useToast()
  const [view, setView] = useState('graph')
  const [selected, setSelected] = useState(null)
  const [resolved, setResolved] = useState(null)
  const channelFeed = useChannelFeed(state)
  const engagement = useEngagementSession(state)
  const model = useMemo(() => buildScene(state, [], { channelEvents: channelFeed?.events || [] }), [state && state.version, channelFeed?.events])

  // the newest forecast that has an outcome, for the outcome card
  useEffect(() => {
    let alive = true
    api.forecasts().then((list) => { if (alive) setResolved([...list].reverse().find((f) => f.status === 'hit' || f.status === 'miss') || null) }).catch(() => {})
    return () => { alive = false }
  }, [state && state.metrics ? state.metrics.forecasts_resolved : 0, state && state.forecast ? state.forecast.forecast_id : null, state && state.forecast ? state.forecast.status : null])  // eslint-disable-line react-hooks/exhaustive-deps

  // containment re-evaluations tell the outcome card whether a blocked move ended the attack chain early
  const [reevaluations, setReevaluations] = useState([])
  const executedActions = state && Array.isArray(state.actions) ? state.actions.filter((a) => a.status === 'executed').length : 0
  useEffect(() => {
    let alive = true
    api.containmentReevaluations().then((list) => { if (alive) setReevaluations(Array.isArray(list) ? list : []) }).catch(() => { if (alive) setReevaluations([]) })
    return () => { alive = false }
  }, [resolved && resolved.forecast_id, executedActions])  // eslint-disable-line react-hooks/exhaustive-deps
  const reeval = useMemo(() => matchReevaluation(reevaluations, resolved, state ? state.actions : []), [reevaluations, resolved, state && state.actions])

  const pending = Boolean(state && state.forecast && state.forecast.status === 'pending')

  let panel
  if (!state) panel = <LoadingState />
  else if (view === 'alerts') panel = <AlertsPanel state={state} />
  else if (view === 'reports') panel = <ReportsPanel state={state} engagement={engagement} />
  else if (selected) panel = <NodeDetailPanel state={state} hostId={selected} onClose={() => setSelected(null)} onDone={show} canOperate={canOperate} channelFeed={channelFeed} engagement={engagement} />
  else panel = <ForecastPanel state={state} resolved={resolved} reeval={reeval} onDone={show} canOperate={canOperate} channelFeed={channelFeed} engagement={engagement} />

  return (
    <div className="c-app" data-waiting={pending ? 'true' : 'false'}>
      <TopBar state={state} stale={stale} canOperate={canOperate} permissions={permissions} />
      <StaleBanner stale={stale} />
      <LeftRail view={view} onChange={(v) => { setView(v); setSelected(null) }} />
      <main className="c-centre">
        {state && <div className="c-map-heading"><div><span className="c-eyebrow">TACTICAL NETWORK VIEW / 01</span><h1>Attack surface</h1></div><div className="c-map-totals"><span><b>{state.graph.hosts.length.toString().padStart(2, '0')}</b> ASSETS</span><span><b>{Object.keys(state.graph.hosts.reduce((zones, host) => ({ ...zones, [host.zone]: true }), {})).length.toString().padStart(2, '0')}</b> ZONES</span><span><b>{state.alerts.length.toString().padStart(2, '0')}</b> EVENTS</span></div></div>}
        <Scene3D model={model} pendingForecast={pending} onSelect={(id) => { setSelected(id); if (id) setView('graph') }} />
        {state && <SceneSummary state={state} />}
      </main>
      <aside className="c-right" data-focus={pending ? 'true' : 'false'}>{panel}</aside>
      <TimelineStrip alerts={state ? state.alerts : []} actions={state ? state.actions : []} channelEvents={channelFeed ? channelFeed.events : []} forecast={state ? state.forecast : null} />
    </div>
  )
}

export default function ConsoleApp() {
  const { state, stale, loggedOut } = useWorldState()
  if (loggedOut) return <Navigate to="/login" replace />
  return <ToastProvider><Console state={state} stale={stale} /></ToastProvider>
}
