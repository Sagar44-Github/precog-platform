// For a report: the quality measures with their formulas, the eight bit planes, and quality against how full the picture is.
import { useEffect, useState } from 'react'
import { api } from '../../../shared/api.js'
import { download, Glyph, Tex } from '../../console/range/hud/bits.jsx'
import { LineChart } from '../charts.jsx'
import { Choice, Facts, Intro, Problem, useTask } from '../parts.jsx'
import { useBench } from './bench.jsx'
import { count, csv, latexTable, METHOD_NAMES, percent } from './logic.js'

const PLANE_NOTES = { 7: 'decides if a colour is dark or bright', 0: 'looks like noise: the hiding place' }

function Quality({ item }) {
  const q = item.quality
  const sci = (v) => (v !== 0 && v < 0.001 ? v.toExponential(2).replace(/e([+-])(\d+)/, (_, s, d) => `\\cdot 10^{${s === '-' ? '-' : ''}${d}}`) : String(Number(v.toFixed(6))))
  return (
    <section className="lab-section">
      <Intro title="How good is the picture still?">Measured on the picture that is open in this lab: {METHOD_NAMES[item.method].toLowerCase()}, {count(item.packed_bytes)} bytes in {item.width} by {item.height} pixels.</Intro>
      <div className="lab-equations">
        <div><h4>Mean squared error</h4><Tex label="Mean squared error: the average of the squared differences">{'\\mathrm{MSE}=\\frac{1}{N}\\sum_{i=1}^{N}(x_i-y_i)^2'}</Tex><Tex label={`Mean squared error is ${q.mse}`}>{`\\mathrm{MSE}=${sci(q.mse)},\\quad N=${item.width}\\cdot${item.height}\\cdot 3`}</Tex></div>
        <div><h4>Peak signal-to-noise ratio</h4><Tex label="Peak signal-to-noise ratio: ten times the logarithm of 255 squared over the error">{'\\mathrm{PSNR}=10\\log_{10}\\frac{255^2}{\\mathrm{MSE}}'}</Tex><Tex label={q.psnr_db === null ? 'The pictures are identical' : `PSNR is ${q.psnr_db} decibels`}>{q.psnr_db === null ? '\\mathrm{PSNR}=\\infty' : `\\mathrm{PSNR}=${q.psnr_db}\\ \\mathrm{dB}`}</Tex></div>
        <div><h4>Structural similarity</h4><Tex label="Structural similarity compares brightness, contrast and structure">{'\\mathrm{SSIM}=\\frac{(2\\mu_x\\mu_y+c_1)(2\\sigma_{xy}+c_2)}{(\\mu_x^2+\\mu_y^2+c_1)(\\sigma_x^2+\\sigma_y^2+c_2)}'}</Tex><Tex label={`Structural similarity is ${q.ssim} of 1`}>{`\\mathrm{SSIM}=${q.ssim}`}</Tex></div>
        <div><h4>Chi-square test on pairs of values</h4><Tex label="Chi-square: compares how often the two values of each pair occur">{'\\chi^2=\\sum_{k}\\frac{(n_{2k}-n_{2k+1})^2}{2\\,(n_{2k}+n_{2k+1})}'}</Tex><Tex label={`Score ${item.old_test.before.score} before and ${item.old_test.after.score} after`}>{`p_{\\mathrm{before}}=${item.old_test.before.score.toFixed(3)},\\quad p_{\\mathrm{after}}=${item.old_test.after.score.toFixed(3)}`}</Tex></div>
      </div>
      <Facts className="is-wide" rows={[
        ['Values that changed', `${count(q.changed_values)}, ${percent(q.changed_share)}`],
        ['Pixels that changed', count(q.changed_pixels)],
        ['Largest change', String(q.largest_change)],
        ['Room used', `${count(item.packed_bytes)} of ${count(item.room)} bytes`],
        item.tile ? ['Copies of the message', `${item.tile.repeats} tiles of ${item.tile.pixels} pixels`] : null,
      ]} />
    </section>
  )
}

function Planes({ item }) {
  const [side, setSide] = useState('after')
  return (
    <section className="lab-section">
      <Intro title="The eight bits of every colour, one picture each">Bit 7 carries most of the picture, bit 0 almost nothing. That is why the message goes into bit 0.</Intro>
      <Choice legend="Picture" value={side} onChange={setSide} options={[['before', 'Before'], ['after', 'After']]} />
      <div className="lab-planes">
        {[7, 6, 5, 4, 3, 2, 1, 0].map((n) => <figure key={n}><img src={api.stegoViewUrl(item.id, `plane-${n}-${side}`, 480)} alt={`Bit ${n} of every colour value`} loading="lazy" /><figcaption><b>Bit {n}</b>{PLANE_NOTES[n] ? <small>{PLANE_NOTES[n]}</small> : null}</figcaption></figure>)}
      </div>
    </section>
  )
}

function Sweep() {
  const [method, setMethod] = useState('row')
  const [data, setData] = useState(null)
  const task = useTask()
  const { run } = task
  useEffect(() => {
    let alive = true
    run('measure', async () => { const r = await api.stegoMeasure({ sample: 'tower', method, content: 'random' }); if (alive) setData(r) })
    return () => { alive = false }
  }, [method, run])
  const rows = (data?.rows || []).slice(1)
  const head = ['Bytes', 'Filled', 'MSE', 'PSNR (dB)', 'SSIM', 'Values changed', 'Pairs', 'RS', 'Sample pairs', 'JPEG past']
  const cells = rows.map((r) => [r.bytes, percent(r.share), r.mse, r.psnr_db, r.ssim, percent(r.changed_share), r.pairs, r.rs ?? '', r.sample ?? '', r.past ?? ''])
  return (
    <section className="lab-section">
      <Intro title="Quality against how much is hidden">The same photo again and again, with more in it each time. Above 40 dB, people cannot tell the two pictures apart.</Intro>
      <Choice legend="Method" value={method} onChange={setMethod} options={Object.entries(METHOD_NAMES)} />
      <Problem>{task.error}</Problem>
      <div className="lab-busy" data-busy={task.busy || undefined}>
        {rows.length ? (
          <LineChart label="Picture quality as more is hidden" xTitle="Bytes hidden" yTitle="PSNR in dB, higher is better" height={300} deps={[data]} x={rows.map((r) => count(r.bytes))} format={(v) => (typeof v === 'number' ? v.toFixed(1) : v)} series={[{ id: 'psnr', name: 'PSNR (dB)', slot: 1, values: rows.map((r) => r.psnr_db) }]} />
        ) : <p className="lab-muted">Measuring…</p>}
      </div>
      {rows.length ? (
        <div className="lab-row">
          <button type="button" className="lab-btn" onClick={() => download(`precog-stego-${method}.csv`, csv([head, ...cells]), 'text/csv')}><Glyph name="load" />Save as CSV</button>
          <button type="button" className="lab-btn" onClick={() => download(`precog-stego-${method}.tex`, latexTable(head, cells, `Hiding data in a photo (${METHOD_NAMES[method].toLowerCase()}), ${data.width} by ${data.height} pixels`), 'text/plain')}><Glyph name="load" />Save as LaTeX table</button>
        </div>
      ) : null}
    </section>
  )
}

export default function Numbers() {
  const { item, error } = useBench()
  return (
    <>
      <Problem>{error}</Problem>
      {item?.kind === 'picture' ? <><Quality item={item} /><Planes item={item} /></> : <p className="lab-muted">Hiding the example message…</p>}
      <Sweep />
    </>
  )
}
