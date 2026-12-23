// The phone as the defender: the live console's session on a small screen. The laptop attacks (or plays its automatic
// attacker), this screen shows where the attack stands and answers it. Both are the same account's session on the server.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../shared/api.js'
import { EmptyState, LoadingState, useToast } from '../../shared/components.jsx'
import { WhyTarget } from '../../shared/why.jsx'
import LiteMap from '../console/range/hud/LiteMap.jsx'
import { ConfirmationSheet, StateChip } from './components.jsx'
import { defences, newsOf } from './defendLogic.js'
import { ownerProof } from '../pwa/fingerprint.js'
import '../console/range/tokens.css'
import '../console/range/range.css'

const EVERY_MS = 2000

/** The console's session, asked again every two seconds while the page is visible. */
function useSession() {
  const [view, setView] = useState(null)
  const [error, setError] = useState('')
  const network = useRef(null)
  const load = useCallback(async () => {
    try {
      let next = await api.rangeSessionIfAny()
      if (next.active === false) { network.current = null; next = { none: true } } else { network.current = next.network || network.current; next = { ...next, network: network.current } }
      setView(next)
      setError('')
    } catch (reason) { setError(reason.message || 'The live console cannot be reached.') }
  }, [])
  useEffect(() => {
    load()
    const timer = window.setInterval(() => { if (!document.hidden) load() }, EVERY_MS)
    return () => window.clearInterval(timer)
  }, [load])
  return { view, error, load }
}

export function Situation({ view }) {
  const name = (id) => view.network.hosts.find((h) => h.id === id)?.name || id
  const held = Object.entries(view.hosts).filter(([, h]) => h.state === 'compromised').map(([id]) => id)
  const targets = (view.forecast?.status === 'pending' ? view.forecast.targets : []).filter((t) => t.confidence >= 0.005)
  return (
    <>
      <section className="m-card m-threat" data-level={held.length ? 'attack' : 'calm'} aria-live="polite">
        <p className="m-threat-word" style={{ color: held.length ? 'var(--severity-critical)' : 'var(--text-muted)' }}><span aria-hidden="true">{held.length ? '⬢' : '○'} </span>{held.length ? 'Under attack' : 'Calm'}</p>
        <p className="m-caption">{held.length ? `The attacker holds ${held.map(name).join(', ')}.` : 'The attacker holds nothing yet.'}</p>
      </section>
      <section className="m-card m-plan"><LiteMap network={view.network} session={view} selection={null} onSelect={() => {}} /></section>
      {targets.length > 0 && (
        <section className="m-card">
          <div className="m-forecast-head"><span className="m-dashed-ring" aria-hidden="true" />Precog predicts the next target</div>
          <div className="m-bars">
            {targets.map((t) => (
              <div className="m-bar-row" key={t.host_id}>
                <span className="m-mono">{t.rank}</span>
                <div className="m-bar-track" role="img" aria-label={`${name(t.host_id)} ${Math.round(t.confidence * 100)} percent`}><div className="m-bar-fill" style={{ width: `${t.confidence * 100}%` }} /></div>
                <span className="m-mono m-bar-pct">{Math.round(t.confidence * 100)} %</span>
                <span className="m-bar-name">{name(t.host_id)}</span>
              </div>
            ))}
          </div>
          <WhyTarget key={view.forecast.forecast_id} forecast={{ ...view.forecast, targets }} name={name} />
        </section>
      )}
    </>
  )
}

export default function DefendScreen({ canOperate = true, offline = false }) {
  const toast = useToast()
  const { view, error, load } = useSession()
  const [ask, setAsk] = useState(null)
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useState(0)

  useEffect(() => {
    if (!ask) return undefined
    const tick = () => { const s = Math.max(0, Math.ceil((ask.until - Date.now()) / 1000)); setLeft(s); if (!s) { setAsk(null); toast.show('Nothing was done: the time to confirm ran out.') } }
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [ask, toast])

  if (!view) {
    return !error ? <LoadingState /> : (
      <div className="m-screen">
        <h1 className="m-title">Defend</h1>
        <EmptyState>{offline ? 'Defending needs a connection. This screen comes back by itself.' : error}</EmptyState>
      </div>
    )
  }
  if (view.none) {
    return (
      <div className="m-screen">
        <h1 className="m-title">Defend</h1>
        <EmptyState>No attack to answer yet. On the laptop, sign in with this same account, open Live console and press Start. This screen follows by itself.</EmptyState>
      </div>
    )
  }

  async function run(work, done) {
    setBusy(true)
    try { const answer = await work(); await load(); if (done) toast.show(done); return answer } catch (reason) { toast.show(reason.message || 'That did not work.') } finally { setBusy(false) }
    return null
  }
  async function choose(option) {
    const answer = await run(() => api.rangeAction('defender', option.id, option.target))
    if (answer?.needs_confirmation) setAsk({ ...option, summary: answer.summary.replace(/^[^?]*\? /, ''), token: answer.confirm_token, until: Date.now() + answer.expires_in * 1000 })
    else if (answer) toast.show(`${option.done} (simulated)`)
  }
  async function confirm() {
    const { token, label, done, summary } = ask
    setBusy(true)
    const proof = await ownerProof(token, `${label}?`, summary)
    setBusy(false)
    if (!proof) return
    setAsk(null)
    await run(() => api.rangeConfirm(token, proof), `${done} (simulated)`)
  }
  const cancel = () => { api.rangeCancel(ask.token).catch(() => {}); setAsk(null) }

  const options = canOperate ? defences(view, view.network) : []
  const over = view.status !== 'active'
  return (
    <div className="m-screen">
      <h1 className="m-title">Defend</h1>
      <p className="m-caption m-goal">Keep the attacker away from {view.network.hosts.find((h) => h.id === view.network.crown_jewel)?.name || 'the most valuable computer'}. Everything here is a simulation.</p>
      {error ? <p className="m-error" role="alert">{error}</p> : null}
      <Situation view={view} />
      {!over && (
        <section className="m-card">
          <h2>Your answer</h2>
          {view.mode === 'red' ? <p className="m-caption">In Red team mode the laptop has its own defender. Choose Sandbox there to defend from here.</p>
            : !canOperate ? <p className="m-caption">Viewer access is read-only.</p>
              : options.length ? <div className="m-contain-actions">{options.map((o) => <button key={`${o.id}-${o.target}`} type="button" className={`m-btn m-btn-${o.tone}`} disabled={busy || Boolean(ask)} onClick={() => choose(o)}><span>{o.label}<small>{o.why}</small></span></button>)}</div>
                : <p className="m-caption">Nothing to answer right now. The moment a computer falls, your choices appear here.</p>}
        </section>
      )}
      <section className="m-card">
        <h2>What happened</h2>
        <ol className="m-news">{newsOf(view.events).map((e) => <li key={e.seq} data-side={e.side}><span>{e.text}</span></li>)}</ol>
      </section>
      <section className="m-card"><h2>Hosts</h2>{view.network.hosts.length > 12 ? <p className="m-caption">{view.network.hosts.length} hosts. The ones that changed:</p> : null}
        <ul className="m-hosts">{view.network.hosts.filter((h) => view.network.hosts.length <= 12 || view.hosts[h.id].state !== 'normal').map((h) => <li key={h.id}><span>{h.name}</span><StateChip state={view.hosts[h.id].state} /></li>)}</ul>
      </section>
      {ask ? <ConfirmationSheet title={`${ask.label}?`} summary={ask.summary} secondsLeft={left} sending={busy} onConfirm={confirm} onCancel={cancel} /> : null}
    </div>
  )
}
