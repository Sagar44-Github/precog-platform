// Hide a message or a file in a picture, and look at what that did to it.
import { useState } from 'react'
import { api } from '../../../shared/api.js'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { LiveChannelCard } from '../crypto/LiveChannel.jsx'
import { Choice, Field, FileDrop, Intro, Problem, Switch, Verdict } from '../parts.jsx'
import { NextLink, PicturePicker, useBench } from './bench.jsx'
import { bytesOf, changeText, count, looksText, METHOD_NAMES, METHOD_NOTES, needsPassword, packedSize, percent } from './logic.js'
import { Changes, Compare, Magnifier, useSpot } from './Viewer.jsx'

const VIEWS = [['pictures', 'Before and after'], ['changes', 'What changed'], ['bits', 'Last bits only']]

function sides(item, view, onError) {
  const picture = (of, name) => <img src={api.stegoViewUrl(of.id, name)} alt="" draggable={false} onError={onError} />
  if (view === 'changes') return [{ name: 'After', node: picture(item, 'after') }, { name: 'Changed pixels in red', node: <Changes item={item} onError={onError} /> }]
  if (view === 'bits') return [{ name: 'Last bits before', node: picture(item, 'plane-0-before') }, { name: 'Last bits after', node: picture(item, 'plane-0-after') }]
  return [{ name: 'Before', node: picture(item, 'before') }, { name: 'After', node: picture(item, 'after') }]
}

function Room({ used, room }) {
  const full = used > room
  return (
    <div className={`lab-room${full ? ' is-full' : ''}`}>
      <div role="meter" aria-label="Room in this picture" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((used / Math.max(1, room)) * 100))}><i style={{ width: `${Math.min(100, Math.max(used ? 0.6 : 0, (used / Math.max(1, room)) * 100))}%` }} /></div>
      <span>{count(used)} of {count(room)} bytes{full ? ': too long for this picture' : ''}</span>
    </div>
  )
}

export default function Hide() {
  const { draft, setDraft, item: made, hide, restore, busy, error } = useBench()
  const [view, setView] = useState('pictures')
  const item = made?.kind === 'picture' ? made : null
  const place = useSpot(item)

  /** Changes the form. A new picture or method is shown at once; typing waits for the button. */
  const change = (patch, now = false) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    if (now && (next.kind === 'text' ? next.text.trim() : next.secret)) hide(next)
  }
  const locked = needsPassword(draft.method) || Boolean(draft.locked)
  const size = draft.kind === 'file' ? draft.secret?.size || 0 : bytesOf(draft.text)
  const used = packedSize(size, draft.kind === 'file' ? draft.secret?.name || '' : null, locked ? draft.password : '')
  const same = item && (draft.file ? item.carrier.name === draft.file.name : item.carrier.sample && item.carrier.name === draft.sample)
  const room = same ? item.rooms[draft.method] : null
  const ready = size > 0 && (!locked || draft.password.length >= 4) && (room === null || used <= room)
  const [left, right] = item ? sides(item, view, restore) : []

  return (
    <>
      <section className="lab-section">
        <Intro title="Hide something in a picture">Drag the line to compare. Press anywhere on the picture to put the magnifier there.</Intro>
        <div className="lab-work">
          <div className="lab-stack">
            {item
              ? <Compare width={item.width} height={item.height} left={left} right={right} spot={place.spot} onSpot={place.go} busy={busy} label="Line between the two pictures" />
              : <div className="lab-compare is-empty" style={{ '--ratio': 1.5 }}><p>{busy ? 'Hiding the example message…' : 'Choose a picture to begin.'}</p></div>}
            <div className="lab-row is-between">
              <Choice legend="Show" value={view} onChange={setView} options={VIEWS} className="is-inline" />
              {item ? <a className="lab-btn" href={api.stegoFileUrl(item.id)} download><Glyph name="load" />Save this picture</a> : null}
            </div>
            {item ? (
              <>
                <Verdict good>{looksText(item.quality.psnr_db)} {changeText(item.quality, item.width * item.height * 3)}</Verdict>
                <p className="lab-muted">{METHOD_NAMES[item.method]}, {percent(item.used_share)} of the room used. {item.method === 'robust' ? 'The saved picture may be turned into a JPEG: the message survives that.' : 'Keep the saved picture a PNG. Turning it into a JPEG would destroy the message.'}</p>
                <Magnifier item={item} place={place} />
              </>
            ) : null}
          </div>

          <form className="lab-panel" onSubmit={(e) => { e.preventDefault(); hide(draft) }}>
            <PicturePicker value={draft.sample} file={draft.file} disabled={busy} onPick={(sample) => change({ sample, file: null }, true)} onFile={(file) => change({ file }, true)} />
            <Choice legend="What to hide" value={draft.kind} onChange={(kind) => change({ kind })} options={[['text', 'A message'], ['file', 'Any file']]} />
            {draft.kind === 'text'
              ? <Field label="Message"><textarea rows={3} value={draft.text} onChange={(e) => change({ text: e.target.value })} /></Field>
              : <FileDrop compact label={draft.secret ? draft.secret.name : 'Choose the file to hide'} note={draft.secret ? `${count(draft.secret.size)} bytes. Press to choose another one` : 'A document, a picture, a program: anything'} onFile={(secret) => change({ secret })} disabled={busy} />}
            <Choice legend="How to hide it" value={draft.method} onChange={(method) => change({ method }, true)} className="is-list" options={Object.keys(METHOD_NAMES).map((id) => [id, METHOD_NAMES[id], METHOD_NOTES[id]])} />
            {needsPassword(draft.method) ? null : <Switch calm checked={Boolean(draft.locked)} onChange={(on) => change({ locked: on }, true)}>Encrypt it with a password first</Switch>}
            {locked ? <Field label="Password" note={needsPassword(draft.method) ? 'It decides where the bits go, and encrypts them.' : 'The message can be found, but not read, without it.'}><input type="text" autoComplete="off" spellCheck={false} minLength={4} maxLength={128} value={draft.password} onChange={(e) => change({ password: e.target.value })} /></Field> : null}
            {room !== null ? <Room used={used} room={room} /> : draft.file && !item ? null : <p className="lab-muted">{count(used)} bytes to hide.</p>}
            <button type="submit" className="lab-btn is-primary" disabled={busy || !ready}>{busy ? 'Hiding…' : 'Hide it'}</button>
            <Problem>{error}</Problem>
          </form>
        </div>
      </section>

      <section className="lab-section">
        <h4>What next?</h4>
        <div className="lab-row"><NextLink to="reveal">Read it back</NextLink><NextLink to="detect">See who notices</NextLink><NextLink to="survive">See what destroys it</NextLink></div>
        <details className="lab-more">
          <summary>See the same thing on the simulated network</summary>
          <LiveChannelCard images />
        </details>
      </section>
    </>
  )
}

