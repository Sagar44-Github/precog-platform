// The secret photo: taken here, sent with or without a hidden message, and judged by the Stego Lab on the laptop.
import { useCallback, useEffect, useId, useState } from 'react'
import { api } from '../../shared/api.js'
import { Icon } from '../../shared/icons.jsx'
import { bytesOf, MAX_BYTES, OUTCOMES, shrink, WAYS } from './secretLogic.js'

const EVERY_MS = 2500

function PhotoButton({ icon, children, onFile, camera }) {
  const id = useId()
  return (
    <div className="m-photo-pick">
      <input id={id} type="file" accept="image/*" {...(camera ? { capture: 'environment' } : {})} onChange={(e) => { const [file] = e.target.files; e.target.value = ''; if (file) onFile(file) }} />
      <label className="m-btn" htmlFor={id}><Icon name={icon} size={19} />{children}</label>
    </div>
  )
}

function Sent({ photos }) {
  if (!photos.length) return null
  return (
    <section className="m-card" aria-live="polite">
      <h2>Sent to the laptop</h2>
      <ul className="m-photos">
        {photos.map((p) => {
          const [title, text] = OUTCOMES[p.outcome] || ['Waiting for the laptop', 'Open Stego Lab, From a phone, on the laptop.']
          return (
            <li key={p.id} data-win={OUTCOMES[p.outcome]?.[2] || undefined}>
              <img src={api.stegoViewUrl(p.id, 'after', 160)} alt="" />
              <span><b>{title}</b><small>{text}</small><small>{WAYS.find(([id]) => id === p.way)[1]}</small></span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export default function SecretPhoto({ offline = false }) {
  const [photo, setPhoto] = useState(null) // { file, url }
  const [way, setWay] = useState('easy')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState([])
  const load = useCallback(() => api.photosSent().then((r) => setSent(r.photos)).catch(() => {}), [])
  useEffect(() => {
    if (offline) return undefined
    load()
    const timer = window.setInterval(() => { if (!document.hidden) load() }, EVERY_MS)
    return () => window.clearInterval(timer)
  }, [load, offline])
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  const take = async (file) => {
    setError('')
    setBusy(true)
    try { const small = await shrink(file); setPhoto({ file: small, url: URL.createObjectURL(small) }) } catch (reason) { setError(reason.message) }
    setBusy(false)
  }
  const send = async (event) => {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await api.photoSend({ photo: photo.file, way, text: way === 'none' ? '' : text })
      setPhoto(null)
      setText('')
      await load()
    } catch (reason) { setError(reason.message) }
    setBusy(false)
  }
  const size = bytesOf(text.trim())
  const ready = way === 'none' || (size > 0 && size <= MAX_BYTES)

  return (
    <div className="m-screen">
      <div><h1 className="m-title">Secret photo</h1><p className="m-caption m-goal">Hide a message in a photo. The laptop then tries to find out.</p></div>
      {offline ? <p className="m-card m-caption">Sending a photo needs a connection.</p> : (
        <section className="m-card">
          {photo ? (
            <form className="m-secret" onSubmit={send}>
              <img className="m-secret-photo" src={photo.url} alt="Your photo" />
              <fieldset>
                <legend>What do you do with it?</legend>
                {WAYS.map(([id, label, note]) => (
                  <label key={id} className="m-way"><input type="radio" name="way" value={id} checked={way === id} onChange={() => setWay(id)} /><span><b>{label}</b><small>{note}</small></span></label>
                ))}
              </fieldset>
              {way === 'none' ? null : (
                <label className="m-secret-text">Secret message
                  <textarea rows={2} maxLength={MAX_BYTES} value={text} placeholder="Meet me at the lighthouse at nine." onChange={(e) => setText(e.target.value)} />
                  {size > MAX_BYTES ? <small role="alert">Too long. Special characters and emoji count more than once.</small> : null}
                </label>
              )}
              <button type="submit" className="m-btn m-btn-main" disabled={busy || !ready}>{busy ? 'Sending' : 'Send to the laptop'}</button>
              <button type="button" className="m-btn m-btn-text" onClick={() => setPhoto(null)} disabled={busy}>Take another photo</button>
            </form>
          ) : (
            <div className="m-secret">
              <PhotoButton icon="camera" camera onFile={take}>{busy ? 'Opening the photo' : 'Take a photo'}</PhotoButton>
              <PhotoButton icon="image" onFile={take}>Choose a photo</PhotoButton>
              <p className="m-caption">The photo is made smaller and loses its place and time before it is sent. The server keeps it in memory only.</p>
            </div>
          )}
          {error ? <p className="m-error" role="alert">{error}</p> : null}
        </section>
      )}
      <Sent photos={sent} />
    </div>
  )
}
