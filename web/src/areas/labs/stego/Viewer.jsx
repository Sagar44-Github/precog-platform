// Looking closely: two pictures on top of each other with a line to drag between them, and a magnifier that shows
// exact pixels before and after.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { useTheme } from '../../../shared/theme-context.jsx'
import { cssVar, Glyph } from '../../console/range/hud/glyph.jsx'
import { bitsOf, count, spotIn } from './logic.js'

const GRID = 16
const CELL = 14

/** The changed pixels in red over the picture in grey. */
export function Changes({ item, size = 1024, onError }) {
  const mask = `url("${api.stegoViewUrl(item.id, 'changes', size)}")`
  return <span className="lab-changes"><img src={api.stegoViewUrl(item.id, 'after', size)} alt="" draggable={false} onError={onError} /><i style={{ maskImage: mask, WebkitMaskImage: mask }} /></span>
}

/**
 * left and right: { name, node }. Drag the line, or use the arrow keys on it. Pressing anywhere else puts the magnifier
 * there: onSpot(x, y) gets picture pixels.
 */
export function Compare({ width, height, left, right, spot, onSpot, label, busy }) {
  const box = useRef(null)
  const drag = useRef('')
  const [cut, setCut] = useState(0.5)
  const share = (e) => {
    const b = box.current.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)), b.width]
  }
  const move = (e) => {
    const [x, y] = share(e)
    if (drag.current === 'line') setCut(x)
    else if (drag.current === 'spot') onSpot?.(x * width, y * height)
  }
  function down(e) {
    if (e.button) return
    const [x, , size] = share(e)
    drag.current = !onSpot || Math.abs(x - cut) * size < 24 ? 'line' : 'spot'
    e.currentTarget.setPointerCapture?.(e.pointerId)
    move(e)
  }
  function onKeyDown(e) {
    const step = { ArrowLeft: -0.02, ArrowRight: 0.02, PageDown: -0.2, PageUp: 0.2, Home: -1, End: 1 }[e.key]
    if (!step) return
    e.preventDefault()
    setCut((c) => Math.min(1, Math.max(0, c + step)))
  }
  return (
    <div className="lab-compare" ref={box} style={{ '--ratio': width / height }} data-busy={busy || undefined} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = '' }} onPointerCancel={() => { drag.current = '' }}>
      <div className="lab-side">{left.node}</div>
      <div className="lab-side is-right" style={{ clipPath: `inset(0 0 0 ${cut * 100}%)` }}>{right.node}</div>
      <span className="lab-corner" style={{ opacity: cut > 0.16 ? 1 : 0 }}>{left.name}</span>
      <span className="lab-corner is-right" style={{ opacity: cut < 0.84 ? 1 : 0 }}>{right.name}</span>
      {spot ? <i className="lab-spot" style={{ left: `${((spot.left + GRID / 2) / width) * 100}%`, top: `${((spot.top + GRID / 2) / height) * 100}%`, width: `${(GRID / width) * 100}%` }} /> : null}
      <div className="lab-divider" style={{ left: `${cut * 100}%` }} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(cut * 100)} aria-valuetext={`${Math.round(cut * 100)}% ${left.name}, the rest ${right.name}`} onKeyDown={onKeyDown}>
        <Glyph name="sides" />
      </div>
    </div>
  )
}

function Pixels({ values, other, at, name, onPick }) {
  const ref = useRef(null)
  const { theme } = useTheme()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !values) return
    const scale = Math.max(1, Math.round((window.devicePixelRatio || 1) * 1.5))
    canvas.width = canvas.height = GRID * CELL * scale
    const g = canvas.getContext('2d')
    g.scale(scale, scale)
    const [mark, paper, ink] = ['--ui-red', '--ui-surface', '--ui-text'].map((name) => cssVar(name, canvas))
    const edge = (i, inset, line, color) => { g.lineWidth = line; g.strokeStyle = color; g.strokeRect((i % GRID) * CELL + inset, Math.floor(i / GRID) * CELL + inset, CELL - inset * 2, CELL - inset * 2) }
    const exact = document.createElement('canvas')
    exact.width = exact.height = GRID
    const image = new ImageData(GRID, GRID)
    for (let i = 0; i < GRID * GRID; i += 1) image.data.set([values[i * 3], values[i * 3 + 1], values[i * 3 + 2], 255], i * 4)
    exact.getContext('2d').putImageData(image, 0, 0)
    g.imageSmoothingEnabled = false
    g.drawImage(exact, 0, 0, GRID * CELL, GRID * CELL)
    for (let i = 0; i < GRID * GRID; i += 1) {
      if ([0, 1, 2].every((k) => values[i * 3 + k] === other[i * 3 + k])) continue
      edge(i, 1.5, 3, paper)
      edge(i, 1.5, 1.6, mark)
    }
    edge(at, 0, 4.5, paper)
    edge(at, 0, 2.5, ink)
  }, [values, other, at, theme])
  function pick(e) {
    const b = e.currentTarget.getBoundingClientRect()
    onPick(Math.min(GRID - 1, Math.floor(((e.clientX - b.left) / b.width) * GRID)), Math.min(GRID - 1, Math.floor(((e.clientY - b.top) / b.height) * GRID)))
  }
  return <figure className="lab-pixels"><canvas ref={ref} role="img" aria-label={`${name}: 16 by 16 pixels, enlarged`} onClick={pick} /><figcaption>{name}</figcaption></figure>
}

