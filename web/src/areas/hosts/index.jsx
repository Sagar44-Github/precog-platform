// Hosts: the inventory of the active dataset, and one host's page.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../shared/api.js'
import { LoadingState } from '../../shared/components.jsx'
import { StateChip } from '../../shared/operational-widgets.jsx'
import { PageIntro, RecordHead } from '../../shared/PageHead.jsx'
import VirtualizedTable from '../../shared/VirtualizedTable.jsx'
import { formatTime } from '../ops/shared.jsx'
import '../../shared/security-widgets.css'
import './hosts.css'

const PAGE = 60
const count = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

export default function HostsPage() {
  const [page, setPage] = useState(null)
  const [offset, setOffset] = useState(0)
  const [search, setSearch] = useState('')
  const [zone, setZone] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    const timer = window.setTimeout(() => {
      api.topologySummary({ offset, limit: PAGE, q: search, zone })
        .then((reply) => { if (alive) { setPage(reply); setError('') } }, (reason) => { if (alive) setError(reason.message || 'The hosts could not be read.') })
    }, search ? 160 : 0)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [offset, search, zone])

  return (
    <div className="ops-page">
      <PageIntro>Every simulated computer in the active dataset. Risk is a model estimate; nothing is scanned.</PageIntro>
      {error && <p role="alert" className="ops-error">{error}</p>}
      <div className="hosts-filters ops-filter-bar" role="search" aria-label="Host filters">
        <label className="ops-field">Search<input type="search" value={search} placeholder="Name, zone, role or service" onChange={(e) => { setSearch(e.target.value); setOffset(0) }} /></label>
        <label className="ops-field">Zone<select value={zone} onChange={(e) => { setZone(e.target.value); setOffset(0) }}><option value="">All zones</option>{(page?.zones || []).map((z) => <option key={z.zone} value={z.zone}>{z.zone} ({z.host_count})</option>)}</select></label>
      </div>
      {!page && !error && <LoadingState />}
      {page && <>
        <p className="hosts-count" role="status">{page.total_matches === page.total_hosts ? count(page.total_hosts, 'host') : `${page.total_matches.toLocaleString()} of ${count(page.total_hosts, 'host')}`}</p>
        <VirtualizedTable label="Hosts" headers={['Host', 'Zone and role', 'State', 'Risk']} items={page.items} totalCount={page.total_matches} rowHeight={64}
          height={Math.min(576, Math.max(192, page.items.length * 64))} columns="minmax(190px, 2fr) minmax(150px, 1.5fr) minmax(120px, 1fr) minmax(130px, 1fr)"
          renderRow={(host, index, grid, rowHeight) => (
            <div className="virtual-table-row hosts-row" role="row" aria-rowindex={page.offset + index + 2} key={host.host_id} style={{ gridTemplateColumns: grid, height: rowHeight }}>
              <div role="cell"><Link to={`/hosts/${encodeURIComponent(host.host_id)}`}>{host.name}</Link><small>{count(host.services.length, 'service')}</small></div>
              <div role="cell"><span>{host.role}</span><small>{host.zone}</small></div>
              <div role="cell"><StateChip state={host.state} /></div>
              <div role="cell"><span>{host.risk} of 10</span><small>{count(host.exposure, 'connection')}</small></div>
            </div>
          )} />
        {page.total_matches > PAGE && (
          <nav className="hosts-pages" aria-label="Host list pages">
            <button type="button" className="ops-button ops-button-secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - page.limit))}>Previous</button>
            <span>{offset + 1} to {Math.min(offset + page.items.length, page.total_matches)} of {page.total_matches}</span>
            <button type="button" className="ops-button ops-button-secondary" disabled={page.next_offset === null} onClick={() => setOffset(page.next_offset)}>Next</button>
          </nav>
        )}
      </>}
    </div>
  )
}

export function HostDetailPage() {
  const { id } = useParams()
  const [detail, setDetail] = useState(null)
  const [history, setHistory] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setDetail(null)
    setError('')
    Promise.all([api.host(id), api.hostHistory(id, 200)])
      .then(([asset, events]) => { if (alive) { setDetail(asset); setHistory(events) } }, (reason) => { if (alive) setError(reason.message || 'This host could not be read.') })
    return () => { alive = false }
  }, [id])

  if (!detail) return <div className="ops-page">{error ? <><RecordHead back="/hosts" backLabel="Hosts" title="Host not found" /><p className="ops-error" role="alert">{error}</p></> : <LoadingState />}</div>
  const { host, alerts, forecasts, actions, incidents } = detail
  const events = [...(history?.events || [])].reverse()
  return (
    <div className="ops-page">
      <RecordHead back="/hosts" backLabel="Hosts" title={host.name} actions={<Link className="ops-button" to={`/hosts/paths?to=${encodeURIComponent(host.host_id)}`}>Ways to reach it</Link>}>
        {host.role}, {host.zone} zone{host.address ? `, ${host.address}` : ''}
      </RecordHead>
      <dl className="hosts-facts">
        <div><dt>State</dt><dd><StateChip state={host.state} /></dd></div>
        <div><dt>Risk (estimate)</dt><dd>{host.risk} of 10</dd></div>
        <div><dt>Importance</dt><dd>{Math.round(host.criticality * 100)}%</dd></div>
        <div><dt>Connections</dt><dd>{host.exposure}</dd></div>
      </dl>
      <div className="hosts-columns">
        <section className="ops-card hosts-card">
          <h3>Services</h3>
          <p>{host.services.join(', ') || 'None'}</p>
          <h3>Weak points (simulated)</h3>
          {host.weaknesses.length ? <ul>{host.weaknesses.map((w) => <li key={w.weakness_id}>{w.description}<small>{w.service}, severity {w.cvss} of 10, {w.weakness_id}</small></li>)}</ul> : <p>None</p>}
        </section>
        <section className="ops-card hosts-card">
          <h3>Related records</h3>
          <p>{count(alerts.length, 'alert')}, {count(forecasts.length, 'forecast')}, {count(actions.length, 'response')}</p>
          {incidents.length ? <ul>{incidents.map((i) => <li key={i.incident_id}><Link to={`/incidents/${encodeURIComponent(i.incident_id)}`}>{i.title}</Link><small>{i.status}</small></li>)}</ul> : <p>No incident includes this host.</p>}
        </section>
      </div>
      <section className="ops-card hosts-card">
        <h3>History</h3>
        {events.length ? <ol className="hosts-history">{events.map((e) => (
          <li key={e.event_id}><time>{e.occurred_at ? formatTime(e.occurred_at) : ''}</time><span>{e.summary}<small>{e.kind}</small></span>{e.run_id && <Link to={`/reports/runs/${encodeURIComponent(e.run_id)}`}>Run record</Link>}</li>
        ))}</ol> : <p>Nothing recorded yet.</p>}
      </section>
      <p className="hosts-basis">{detail.basis}</p>
    </div>
  )
}
