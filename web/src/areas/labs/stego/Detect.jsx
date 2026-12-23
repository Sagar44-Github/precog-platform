// Who notices? Six tests on the picture before and after, how much it takes until they notice, and how often they are right.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { LineChart } from '../charts.jsx'
import { Choice, FileDrop, Intro, Problem, ScrollBox, useBlobUrl, useTask } from '../parts.jsx'
import { Level, NextLink, useBench, useSizeNote } from './bench.jsx'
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

function Report({ name, src, report }) {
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

function Picture() {
  const { item } = useBench()
  const note = useSizeNote()
  const [file, setFile] = useState(null)
  const [reports, setReports] = useState({})
  const task = useTask()
  const own = useBlobUrl(file)
  const { run } = task
  const id = item?.kind === 'picture' ? item.id : null

  useEffect(() => {
    if (!id && !file) return
    setReports({})
    run('inspect', async () => {
      if (file) { const report = await api.stegoInspect({ carrier: file }); setReports({ own: report }); return }
      const [before, after] = await Promise.all(['before', 'after'].map((side) => api.stegoInspect({ result: id, side })))
      setReports({ before, after })
    })
  }, [id, file, run])

  const columns = file ? [['own', file.name, own]] : id ? [['before', 'Before', api.stegoViewUrl(id, 'before', 800)], ['after', 'After', api.stegoViewUrl(id, 'after', 800)]] : []
  const quote = (reports.after || reports.own)?.checks.reading
  return (
    <section className="lab-section">
      <Intro title="Who notices?">Six tests look at the picture without knowing the original. Red shows where the hidden data probably is. Very busy places cannot be judged.</Intro>
      <div className="lab-row is-between">
        <FileDrop compact label={file ? 'Check another picture' : 'Check your own picture'} note={note} accept="image/*" onFile={setFile} disabled={Boolean(task.busy)} />
        {file ? <button type="button" className="lab-btn" onClick={() => setFile(null)}>Back to the picture from this lab</button> : null}
      </div>
      <Problem>{task.error}</Problem>
      <div className={`lab-reports${file ? ' is-one' : ''}`}>{columns.map(([key, name, src]) => <Report key={key} name={name} src={src} report={reports[key]} />)}</div>
      {quote?.text ? <p className="lab-quote is-stolen">{quote.text}</p> : null}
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
      <div className="lab-row"><NextLink to="">Hide something else</NextLink></div>
    </section>
  )
}

/** Why the oldest test sees random data and misses text: both values of a pair, how often each occurs, before and after. */
function Pairs({ data }) {
  const rows = data.pair_counts
  const even = data.rows.at(-1).pairs > 0.5
  const most = Math.max(...rows.flatMap((r) => [...r.before, ...r.after]))
  const chart = (side) => (
    <div className="lab-pairs" role="img" aria-label={rows.map((r) => `${r.values.join(' and ')}: ${r[side].map(count).join(' and ')} times`).join('; ')}>
      {rows.map((r) => <span key={r.values[0]}><i style={{ height: `${(r[side][0] / most) * 100}%` }} title={`${r.values[0]}: ${count(r[side][0])} times`} /><i style={{ height: `${(r[side][1] / most) * 100}%` }} title={`${r.values[1]}: ${count(r[side][1])} times`} /><small>{r.values.join('/')}</small></span>)}
    </div>
  )
  return (
    <div className="lab-two">
      <div className="lab-stack"><h4>Pairs of values in the clean photo</h4>{chart('before')}</div>
      <div className="lab-stack"><h4>The same pairs in the filled photo</h4>{chart('after')}</div>
      <p className="lab-muted">{even
        ? `Each pair of bars shows how often two neighbouring values occur. Hidden data with as many ones as zeros makes both bars equally high, and that is what the first test looks for.`
        : `Each pair of bars shows how often two neighbouring values occur. The first test looks for pairs of equal height. ${data.method === 'gentle' ? 'This method moves values between pairs as well, so the pairs never become equal' : `Only ${percent(data.ones_share)} of the bits in English text are ones, so the pairs stay uneven`}, and the test stays silent.`}</p>
    </div>
  )
}

function Amount() {
  const [how, setHow] = useState('text')
  const [data, setData] = useState(null)
  const task = useTask()
  const { run } = task
  useEffect(() => {
    const [method, content] = { text: ['row', 'text'], random: ['row', 'random'], scatter: ['scatter', 'random'], gentle: ['gentle', 'random'] }[how]
    let alive = true
    run('measure', async () => { const r = await api.stegoMeasure({ sample: 'tower', method, content }); if (alive) setData(r) })
    return () => { alive = false }
  }, [how, run])
  const rows = data?.rows || []
  return (
    <section className="lab-section">
      <Intro title="How much can be hidden before somebody notices?">The same photo with more and more in it. Each line is one test: 0 means it sees nothing, 1 means it is certain or thinks the picture is full.</Intro>
      <Choice legend="What is hidden" value={how} onChange={setHow} options={[['text', 'Plain text, row by row'], ['random', 'Compressed or encrypted data, row by row'], ['scatter', 'Scattered'], ['gentle', 'Scattered and disguised']]} />
      <Problem>{task.error}</Problem>
      <div className="lab-busy" data-busy={task.busy || undefined}>
        {data ? (
          <LineChart
            label="Answers of four tests as more of the picture is filled" xTitle="Share of the picture that is filled" yTitle="Answer, 0 to 1" max={1} height={320} deps={[data]} tableHead="Filled"
            x={rows.map((r) => percent(r.share))} format={(v) => (typeof v === 'number' ? v.toFixed(2) : v)}
            series={TESTS.slice(0, 4).map((t, i) => ({ id: t.id, name: t.name, slot: i + 1, values: rows.map((r) => r[t.id]) }))}
          />
        ) : <p className="lab-muted">Measuring…</p>}
        {data ? <Pairs data={data} /> : null}
      </div>
    </section>
  )
}

const PARTS = [['clean', 'Nothing hidden'], ['text', 'Plain text, row by row'], ['row', 'Encrypted data, row by row'], ['scatter', 'Scattered'], ['gentle', 'Scattered and disguised'], ['robust', 'JPEG-safe']]

function Scoreboard() {
  const [rows, setRows] = useState([])
  const [part, setPart] = useState('')
  const [error, setError] = useState('')
  const stop = useRef(false)
  const start = useCallback(async () => {
    setRows([])
    setError('')
    for (const [id, name] of PARTS) {
      if (stop.current) return
      setPart(name)
      try {
        const reply = await api.stegoScoreboard(id)
        if (stop.current) return
        setRows((old) => [...old, ...reply.rows.map((r) => ({ ...r, id, name }))])
      } catch (err) { setError(err.message); break }
    }
    setPart('')
  }, [])
  useEffect(() => { stop.current = false; return () => { stop.current = true } }, [])
  return (
    <section className="lab-section">
      <Intro title="How often are the tests right?">Twelve pictures, checked again and again with different amounts hidden in them. The first row counts false alarms: there, fewer is better.</Intro>
      <div className="lab-row"><button type="button" className="lab-btn is-primary" onClick={start} disabled={Boolean(part)}>{part ? `Checking: ${part.toLowerCase()}…` : rows.length ? 'Run it again' : 'Run the comparison'}</button><span className="lab-muted">Takes about half a minute the first time.</span></div>
      <Problem>{error}</Problem>
      {rows.length ? (
        <ScrollBox label="How often each test found something">
          <table className="lab-table lab-score">
            <thead><tr><th scope="col">Hidden</th><th scope="col">Filled</th>{TESTS.map((t) => <th key={t.id} scope="col">{t.name}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.id}-${r.fill}`} className={r.id === 'clean' ? 'is-clean' : ''}>
                  <th scope="row">{r.name}</th><td>{r.id === 'clean' ? '0%' : r.fill === null ? '30 bytes' : percent(r.fill)}</td>
                  {TESTS.map((t) => { const c = r.checks[t.id]; return <td key={t.id}><span className="lab-hits" data-good={r.id === 'clean' ? c.found === 0 : c.found === r.pictures} title={c.none ? `Could not tell for ${c.none}` : undefined}><i style={{ width: `${(c.found / r.pictures) * 100}%` }} /><b>{c.found}</b> of {r.pictures}</span></td> })}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollBox>
      ) : null}
    </section>
  )
}

export default function Detect() {
  return <><Picture /><Amount /><Scoreboard /></>
}
