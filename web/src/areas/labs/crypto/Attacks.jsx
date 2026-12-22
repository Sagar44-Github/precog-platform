// Five attacks, each run twice on the server: once on a message without the protection, once with it.
import { useCallback, useEffect, useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Facts, Field, Intro, Problem, reducedMotion, useTask, Verdict } from '../parts.jsx'
import { diffRuns, oracleFrame, shortHex } from './logic.js'

const count = (n) => n.toLocaleString('en')

/** Text with what the attacker changed marked. */
function Changed({ before, after }) {
  return <span className="lab-quote">{diffRuns(before, after).map((run, i) => (run.changed ? <mark key={i}>{run.text}</mark> : <span key={i}>{run.text}</span>))}</span>
}

function NonceReuse({ r }) {
  return {
    without: (
      <>
        <Verdict good={false}>Both messages are open: {r.unprotected.recovered_bytes} of {r.unprotected.message_bytes} bytes read without the key</Verdict>
        <p>The same stream was used for both. Knowing the first message, the attacker removes it and reads the second:</p>
        <p className="lab-quote is-stolen">{r.unprotected.recovered}</p>
        <p>Two tags under one nonce also give away the sealing key, so the attacker writes a message of their own. The receiver {r.unprotected.forgery_accepted ? 'accepts it' : 'refuses it'}:</p>
        <p className="lab-quote is-stolen">{r.unprotected.receiver_reads}</p>
        <Facts rows={[['First message, sent', shortHex(r.messages[0].ciphertext, 24), true], ['Second message, sent', shortHex(r.messages[1].ciphertext, 24), true], ['Nonce, the same for both', r.nonce, true], ['Time for the whole attack', `${Math.round(r.unprotected.ms)} ms`]]} />
      </>
    ),
    with: (
      <>
        <Verdict good>The second message never leaves with a used number</Verdict>
        <p>{r.protected.how}</p>
        <Facts rows={[['What the channel says', r.protected.error], ['What the attacker would read', r.protected.recovered, true]]} />
      </>
    ),
  }
}

function Tamper({ r }) {
  const card = (row) => (
    <div className="lab-attempt" key={row.id}>
      <h5>{row.name}</h5>
      <Verdict good={!row.accepted}>{row.accepted ? (row.as_wanted ? 'Accepted, and it reads exactly as the attacker wanted' : 'Accepted, although part of it is garbage') : 'Refused; nothing is read'}</Verdict>
      {row.received ? <p><Changed before={r.message} after={row.received} /></p> : null}
      <p className="lab-muted">{row.bits_changed} bits changed on the way{row.error ? `. ${row.error}` : ''}</p>
    </div>
  )
  return { without: r.rows.filter((x) => !x.protected).map(card), with: r.rows.filter((x) => x.protected).map(card) }
}

function Replay({ r }) {
  const list = (side) => (
    <ol className="lab-deliveries">
      {side.deliveries.map((d) => (
        <li key={d.n} className={d.replayed && d.accepted ? 'is-bad' : 'is-good'}>
          <Glyph name={d.accepted ? 'check' : 'close'} />
          <span><b>{d.replayed ? `Copy ${d.n - 1}` : 'The real message'}</b> {d.accepted ? `accepted, carried out ${d.carried_out} ${d.carried_out === 1 ? 'time' : 'times'}` : 'refused'}{d.error ? <small>{d.error}</small> : null}</span>
        </li>
      ))}
    </ol>
  )
  const last = r.unprotected.deliveries[r.unprotected.deliveries.length - 1]
  return {
    without: <><Verdict good={false}>One order, carried out {last.carried_out} times</Verdict><p>The attacker cannot read or change the message. Sending the same bytes again is enough.</p>{list(r.unprotected)}</>,
    with: <><Verdict good>Carried out once</Verdict><p>{r.protected.how}</p>{list(r.protected)}</>,
  }
}

function Mitm({ r }) {
  const u = r.unprotected
  const p = r.protected
  return {
    without: (
      <>
        <Verdict good={false}>Mallory reads and rewrites everything, and nobody sees an error</Verdict>
        <p>Mallory swapped both public numbers for their own, so there are two keys and Mallory has both.</p>
        <Facts rows={[['Alice sends', r.message], ['Mallory reads', u.mallory_reads], ['Bob reads', <Changed key="b" before={r.message} after={u.bob_reads} />], ['Key of Alice and Mallory', u.alice_key, true], ['Key of Bob and Mallory', u.bob_key, true], ['Safety number Alice sees', u.safety_numbers.alice, true], ['Safety number Bob sees', u.safety_numbers.bob, true]]} />
        <p className="lab-muted">The safety numbers differ. Reading them to each other over the phone would have shown it.</p>
      </>
    ),
    with: (
      <>
        <Verdict good>The swapped number is refused at once</Verdict>
        <p>{p.how}</p>
        <Facts rows={[['Bob\u2019s own number', p.real_key_accepted ? 'accepted' : 'refused'], ['Mallory\u2019s number', p.swapped_key_accepted ? 'accepted' : 'refused'], ['What Alice\u2019s side says', p.error], ['Key of Alice and Bob', p.shared_key, true], ['Safety number, the same for both', p.safety_numbers.alice, true]]} />
      </>
    ),
  }
}

