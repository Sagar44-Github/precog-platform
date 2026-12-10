import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, apiGet } from '../../shared/api.js'
import { summarizeAuditVerify } from '../console/logic.js'
import { Button, EmptyMessage, Field, FilterBar, PageFrame, PageHeader, Pagination, ResourceNotice, SearchField, formatTime, useResource } from './shared.jsx'

export default function AuditPage() {
  const [draft, setDraft] = useState({ type: '', ref_id: '', q: '', from: '', to: '' })
  const [applied, setApplied] = useState(draft)
  const [cursor, setCursor] = useState('')
  const load = useCallback(() => api.audit({ ...applied, cursor, limit: 50 }), [applied, cursor])
  const verifyLoad = useCallback(async () => {
    try {
      return { result: await apiGet('/api/x/audit/verify'), error: '' }
    } catch (reason) {
      return { result: null, error: reason?.message || 'Audit verification failed.' }
    }
  }, [])
  const { data, loading, error, refresh } = useResource(load, `${JSON.stringify(applied)}:${cursor}`)
  const { data: verifyState, loading: verifyLoading, refresh: verifyRefresh } = useResource(verifyLoad, 'audit-verify')
  function apply(event) { event.preventDefault(); setApplied({ ...draft }); setCursor('') }
  function reset() { const empty = { type: '', ref_id: '', q: '', from: '', to: '' }; setDraft(empty); setApplied(empty); setCursor('') }
  const summary = verifyLoading && !verifyState
    ? summarizeAuditVerify(null, '')
    : summarizeAuditVerify(verifyState?.result, verifyState?.error)
  const verifyClass = summary.status === 'verified' ? ' is-verified' : summary.status === 'failed' || summary.status === 'error' ? ' is-failed' : ''

  return <PageFrame>
    <PageHeader eyebrow="GOVERNANCE / EVENT HISTORY" title="Audit log" description="Read-only records written by detection, forecast, containment, incident review, and workspace changes. Summaries are scrubbed before storage." actions={<><Button className="ops-button-secondary" type="button" onClick={verifyRefresh}>Verify chain</Button><Button className="ops-button-secondary" type="button" onClick={() => { refresh(); verifyRefresh() }}>Refresh log</Button></>} />
    <section className={`ops-audit-verify${verifyClass}`} aria-label="Audit chain verification" role={summary.status === 'failed' || summary.status === 'error' ? 'alert' : 'status'}>
      <span className="ops-audit-verify-badge"><span aria-hidden="true">{summary.icon}</span>{summary.title}</span>
      <span className="ops-audit-verify-meta">{summary.detail}</span>
    </section>
      <FilterBar className="ops-audit-filter" onSubmit={apply} onReset={reset}>
      <Field label="Record type"><select value={draft.type} onChange={(event) => setDraft({ ...draft, type: event.target.value })}><option value="">All record types</option><option value="detection">Detection</option><option value="forecast">Forecast</option><option value="containment">Containment</option><option value="incident">Incident</option><option value="workspace">Workspace</option></select></Field>
      <Field label="Reference id"><input value={draft.ref_id} onChange={(event) => setDraft({ ...draft, ref_id: event.target.value })} placeholder="evt-, fc-, act-" /></Field>
      <Field label="Summary search"><SearchField value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} placeholder="Search scrubbed summaries" /></Field>
      <Field label="From"><input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></Field>
      <Field label="To"><input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></Field>
    </FilterBar>
    <ResourceNotice loading={loading} error={error} data={data} onRetry={refresh} />
    {data && <section className="ops-card"><div className="ops-card-header"><div><h3>Audit records</h3><p>{data.total} matching records in the local JSON-lines log</p></div></div>
      {data.items.length ? <>
        <div className="ops-table-wrap"><table className="ops-table"><thead><tr><th>Type</th><th>Reference</th><th>Summary</th><th>Timestamp</th></tr></thead><tbody>
          {data.items.map((entry, index) => <tr key={`${entry.ts}-${entry.ref_id}-${index}`}>
            <td data-label="Type"><span className={`ops-audit-type audit-${entry.type}`}>{entry.type}</span></td>
            <td data-label="Reference" className="cell-mono">{entry.type === 'detection' ? <Link className="ops-text-link" to={`/alerts/${encodeURIComponent(entry.ref_id)}`}>{entry.ref_id}</Link> : entry.ref_id}</td>
            <td data-label="Summary" className="cell-wrap">{entry.summary}</td>
            <td data-label="Timestamp"><span className="cell-secondary">{formatTime(entry.ts)}</span></td>
          </tr>)}
        </tbody></table></div>
        <Pagination cursor={cursor} nextCursor={data.next_cursor} total={data.total} onPrevious={() => setCursor(String(Math.max(0, Number(cursor || 0) - 50)) || '')} onNext={() => setCursor(data.next_cursor)} />
      </> : <EmptyMessage title="No audit records match these filters">Detection, forecast, containment, incident, and workspace entries appear as the simulation runs and analysts make changes.</EmptyMessage>}
    </section>}
  </PageFrame>
}
