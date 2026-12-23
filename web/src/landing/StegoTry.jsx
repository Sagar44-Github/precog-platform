// "Try it", part two: the visitor's message in the last bits of a picture (lsb.js), all in the browser. Reading it back
// decodes the saved file again, so a JPEG really loses it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Compare } from '../areas/labs/stego/Viewer.jsx'
import { hide, read } from './lsb.js'
import '../areas/labs/labs.css'
import '../areas/labs/stego/stego.css'

const SAMPLE = '/app/landing/picture.jpg'
const LARGEST = 960
const LETTERS = 3
const START = 64 // the message starts after the marker and the length: 8 bytes, 64 colour values
const number = (n) => n.toLocaleString('en-US')

function toCanvas(source, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d', { willReadFrequently: true })
  g.drawImage(source, 0, 0, width, height)
  return { canvas, g, pixels: g.getImageData(0, 0, width, height) }
}
async function decode(blob) {
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none' })
  const scale = Math.min(1, LARGEST / Math.max(bitmap.width, bitmap.height))
  const out = toCanvas(bitmap, Math.max(8, Math.round(bitmap.width * scale)), Math.max(8, Math.round(bitmap.height * scale)))
  bitmap.close()
  return out.pixels
}
const encode = (pixels, type, quality) => new Promise((done) => {
  const canvas = document.createElement('canvas')
  canvas.width = pixels.width
  canvas.height = pixels.height
  canvas.getContext('2d').putImageData(pixels, 0, 0)
  canvas.toBlob(done, type, quality)
})

/** An address for a blob, given back when it is replaced. */
function useUrl(blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return undefined
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return url
}

/** The first letters, each in eight colour values: the number before and after, and the bit it carries. */
function Letters({ before, after, message }) {
  const letters = [...message].slice(0, LETTERS).filter((c) => c.charCodeAt(0) < 128)
  return (
    <table className="ld-letters">
      <caption>The first letters, inside the colours</caption>
      <tbody>
        {letters.map((letter, row) => (
          <tr key={row}>
            <th scope="row">{letter === ' ' ? 'space' : letter}</th>
            {Array.from({ length: 8 }, (_, bit) => {
              const n = START + row * 8 + bit
              const at = n + Math.floor(n / 3)
              return <td key={bit} className={before[at] !== after[at] ? 'is-changed' : ''}><span>{after[at]}</span><b>{after[at] & 1}</b></td>
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function StegoTry() {
  const [message, setMessage] = useState('The plan is hidden in here.')
  const [picture, setPicture] = useState(null)
  const [saved, setSaved] = useState(null)
  const [answer, setAnswer] = useState(null)
  const [problem, setProblem] = useState('')
  const file = useRef(null)

  async function load(blob) {
    setProblem('')
    try {
      const pixels = await decode(blob)
      setPicture({ pixels, original: await encode(pixels, 'image/png') })
    } catch { setProblem('This file could not be read as a picture.') }
  }
  useEffect(() => {
    let alive = true
    fetch(SAMPLE).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => { if (alive) load(b) }).catch(() => { if (alive) setProblem('The example picture could not be loaded. Choose your own.') })
    return () => { alive = false }
  }, [])

  const hidden = useMemo(() => (picture ? hide(picture.pixels.data, new TextEncoder().encode(message)) : null), [picture, message])
  useEffect(() => {
    if (!hidden) return undefined
    let alive = true
    setAnswer(null)
    const timer = window.setTimeout(async () => {
      const blob = await encode(new ImageData(hidden.rgba, picture.pixels.width, picture.pixels.height), 'image/png')
      if (alive) setSaved(blob)
    }, 200)
    return () => { alive = false; window.clearTimeout(timer) }
  }, [hidden, picture])

  const before = useUrl(picture?.original)
  const after = useUrl(saved)

  async function readBack(type) {
    const { width, height } = picture.pixels
    const blob = await encode(new ImageData(hidden.rgba, width, height), type, 0.92)
    const found = read((await decode(blob)).data)
    setAnswer({ type, text: found ? new TextDecoder().decode(found) : null })
  }

  return (
    <div className="ld-stego">
      <div className="ld-stego-view">
        {picture && before && after ? <Compare width={picture.pixels.width} height={picture.pixels.height} label="Line between the original and the picture with the message" left={{ name: 'Original', node: <img src={before} alt="The original picture" draggable={false} /> }} right={{ name: 'With your message', node: <img src={after} alt="The same picture with the message inside; no difference can be seen" draggable={false} /> }} /> : <div className="ld-stego-wait">{problem || 'Loading the picture'}</div>}
        {hidden ? <p className="ld-small">{number(hidden.changed)} of {number(picture.pixels.width * picture.pixels.height * 3)} colour values moved by one. Nobody can see that.</p> : null}
      </div>
      <div className="ld-stego-side">
        <label htmlFor="ld-secret">Your message</label>
        <input id="ld-secret" value={message} maxLength={120} onChange={(e) => setMessage(e.target.value)} />
        {hidden && message ? <Letters before={picture.pixels.data} after={hidden.rgba} message={message} /> : null}
        <div className="ld-actions">
          <button type="button" className="ld-button" disabled={!saved} onClick={() => readBack('image/png')}>Read it back</button>
          <button type="button" className="ld-button" disabled={!saved} onClick={() => readBack('image/jpeg')}>Send it as a JPEG</button>
        </div>
        <p className={`ld-answer ${answer && answer.text === null ? 'is-lost' : ''}`} role="status">
          {!answer ? null : answer.text === null ? <><b>The message is gone.</b> JPEG writes the colours anew. The JPEG-safe way in the Stego Lab survives this.</> : <><b>Read from the picture:</b> {answer.text || '(an empty message)'}</>}
        </p>
        <div className="ld-actions is-quiet">
          <button type="button" className="ld-link" onClick={() => file.current.click()}>Use your own picture</button>
          {after ? <a className="ld-link" href={after} download="precog-hidden.png">Save the picture</a> : null}
          <input ref={file} type="file" accept="image/*" hidden aria-label="Your own picture" onChange={(e) => { if (e.target.files[0]) load(e.target.files[0]); e.target.value = '' }} />
        </div>
        {problem && picture ? <p className="ld-note" role="alert">{problem}</p> : null}
        <p className="ld-small">The picture stays in your browser. A saved one opens in the Stego Lab.</p>
      </div>
    </div>
  )
}
