// Stego Lab HUD panel. Talks to /api/x/lab/stego/* and drives the 3D StegoStage.
import { useEffect, useState } from 'react'
import { api, ApiError } from '../../../../shared/api.js'
import { ChartCanvas, download, fmt, Glyph, Tex } from '../hud/bits.jsx'
import { sweepCsv } from '../logic/exporters.js'
import { LiveChannelCard } from '../../../labs/crypto/LiveChannel.jsx'

export default function StegoPanel({ stage, onToast, active, onEmbed, command }) {
  const [cover, setCover] = useState('city')
  const [size, setSize] = useState(128)
  const [message, setMessage] = useState('Q3 payroll export: 1,284 rows, routing 0291-7731')
  const [mode, setMode] = useState('sealed')
  const [passphrase, setPassphrase] = useState('orchid-lantern')
  const [file, setFile] = useState(null)
  const [embed, setEmbed] = useState(null)
  const [extract, setExtract] = useState(null)
  const [overflow, setOverflow] = useState(null)
  const [sweep, setSweep] = useState(null)
  const [plane, setPlane] = useState(0)
  const [busy, setBusy] = useState('')

  async function run(label, fn) {
    setBusy(label)
    try {
      return await fn()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'over_capacity') {
        setOverflow({ message: err.message, details: err.details })
        onToast?.('Over capacity: the server refused to embed.', 'warn')
      } else {
        onToast?.(err.message || String(err), 'error')
      }
      return null
    } finally {
      setBusy('')
    }
  }

  const doEmbed = (text = message) => run('embed', async () => {
    const fields = { message: text, mode, passphrase: mode === 'sealed' ? passphrase : undefined }
    const result = file ? await api.stegoEmbedUpload(file, fields) : await api.stegoEmbed({ cover, size: Number(size), ...fields })
    setEmbed(result)
    onEmbed?.(result)
    setExtract(null)
    setOverflow(null)
    await stage?.setEmbed(result)
    stage?.setPlane(plane)
    return result
  })

  useEffect(() => {
    if (command?.id === 'embed') doEmbed()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n])

  const doExtract = (wrong = false) => embed && run(wrong ? 'wrong' : 'extract', async () => {
    const result = await api.stegoExtract({ stego_id: embed.stego_id, passphrase: wrong ? `${passphrase}-wrong` : passphrase, mode: embed.mode })
    setExtract({ ...result, wrong })
    stage?.extract(result)
  })

  const doOverflow = () => run('overflow', async () => {
    const capacity = embed?.capacity?.bytes || 6000
    const huge = 'X'.repeat(Math.min(6000, capacity + 64))
    await api.stegoEmbed({ cover, size: 64, message: huge, mode: 'plain' })
  })

  const doSweep = () => run('sweep', async () => {
    const result = await api.stegoSweep({ cover, size: Number(size), steps: 10 })
    setSweep(result)
  })

  const m = embed?.metrics
  const det = embed?.detection
  return (
    <div className="rng-panel" data-panel="stego" hidden={!active}>
      <header className="rng-panel-head">
        <h2><Glyph name="image" /> Stego Lab</h2>
        <p>Real LSB-1 embedding (<code>graph_channel/lsb.py</code>) and the DETECT chi-square steganalysis (<code>detect_events/stego.py</code>). Sealed mode encrypts the payload with AES-256-GCM first.</p>
      </header>
      {active ? <LiveChannelCard images /> : null}
      <div className="rng-form">
        <div className="rng-row">
          <label>Cover<select value={cover} onChange={(e) => setCover(e.target.value)} disabled={Boolean(file)}><option value="city">city (detail)</option><option value="terrain">terrain</option><option value="gradient">gradient (smooth)</option><option value="noise">noise</option></select></label>
          <label>Size<select value={size} onChange={(e) => setSize(e.target.value)} disabled={Boolean(file)}>{[64, 96, 128, 160, 192].map((s) => <option key={s} value={s}>{s}×{s}</option>)}</select></label>
        </div>
        <label>Or upload a PNG (≤ 256×256)<input type="file" accept="image/png" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
        <label>Hidden message<textarea rows={2} value={message} maxLength={6000} onChange={(e) => setMessage(e.target.value)} /></label>
        <div className="rng-row">
          <label>Mode<select value={mode} onChange={(e) => setMode(e.target.value)}><option value="sealed">sealed (AES-GCM)</option><option value="plain">plain</option></select></label>
          {mode === 'sealed' ? <label>Passphrase<input value={passphrase} minLength={4} maxLength={128} onChange={(e) => setPassphrase(e.target.value)} /></label> : null}
        </div>
        <div className="rng-buttons">
          <button type="button" className="rng-btn primary" onClick={() => doEmbed()} disabled={Boolean(busy) || !message}>{busy === 'embed' ? 'Embedding…' : 'Embed'}</button>
          <button type="button" className="rng-btn" onClick={() => doExtract(false)} disabled={!embed || Boolean(busy)}>Extract</button>
          <button type="button" className="rng-btn danger" onClick={() => doExtract(true)} disabled={!embed || embed.mode !== 'sealed' || Boolean(busy)}>Wrong key</button>
          <button type="button" className="rng-btn" onClick={doOverflow} disabled={Boolean(busy)}>Over capacity</button>
          <button type="button" className="rng-btn" onClick={doSweep} disabled={Boolean(busy)}>{busy === 'sweep' ? 'Sweeping…' : 'Capacity sweep'}</button>
        </div>
      </div>
      {overflow ? (
        <section className="rng-section">
          <h3 className="rng-bad">Refused: over capacity</h3>
          <p>{overflow.message}</p>
          {overflow.details ? (
            <dl className="rng-kv">
              <dt>Payload</dt><dd>{overflow.details.payload_bytes} bytes (+{overflow.details.header_bytes} header)</dd>
              <dt>Capacity</dt><dd>{overflow.details.capacity_bytes} bytes</dd>
              <dt>Bits needed / available</dt><dd>{overflow.details.bits_needed} / {overflow.details.bits_available}</dd>
              <dt>Overflow</dt><dd>{overflow.details.overflow_bytes} bytes</dd>
            </dl>
          ) : null}
        </section>
      ) : null}
      {embed ? (
        <>
          <section className="rng-section">
            <h3>Images <small>{embed.width}×{embed.height} · {embed.payload_bytes} payload bytes</small></h3>
            <div className="rng-images">
              {[['Cover', embed.cover_png], ['Stego', embed.stego_png], ['Changed pixels', embed.mask_png], ['LSB plane (stego)', embed.lsb_plane_png?.stego]].map(([name, b64]) => (
                <figure key={name}><img src={`data:image/png;base64,${b64}`} alt={`${name} image`} /><figcaption>{name}</figcaption></figure>
              ))}
            </div>
            <div className="rng-capacity" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(embed.capacity.utilisation * 100)} aria-label="Capacity used">
              <i style={{ inlineSize: `${Math.min(100, embed.capacity.utilisation * 100)}%` }} />
              <span>{embed.capacity.used_bytes} / {embed.capacity.bytes} bytes ({fmt(embed.capacity.utilisation * 100, 1)}%)</span>
            </div>
          </section>
          <section className="rng-section">
            <h3>Quality</h3>
            <div className="rng-metrics">
              <div><b>{fmt(m.mse, 5)}</b><span>MSE</span></div>
              <div><b>{m.psnr_db === null ? '∞' : fmt(m.psnr_db, 2)}</b><span>PSNR dB</span></div>
              <div><b>{fmt(m.ssim, 5)}</b><span>SSIM</span></div>
              <div><b>{m.max_abs_diff}</b><span>max |Δ|</span></div>
              <div><b>{fmt(m.changed_pixels_pct, 2)}%</b><span>pixels changed</span></div>
            </div>
            {(embed.equations || []).map((e) => <div key={e.id} className="rng-eq"><h4>{e.title}</h4><Tex>{e.symbolic}</Tex><Tex>{e.numeric}</Tex></div>)}
          </section>
          <section className="rng-section">
            <h3>Steganalysis <small>{det.detector}</small></h3>
            <table className="rng-table">
              <thead><tr><th></th><th>χ²</th><th>p</th><th>verdict (p ≥ {det.stego.threshold})</th></tr></thead>
              <tbody>
                <tr><td>Cover</td><td>{fmt(det.cover.chi_square, 2)}</td><td>{fmt(det.cover.p_value, 4)}</td><td className={det.cover.suspicious ? 'rng-bad' : 'rng-good'}>{det.cover.suspicious ? 'suspicious' : 'clean'}</td></tr>
                <tr><td>Stego</td><td>{fmt(det.stego.chi_square, 2)}</td><td>{fmt(det.stego.p_value, 4)}</td><td className={det.stego.suspicious ? 'rng-bad' : 'rng-good'}>{det.stego.suspicious ? 'suspicious' : 'clean'}</td></tr>
              </tbody>
            </table>
            <p className="rng-muted">Payload entropy {fmt(det.payload_entropy, 3)} bits/byte. LSB embedding equalises pairs of values (2k, 2k+1), which pushes the chi-square p-value up.</p>
          </section>
          <section className="rng-section">
            <h3>Bit-planes <small>3D volume: plane {plane}</small></h3>
            <input type="range" min={0} max={7} value={plane} onChange={(e) => { const k = Number(e.target.value); setPlane(k); stage?.setPlane(k) }} aria-label="Bit-plane" />
            <table className="rng-table">
              <thead><tr><th>plane</th><th>bits changed</th><th>ones (R/G/B) cover → stego</th></tr></thead>
              <tbody>{embed.bit_planes.map((b) => <tr key={b.plane} className={b.plane === plane ? 'is-active' : ''}><td>{b.plane}</td><td>{b.changed_bits}</td><td>{b.cover_ones.map((v) => fmt(v, 3)).join(' / ')} → {b.stego_ones.map((v) => fmt(v, 3)).join(' / ')}</td></tr>)}</tbody>
            </table>
          </section>
          <section className="rng-section">
            <h3>Histogram <small>red channel, values 0–255</small></h3>
            <ChartCanvas label="Red channel histogram, cover versus stego" deps={[embed.stego_id]} height={140} build={(t) => ({
              type: 'line',
              data: { labels: embed.histograms.cover[0].map((_, i) => i), datasets: [
                { label: 'cover', data: embed.histograms.cover[0], borderColor: t.conduit, pointRadius: 0, borderWidth: 1 },
                { label: 'stego', data: embed.histograms.stego[0], borderColor: t.happened, pointRadius: 0, borderWidth: 1 },
              ] },
              options: { scales: { x: { ticks: { maxTicksLimit: 9 }, title: { text: 'value' } }, y: { title: { text: 'pixels' } } } },
            })} />
          </section>
          {extract ? (
            <section className="rng-section">
              <h3 className={extract.ok ? 'rng-good' : 'rng-bad'}>{extract.ok ? 'Extracted' : `Rejected at ${extract.stage}`}{extract.wrong ? ' (wrong passphrase)' : ''}</h3>
              {extract.ok ? <p>Message: <code>{extract.message}</code> {extract.matches_original ? '· matches the original' : ''}</p> : <p>{extract.error}</p>}
              <ol className="rng-steps">{(extract.steps || []).map((s, i) => <li key={i} className={s.ok === false ? 'rng-bad' : ''}><b>{s.step}</b> {s.bytes ? <code>{s.bytes}</code> : null}{s.found ? <> found <code>{s.found}</code> expected <code>{s.expected}</code></> : null}{s.error ? ` ${s.error}` : ''}</li>)}</ol>
            </section>
          ) : null}
          <button type="button" className="rng-btn" onClick={() => download(`precog-stego-${embed.stego_id}.json`, JSON.stringify({ ...embed, cover_png: undefined, stego_png: undefined, mask_png: undefined, lsb_plane_png: undefined, extract }, null, 2))}>Export metrics JSON</button>
        </>
      ) : null}
      {sweep ? (
        <section className="rng-section">
          <h3>Capacity sweep <small>{sweep.capacity_bytes} bytes capacity · {sweep.payload}</small></h3>
          <ChartCanvas label="PSNR and chi-square p against capacity used" deps={[sweep.timing_ms, sweep.rows.length]} height={160} build={(t) => ({
            type: 'line',
            data: { labels: sweep.rows.map((r) => `${Math.round(r.utilisation * 100)}%`), datasets: [
              { label: 'PSNR dB', data: sweep.rows.map((r) => r.psnr_db), borderColor: t.conduit, backgroundColor: t.conduit, yAxisID: 'y' },
              { label: 'chi-square p', data: sweep.rows.map((r) => r.chi_p), borderColor: t.happened, backgroundColor: t.happened, yAxisID: 'y1' },
            ] },
            options: { scales: { x: { title: { text: 'capacity used' } }, y: { title: { text: 'dB' } }, y1: { position: 'right', min: 0, max: 1, grid: { drawOnChartArea: false }, title: { text: 'p' } } } },
          })} />
          <button type="button" className="rng-btn" onClick={() => download('precog-stego-sweep.csv', sweepCsv(sweep), 'text/csv')}>CSV</button>
        </section>
      ) : null}
    </div>
  )
}
