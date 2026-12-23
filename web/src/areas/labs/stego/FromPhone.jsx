// Photos sent by the phone app (areas/mobile/SecretPhoto.jsx). The six tests decide first; only then the truth is shown.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import PhoneCode from '../../pwa/PhoneCode.jsx'
import { Glyph } from '../../console/range/hud/bits.jsx'
import { Intro, Problem, useTask, Verdict } from '../parts.jsx'
import { METHOD_NAMES } from './logic.js'
import { Checks, Report } from './report.jsx'
import '../../pwa/pwa.css'

const EVERY_MS = 2500
const WAY_METHODS = { easy: 'row', disguised: 'gentle', tough: 'robust' }
const SAID = {
  caught: [true, 'The tests were right: a message was hidden.'],
  fooled: [false, 'The tests were wrong: a message was hidden, and they missed it.'],
  unsure: [false, 'The tests could not decide.'],
  right: [true, 'The tests were right: nothing was hidden.'],
  false_alarm: [false, 'False alarm: nothing was hidden.'],
}
const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Truth({ truth }) {
  const [good, words] = SAID[truth.outcome]
  return (
    <div className="lab-card is-with" aria-live="polite">
      <Verdict good={good}>{words}</Verdict>
      {truth.hidden ? <><p className="lab-quote">{truth.text}</p><p className="lab-muted">{truth.bytes} bytes, read out of the photo itself. Method: {METHOD_NAMES[WAY_METHODS[truth.way]].toLowerCase()}{truth.locked ? ', with a password' : ''}.</p></> : <p className="lab-muted">This photo is exactly what the phone sent.</p>}
    </div>
  )
}

export default function FromPhone() {
  const [photos, setPhotos] = useState(null)
  const [picked, setPicked] = useState(null)
  const [report, setReport] = useState(null)
  const [truth, setTruth] = useState(null)
  const task = useTask()
  const { run } = task
  const newest = useRef(null)

  const look = useCallback((id) => {
    setPicked(id)
    setReport(null)
    setTruth(null)
    run('check', async () => { const answer = await api.photoCheck(id); setReport({ id, answer }) })
  }, [run])
  useEffect(() => {
    let alive = true
    const load = async () => {
      if (document.hidden) return
      const reply = await api.photosArrived().catch(() => null)
      if (!alive || !reply) return
      setPhotos(reply.photos)
      const first = reply.photos[0]?.id
      if (first && first !== newest.current) { newest.current = first; look(first) } // a new photo is looked at by itself
    }
    load()
    const timer = window.setInterval(load, EVERY_MS)
    return () => { alive = false; window.clearInterval(timer) }
  }, [look])

  const show = () => run('truth', async () => setTruth(await api.photoTruth(picked)))
  const src = picked ? api.stegoViewUrl(picked, 'after', 800) : ''
  const answer = report?.id === picked ? report.answer : null
  return (
    <section className="lab-section">
      <Intro title="Is there a secret in this photo?">Take a photo with the phone app and hide a message in it, or nothing at all. It arrives here, and six tests have to find out.</Intro>
      {photos && !photos.length ? (
        <div className="lab-phone-empty">
          <div className="lab-stack"><h4>No photo yet</h4><p>On the phone, open Precog SOC with the same account and press <b>Take a secret photo</b> on the Home screen.</p></div>
          <div className="lab-phone-code"><PhoneCode path="/mobile/secret" /></div>
        </div>
      ) : null}
      {photos?.length > 1 ? (
        <div className="lab-pictures is-small" role="group" aria-label="Photos from the phone">
          {photos.map((p) => <button key={p.id} type="button" aria-pressed={p.id === picked} aria-label={`Photo sent at ${timeOf(p.sent_at)}`} onClick={() => look(p.id)}><img src={api.stegoViewUrl(p.id, 'after', 160)} alt="" /></button>)}
        </div>
      ) : null}
      <Problem>{task.error}</Problem>
      {picked && photos?.length ? (
        <div className="lab-work is-even lab-phone">
          <Report name={`Sent at ${timeOf(photos.find((p) => p.id === picked)?.sent_at || photos[0].sent_at)}`} src={src} report={answer} />
          <div className="lab-stack">
            {truth ? <Truth truth={truth} /> : (
              <><p>What do you think? Decide first, then look.</p><div className="lab-row"><button type="button" className="lab-btn is-primary" onClick={show} disabled={!answer || Boolean(task.busy)}><Glyph name="eye" />Show the truth</button></div></>
            )}
          </div>
        </div>
      ) : null}
      {answer ? <Checks columns={[['photo', 'This photo']]} reports={{ photo: answer }} /> : null}
    </section>
  )
}
