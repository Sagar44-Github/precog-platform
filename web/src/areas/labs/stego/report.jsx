// What the detectors say about a picture: the verdict with the places marked, and the table of all six tests.
import { ScrollBox } from '../parts.jsx'
import { Level } from './bench.jsx'
import { answerText, count, percent, TESTS } from './logic.js'

const VERDICTS = { found: 'Something is hidden here', unsure: 'Suspicious, but not certain', clear: 'Nothing suspicious' }

/** Where the hidden data sits, as red over grey: the exact rows when it could be read, else the estimate for each part. */
function HeatMap({ src, report, name }) {
  const { level, estimate, checks } = report
  if (level === 'clear') return <span className="lab-heat"><img src={src} alt={name} /></span>
  if (estimate?.exact && checks.reading.order.startsWith('row by row')) return <span className="lab-heat"><img src={src} alt={name} /><b style={{ height: `${Math.min(100, estimate.share * 100)}%` }} title={`the first ${count(estimate.bytes)} bytes, row by row`} /></span>
  return (
    <span className="lab-heat">
      <img src={src} alt={name} />
      <span aria-hidden="true" style={{ gridTemplateColumns: `repeat(${report.where[0].length}, 1fr)` }}>
        {report.where.flatMap((row, r) => row.map((v, c) => <i key={`${r}-${c}`} style={{ opacity: v > 0.08 ? 0.25 + v * 0.6 : 0 }} title={v === null ? 'flat, or too busy to tell' : `about ${percent(v)} filled`} />))}
      </span>
    </span>
  )
}

function sizeText({ level, estimate }) {
  if (!estimate) return level === 'found' ? 'Found by its pattern, which does not tell the size.' : ''
  const share = percent(estimate.share)
  return estimate.exact ? `${count(estimate.bytes)} bytes, ${share} of the picture. It could be read, so this is exact.` : `Best guess: about ${count(estimate.bytes)} bytes, ${share} of the picture.`
}

export function Report({ name, src, report }) {
  return (
    <div className="lab-stack">
      {report ? <HeatMap src={src} report={report} name={name} /> : <span className="lab-heat"><img src={src} alt={name} /></span>}
      <h4>{name}</h4>
      {report
        ? <Level level={report.level} word={VERDICTS[report.level]} detail={sizeText(report)} />
        : <p className="lab-muted">Checking…</p>}
    </div>
  )
}

/** columns: [key, name]; reports: { key: report }. */
export function Checks({ columns, reports }) {
  return (
    <ScrollBox label="What each test says">
      <table className="lab-table lab-checks">
        <thead><tr><th scope="col">Test</th>{columns.map(([key, name]) => <th key={key} scope="col">{name}</th>)}</tr></thead>
        <tbody>
          {TESTS.map((t) => (
            <tr key={t.id}>
              <th scope="row">{t.name}<small>{t.text}</small></th>
              {columns.map(([key]) => { const a = reports[key]?.checks[t.id]; return <td key={key}>{a ? <Level level={a.level} detail={answerText(t.id, a)} /> : '…'}</td> })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  )
}
