// Part 2 step F: frame rate, frame time, draw calls and bundle size on the demo-6, office-40, enterprise-120 and
// datacenter-150 range presets. Starts a throwaway backend (random admin password, temporary database and data),
// creates each preset through the range API (sandbox, seed 1337), opens /app/console at a fixed quality with
// auto-downgrade off, lets it settle, and reads the engine's own counters (window.__precogRange.stats(): the last
// 120 frames, three.js renderer.info). Writes web/e2e-artifacts/perf/perf.json and prints a Markdown table.
//
//   npm run build && node scripts/perf-presets.mjs          PERF_QUALITIES=low,medium,high  UX_GPU=0 (SwiftShader)
import { chromium } from './browser.mjs'
import { gzipSync } from 'node:zlib'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55280'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const out = join(webRoot, 'e2e-artifacts', 'perf')
const PRESETS = (process.env.PERF_PRESETS || 'demo-6,office-40,enterprise-120,datacenter-150').split(',')
const QUALITIES = (process.env.PERF_QUALITIES || 'medium,high').split(',')
const SETTLE_MS = 4000
const SAMPLE_MS = 6000

function bundleSizes() {
  const assets = join(webRoot, 'dist', 'assets')
  const files = readdirSync(assets).filter((f) => /\.(js|css)$/.test(f))
  const rows = files.map((f) => { const buf = readFileSync(join(assets, f)); return { file: f, bytes: buf.length, gzip: gzipSync(buf, { level: 9 }).length } })
  const sum = (list, key) => list.reduce((s, r) => s + r[key], 0)
  const pick = (re) => rows.filter((r) => re.test(r.file))
  const html = readFileSync(join(webRoot, 'dist', 'index.html'), 'utf-8')
  const entry = rows.filter((r) => html.includes(r.file))
  return {
    files: rows.length,
    js: { bytes: sum(pick(/\.js$/), 'bytes'), gzip: sum(pick(/\.js$/), 'gzip') },
    css: { bytes: sum(pick(/\.css$/), 'bytes'), gzip: sum(pick(/\.css$/), 'gzip') },
    entry: { files: entry.map((r) => r.file), bytes: sum(entry, 'bytes'), gzip: sum(entry, 'gzip') },
    largest: [...rows].sort((a, b) => b.bytes - a.bytes).slice(0, 6),
    dist: readdirSync(join(webRoot, 'dist'), { recursive: true }).reduce((s, f) => { const st = statSync(join(webRoot, 'dist', String(f))); return st.isFile() ? s + st.size : s }, 0),
  }
}

async function measure(page, preset, quality) {
  const created = await page.evaluate(async (p) => {
    const r = await fetch('/api/x/range/session', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify({ preset: p, mode: 'sandbox', seed: 1337 }) })
    return { status: r.status }
  }, preset)
  if (created.status !== 200) throw new Error(`create ${preset}: HTTP ${created.status}`)
  await page.goto(`${base}/app/console?quality=${quality}&autoquality=0&fly=0&ui=advanced`, { waitUntil: 'domcontentloaded' })
  await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
  await page.waitForFunction(() => window.__precogRange && window.__precogRange.hosts().length > 0, null, { timeout: 60000 })
  await page.locator('.rng-loading').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {})
  await page.waitForTimeout(SETTLE_MS)
  // Average several reads over the sample window (each read covers the last 120 frames).
  const reads = []
  const end = Date.now() + SAMPLE_MS
  while (Date.now() < end) {
    await page.waitForTimeout(1500)
    reads.push(await page.evaluate(() => window.__precogRange.stats()))
  }
  const last = reads[reads.length - 1]
  const mean = (k) => reads.reduce((s, r) => s + (r[k] || 0), 0) / reads.length
  const network = await page.evaluate(async () => (await fetch('/api/x/range/session?since=0&network=1', { credentials: 'same-origin' })).json())
  return {
    preset, quality, hosts: network.network?.hosts?.length ?? null, links: network.network?.links?.length ?? null,
    fps: mean('fps'), avgMs: mean('avgMs'), p95Ms: Math.max(...reads.map((r) => r.p95Ms || 0)), minFps: Math.min(...reads.map((r) => r.minFps || 0)),
    calls: last.calls, triangles: last.triangles, lines: last.lines, points: last.points, geometries: last.geometries, textures: last.textures, programs: last.programs,
    level: last.quality, downgrades: last.downgrades, renderer: last.renderer, software: last.software,
  }
}

async function main() {
  mkdirSync(out, { recursive: true })
  const bundle = bundleSizes()
  const dir = mkdtempSync(join(tmpdir(), 'precog-perf-'))
  const proc = startBackend(dir)
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  const rows = []
  try {
    await waitForBackend(proc)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    await context.addInitScript(() => { try { localStorage.setItem('precog-color-theme', 'dark'); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome', 'red', 'blue', 'both', 'pages'] })) } catch { /* ignore */ } })
    const page = await context.newPage()
    await login(page)
    for (const preset of PRESETS) {
      for (const quality of QUALITIES) {
        const row = await measure(page, preset, quality)
        rows.push(row)
        console.log(`${preset} ${quality}: ${row.hosts} hosts, ${row.fps.toFixed(1)} FPS, ${row.avgMs.toFixed(2)} ms avg, p95 ${row.p95Ms.toFixed(2)} ms, ${row.calls} draw calls, ${row.triangles} triangles`)
        await page.screenshot({ path: join(out, `${preset}-${quality}.png`) })
      }
    }
    await context.close()
  } finally {
    await browser.close()
    proc.child.kill()
    await new Promise((r) => setTimeout(r, 1500))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
  const when = new Date().toISOString()
  writeFileSync(join(out, 'perf.json'), JSON.stringify({ when, viewport: '1440x900 @1x', browser: 'Playwright Chromium headless', args: GL_ARGS, settleMs: SETTLE_MS, sampleMs: SAMPLE_MS, rows, bundle }, null, 2))
  const kb = (n) => `${(n / 1024).toFixed(1)} KiB`
  console.log(`\nrenderer: ${rows[0]?.renderer} (software: ${rows[0]?.software})\n`)
  console.log('| Preset | Hosts | Links | Quality | FPS (avg) | Frame time avg / p95 (ms) | Draw calls | Triangles |')
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const r of rows) console.log(`| ${r.preset} | ${r.hosts} | ${r.links} | ${r.quality} | ${r.fps.toFixed(1)} | ${r.avgMs.toFixed(2)} / ${r.p95Ms.toFixed(2)} | ${r.calls} | ${r.triangles.toLocaleString('en-GB')} |`)
  console.log(`\nbundle: ${bundle.files} JS/CSS files; JS ${kb(bundle.js.bytes)} (gzip ${kb(bundle.js.gzip)}); CSS ${kb(bundle.css.bytes)} (gzip ${kb(bundle.css.gzip)}); first load (index.html entry) ${kb(bundle.entry.bytes)} (gzip ${kb(bundle.entry.gzip)}); dist total ${kb(bundle.dist)}`)
  for (const r of bundle.largest) console.log(`  ${r.file}: ${kb(r.bytes)} (gzip ${kb(r.gzip)})`)
}

main().catch((err) => { console.error(err); process.exitCode = 1 })
