// Why a stored password needs a slow, memory-hungry hash: measured here, and compared with one graphics card.
import { useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { LogDots } from '../charts.jsx'
import { Facts, Field, Intro, Problem, ScrollBox, useTask, Verdict } from '../parts.jsx'
import { humanCount, humanTime } from './logic.js'

const TICKS = [1, 1e3, 1e6, 1e9]
const GPU = 'One RTX 4090 card'
const HERE = 'This server, one core'

export default function Passwords() {
  const [password, setPassword] = useState('sunshine1')
  const [shown, setShown] = useState(false)
  const [r, setR] = useState(null)
  const task = useTask()
  const measure = (event) => { event?.preventDefault(); return task.run('measure', async () => setR(await api.cryptoPasswords(password))) }
  const fast = r?.rows.find((row) => row.id === 'sha256')
  const slow = r?.rows.find((row) => row.id === 'argon2id')
  return (
    <>
      <section className="lab-section">
        <Intro title="How long would your password last?">When a list of stored passwords leaks, the attacker guesses. How fast depends on how the site stored them. Type an example, not a password you use.</Intro>
        <form className="lab-inline" onSubmit={measure}>
          <Field label="Example password"><input type={shown ? 'text' : 'password'} value={password} autoComplete="off" maxLength={72} onChange={(e) => setPassword(e.target.value)} /></Field>
          <button type="button" className="lab-btn" aria-pressed={shown} onClick={() => setShown(!shown)}><Glyph name="eye" />{shown ? 'Hide' : 'Show'}</button>
          <button type="submit" className="lab-btn is-primary" disabled={!password || Boolean(task.busy)}>{task.busy ? 'Measuring…' : 'Measure five ways to store it'}</button>
        </form>
        <Problem>{task.error}</Problem>
        {r ? (
          <>
            {r.common_rank ? <Verdict good={false}>Number {r.common_rank} on a list of the {r.common_list} most common passwords. It falls at once, however it is stored.</Verdict> : null}
            <Facts className="is-wide" rows={[['Length', `${r.length} characters`], ['Uses', r.alphabet_names.join(', ')], ['Possible passwords of this kind', `about 10 to the power of ${Math.round(r.possibilities_log10)}`]]} />
            <h4>Guesses per second</h4>
            <p className="lab-muted">Each step to the right on this scale is ten times more. The further left, the safer.</p>
            <LogDots label="Password guesses per second for five ways to store a password" names={[HERE, GPU]} min={1} max={1e11} ticks={TICKS}
              rows={r.rows.filter((row) => row.available).map((row) => ({ id: row.id, name: row.name, note: row.setting, a: Math.max(1, row.guesses_per_second), b: row.gpu_guesses_per_second, aText: humanCount(row.guesses_per_second), bText: row.gpu_guesses_per_second === null ? 'no published figure' : humanCount(row.gpu_guesses_per_second) }))} />
            <h4>Time to try every password like yours</h4>
            <ScrollBox label="Time to try every password like yours">
              <table className="lab-table">
                <thead><tr><th scope="col">Stored with</th><th scope="col">{HERE}</th><th scope="col">{GPU}</th><th scope="col">One login costs</th><th scope="col">Memory per guess</th></tr></thead>
                <tbody>{r.rows.filter((row) => row.available).map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{humanTime(row.seconds_here)}</td><td>{row.seconds_gpu === null ? 'not known' : humanTime(row.seconds_gpu)}</td><td>{humanTime(row.ms / 1000)}</td><td>{row.memory_mib >= 1 ? `${row.memory_mib} MB` : row.memory_mib ? '4 KB' : 'almost none'}</td></tr>)}</tbody>
              </table>
            </ScrollBox>
            {fast?.seconds_gpu !== null && slow ? <p>With a plain SHA-256 hash, one graphics card is through in {humanTime(fast.seconds_gpu)}. Argon2id also needs {slow.memory_mib} MB for every single guess, which is what keeps thousands of guesses from running side by side. This project&#8217;s own logins are stored with bcrypt, and the file lock uses Argon2id.</p> : null}
            <p className="lab-muted">Graphics card figures: <a href={r.gpu.source} target="_blank" rel="noreferrer">published hashcat measurements</a> ({r.rows.filter((row) => row.gpu_note).map((row) => `${row.name}: ${row.gpu_note}`).join('; ')}). Settings: <a href={r.settings_source} target="_blank" rel="noreferrer">OWASP&#8217;s advice</a>.</p>
          </>
        ) : null}
      </section>
      {r ? (
        <section className="lab-section">
          <Intro title="Why every password gets its own salt">Two people with the same password. Without a salt their stored values are the same, so cracking one cracks both. A random salt makes them different.</Intro>
          <div className="lab-duel">
            <article className="lab-card is-without"><h4>Without a salt</h4><Verdict good={false}>The same value twice</Verdict><Facts rows={[['Person 1', r.salt.without[0], true], ['Person 2', r.salt.without[1], true]]} /></article>
            <article className="lab-card is-with"><h4>With a salt</h4><Verdict good>Nothing in common</Verdict><Facts rows={[['Person 1', r.salt.with[0], true], ['Person 2', r.salt.with[1], true]]} /></article>
          </div>
        </section>
      ) : null}
    </>
  )
}
