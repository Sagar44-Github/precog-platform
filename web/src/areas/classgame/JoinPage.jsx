// The players' side of the class game: a phone page without an account. Address: /app/join/CODE, from the QR code.
import { useCallback, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api } from '../../shared/api.js'
import { SimulationBadge } from '../../shared/components.jsx'
import { Icon } from '../../shared/icons.jsx'
import { ThemeToggle } from '../../shared/theme-context.jsx'
import ThemeLogo from '../../shared/ThemeLogo.jsx'
import { cleanCode, CODE_LENGTH, LETTERS, nameOf, place, times, verdictOf } from './logic.js'
import { About, Clock } from './parts.jsx'
import { useCountdown, useGame } from './useGame.js'
import './classgame.css'

const KEY = 'precog-class' // this phone's seat: { code, token }
const seatOf = () => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } }
const keepSeat = (seat) => { try { if (seat) localStorage.setItem(KEY, JSON.stringify(seat)); else localStorage.removeItem(KEY) } catch { /* private window */ } }

function Enter({ code: given, note, onSeat }) {
  const [code, setCode] = useState(given)
  const [name, setName] = useState('')
  const [error, setError] = useState(note)
  const [busy, setBusy] = useState(false)
  const join = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const view = await api.classJoin(code, name)
      onSeat({ code: view.code, token: view.token }, view)
    } catch (reason) { setError(reason.message); setBusy(false) }
  }
  return (
    <form className="cg-enter" onSubmit={join}>
      <h1>Join the class game</h1>
      <p>An attacker moves through a simulated office. Guess where it goes next, and stop it together.</p>
      <label htmlFor="cg-code">Code from the big screen</label>
      <input id="cg-code" className="cg-code-input" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} autoComplete="off" autoCapitalize="characters" spellCheck={false} required minLength={CODE_LENGTH} placeholder="ABCDE" />
      <label htmlFor="cg-name">Your nickname</label>
      <input id="cg-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={16} required placeholder="Shown on the big screen" />
      <p className="cg-error" role="alert">{error}</p>
      <button type="submit" className="cg-btn is-main" disabled={busy || code.length !== CODE_LENGTH || !name.trim()}>{busy ? 'Joining' : 'Join'}</button>
    </form>
  )
}

function Vote({ view, onVote, busy, error }) {
  const clock = useCountdown(view)
  const { here, options } = view.question
  return (
    <>
      <div className="cg-ask"><p>Round {view.round} of {view.rounds}. The attacker holds <b>{here.name}</b>.</p><h1>Which computer do you protect?</h1></div>
      <Clock {...clock} />
      <div className="cg-options">
        {options.map((o, i) => (
          <button key={o.id} type="button" className="cg-option" onClick={() => onVote(o.id)} disabled={busy || clock.left === 0}>
            <b className="cg-letter">{LETTERS[i]}</b><span><strong>{o.name}{o.goal ? <small> the attacker&rsquo;s goal</small> : null}</strong><About option={o} /></span>
          </button>
        ))}
      </div>
      <p className="cg-error" role="alert">{error}</p>
    </>
  )
}

function Voted({ view }) {
  const clock = useCountdown(view)
  return (
    <div className="cg-middle" aria-live="polite">
      <Icon name="shield" size={54} />
      <h1>You protect {nameOf(view, view.me.choice)}</h1>
      <p>{view.voted} of {view.player_count} have voted.</p>
      <Clock {...clock} />
    </div>
  )
}

function Result({ view }) {
  const { move, blocked, precog } = view.result
  const right = view.me.choice === move
  return (
    <div className="cg-middle" aria-live="polite">
      <span className={`cg-mark ${right ? 'is-right' : 'is-wrong'}`}><Icon name={right ? 'check' : 'close'} size={54} /></span>
      <h1>{right ? 'Right' : view.me.choice ? 'Wrong' : 'No vote'}</h1>
      <p>The attacker went for <b>{nameOf(view, move)}</b>. {blocked ? 'The class had cut it off.' : 'The class had not protected it.'}</p>
      <p className="cg-precog"><Icon name="radar" size={18} />Precog guessed {precog === move ? 'right, too' : nameOf(view, precog)}{precog === move ? '' : ', which was wrong'}.</p>
      <p className="cg-standing">{view.me.right} right so far<br /><b>{place(view.me.place)} of {view.player_count}</b></p>
      <p className="cg-quiet">Look at the big screen. The next round starts there.</p>
    </div>
  )
}

function End({ view, onLeave }) {
  return (
    <div className="cg-middle">
      <h1>You came {place(view.me.place)} of {view.player_count}</h1>
      <p>{view.me.right} of {view.rounds} right. {verdictOf(view.score)}.</p>
      <ol className="cg-best">{view.best.map((b) => <li key={b.name}><b>{place(b.place)}</b><span>{b.name}</span><small>{b.right} right</small></li>)}</ol>
      <p className="cg-quiet">Stay on this page to play again.</p>
      <button type="button" className="cg-btn" onClick={onLeave}>Leave the game</button>
    </div>
  )
}

export default function JoinPage() {
  const given = cleanCode(useParams().code)
  const [seat, setSeat] = useState(() => { const s = seatOf(); return s && (!given || s.code === given) ? s : null })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try { return await api.classPlay(seat.code, seat.token) } catch (reason) {
      if (reason.status === 404) { keepSeat(null); setSeat(null); setNote(reason.message) } // the room is gone, or the host removed this player
      throw reason
    }
  }, [seat])
  const { view, error: lost, show } = useGame(load, { active: Boolean(seat) })
  const leave = () => { keepSeat(null); setSeat(null); setNote('') }
  const vote = async (choice) => {
    setBusy(true)
    setError('')
    try { show(await api.classVote(seat.code, seat.token, choice)) } catch (reason) { setError(reason.message) }
    setBusy(false)
  }
  const inside = seat && view
  return (
    <div className="cg cg-phone">
      <header><span className="cg-brand"><ThemeLogo /><span><b>Precog</b> SOC</span></span><ThemeToggle /><SimulationBadge /></header>
      {inside ? <p className="cg-who">{view.me.name}<span>Room {view.code}</span></p> : null}
      {inside && lost ? <p className="cg-lost" role="status">Connection lost. Trying again.</p> : null}
      <main>
        {!seat ? <Enter code={given} note={note} onSeat={(next, first) => { keepSeat(next); setSeat(next); show(first) }} />
          : !view ? <div className="cg-middle"><p role="status">{lost ? 'Cannot reach the game. Trying again.' : 'Joining'}</p></div>
            : view.phase === 'lobby' ? <div className="cg-middle"><Icon name="users" size={54} /><h1>You are in</h1><p>{view.player_count === 1 ? 'You are the first one here.' : `${view.player_count} players are here.`} The game starts on the big screen.</p></div>
              : view.phase === 'end' ? <End view={view} onLeave={leave} />
                : view.phase === 'result' ? <Result view={view} />
                  : view.me.choice ? <Voted view={view} /> : <Vote view={view} onVote={vote} busy={busy} error={error} />}
      </main>
    </div>
  )
}
