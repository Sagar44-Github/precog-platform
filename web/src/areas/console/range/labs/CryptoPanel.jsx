// Crypto Lab HUD panel. Talks to /api/x/lab/crypto/* and drives the 3D CryptoStage.
import { useEffect, useMemo, useState } from 'react'
import { api } from '../../../../shared/api.js'
import { LiveChannelCard } from '../../../labs/crypto/LiveChannel.jsx'
import { ChartCanvas, copyText, download, fmt, Glyph, hexGroups, Tex } from '../hud/bits.jsx'
import { traceSteps } from './CryptoStage.js'
import { benchmarkCsv, equationsLatex } from '../logic/exporters.js'

export default function CryptoPanel({ stage, onToast, active, onTrace, command }) {
  const [plaintext, setPlaintext] = useState('exfil: payroll.csv — beacon 7')
  const [seed, setSeed] = useState('demo')
  const [direction, setDirection] = useState('attacker_to_target')
  const [trace, setTrace] = useState(null)
  const [decrypted, setDecrypted] = useState(null)
  const [tamper, setTamper] = useState(null)
  const [rotated, setRotated] = useState(null)
  const [bench, setBench] = useState(null)
  const [bit, setBit] = useState(0)
  const [target, setTarget] = useState('ciphertext')
  const [busy, setBusy] = useState('')
  const [step, setStep] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const steps = useMemo(() => traceSteps(trace), [trace])

  useEffect(() => {
    if (!stage) return undefined
    const offStep = stage.engine.on('crypto-step', (i) => setStep(i))
    const offDone = stage.engine.on('crypto-done', () => { setPlaying(false); stage.sendPacket({ tampered: false }) })
    return () => { offStep(); offDone() }
  }, [stage])

  async function run(label, fn) {
    setBusy(label)
    try {
      return await fn()
    } catch (err) {
      onToast?.(err.message || String(err), 'error')
      return null
    } finally {
      setBusy('')
    }
  }

  const encrypt = () => run('encrypt', async () => {
    const result = await api.cryptoEncrypt(plaintext, { seed: seed || undefined, direction })
    setTrace(result)
    onTrace?.(result)
    setDecrypted(null)
    setTamper(null)
    setRotated(null)
    setStep(-1)
    stage?.setTrace(result)
    if (stage) {
      setPlaying(true)
      stage.play(true)
    }
    onToast?.(`Encrypted ${result.plaintext_bytes} bytes; trace verified against the cryptography library.`, 'ok')
  })

  useEffect(() => {
    if (command?.id === 'encrypt') encrypt()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n])

  const decrypt = () => trace && run('decrypt', async () => {
    const result = await api.cryptoDecrypt(trace.trace_id)
    setDecrypted(result)
    stage?.sendPacket({ tampered: false })
  })

  const doTamper = () => trace && run('tamper', async () => {
    const result = await api.cryptoTamper(trace.trace_id, [Number(bit) || 0], target)
    setTamper(result)
    stage?.sendPacket({ tampered: true })
    stage?.showAvalanche(result.avalanche?.gcm_tag?.bits || result.difference?.bits)
    onToast?.('Tampered packet rejected: AES-GCM authentication failed.', 'warn')
  })

  const rotate = () => trace && run('rotate', async () => {
    const result = await api.cryptoRotate(trace.trace_id)
    setRotated(result)
    onToast?.(`Keys rotated to generation ${result.generation}; ${result.key_bits_changed} of 256 key bits changed.`, 'ok')
  })

  const benchmark = () => run('benchmark', async () => {
    const result = await api.cryptoBenchmark([16, 256, 1024, 4096, 16384, 65536], 40)
    setBench(result)
  })

  const goto = (i) => {
    if (!stage) return
    stage.play(false)
    setPlaying(false)
    const s = stage.goto(i)
    if (s) setStep(stage.index)
  }

  const current = step >= 0 ? steps[step] : null
  const matrix = current?.matrix || null
  const stageMs = trace?.stages || []
  const maxMs = Math.max(0.001, ...stageMs.map((s) => s.ms))

  return (
    <div className="rng-panel" data-panel="crypto" hidden={!active}>
      <header className="rng-panel-head">
        <h2><Glyph name="lock" /> Crypto Lab</h2>
        <p>Real X25519 → HKDF-SHA256 → AES-256-GCM from <code>graph_channel/crypto.py</code>. Every round below was computed on the server and checked against the library.</p>
      </header>
      {active ? <LiveChannelCard /> : null}
      <div className="rng-form">
        <label>Message<textarea value={plaintext} maxLength={4096} rows={2} onChange={(e) => setPlaintext(e.target.value)} /></label>
        <div className="rng-row">
          <label>Seed<input value={seed} maxLength={64} onChange={(e) => setSeed(e.target.value)} placeholder="random" /></label>
          <label>Direction<select value={direction} onChange={(e) => setDirection(e.target.value)}><option value="attacker_to_target">A → B</option><option value="target_to_attacker">B → A</option></select></label>
        </div>
        <div className="rng-buttons">
          <button type="button" className="rng-btn primary" onClick={encrypt} disabled={Boolean(busy) || !plaintext}>{busy === 'encrypt' ? 'Encrypting…' : 'Encrypt & trace'}</button>
          <button type="button" className="rng-btn" onClick={decrypt} disabled={!trace || Boolean(busy)}>Decrypt</button>
          <button type="button" className="rng-btn" onClick={rotate} disabled={!trace || Boolean(busy)}>Rotate keys</button>
        </div>
      </div>
      {trace ? (
        <>
          <section className="rng-section">
            <h3>Pipeline <span className="rng-badge ok"><Glyph name="check" size={16} /> verified against library</span></h3>
            <ol className="rng-stages">
              {stageMs.map((s) => (
                <li key={s.id}><span>{s.label}</span><i style={{ inlineSize: `${Math.max(4, (s.ms / maxMs) * 100)}%` }} /><b>{fmt(s.ms, 3)} ms</b></li>
              ))}
            </ol>
            <dl className="rng-kv">
              <dt>Key fingerprint</dt><dd><code>{trace.key_fingerprint}</code></dd>
              <dt>Nonce (dir ‖ seq)</dt><dd><code>{hexGroups(trace.nonce)}</code></dd>
              <dt>AAD</dt><dd><code>{trace.aad}</code></dd>
              <dt>Ciphertext</dt><dd><code className="rng-wrap">{hexGroups(trace.ciphertext.slice(0, 96))}{trace.ciphertext.length > 96 ? ' …' : ''}</code></dd>
              <dt>Tag (GHASH)</dt><dd><code>{hexGroups(trace.tag)}</code></dd>
            </dl>
          </section>
          <section className="rng-section">
            <h3>AES rounds <small>block 0 of {trace.aes.total_blocks} · step {Math.max(0, step + 1)}/{steps.length}</small></h3>
            <div className="rng-buttons">
              <button type="button" className="rng-btn icon" aria-label="Previous step" onClick={() => goto(step - 1)} disabled={step <= 0}><Glyph name="step" /></button>
              <button type="button" className="rng-btn" onClick={() => { const next = !playing; setPlaying(next); stage?.play(next) }} disabled={!stage}>{playing ? 'Pause' : 'Play rounds'}</button>
              <button type="button" className="rng-btn icon" aria-label="Next step" onClick={() => goto(step + 1)} disabled={step >= steps.length - 1}><Glyph name="step" /></button>
            </div>
            <input type="range" min={0} max={Math.max(0, steps.length - 1)} value={Math.max(0, step)} onChange={(e) => goto(Number(e.target.value))} aria-label="AES step" />
            {current ? <p className="rng-step-name">Round {current.round} · <b>{current.op}</b></p> : <p className="rng-muted">Press Play rounds to step through SubBytes, ShiftRows, MixColumns and AddRoundKey.</p>}
            {matrix ? (
              <table className="rng-matrix" aria-label="AES state matrix">
                <tbody>{matrix.map((row, r) => <tr key={r}>{row.map((v, c) => <td key={c} style={{ '--v': v / 255 }}>{v.toString(16).padStart(2, '0')}</td>)}</tr>)}</tbody>
              </table>
            ) : null}
            {current?.roundKey ? <p className="rng-muted">Round key K<sub>{current.round}</sub> fingerprint: <code>{current.roundKey}</code> (round keys are the session key itself, so only fingerprints are shown)</p> : null}
          </section>
          <section className="rng-section">
            <h3>Equations <button type="button" className="rng-link" onClick={async () => onToast?.(await copyText(equationsLatex(trace.equations)) ? 'LaTeX copied.' : 'Copy failed: clipboard blocked.', 'ok')}>Copy as LaTeX</button></h3>
            {trace.equations.map((e) => (
              <div key={e.id} className="rng-eq">
                <h4>{e.title}</h4>
                <Tex>{e.symbolic}</Tex>
                <Tex>{e.numeric}</Tex>
              </div>
            ))}
          </section>
          <section className="rng-section">
            <h3>Entropy <small>plaintext {fmt(trace.entropy.plaintext, 3)} → ciphertext {fmt(trace.entropy.ciphertext, 3)} bits/byte</small></h3>
            <ChartCanvas label="Ciphertext byte histogram (16 bins)" deps={[trace.trace_id]} height={120} build={(t) => ({
              type: 'bar',
              data: { labels: trace.entropy.histogram16.map((_, i) => `${(i * 16).toString(16)}`), datasets: [{ label: 'ciphertext bytes per bin', data: trace.entropy.histogram16, backgroundColor: t.encrypted }] },
              options: { scales: { x: { title: { text: 'byte value bin (hex)' } }, y: { beginAtZero: true, title: { text: 'count' } } } },
            })} />
          </section>
          {decrypted ? (
            <section className="rng-section">
              <h3>Decrypt</h3>
              <p className={decrypted.ok ? 'rng-good' : 'rng-bad'}>{decrypted.ok ? 'Tag verified, then decrypted' : `Rejected: ${decrypted.error}`}: <code>{decrypted.plaintext ?? ''}</code></p>
              <dl className="rng-kv">
                <dt>Expected tag</dt><dd><code>{hexGroups(decrypted.trace?.expected_tag)}</code></dd>
                <dt>Received tag</dt><dd><code>{hexGroups(decrypted.trace?.received_tag)}</code></dd>
                <dt>Matches original</dt><dd>{decrypted.matches_original ? 'yes' : 'no'} · traced inverse cipher {decrypted.trace_matches_library ? 'matches' : 'differs from'} the library</dd>
              </dl>
              {(decrypted.equations || []).map((e) => <div key={e.id} className="rng-eq"><h4>{e.title}</h4><Tex>{e.symbolic}</Tex><Tex>{e.numeric}</Tex></div>)}
            </section>
          ) : null}
          <section className="rng-section">
            <h3>Tamper in transit</h3>
            <div className="rng-row">
              <label>Bit<input type="number" min={0} max={2047} value={bit} onChange={(e) => setBit(e.target.value)} /></label>
              <label>Field<select value={target} onChange={(e) => setTarget(e.target.value)}><option value="ciphertext">ciphertext</option><option value="tag">tag</option><option value="aad">AAD</option><option value="nonce">nonce</option></select></label>
              <button type="button" className="rng-btn danger" onClick={doTamper} disabled={Boolean(busy)}>Flip & send</button>
            </div>
            {tamper ? (
              <div className="rng-result">
                <p className="rng-bad"><Glyph name="shield" /> Rejected: {tamper.library_error}</p>
                <dl className="rng-kv">
                  <dt>Flipped</dt><dd>{tamper.difference?.flipped_bits} bit(s) of {tamper.target}</dd>
                  <dt>Expected tag</dt><dd><code>{hexGroups(tamper.tag_check?.expected)}</code></dd>
                  <dt>Received tag</dt><dd><code>{hexGroups(tamper.tag_check?.received)}</code></dd>
                  <dt>Tag bits differing</dt><dd>{tamper.tag_check?.differing_bits} / 128</dd>
                </dl>
                <h4>Avalanche</h4>
                <ul className="rng-bars">
                  {[['GCM ciphertext (CTR mode: 1 bit in, 1 bit out)', tamper.avalanche?.gcm_ciphertext?.percent], ['GCM tag', tamper.avalanche?.gcm_tag?.percent], ['AES block: 1 plaintext bit', tamper.avalanche?.aes_block_plaintext_bit?.percent], ['AES block: 1 key bit', tamper.avalanche?.aes_block_key_bit?.percent]].map(([name, value]) => (
                    <li key={name}><span>{name}</span><i style={{ inlineSize: `${value || 0}%` }} /><b>{fmt(value, 1)}%</b></li>
                  ))}
                </ul>
                <p className="rng-muted">{tamper.avalanche?.note}</p>
                <ChartCanvas label="Diffusion per AES round" deps={[tamper.trace_id, tamper.target, bit]} height={130} build={(t) => ({
                  type: 'line',
                  data: { labels: (tamper.avalanche?.per_round_diffusion || []).map((r) => r.round), datasets: [{ label: 'state bits differing after a 1-bit plaintext change', data: (tamper.avalanche?.per_round_diffusion || []).map((r) => r.differing_bits), borderColor: t.happened, backgroundColor: t.happened, tension: 0.25 }] },
                  options: { scales: { x: { title: { text: 'round' } }, y: { beginAtZero: true, max: 128, title: { text: 'bits (of 128)' } } } },
                })} />
              </div>
            ) : null}
          </section>
          {rotated ? (
            <section className="rng-section">
              <h3>Key rotation <small>generation {rotated.generation}</small></h3>
              <dl className="rng-kv">
                <dt>Fingerprint</dt><dd><code>{rotated.old_fingerprint}</code> → <code>{rotated.new_fingerprint}</code></dd>
                <dt>Key bits changed</dt><dd>{rotated.key_bits_changed} / 256</dd>
                <dt>Old ciphertext, new key</dt><dd className="rng-bad">{rotated.old_ciphertext_under_new_key?.error}</dd>
                <dt>Re-encrypted tag</dt><dd><code>{hexGroups(rotated.reencrypted?.tag)}</code></dd>
              </dl>
            </section>
          ) : null}
        </>
      ) : null}
      <section className="rng-section">
        <h3>Benchmark</h3>
        <div className="rng-buttons">
          <button type="button" className="rng-btn" onClick={benchmark} disabled={Boolean(busy)}>{busy === 'benchmark' ? 'Measuring…' : 'Run benchmark (40 runs/size)'}</button>
          {bench ? <button type="button" className="rng-btn" onClick={() => download('precog-crypto-benchmark.csv', benchmarkCsv(bench), 'text/csv')}>CSV</button> : null}
          {bench ? <button type="button" className="rng-btn" onClick={() => download('precog-crypto-benchmark.json', JSON.stringify(bench, null, 2))}>JSON</button> : null}
        </div>
        {bench ? (
          <>
            <p className="rng-muted">Handshake (2× X25519 + HKDF): {fmt(bench.handshake_ms.mean, 3)} ± {fmt(bench.handshake_ms.std, 3)} ms over {bench.handshake_ms.runs} runs.</p>
            <ChartCanvas label="AES-256-GCM throughput by message size" deps={[bench.measured_at]} height={150} build={(t) => ({
              type: 'line',
              data: { labels: bench.rows.map((r) => r.bytes), datasets: [
                { label: 'throughput MB/s', data: bench.rows.map((r) => r.throughput_mb_s), borderColor: t.encrypted, backgroundColor: t.encrypted, yAxisID: 'y' },
                { label: 'encrypt mean ms', data: bench.rows.map((r) => r.encrypt_ms.mean), borderColor: t.conduit, backgroundColor: t.conduit, yAxisID: 'y1' },
              ] },
              options: { scales: { x: { title: { text: 'message bytes' } }, y: { position: 'left', title: { text: 'MB/s' } }, y1: { position: 'right', grid: { drawOnChartArea: false }, title: { text: 'ms' } } } },
            })} />
            <table className="rng-table">
              <thead><tr><th>bytes</th><th>enc ms (mean ± sd)</th><th>dec ms</th><th>MB/s</th><th>entropy</th></tr></thead>
              <tbody>{bench.rows.map((r) => <tr key={r.bytes}><td>{r.bytes}</td><td>{fmt(r.encrypt_ms.mean, 4)} ± {fmt(r.encrypt_ms.std, 4)}</td><td>{fmt(r.decrypt_ms.mean, 4)}</td><td>{fmt(r.throughput_mb_s, 1)}</td><td>{fmt(r.ciphertext_entropy, 3)}</td></tr>)}</tbody>
            </table>
          </>
        ) : null}
      </section>
      {trace ? <button type="button" className="rng-btn" onClick={() => download(`precog-crypto-${trace.trace_id}.json`, JSON.stringify({ trace, tamper, rotated }, null, 2))}>Export trace JSON</button> : null}
    </div>
  )
}
