// The big screen of the class game: the room with its QR code, the network, the vote, and who is right most often.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../shared/api.js'
import { LoadingState } from '../../shared/components.jsx'
import { Icon } from '../../shared/icons.jsx'
import { WhyTarget } from '../../shared/why.jsx'
import LiteMap from '../console/range/hud/LiteMap.jsx'
import PhoneCode from '../pwa/PhoneCode.jsx'
import { LETTERS, nameOf, place, storyOf, times, verdictOf } from './logic.js'
import { About, Clock } from './parts.jsx'
import { useCountdown, useGame } from './useGame.js'
import '../console/range/tokens.css'
import '../console/range/range.css'
import '../pwa/pwa.css'
import './classgame.css'

const load = () => api.classRoom()

function Pick({ legend, name, options, value, onChange }) {
  return (
    <fieldset className="cg-pick"><legend>{legend}</legend>
      {options.map(([v, label]) => <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} /><span>{label}</span></label>)}
    </fieldset>
  )
}

function SetUp({ onOpen, busy }) {
  const [rounds, setRounds] = useState(6)
  const [seconds, setSeconds] = useState(25)
  return (
    <section className="cg-setup">
      <h2>Can the class stop the attack?</h2>
      <ol>
        <li>An attacker holds one computer and will try one of four others.</li>
        <li>Everybody votes on their phone for the one to protect. The first choice is cut off.</li>
        <li>The attacker likes computers that are valuable and easy to reach. Precog plays along.</li>
      </ol>
      <div className="cg-row">
        <Pick legend="Rounds" name="rounds" options={[[3, '3'], [6, '6'], [10, '10']]} value={rounds} onChange={setRounds} />
        <Pick legend="Time to vote" name="seconds" options={[[15, '15 s'], [25, '25 s'], [40, '40 s']]} value={seconds} onChange={setSeconds} />
      </div>
      <button type="button" className="cg-btn is-main" onClick={() => onOpen(rounds, seconds)} disabled={busy}>{busy ? 'Opening the room' : 'Open a room'}</button>
    </section>
  )
}

function Players({ view, onRemove, ranked = false }) {
  if (!view.players.length) return <p className="cg-quiet">Nobody has joined yet.</p>
  return (
    <ol className={ranked ? 'cg-ranking' : 'cg-people'}>
      {view.players.map((p) => (
        <li key={p.id}>{ranked ? <b>{place(p.place)}</b> : null}<span>{p.name}</span>{ranked ? <small>{p.right} right</small> : null}
          <button type="button" aria-label={`Remove ${p.name}`} title={`Remove ${p.name}`} onClick={() => onRemove(p.id)}><Icon name="close" size={14} /></button></li>
      ))}
    </ol>
  )
}

function Lobby({ view, onRemove }) {
  const path = `/join/${view.code}`
  return (
    <div className="cg-lobby">
      <section className="cg-scan">
        <PhoneCode path={path} />
      </section>
      <section>
        <p className="cg-kicker">Scan the code, or open {window.location.host}/app/join and type</p>
        <div className="cg-code" role="img" aria-label={`Room code ${[...view.code].join(' ')}`}>{view.code}</div>
        <h3 aria-live="polite">{times(view.player_count, 'player')}</h3>
        <Players view={view} onRemove={onRemove} />
      </section>
    </div>
  )
}

function useNetwork(attack) {
  const [kept, setKept] = useState(null)
  useEffect(() => {
    if (!attack) return undefined
    let alive = true
    api.classNetwork().then((r) => { if (alive) setKept(r) }).catch(() => {})
    return () => { alive = false }
  }, [attack])
  return kept?.attack === attack ? kept.network : null
}

function Plan({ view }) {
  const network = useNetwork(view.attack)
  const { question, result } = view
  if (!network) return <div className="cg-plan"><LoadingState /></div>
  const marks = Object.fromEntries((question?.options || []).map((o, i) => [o.id, LETTERS[i]]))
  const way = result ? [question.here.id, result.move] : []
  return <div className="cg-plan"><LiteMap network={network} session={view.map} selection={null} onSelect={() => {}} marks={marks} route={way} cut={result?.blocked ? way.join('>') : ''} /></div>
}

