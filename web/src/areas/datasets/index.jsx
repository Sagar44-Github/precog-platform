import { useCallback, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../shared/api.js'
import { useAuth } from '../../shared/AuthContext.jsx'
import { Button, ErrorMessage, LoadingMessage, PageFrame, PageHeader, useResource } from '../ops/shared.jsx'
import { capabilityLabel, isSwitchable, workspaceDetailPath } from './model.js'
import './datasets.css'

function DatasetCounts({ counts = {} }) {
  return <dl className="dataset-counts">{[['hosts', 'Hosts'], ['edges', 'Links'], ['events', 'Events'], ['routes', 'Routes']].map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{Number(counts[key] || 0).toLocaleString()}</dd></div>)}</dl>
}

function CapabilityList({ capabilities = {} }) {
  return <ul className="dataset-capabilities">{Object.entries(capabilities).map(([key, value]) => <li key={key}><span>{key.replaceAll('_', ' ')}</span><b>{capabilityLabel(value)}</b></li>)}</ul>
}

function WorkspaceButton({ item, current }) {
  const { role } = useAuth()
  if (current) return <span className="dataset-active-state">Active workspace</span>
  if (!isSwitchable(item)) return <span className="dataset-disabled-state">Pack not installed</span>
  if (role === 'viewer') return <span className="dataset-disabled-state">Read only · analyst/admin can switch</span>
  return <WorkspaceActivateButton item={item} />
}

function WorkspaceActivateButton({ item }) {
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const activate = async () => {
    if (!window.confirm(`Switch to ${item.name}? The current replay state will reset.`)) return
    setBusy(true)
    setError('')
    try {
      await api.activateWorkspace(item.id)
      window.dispatchEvent(new CustomEvent('precog:workspace-changed', { detail: { workspaceId: item.id } }))
      navigate(workspaceDetailPath(item.id))
    } catch (reason) {
      setError(reason.message || 'Workspace could not be activated.')
    } finally {
      setBusy(false)
    }
  }
  return <><Button type="button" disabled={busy} onClick={activate}>{busy ? 'Switching…' : 'Switch workspace'}</Button>{error && <span className="dataset-switch-error" role="alert">{error}</span>}</>
}

export default function DatasetsPage() {
  const load = useCallback(() => api.workspaces(), [])
  const { data, loading, error, refresh } = useResource(load, 'dataset-list')
  const items = data?.workspaces || []
  const active = data?.active_workspace || ''
  return <PageFrame className="datasets-page">
    <PageHeader description="The networks and recorded data this simulation can use. A pack that is not installed cannot be switched on." />
    {loading && !data && <LoadingMessage label="Loading registered dataset packs…" />}
    {error && !data && <ErrorMessage message={error} onRetry={refresh} />}
    <section className="dataset-grid" aria-label="Registered datasets">{items.map((item) => <article className={`dataset-card${item.status === 'unavailable' ? ' is-unavailable' : ''}`} key={item.id}>
      <div className="dataset-card-top"><span className={`dataset-status status-${item.status}`}>{item.status === 'active' ? 'In use' : item.status === 'unavailable' ? 'Not installed' : 'Available'}</span><span className="dataset-version">v{item.version}</span></div>
      <h3>{item.name}</h3><p className="dataset-id">{item.id}</p><DatasetCounts counts={item.counts} />
      <p className="dataset-provenance">Redistribution: <b>{String(item.redistribution || 'unknown').replaceAll('-', ' ')}</b></p>
      <details className="dataset-capability-disclosure"><summary>Declared capabilities</summary><CapabilityList capabilities={item.capabilities} /></details>
      <div className="dataset-card-actions"><Link className="ops-button ops-button-secondary" to={`/forecasts/data/${encodeURIComponent(item.id)}`}>Dataset details</Link><WorkspaceButton item={item} current={item.id === active} /></div>
    </article>)}</section>
    {!loading && !items.length && <p className="dataset-empty">No registered dataset packs were returned.</p>}
    <p className="dataset-honesty">Recorded datasets provide context for scripted simulation. Derived topology and movement routes are estimates; they do not establish live protection or real attacker behavior.</p>
  </PageFrame>
}

export function DatasetDetailPage() {
  const { id = '' } = useParams()
  const load = useCallback(() => Promise.all([api.workspaceCard(id), api.workspaces()]), [id])
  const { data, loading, error, refresh } = useResource(load, id)
  const [card, listing] = data || []
  const item = listing?.workspaces?.find((candidate) => candidate.id === id)
  const active = listing?.active_workspace === id
  return <PageFrame className="datasets-page">
    <PageHeader back="/forecasts/data" backLabel="Data" title={card?.name || 'Data pack'} description="Where it comes from, what it can do and what it cannot." />
    {loading && !data && <LoadingMessage label="Loading dataset card…" />}
    {error && !data && <ErrorMessage message={error} onRetry={refresh} />}
    {card && <>
      <section className="dataset-detail-hero"><div><span className="dataset-id">{card.id}</span><h3>{card.name}</h3><p>{item?.status === 'unavailable' ? 'Pack not installed in this deployment. This page shows registry metadata and source limitations only.' : 'Pack available locally for simulated replay.'}</p></div><WorkspaceButton item={item} current={active} /></section>
      <section className="dataset-detail-grid">
        <article className="dataset-detail-panel"><h3>Source and redistribution</h3><dl><div><dt>Source</dt><dd>{card.source?.name || card.source?.id || card.id}</dd></div><div><dt>License / status</dt><dd>{card.source?.licence || card.redistribution}</dd></div><div><dt>Terms</dt><dd>{card.source?.terms_summary || card.redistribution}</dd></div><div><dt>Citation</dt><dd>{card.source?.citation || 'See the dataset source card.'}</dd></div></dl></article>
        <article className="dataset-detail-panel"><h3>Workflow capability</h3><CapabilityList capabilities={card.capabilities} /><h4>Limitations</h4><ul className="dataset-limitations">{(card.limitations || []).map((limit, index) => <li key={index}>{limit}</li>)}</ul></article>
      </section>
      <details className="dataset-source-text"><summary>Read dataset card summary</summary><pre>{card.summary}</pre></details>
    </>}
  </PageFrame>
}

