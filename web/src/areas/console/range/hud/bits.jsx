// Small shared HUD pieces: line-art glyphs (currentColor), KaTeX equations, theme-aware Chart.js charts.
import { useEffect, useMemo, useRef } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { BarController, BarElement, CategoryScale, Chart, Filler, Legend, LinearScale, LineController, LineElement, LogarithmicScale, PointElement, ScatterController, Tooltip } from 'chart.js'

Chart.register(BarController, BarElement, CategoryScale, Filler, Legend, LinearScale, LineController, LineElement, LogarithmicScale, PointElement, ScatterController, Tooltip)

const PATHS = {
  door: 'M5 21V3h11v18M5 21h14M13 12h.01',
  radar: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 12l6-6M12 12m-4 0a4 4 0 1 0 8 0',
  key: 'M14 10a4 4 0 1 1-1.2-2.8L21 15v3h-3v-2h-2v-2h-2',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  arrow: 'M4 17l6-6 4 4 6-8M14 7h6v6',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  anchor: 'M12 8v13M5 12a7 7 0 0 0 14 0M12 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M8 12H5M19 12h-3',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9h.01',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  twin: 'M7 4h6v10H7zM11 10h6v10h-6',
  scissors: 'M6 6m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 18m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M8.5 7.5L20 19M8.5 16.5L20 5',
  dome: 'M3 18a9 9 0 0 1 18 0zM3 18h18M8 18a4 4 0 0 1 8 0',
  cycle: 'M20 12a8 8 0 0 1-14 5M4 12a8 8 0 0 1 14-5M18 3v4h-4M6 21v-4h4',
  patch: 'M4 12l8-8 8 8-8 8zM9 12h6M12 9v6',
  hologram: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  step: 'M5 4l10 8-10 8zM17 4h2v16h-2z',
  camera: 'M4 7h4l2-3h4l2 3h4v12H4zM12 13m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0',
  save: 'M5 3h11l3 3v15H5zM8 3v5h8M8 21v-7h8v7',
  load: 'M4 20h16M12 4v12M7 11l5 5 5-5',
  reset: 'M4 4v6h6M20 12a8 8 0 1 1-2.3-5.7L20 9',
  help: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01',
  close: 'M6 6l12 12M18 6L6 18',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  topdown: 'M12 2v7M9 6l3 3 3-3M4 13h16v8H4zM9 13v8M15 13v8',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  exit: 'M10 4H4v16h6M14 8l4 4-4 4M18 12H9',
  spark: 'M12 2v6M12 16v6M2 12h6M16 12h6M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19',
  guide: 'M4 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H4zM20 5h-5a3 3 0 0 0-3 3',
  target: 'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0M12 12h.01',
  check: 'M4 12l5 5L20 6',
  expand: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M4 4l6 6M20 4l-6 6M20 20l-6-6M4 20l6-6',
  shrink: 'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5M4 4l5 5M20 4l-5 5M20 20l-5-5M4 20l5-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  panelRight: 'M3 4h18v16H3zM15 4v16',
  panelBottom: 'M3 4h18v16H3zM3 15h18',
  panelLeft: 'M3 4h18v16H3zM9 4v16',
  pin: 'M12 17v5M8 3h8l-1 6 3 4H6l3-4z',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  sides: 'M9 7l-5 5 5 5M15 7l5 5-5 5',
  sound: 'M4 10v4h4l5 4V6l-5 4zM16.5 9.5a4 4 0 0 1 0 5M19 7a8 8 0 0 1 0 10',
  chain: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
}

export function Glyph({ name, size = 16, title }) {
  return (
    <svg className="rng-glyph" width={size} height={size} viewBox="0 0 24 24" aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {title ? <title>{title}</title> : null}
      <path d={PATHS[name] || PATHS.spark} />
    </svg>
  )
}

export function Tex({ children, display = true, label }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(String(children || ''), { throwOnError: false, displayMode: display, strict: 'ignore', trust: false })
    } catch {
      return ''
    }
  }, [children, display])
  return <span role="math" className={display ? 'rng-tex rng-tex-block' : 'rng-tex'} aria-label={label || String(children)} dangerouslySetInnerHTML={{ __html: html }} />
}

export function cssVar(name, el = document.documentElement) {
  return getComputedStyle(el).getPropertyValue(name).trim()
}

/** Chart.js canvas whose colours come from CSS tokens. `build(tokens)` returns a Chart.js config. */
export function ChartCanvas({ build, deps = [], height = 160, label, fontSize = 10 }) {
  const ref = useRef(null)
  const chartRef = useRef(null)
  useEffect(() => {
    if (!ref.current) return undefined
    const tokens = {
      text: cssVar('--range-hud-text'), muted: cssVar('--range-hud-muted'), grid: cssVar('--range-hud-border'),
      happened: cssVar('--range-happened'), predicted: cssVar('--range-predicted'), defended: cssVar('--range-defended'),
      encrypted: cssVar('--range-encrypted'), conduit: cssVar('--range-conduit'), detected: cssVar('--range-detected'),
      font: cssVar('--font-mono') || 'monospace', ui: cssVar('--font-ui') || 'sans-serif', surface: cssVar('--surface'),
      series: [1, 2, 3, 4, 5].map((n) => cssVar(`--series-${n}`)),
    }
    const config = build(tokens)
    if (!config) return undefined
    config.options = {
      responsive: true, maintainAspectRatio: false, animation: { duration: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 300 },
      ...config.options,
      plugins: { legend: { labels: { color: tokens.muted, font: { family: tokens.font, size: fontSize }, boxWidth: 10 } }, ...(config.options?.plugins || {}) },
    }
    for (const axis of Object.values(config.options.scales || {})) {
      axis.ticks = { color: tokens.muted, font: { family: tokens.font, size: fontSize }, ...(axis.ticks || {}) }
      axis.grid = { color: tokens.grid, ...(axis.grid || {}) }
      if (axis.title) axis.title = { color: tokens.muted, font: { family: tokens.font, size: fontSize }, display: true, ...axis.title }
    }
    chartRef.current = new Chart(ref.current, config)
    return () => { chartRef.current?.destroy(); chartRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return <div className="rng-chart" style={{ height }}><canvas ref={ref} role="img" aria-label={label} /></div>
}

export function fmt(value, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  if (typeof value !== 'number') return String(value)
  if (Math.abs(value) >= 1000) return value.toLocaleString(undefined, { maximumFractionDigits: 0 })
  return value.toFixed(digits)
}

export function pct(value, digits = 0) {
  if (value === null || value === undefined) return '—'
  return `${(value * 100).toFixed(digits)}%`
}

export function hexGroups(hex, group = 8) {
  return String(hex || '').match(new RegExp(`.{1,${group}}`, 'g'))?.join(' ') || ''
}

export function download(name, text, type = 'application/json') {
  const blob = text instanceof Blob ? text : new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