function Options({ view }) {
  const { question, result, forecast } = view
  const most = result ? Math.max(1, ...Object.values(result.votes)) : 1
  return (
    <ul className="cg-options">
      {question.options.map((o, i) => {
        const chance = forecast?.targets.find((t) => t.host_id === o.id)?.confidence
        return (
          <li key={o.id} className="cg-option" data-move={result?.move === o.id || undefined} data-kept={result?.protected === o.id || undefined}>
            <b className="cg-letter">{LETTERS[i]}</b>
            <span>
              <strong>{o.name}{o.goal ? <small> the attacker&rsquo;s goal</small> : null}</strong>
              {result ? (
                <>
                  <span className="cg-votes"><i aria-hidden="true"><u style={{ inlineSize: `${(result.votes[o.id] / most) * 100}%` }} /></i>{times(result.votes[o.id], 'vote')}</span>
                  <span className="cg-tags">
                    {result.move === o.id ? <em className="is-attacker"><Icon name="diamond" size={15} />The attacker</em> : null}
                    {result.protected === o.id ? <em className="is-class"><Icon name="shield" size={15} />The class</em> : null}
                    <em className={result.precog === o.id ? 'is-precog' : 'is-chance'}>{result.precog === o.id ? <Icon name="radar" size={15} /> : null}Precog {Math.round(chance * 100)}%</em>
                  </span>
                </>
              ) : <About option={o} />}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Score({ score }) {
  const rows = [['Moves blocked', score.blocked], ['Class vote right', score.together], ['Precog right', score.precog]]
  return <dl className="cg-score">{rows.map(([label, n]) => <div key={label}><dt>{label}</dt><dd><b>{n}</b><small> of {score.played}</small></dd></div>)}</dl>
}

function Round({ view, onRemove }) {
  const clock = useCountdown(view)
  const { question, result, forecast } = view
  return (
    <div className="cg-round">
      <Plan view={view} />
      <section className="cg-side">
        <p className="cg-kicker">Round {view.round} of {view.rounds}</p>
        {result ? (
          <div aria-live="polite"><h2 className={result.blocked ? 'is-good' : 'is-bad'}><Icon name={result.blocked ? 'shield' : 'diamond'} size={30} />{result.blocked ? 'Blocked' : 'The attacker got through'}</h2><p>{storyOf(view)}</p></div>
        ) : <div><h2>Where does the attacker go next?</h2><p>It holds {question.here.name}. Vote on your phone for the computer to protect.</p></div>}
        {result ? null : <div className="cg-row"><Clock {...clock} /><p className="cg-count" aria-live="polite"><b>{view.voted}</b> of {view.player_count} voted</p></div>}
        <Options view={view} />
        {result ? <Score score={view.score} /> : null}
        {result ? <details className="cg-why"><summary>Why did Precog say {nameOf(view, result.precog)}?</summary><WhyTarget key={view.round} forecast={forecast} name={(id) => nameOf(view, id)} /></details> : null}
      </section>
      {result ? <section className="cg-table"><h3>Best players</h3><Players view={{ ...view, players: view.players.slice(0, 5) }} onRemove={onRemove} ranked /></section> : null}
    </div>
  )
}

function End({ view, onRemove }) {
  const { score } = view
  return (
    <div className="cg-end">
      <section>
        <p className="cg-kicker">The game is over</p>
        <h2>{verdictOf(score)}</h2>
        <p>The class blocked {score.blocked} of {times(score.played, 'move')}. The attacker took {times(score.taken, 'computer')}.</p>
        <Score score={score} />
      </section>
      <section className="cg-table"><h3>Best players</h3><Players view={{ ...view, players: view.players.slice(0, 10) }} onRemove={onRemove} ranked /></section>
    </div>
  )
}

const MAIN = { lobby: ['next', 'Start the game'], vote: ['close', 'Close the vote now'], result: ['next', 'Next round'], end: ['again', 'Play again with this class'] }

export default function HostPage() {
  const { view, error, show } = useGame(load, { host: true })
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const root = useRef(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const look = () => setFull(document.fullscreenElement === root.current)
    document.addEventListener('fullscreenchange', look)
    return () => document.removeEventListener('fullscreenchange', look)
  }, [])
  const act = useCallback(async (work) => {
    setBusy(true)
    setProblem('')
    try { show(await work()) } catch (reason) { setProblem(reason.message) }
    setBusy(false)
  }, [show])
  if (!view) return <div className="cg cg-host">{error ? <p className="cg-error" role="alert">{error.message}</p> : <LoadingState />}</div>
  const remove = (id) => act(() => api.classStep('remove', { player: id }))
  const [step, label] = MAIN[view.phase] || []
  const last = view.phase === 'result' && view.round >= view.rounds
  return (
    <div className="cg cg-host" ref={root} data-phase={view.phase}>
      <header>
        <h1>Class game</h1>
        {view.phase === 'none' ? null : <p>Room <b>{view.code}</b></p>}
        <span className="cg-tools">
          {full ? <span className="sim-badge">SIMULATION</span> : null}
          <button type="button" className="cg-btn" onClick={() => (full ? document.exitFullscreen() : root.current.requestFullscreen()).catch(() => {})}>{full ? 'Leave full screen' : 'Full screen'}</button>
          {view.phase === 'none' ? null : <button type="button" className="cg-btn" onClick={() => act(() => api.classStep('end'))} disabled={busy}>Close the room</button>}
          {step ? <button type="button" className="cg-btn is-main" onClick={() => act(() => api.classStep(step))} disabled={busy || (step === 'next' && !view.player_count)}>{last ? 'Show the result' : label}</button> : null}
        </span>
      </header>
      <p className="cg-error" role="alert">{problem || (error ? 'Connection lost. Trying again.' : '')}</p>
      {view.phase === 'none' ? <SetUp busy={busy} onOpen={(rounds, seconds) => act(() => api.classOpen(rounds, seconds))} />
        : view.phase === 'lobby' ? <Lobby view={view} onRemove={remove} />
          : view.phase === 'end' ? <End view={view} onRemove={remove} />
            : <Round view={view} onRemove={remove} />}
    </div>
  )
}
