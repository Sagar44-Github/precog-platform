// Lock a file with a password, open it again, then try to damage it. The file is streamed: nothing is kept on the server.
import { useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Facts, Field, FileDrop, Intro, Problem, SaveButton, useTask, Verdict } from '../parts.jsx'
import { FILE_ATTACKS, humanBytes } from './logic.js'

const MAX = 256 * 1024 * 1024
const STRIP = 60

/** A sample of 6 MB made in the browser, so a demo needs no file at hand. */
export function sampleFile(megabytes = 6) {
  const line = 'Precog SOC sample file. Everything in this file is made up. '
  const text = new TextEncoder().encode(line.repeat(Math.ceil((1024 * 1024) / line.length))).slice(0, 1024 * 1024)
  return new File(Array.from({ length: megabytes }, () => text), 'sample-report.txt', { type: 'text/plain' })
}

/** The file as its sealed blocks. `bad` is the block that failed; everything after it was never opened. */
function Blocks({ count, bad = null }) {
  const shown = Math.min(count, STRIP)
  const at = bad === null ? null : Math.min(shown - 1, Math.floor((bad / count) * shown))
  return (
    <div className="lab-blocks" role="img" aria-label={bad === null ? `${count} sealed blocks, all in order` : `Block ${bad + 1} of ${count} failed its check`}>
      {Array.from({ length: shown }, (_, i) => <i key={i} className={at === null || i < at ? 'is-good' : i === at ? 'is-bad' : ''} />)}
    </div>
  )
}

export default function Files() {
  const [file, setFile] = useState(null)
  const [password, setPassword] = useState('correct horse battery')
  const [locked, setLocked] = useState(null)
  const [opened, setOpened] = useState(null)
  const [tests, setTests] = useState([])
  const [sent, setSent] = useState(0)
  const task = useTask()

  const choose = (next) => { setFile(next); setLocked(null); setOpened(null); setTests([]) }
  const lock = () => task.run('lock', async () => {
    if (file.size > MAX) throw new Error(`This file is ${humanBytes(file.size)}. The limit is ${humanBytes(MAX)}.`)
    setSent(0)
    const started = performance.now()
    const made = await api.cryptoLockFile(file, password, setSent)
    setLocked({ ...made, seconds: (performance.now() - started) / 1000, start: new Uint8Array(await made.blob.slice(0, 64).arrayBuffer()) })
    setOpened(null)
    setTests([])
  })
  const open = () => task.run('open', async () => {
    const back = await api.cryptoUnlockFile(new File([locked.blob], 'locked.precog'), password, setSent)
    const same = back.blob.size === file.size
    setOpened({ ...back, same })
  })
  const attack = (id) => task.run(id, async () => {
    const wrong = id === 'password'
    const parts = wrong ? [locked.blob] : await FILE_ATTACKS[id].make(locked.blob, locked.info)
    const label = wrong ? 'Wrong password' : FILE_ATTACKS[id].label
    let outcome
    try {
      await api.cryptoUnlockFile(new File(parts, 'locked.precog'), wrong ? `${password}?` : password, setSent)
      outcome = { label, refused: false, message: 'The server opened it.' }
    } catch (err) {
      if (err.status !== 422) throw err
      outcome = { label, refused: true, message: err.message, bad: Math.max(0, (err.details?.block ?? 1) - 1) }
    }
    setTests((all) => [{ ...outcome, id }, ...all.filter((t) => t.id !== id)])
  })

  return (
    <section className="lab-section">
      <Intro title="Lock a file with a password">Any file up to {humanBytes(MAX)}. Your password is turned into a key with Argon2id, and the file is sealed in blocks of 1 MB. Nothing is stored on the server.</Intro>
      <div className="lab-two">
        <div className="lab-stack">
          <FileDrop label={file ? file.name : 'Drop a file here, or press to choose one'} note={file ? `${humanBytes(file.size)}. Press to choose another.` : 'It stays on this computer and this server.'} onFile={choose} disabled={Boolean(task.busy)} />
          {!file ? <button type="button" className="lab-btn" onClick={() => choose(sampleFile())}>Use a sample file</button> : null}
          <Field label="Password" note="At least 4 characters. Do not use a real one."><input value={password} autoComplete="off" onChange={(e) => setPassword(e.target.value)} /></Field>
          <div className="lab-row">
            <button type="button" className="lab-btn is-primary" onClick={lock} disabled={!file || password.length < 4 || Boolean(task.busy)}><Glyph name="lock" />{task.busy === 'lock' ? `Locking… ${Math.round(sent * 100)}%` : 'Lock the file'}</button>
          </div>
          <Problem>{task.error}</Problem>
        </div>
        <div className="lab-stack" aria-live="polite">
          {locked ? (
            <>
              <Verdict good>Locked in {locked.seconds < 10 ? locked.seconds.toFixed(1) : Math.round(locked.seconds)} seconds</Verdict>
              <Blocks count={locked.info.blocks} />
              <Facts rows={[
                ['Sealed blocks', locked.info.blocks],
                ['Size before and after', `${humanBytes(locked.info.size)} to ${humanBytes(locked.info.sealed_size)}, ${(locked.info.sealed_size - locked.info.size).toLocaleString('en')} bytes more`],
                ['Password to key', `${locked.info.kdf}, ${Math.round(locked.info.key_ms)} ms`],
                ['Key, as a fingerprint', locked.info.key_fingerprint, true],
                ['How the file starts now', [...locked.start].slice(0, 20).map((b) => b.toString(16).padStart(2, '0')).join(' '), true],
              ]} />
              <div className="lab-row">
                <SaveButton blob={locked.blob} name={`${file.name}.precog`}>Save the locked file</SaveButton>
                <button type="button" className="lab-btn" onClick={open} disabled={Boolean(task.busy)}><Glyph name="key" />{task.busy === 'open' ? 'Opening…' : 'Open it again'}</button>
              </div>
              {opened ? <><Verdict good={opened.same}>{opened.same ? `Opened: ${opened.info.name}, every block checked` : 'Opened, but the size is not what it was'}</Verdict><SaveButton blob={opened.blob} name={opened.info.name || 'opened-file'}>Save the opened file</SaveButton></> : null}
            </>
          ) : <p className="lab-muted">The locked file appears here, with what changed.</p>}
        </div>
      </div>
      {locked ? (
        <>
          <Intro title="Now try to break it">Each block carries its own seal and its place in the file, so damage, missing parts and swapped parts all show.</Intro>
          <div className="lab-row">
            <button type="button" className="lab-btn is-danger" onClick={() => attack('password')} disabled={Boolean(task.busy)}>Wrong password</button>
            {Object.entries(FILE_ATTACKS).map(([id, a]) => <button key={id} type="button" className="lab-btn is-danger" onClick={() => attack(id)} disabled={Boolean(task.busy) || (a.needs || 1) > locked.info.blocks} title={(a.needs || 1) > locked.info.blocks ? 'Needs a file larger than 1 MB' : undefined}>{a.label}</button>)}
          </div>
          <div className="lab-tests" aria-live="polite">
            {tests.map((t) => <article key={t.id} className="lab-card"><h4>{t.label}</h4><Verdict good={t.refused}>{t.refused ? 'Refused' : 'Opened'}</Verdict><Blocks count={locked.info.blocks} bad={t.refused ? t.bad : null} /><p>{t.message}</p></article>)}
          </div>
        </>
      ) : null}
    </section>
  )
}
