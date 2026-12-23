// Small shared HUD pieces: KaTeX equations and theme-aware Chart.js charts. The glyphs live in glyph.jsx, so a page that
// needs only those (the landing page) does not load the two libraries.
import { useEffect, useMemo, useRef } from 'react'
import katex from 'katex'
import 'katex/dist/katex.min.css'
import { BarController, BarElement, CategoryScale, Chart, Filler, Legend, LinearScale, LineController, LineElement, LogarithmicScale, PointElement, ScatterController, Tooltip } from 'chart.js'
import { cssVar } from './glyph.jsx'

Chart.register(BarController, BarElement, CategoryScale, Filler, Legend, LinearScale, LineController, LineElement, LogarithmicScale, PointElement, ScatterController, Tooltip)

export { cssVar, Glyph } from './glyph.jsx'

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
