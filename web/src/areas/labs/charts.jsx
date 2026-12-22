// Charts of the lab pages. Colours are the shared, checked series colours (--series-1 to --series-5 in theme.css), always
// given to the same thing. Every chart has a legend or names and its numbers as a table.
import { useTheme } from '../../shared/theme-context.jsx'
import { ChartCanvas } from '../console/range/hud/bits.jsx'
import { NumbersTable } from './parts.jsx'

const axisNumber = (n) => (n >= 1e9 ? `${n / 1e9} billion` : n >= 1e6 ? `${n / 1e6} million` : n.toLocaleString('en'))

/** series: [{ id, name, slot (1 to 5), values }]; `x` holds the labels. */
export function LineChart({ label, x, series, xTitle, yTitle, height = 280, max, format = (v) => v, deps = [], tableHead }) {
  const { theme } = useTheme()
  return (
    <figure className="lab-chart">
      <ChartCanvas label={label} height={height} fontSize={12} deps={[theme, ...deps]} build={(t) => ({
        type: 'line',
        data: {
          labels: x,
          datasets: series.map((s) => ({ label: s.name, data: s.values, borderColor: t.series[s.slot - 1], backgroundColor: t.series[s.slot - 1], borderWidth: 2, borderJoinStyle: 'round', borderCapStyle: 'round', pointRadius: 4, pointHoverRadius: 6, pointBorderColor: t.surface, pointBorderWidth: 2 })),
        },
        options: {
          interaction: { mode: 'index', intersect: false },
          scales: { x: { grid: { display: false }, title: { text: xTitle } }, y: { beginAtZero: true, max, title: { text: yTitle }, ticks: { callback: (v) => format(v) } } },
          plugins: {
            legend: { display: series.length > 1, position: 'top', align: 'start', labels: { color: t.text, usePointStyle: true, pointStyle: 'circle', boxHeight: 8, padding: 16, font: { family: t.ui, size: 13 } } },
            tooltip: { backgroundColor: t.surface, titleColor: t.text, bodyColor: t.text, borderColor: t.grid, borderWidth: 1, padding: 10, usePointStyle: true, callbacks: { label: (c) => ` ${c.dataset.label}: ${format(c.parsed.y)}` } },
          },
        },
      })} />
      <NumbersTable head={[tableHead || xTitle, ...series.map((s) => s.name)]} rows={x.map((label2, i) => [label2, ...series.map((s) => (s.values[i] === null ? 'not measured' : format(s.values[i])))])} />
    </figure>
  )
}

/**
 * Two values per row on one logarithmic line, for numbers that are thousands of times apart. The position tells the
 * size (a bar would need a zero, which a logarithmic scale does not have). rows: [{ id, name, note, a, b }].
 */
export function LogDots({ label, rows, names, min = 1, max, ticks }) {
  const place = (v) => `${Math.min(100, Math.max(0, (Math.log10(v / min) / Math.log10(max / min)) * 100))}%`
  return (
    <figure className="lab-dots" aria-label={label}>
      <div className="lab-dots-grid">
        <div className="lab-dots-row is-head"><span /><span /><span><i className="is-a" />{names[0]}</span><span><i className="is-b" />{names[1]}</span></div>
        {rows.map((r) => (
          <div className="lab-dots-row" key={r.id}>
            <span className="lab-dots-name"><b>{r.name}</b><small>{r.note}</small></span>
            <span className="lab-dots-track">
              {ticks.map((t) => <i key={t} className="is-tick" style={{ left: place(t) }} />)}
              {r.a && r.b ? <i className="is-line" style={{ left: place(Math.min(r.a, r.b)), right: `calc(100% - ${place(Math.max(r.a, r.b))})` }} /> : null}
              {r.a ? <i className="is-a" style={{ left: place(r.a) }} title={`${names[0]}: ${r.aText}`} /> : null}
              {r.b ? <i className="is-b" style={{ left: place(r.b) }} title={`${names[1]}: ${r.bText}`} /> : null}
            </span>
            <span className="lab-dots-value">{r.aText}</span>
            <span className="lab-dots-value">{r.bText}</span>
          </div>
        ))}
        <div className="lab-dots-row is-axis" aria-hidden="true">
          <span />
          <span className="lab-dots-track">{ticks.map((t) => <b key={t} style={{ left: place(t) }}>{axisNumber(t)}</b>)}</span>
        </div>
      </div>
    </figure>
  )
}
