// Small pieces shared by the two lab pages: the page frame, a 3D stage as a React hook, choices, facts, file drop.
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { useTheme } from '../../shared/theme-context.jsx'
import { Glyph } from '../console/range/hud/bits.jsx'
import '../console/range/tokens.css'
import './labs.css'

export const reducedMotion = () => Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

export function LabShell({ title, lead, base, sections, children }) {
  const tabs = useRef(null)
  const { pathname } = useLocation()
  useEffect(() => { // on a narrow screen the tabs scroll: keep the open one in sight
    const row = tabs.current
    const on = row?.querySelector('.is-on')
    if (on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2
  }, [pathname])
  return (
    <div className="lab-page">
      <header className="lab-head">
        <h2>{title}</h2>
        <p>{lead}</p>
        <nav className="lab-tabs" ref={tabs} aria-label={`${title} sections`}>
          {sections.map((s, i) => (
            <NavLink key={s.id} to={i ? `${base}/${s.id}` : base} end className={({ isActive }) => (isActive ? 'is-on' : undefined)}>
              <Glyph name={s.glyph} />{s.label}
            </NavLink>
          ))}
        </nav>
      </header>
      {children}
    </div>
  )
}

/** Wide content that scrolls sideways when it has to; only then does it take a place in the tab order. */
export function ScrollBox({ label, className = '', children }) {
  const ref = useRef(null)
  const [scrolls, setScrolls] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const watcher = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth + 1))
    watcher.observe(el)
    return () => watcher.disconnect()
  }, [])
  return <div ref={ref} className={`lab-scroll ${className}`} {...(scrolls ? { tabIndex: 0, role: 'group', 'aria-label': label } : {})}>{children}</div>
}

/** Title and one or two sentences at the top of a section. */
export function Intro({ title, children }) {
  return <div className="lab-intro"><h3>{title}</h3>{children ? <p>{children}</p> : null}</div>
}

/**
 * Mounts a 3D stage in the element of `ref`. `load` resolves the stage class. The stage is rebuilt when the theme
 * changes, stands still while it is scrolled out of view, and `failed` is true where WebGL is missing.
 */
export function useLabStage(load, { label } = {}) {
  const ref = useRef(null)
  const { theme } = useTheme()
  const [stage, setStage] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let scene = null
    let watcher = null
    let alive = true
    load().then((Stage) => {
      if (!alive || !ref.current) return
      scene = new Stage(ref.current, { reducedMotion: reducedMotion() })
      const canvas = scene.engine.renderer.domElement
      canvas.tabIndex = -1
      if (label) canvas.setAttribute('aria-label', label)
      scene.engine.on('contextlost', () => alive && setFailed(true))
      watcher = new IntersectionObserver(([entry]) => { scene.engine.paused = !entry.isIntersecting })
      watcher.observe(ref.current)
      window.__precogLab = scene
      setFailed(false)
      setStage(scene)
    }).catch((err) => {
      console.warn('3D stage not available:', err?.message || err)
      if (alive) setFailed(true)
    })
    return () => {
      alive = false
      watcher?.disconnect()
      if (window.__precogLab === scene) delete window.__precogLab
      scene?.dispose()
      setStage(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme])
  return { ref, stage, failed }
}

/** One running request at a time: `run('label', fn)` keeps what is busy and what went wrong. */
export function useTask() {
  const [state, setState] = useState({ busy: '', error: '' })
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = useCallback(async (label, fn) => {
    setState({ busy: label, error: '' })
    try {
      const value = await fn()
      if (alive.current) setState({ busy: '', error: '' })
      return value
    } catch (err) {
      if (alive.current) setState({ busy: '', error: err?.message || String(err) })
      return null
    }
  }, [])
  return { ...state, run }
}

export function Problem({ children }) {
  return children ? <p className="lab-problem" role="alert"><Glyph name="close" />{children}</p> : null
}

export function Verdict({ good, children }) {
  return <p className={`lab-verdict ${good ? 'is-good' : 'is-bad'}`}><Glyph name={good ? 'check' : 'close'} /><span>{children}</span></p>
}

/** rows: [term, value, isCode]. Empty values are left out, never invented. */
export function Facts({ rows, className = '' }) {
  return (
    <dl className={`lab-facts ${className}`}>
      {rows.filter((r) => r && r[1] !== null && r[1] !== undefined && r[1] !== '').map(([term, value, code]) => (
        <div key={term}><dt>{term}</dt><dd>{code ? <code>{value}</code> : value}</dd></div>
      ))}
    </dl>
  )
}

/** A row of choices built on native radio buttons, so arrow keys and screen readers work. options: [id, label, note]. */
export function Choice({ legend, options, value, onChange, className = '' }) {
  const name = useId()
  return (
    <fieldset className={`lab-choice ${className}`}>
      <legend>{legend}</legend>
      <div>
        {options.map(([id, label, note]) => (
          <label key={id} className={value === id ? 'is-on' : ''}>
            <input type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} />
            <span>{label}{note ? <small>{note}</small> : null}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Field({ label, note, children, className = '' }) {
  return <label className={`lab-field ${className}`}><span>{label}</span>{children}{note ? <small>{note}</small> : null}</label>
}

/** A switch. It turns red when on, because most switches here do harm; `calm` ones use the accent colour. */
export function Switch({ checked, onChange, children, disabled = false, calm = false }) {
  return (
    <label className={`lab-switch${calm ? ' is-calm' : ''}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden="true" /><span>{children}</span>
    </label>
  )
}

/** The numbers behind a chart, always one click away. */
export function NumbersTable({ head, rows, title = 'Show the numbers' }) {
  return (
    <details className="lab-numbers">
      <summary>{title}</summary>
      <ScrollBox label={title}>
        <table className="lab-table">
          <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{rows.map((row, i) => <tr key={i}>{row.map((cell, k) => (k ? <td key={k}>{cell}</td> : <th key={k} scope="row">{cell}</th>))}</tr>)}</tbody>
        </table>
      </ScrollBox>
    </details>
  )
}

/** Drag a file here or press to choose one. */
export function FileDrop({ label, note, accept, onFile, disabled = false, compact = false }) {
  const [over, setOver] = useState(false)
  const take = (list) => { const file = list?.[0]; if (file && !disabled) onFile(file) }
  return (
    <label
      className={`lab-drop${over ? ' is-over' : ''}${compact ? ' is-compact' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files) }}
    >
      <Glyph name="upload" size={20} />
      <span><b>{label}</b>{note ? <small>{note}</small> : null}</span>
      <input type="file" className="sr-only" accept={accept} disabled={disabled} onChange={(e) => { take(e.target.files); e.target.value = '' }} />
    </label>
  )
}

/** An object URL for a Blob, given back when it is no longer shown. */
export function useBlobUrl(blob) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (!blob) { setUrl(null); return undefined }
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url
}

export function SaveButton({ blob, name, children }) {
  const url = useBlobUrl(blob)
  return url ? <a className="lab-btn" href={url} download={name}><Glyph name="load" />{children}</a> : null
}