export function Bits({ value, compare }) {
  const bits = bitsOf(value)
  const old = bitsOf(compare)
  return <code className="lab-byte">{[...bits].map((b, i) => <span key={i} className={`${i === 7 ? 'is-last' : ''}${b !== old[i] ? ' is-new' : ''}`}>{b}</span>)}</code>
}

/** The spot under the magnifier, always inside the picture; it starts on a changed pixel. */
export function useSpot(item) {
  const [place, setPlace] = useState({ id: '', x: 0, y: 0 })
  const examples = item?.quality?.examples || []
  const first = examples[0] || [0, 0]
  const at = place.id === item?.id ? place : { x: first[0], y: first[1] }
  const spot = item ? spotIn(at.x, at.y, item.width, item.height) : null
  const go = (x, y) => setPlace({ id: item.id, x, y })
  return { spot, go, next: () => { const i = examples.findIndex(([x, y]) => x === spot.x && y === spot.y); const [x, y] = examples[(i + 1) % examples.length]; go(x, y) }, hasNext: examples.length > 1 }
}

export function Magnifier({ item, place }) {
  const { spot, go, next, hasNext } = place
  const [cut, setCut] = useState(null)
  const wanted = `${item.id}|${spot.left}|${spot.top}`
  useEffect(() => { // while the magnifier is dragged, only the place where it rests is asked for
    let alive = true
    const timer = window.setTimeout(() => {
      api.stegoPixels(item.id, spot.left, spot.top, GRID).then((r) => { if (alive) setCut({ ...r, key: wanted }) }).catch(() => {})
    }, cut ? 60 : 0)
    return () => { alive = false; window.clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])
  const inside = cut && spot.x >= cut.x && spot.x < cut.x + GRID && spot.y >= cut.y && spot.y < cut.y + GRID
  const at = inside ? (spot.y - cut.y) * GRID + spot.x - cut.x : 0
  const rows = useMemo(() => (cut ? ['Red', 'Green', 'Blue'].map((name, k) => ({ name, before: cut.before[at * 3 + k], after: cut.after[at * 3 + k] })) : []), [cut, at])
  return (
    <section className="lab-magnifier" aria-label="Magnifier">
      <div className="lab-pixel-pair">
        <Pixels name="Before" values={cut?.before} other={cut?.after} at={at} onPick={(x, y) => go(cut.x + x, cut.y + y)} />
        <Pixels name="After" values={cut?.after} other={cut?.before} at={at} onPick={(x, y) => go(cut.x + x, cut.y + y)} />
      </div>
      <div className="lab-stack">
        <div className="lab-inline">
          <label className="lab-field is-short"><span>Column</span><input type="number" min={0} max={item.width - 1} value={spot.x} onChange={(e) => go(Number(e.target.value), spot.y)} /></label>
          <label className="lab-field is-short"><span>Row</span><input type="number" min={0} max={item.height - 1} value={spot.y} onChange={(e) => go(spot.x, Number(e.target.value))} /></label>
          {hasNext ? <button type="button" className="lab-btn" onClick={next}><Glyph name="target" />Next changed pixel</button> : null}
        </div>
        <table className="lab-table lab-bit-table" aria-label={`The pixel in column ${count(spot.x)}, row ${count(spot.y)}`}>
          <thead><tr><th scope="col">This pixel</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}><th scope="row">{r.name}</th><td><b>{r.before}</b><Bits value={r.before} compare={r.before} /></td><td className={r.before !== r.after ? 'is-changed' : ''}><b>{r.after}</b><Bits value={r.after} compare={r.before} /></td></tr>
            ))}
          </tbody>
        </table>
        <p className="lab-muted">{item.method === 'robust' ? 'This method changes the brightness of whole blocks a little, so many bits differ.' : 'The message is in the last bit of each number. Marked pixels are the ones that had to change; the others already ended in the right bit.'}</p>
      </div>
    </section>
  )
}