/** Plays the real order of the attack: the last letter falls first. */
function OracleReplay({ r }) {
  const total = r.unprotected.steps.length
  const [n, setN] = useState(reducedMotion() ? total : 0)
  useEffect(() => {
    if (reducedMotion()) { setN(total); return undefined }
    setN(0)
    const timer = window.setInterval(() => setN((v) => { if (v >= total) { window.clearInterval(timer); return v } return v + 1 }), 70)
    return () => window.clearInterval(timer)
  }, [r, total])
  const frame = oracleFrame(r.unprotected.steps, r.message.length, n)
  return (
    <>
      <p className="lab-reveal" aria-label={`Recovered: ${r.unprotected.recovered}`}>{frame.chars.map((c, i) => <span key={i} className={c === null ? 'is-hidden' : ''}>{c === null ? '\u2022' : c}</span>)}</p>
      <p className="lab-muted">{count(frame.questions)} questions asked</p>
    </>
  )
}

function Oracle({ r }) {
  return {
    without: (
      <>
        <Verdict good={false}>Read in full by asking {count(r.unprotected.questions)} yes-or-no questions</Verdict>
        <p>The server only ever says whether the padding at the end is well formed. The attacker changes one byte at a time, asks again, and works out each letter from the answer.</p>
        <OracleReplay r={r} />
        <Facts rows={[['Questions per byte, on average', r.unprotected.per_byte], ['Time', `${Math.round(r.unprotected.ms)} ms`]]} />
      </>
    ),
    with: (
      <>
        <Verdict good>{count(r.protected.questions)} questions, always the same answer</Verdict>
        <p>{r.protected.how}</p>
        <Facts rows={[['Different answers seen', r.protected.answers.join(', ')]]} />
      </>
    ),
  }
}

export const ATTACKS = [
  { id: 'tamper', name: 'Change the message', glyph: 'patch', view: Tamper, lead: 'The attacker knows what the message says and flips exactly the bits that turn it into something else. No key is needed.', fields: [['message', 'The real message', 'PAY 0100 EUR TO ALICE'], ['wanted', 'What the attacker wants it to say', 'PAY 9900 EUR TO MALLY']], note: 'Both texts must have the same length.' },
  { id: 'replay', name: 'Send it again', glyph: 'cycle', view: Replay, lead: 'The attacker records one encrypted order and plays it back.', fields: [['message', 'The order', 'Pay 300 EUR to Mallory']] },
  { id: 'mitm', name: 'Stand in the middle', glyph: 'eye', view: Mitm, lead: 'Mallory sits between Alice and Bob while they agree on a key, and pretends to be the other one to both.', fields: [['message', 'Alice writes', 'Meet at the north gate at 9.'], ['altered', 'Mallory turns it into', 'Meet at the south gate at 7.']] },
  { id: 'nonce-reuse', name: 'Use a number twice', glyph: 'key', view: NonceReuse, lead: 'The nonce must be used once. A program that restarts its counter, or picks a fixed one, sends two messages with the same stream.', fields: [['first', 'First message, known to the attacker', 'Good morning, the weekly report is ready.'], ['second', 'Second message, secret', 'Vault code is 4417, delete this message.'], ['forged', 'The attacker\u2019s own message', 'Send the vault code to Mallory.']] },
  { id: 'padding-oracle', name: 'Ask the server', glyph: 'help', view: Oracle, lead: 'An older way to encrypt, CBC, fills up the last block. A server that reports bad filling answers one tiny question, and that is enough.', fields: [['message', 'The secret message', 'Admin password reset link: /r/8841']], note: 'Up to 47 characters.' },
]

export default function Attacks() {
  const [picked, setPicked] = useState(ATTACKS[0].id)
  const attack = ATTACKS.find((a) => a.id === picked)
  const [inputs, setInputs] = useState(() => Object.fromEntries(ATTACKS.map((a) => [a.id, Object.fromEntries(a.fields.map(([id, , value]) => [id, value]))])))
  const [results, setResults] = useState({})
  const task = useTask()
  const run = useCallback((id, input) => task.run(id, async () => {
    const answer = await api.cryptoAttack(id, input)
    setResults((all) => ({ ...all, [id]: answer }))
  }), [task.run]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!results[picked]) run(picked, inputs[picked])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked])

  const answer = results[picked]
  const sides = answer ? attack.view({ r: answer }) : null
  return (
    <section className="lab-section">
      <Intro title="Break it, then see what stops you">Each attack really runs, against messages and keys made for this moment inside the server. Nothing outside it is touched.</Intro>
      <div className="lab-split">
        <div className="lab-menu" role="group" aria-label="Attacks">
          {ATTACKS.map((a) => <button key={a.id} type="button" aria-pressed={picked === a.id} onClick={() => setPicked(a.id)}><Glyph name={a.glyph} size={20} /><span>{a.name}</span></button>)}
        </div>
        <div className="lab-attack" data-attack={picked}>
          <form className="lab-attack-form" onSubmit={(e) => { e.preventDefault(); run(picked, inputs[picked]) }}>
            <p>{attack.lead}</p>
            <div className="lab-fields">
              {attack.fields.map(([id, label]) => (
                <Field key={id} label={label}><input value={inputs[picked][id]} maxLength={64} onChange={(e) => setInputs((all) => ({ ...all, [picked]: { ...all[picked], [id]: e.target.value } }))} /></Field>
              ))}
            </div>
            <div className="lab-row"><button type="submit" className="lab-btn is-danger" disabled={Boolean(task.busy)}><Glyph name="bolt" />{task.busy ? 'Attacking…' : 'Run the attack'}</button>{attack.note ? <small className="lab-muted">{attack.note}</small> : null}</div>
            <Problem>{task.error}</Problem>
          </form>
          {sides ? (
            <div className="lab-duel">
              <article className="lab-card is-without"><h4>Without the protection</h4>{sides.without}</article>
              <article className="lab-card is-with"><h4>With the protection</h4>{sides.with}</article>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}
