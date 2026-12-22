// Headless end-to-end test of the 3D cyber range (/app/console). No mouse takeover: Playwright drives its own
// headless Chromium with software WebGL (SwiftShader). It starts a throwaway backend with a random admin
// password (never printed), its own SQLite file and data folder, so the developer's .env is never read.
//
//   node scripts/range-e2e.mjs                 full run, screenshots + video + report in web/e2e-artifacts/
//   RANGE_E2E_ONLY=boot,crypto node scripts/range-e2e.mjs    run selected steps
//   RANGE_E2E_PERF=1 node scripts/range-e2e.mjs               also measure office-40 / enterprise-120 / datacenter-150
//   RANGE_E2E_VIDEO=1 node scripts/range-e2e.mjs              also record a video (slow under software WebGL)
//   RANGE_E2E_GPU=1 node scripts/range-e2e.mjs                render on the GPU (headless) instead of SwiftShader
//   RANGE_E2E_PERF_QUALITY=high,ultra                          quality presets the perf runs measure (default low,medium)
import { chromium, videoOptions } from './browser.mjs'
import { PNG } from 'pngjs'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const out = resolve(repoRoot, process.env.RANGE_E2E_OUT || 'web/e2e-artifacts')
const shots = join(out, 'screenshots')
const videos = join(out, 'video')
const port = Number(process.env.RANGE_E2E_PORT || 55180)
const base = `http://127.0.0.1:${port}`
const password = randomBytes(18).toString('hex')
const only = process.env.RANGE_E2E_ONLY ? new Set(process.env.RANGE_E2E_ONLY.split(',')) : null
const perf = process.env.RANGE_E2E_PERF === '1'
const viewport = { width: 1440, height: 900 }
const MIN_FPS = Number(process.env.RANGE_E2E_MIN_FPS || 4)

const report = { started: new Date().toISOString(), browser: process.env.RANGE_E2E_GPU === '1' ? 'Playwright Chromium headless, GPU (ANGLE D3D11)' : 'Playwright Chromium headless, SwiftShader software WebGL', viewport, steps: [], consoleErrors: [], pageErrors: [], httpErrors: [], perf: [] }

function python() {
  return process.env.PYTHON || join(repoRoot, '.venv', 'Scripts', 'python.exe')
}

function startBackend(dir) {
  const env = {
    ...process.env,
    SECRET_KEY: randomBytes(32).toString('hex'),
    ADMIN_PASSWORD: password,
    DATABASE_URL: `sqlite:///${join(dir, 'e2e.sqlite').replaceAll('\\', '/')}`,
    DATA_MODE: 'sample',
    PRECOG_DATA_DIR: join(dir, 'data'),
    HOST: '127.0.0.1',
    PORT: String(port),
    WEB_DIST: process.env.UX_WEB_DIST && process.env.UX_WEB_DIST !== 'bundle' ? resolve(process.env.UX_WEB_DIST) : join(repoRoot, 'web', 'dist'),
    COOKIE_SECURE: '0',
    AUTO_TRAIN_MODEL: '1',
    VALIDATE_CONTRACTS: '1',
    PUSH_WATCHER: '0',
  }
  const child = spawn(python(), ['lead-core/backend/run_app.py'], { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let log = ''
  child.stdout.on('data', (c) => { log = (log + c).slice(-20000) })
  child.stderr.on('data', (c) => { log = (log + c).slice(-20000) })
  return { child, log: () => log }
}

async function waitForBackend(proc) {
  const deadline = Date.now() + 150000
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) throw new Error(`Backend exited early:\n${proc.log()}`)
    try {
      const r = await fetch(`${base}/api/x/health`)
      if (r.ok) return r.json()
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Backend did not start:\n${proc.log()}`)
}

/** Fraction of pixels that differ clearly from the most common colour, and the number of distinct colours. */
function pixelStats(buffer) {
  const png = PNG.sync.read(buffer)
  const counts = new Map()
  const step = 4 * 7
  let total = 0
  for (let i = 0; i < png.data.length; i += step) {
    const key = (png.data[i] >> 3) << 10 | (png.data[i + 1] >> 3) << 5 | (png.data[i + 2] >> 3)
    counts.set(key, (counts.get(key) || 0) + 1)
    total += 1
  }
  const top = Math.max(...counts.values())
  return { distinct: counts.size, nonDominant: 1 - top / total }
}

async function shot(page, name) {
  const file = join(shots, `${name}.png`)
  await page.screenshot({ path: file })
  return `screenshots/${name}.png`
}

/** Layout check: nothing in the console spills past its box, and the app ends inside the window. */
async function assertFits(page, where) {
  const problems = await page.evaluate(() => {
    const out = []
    const app = document.querySelector('.rng-app')
    if (!app) return ['no .rng-app']
    const ar = app.getBoundingClientRect()
    if (ar.bottom > window.innerHeight + 1 && window.innerWidth > 980) out.push(`app bottom ${Math.round(ar.bottom)} > window ${window.innerHeight}`)
    for (const sel of ['.rng-tabpanels', '.rng-tools', '.rng-top', '.c-timeline']) {
      const el = app.querySelector(sel)
      if (el && el.scrollWidth > el.clientWidth + 1) out.push(`${sel} overflows by ${el.scrollWidth - el.clientWidth}px`)
    }
    for (const sel of ['.rng-rail', '.rng-session-control']) {
      const el = app.querySelector(sel)
      if (el && el.scrollWidth > el.clientWidth + 1 && window.innerWidth >= 1280) out.push(`${sel} overflows by ${el.scrollWidth - el.clientWidth}px`)
    }
    return out
  })
  if (problems.length) throw new Error(`layout (${where}): ${problems.join('; ')}`)
}

async function rangeStats(page) {
  return page.evaluate(() => window.__precogRange?.stats() || null)
}

async function sampleFps(page, ms = 4000) {
  await page.waitForTimeout(ms)
  return rangeStats(page)
}

async function clickHost(page, id, button = 'left') {
  const p = await page.evaluate((hostId) => {
    const q = window.__precogRange.screenPoint(hostId)
    // Only click what is really under the pointer: the 3D canvas, not a panel or the sidebar over it.
    if (q) q.hit = document.elementFromPoint(q.x, q.y)?.closest('canvas, .rng-labels') ? 'canvas' : (document.elementFromPoint(q.x, q.y)?.className || 'nothing')
    return q
  }, id)
  if (!p || !p.visible) throw new Error(`host ${id} is not on screen`)
  if (p.hit !== 'canvas') throw new Error(`host ${id} is covered by ${String(p.hit).slice(0, 60)}`)
  await page.mouse.click(p.x, p.y, { button })
  return p
}

async function lastEvent(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/x/range/session?since=0', { credentials: 'same-origin' })
    const s = await r.json()
    return { status: s.status, last: s.events[s.events.length - 1], hosts: s.hosts, attacker: s.attacker, forecast: s.forecast, events: s.events.length }
  })
}

let currentStep = null

async function step(name, fn, page) {
  if (only && !only.has(name)) return null
  currentStep = name
  const started = Date.now()
  const entry = { name, ok: false, ms: 0, notes: [] }
  report.steps.push(entry)
  try {
    const result = await fn(entry)
    entry.ok = true
    if (result) Object.assign(entry, result)
  } catch (err) {
    entry.error = err.message
    try { entry.screenshot = await shot(page, `fail-${name}`) } catch { /* page gone */ }
  }
  entry.ms = Date.now() - started
  console.log(`${entry.ok ? 'PASS' : 'FAIL'} ${name} (${entry.ms} ms)${entry.error ? ` — ${entry.error}` : ''}`)
  return entry
}

async function main() {
  // Clear only this script's own output: the demo, actions, tours and ux runs keep their folders in web/e2e-artifacts/.
  for (const own of [shots, videos, join(out, 'range-e2e-report.json')]) rmSync(own, { recursive: true, force: true })
  mkdirSync(shots, { recursive: true })
  mkdirSync(videos, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'precog-range-e2e-'))
  const proc = startBackend(dir)
  // RANGE_E2E_GPU=1 renders on the machine's GPU (ANGLE/D3D11) instead of SwiftShader; still headless.
  const gpu = process.env.RANGE_E2E_GPU === '1'
  const glArgs = gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']
  const browser = await chromium.launch({ headless: true, args: glArgs })
  let context
  try {
    const health = await waitForBackend(proc)
    report.backend = { version: health.version || null, data_mode: health.data_mode }
    context = await browser.newContext({ viewport, serviceWorkers: 'block', acceptDownloads: true, ...(process.env.RANGE_E2E_VIDEO === '1' ? await videoOptions(browser, { dir: videos, size: { width: 960, height: 600 } }) : {}) })
    // This suite covers the full console: run it in the Advanced interface, with first-visit notes and tours already seen.
    await context.addInitScript(() => { try { localStorage.setItem('precog.range.ui', 'advanced'); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } })
    const page = await context.newPage()
    // The over-capacity check asks the server for a 422 on purpose; that one response is expected.
    const expected422 = (text) => /status of 422/.test(text) && currentStep === 'stego-lab'
    page.on('console', (msg) => { if (msg.type() === 'error' && !expected422(msg.text())) report.consoleErrors.push(msg.text().slice(0, 400)) })
    page.on('pageerror', (err) => { report.pageErrors.push(String(err.message || err).slice(0, 400)); if (process.env.RANGE_E2E_VERBOSE) console.log('PAGEERROR', err.stack || err) })
    page.on('console', (msg) => { if (process.env.RANGE_E2E_VERBOSE && msg.type() !== 'debug') console.log('CONSOLE', msg.type(), msg.text().slice(0, 600)) })
    page.on('response', (res) => {
      const url = res.url()
      const expected = res.status() === 422 && currentStep === 'stego-lab' && /\/api\/x\/lab\/stego\/embed$/.test(url)
      if (!expected && (res.status() >= 500 || (res.status() >= 400 && !/\/api\/x\/range\/session\?since=0&network=1$|\/api\/session$|\/api\/me$/.test(url)))) report.httpErrors.push(`${res.status()} ${url.replace(base, '')}`)
    })

    await step('login', async () => {
      await page.goto(`${base}/app/login`, { waitUntil: 'domcontentloaded' })
      await page.locator('#login-username').fill('admin')
      await page.locator('#login-password').fill(password)
      await page.locator('button[type="submit"]').click()
      await page.waitForURL('**/app/console', { timeout: 20000 })
    }, page)

    await step('boot', async (entry) => {
      await page.goto(`${base}/app/console?preset=demo-6&mode=sandbox&seed=1337&quality=low&autoquality=0&fly=0`, { waitUntil: 'domcontentloaded' })
      await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      await page.waitForFunction(() => window.__precogRange && window.__precogRange.hosts().length > 0, null, { timeout: 30000 })
      await page.locator('.rng-loading').waitFor({ state: 'detached', timeout: 30000 })
      await page.waitForTimeout(3500)
      const stats = await sampleFps(page, 2500)
      const sim = await page.locator('.rng-sim').innerText()
      if (sim.trim() !== 'SIMULATION') throw new Error('SIMULATION badge missing')
      const buffer = await page.locator('.rng-canvas').screenshot()
      const pixels = pixelStats(buffer)
      if (pixels.distinct < 60 || pixels.nonDominant < 0.1) throw new Error(`canvas looks empty: ${JSON.stringify(pixels)}`)
      if (!stats || stats.fps < MIN_FPS) entry.notes.push(`FPS ${stats?.fps?.toFixed(1)} below ${MIN_FPS}`)
      return { stats, pixels, screenshot: await shot(page, '01-city-overview') }
    }, page)

    await step('select-host', async () => {
      await clickHost(page, 'host-a')
      await page.locator('[data-panel="host"] h2').waitFor({ timeout: 5000 })
      const title = await page.locator('[data-panel="host"] h2').innerText()
      if (!/Workstation A/i.test(title)) throw new Error(`clicking host-a selected "${title}"`)
      const screenshot = await shot(page, '02-host-selected')
      await assertFits(page, 'host selected')
      return { title, screenshot }
    }, page)

    await step('attack-initial-access', async (entry) => {
      let ok = false
      for (let i = 0; i < 6 && !ok; i += 1) {
        await clickHost(page, 'host-a')
        await page.keyboard.press('1')
        await page.waitForTimeout(1400)
        const s = await lastEvent(page)
        entry.notes.push(`${s.last?.action}:${s.last?.result}`)
        ok = s.hosts['host-a']?.state === 'compromised'
      }
      if (!ok) throw new Error('initial access never succeeded')
      await page.waitForTimeout(1200)
      return { screenshot: await shot(page, '03-breach-and-forecast') }
    }, page)

    await step('forecast-tab', async () => {
      await page.getByRole('tab', { name: /Forecast/ }).click()
      await page.locator('[data-panel="forecast"] .rng-bars').first().waitFor({ timeout: 8000 })
      const rows = await page.locator('[data-panel="forecast"] .rng-bars li').count()
      return { rows, screenshot: await shot(page, '04-forecast-panel') }
    }, page)

    await step('shadow-top-target', async () => {
      const s = await lastEvent(page)
      const target = s.forecast?.targets?.[0]?.host_id
      if (!target) throw new Error('no forecast target')
      await page.getByRole('tab', { name: /Host/ }).click()
      await clickHost(page, target)
      await page.keyboard.press('Shift+S')
      await page.waitForTimeout(1500)
      const after = await lastEvent(page)
      if (after.hosts[target]?.state !== 'shadowed') throw new Error(`target ${target} is ${after.hosts[target]?.state}`)
      return { target, screenshot: await shot(page, '05-shadow-twin') }
    }, page)

    await step('radial-menu', async () => {
      const s = await lastEvent(page)
      // Prefer the shadowed host (the move then lands in the decoy twin); otherwise any host the attacker can reach.
      const shadowed = Object.entries(s.hosts).find(([, h]) => h.state === 'shadowed')?.[0]
        || s.forecast?.targets?.find((t) => s.hosts[t.host_id]?.state !== 'compromised')?.host_id
        || Object.entries(s.hosts).find(([, h]) => h.state === 'normal')?.[0]
      await clickHost(page, shadowed, 'right')
      await page.locator('.rng-radial-item').first().waitFor({ timeout: 8000 })
      await page.waitForTimeout(900) // let the pop-in animation finish under software rendering
      const ring = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.rng-radial-item')]
        const boxes = items.map((el) => el.getBoundingClientRect())
        const spread = boxes.length > 1 ? Math.max(...boxes.map((b) => b.x)) - Math.min(...boxes.map((b) => b.x)) : 0
        return { items: items.length, spread: Math.round(spread), opacity: items[0] ? getComputedStyle(items[0]).opacity : null }
      })
      if (ring.items > 1 && ring.spread < 40) throw new Error(`radial items are stacked (${JSON.stringify(ring)})`)
      const shotPath = await shot(page, '06-radial-menu')
      await page.getByRole('menuitem', { name: /Lateral move/ }).click()
      await page.waitForTimeout(1800)
      const after = await lastEvent(page)
      return { ring, result: `${after.last?.action}:${after.last?.result}`, screenshot: shotPath, screenshotAfter: await shot(page, '07-redirected-into-twin') }
    }, page)

    await step('encrypted-c2-and-tamper', async (entry) => {
      const s = await lastEvent(page)
      const from = s.attacker.position
      await clickHost(page, from)
      await page.keyboard.press('8')
      await page.waitForTimeout(1300)
      entry.notes.push(JSON.stringify((await lastEvent(page)).last?.result))
      await page.keyboard.press('Shift+I')
      await page.waitForTimeout(900)
      await page.keyboard.press('8')
      await page.waitForTimeout(900)
      const after = await lastEvent(page)
      return { tampered: Boolean(after.last?.detail?.packet?.tampered), screenshot: await shot(page, '08-tampered-packet') }
    }, page)

    await step('contain-confirm', async () => {
      const s = await lastEvent(page)
      const victim = Object.entries(s.hosts).find(([, h]) => h.state === 'compromised')?.[0]
      await clickHost(page, victim)
      await page.keyboard.press('Shift+C')
      await page.locator('.rng-dialog', { hasText: 'Confirm' }).waitFor({ timeout: 15000 })
      const dialog = await shot(page, '09-confirm-contain')
      await page.getByRole('button', { name: 'Confirm' }).click()
      await page.waitForTimeout(1500)
      const after = await lastEvent(page)
      if (after.hosts[victim]?.state !== 'contained') throw new Error(`${victim} is ${after.hosts[victim]?.state}`)
      return { screenshot: dialog, screenshotAfter: await shot(page, '10-contained-shield') }
    }, page)

    await step('camera-modes', async () => {
      const files = {}
      for (const [key, mode] of [['t', 'tactical'], ['k', 'tour'], ['g', 'follow'], ['v', 'fly'], ['o', 'orbit']]) {
        await page.locator('.rng-canvas').focus()
        await page.keyboard.press(key)
        await page.waitForTimeout(mode === 'tour' ? 3000 : 1900)
        const stats = await rangeStats(page)
        if (stats.camera !== mode) throw new Error(`camera ${stats.camera} after ${key}`)
        files[mode] = await shot(page, `11-camera-${mode}`)
      }
      return { files }
    }, page)

    await step('graphics-inspector', async () => {
      await page.getByRole('tab', { name: /Graphics/ }).click()
      await clickHost(page, 'host-a').catch(() => {})
      await page.getByRole('tab', { name: /Graphics/ }).click()
      await page.locator('[data-panel="graphics"] .rng-metrics').waitFor({ timeout: 4000 })
      const views = {}
      for (const view of ['wireframe', 'normals', 'depth', 'lod']) {
        await page.locator('[data-panel="graphics"]').getByLabel('Debug view').selectOption(view)
        await page.waitForTimeout(900)
        views[view] = await shot(page, `12-debug-${view}`)
      }
      await page.locator('[data-panel="graphics"]').getByLabel('Debug view').selectOption('lit')
      await page.locator('[data-panel="graphics"]').getByLabel('Shading model').selectOption('phong')
      await page.waitForTimeout(1200)
      const phong = await shot(page, '13-blinn-phong')
      await page.locator('[data-panel="graphics"]').getByLabel('Shading model').selectOption('pbr')
      const text = await page.locator('[data-panel="graphics"]').innerText()
      if (!/draw calls/.test(text) || !/triangles/.test(text)) throw new Error('stats missing')
      return { views, phong, hasPipeline: /clip = P·eye/.test(text) }
    }, page)

    await step('crypto-lab', async () => {
      await page.getByRole('button', { name: 'Crypto Lab' }).click()
      await page.locator('[data-panel="crypto"] textarea').waitFor()
      await page.getByRole('button', { name: /Encrypt & trace/ }).click()
      await page.locator('[data-panel="crypto"] .rng-badge.ok').waitFor({ timeout: 15000 })
      await page.waitForTimeout(3500)
      const st = await page.evaluate(() => window.__precogRange.stage())
      const engine = await shot(page, '14-crypto-engine')
      await assertFits(page, 'crypto lab')
      // Decrypt: the server checks the GCM tag first, then runs the traced inverse cipher.
      await page.locator('[data-panel="crypto"]').getByRole('button', { name: 'Decrypt', exact: true }).click()
      const decrypted = page.locator('[data-panel="crypto"] p.rng-good', { hasText: 'Tag verified, then decrypted' })
      await decrypted.waitFor({ timeout: 10000 })
      const plain = await decrypted.locator('code').innerText()
      if (plain !== 'exfil: payroll.csv — beacon 7') throw new Error(`decrypt returned "${plain}"`)
      const matches = await page.locator('[data-panel="crypto"] .rng-kv dd').filter({ hasText: 'traced inverse cipher' }).innerText()
      if (!/^yes .*matches the library/.test(matches)) throw new Error(`decrypt check: ${matches}`)
      await page.getByRole('button', { name: 'Flip & send' }).click()
      await page.locator('[data-panel="crypto"] .rng-result').waitFor({ timeout: 10000 })
      await page.waitForTimeout(1600)
      const tamper = await shot(page, '15-crypto-tamper-avalanche')
      const katex = await page.locator('[data-panel="crypto"] .katex').count()
      if (katex < 2) throw new Error('KaTeX equations missing')
      return { stage: st, katex, engine, tamper }
    }, page)

    await step('stego-lab', async () => {
      await page.getByRole('button', { name: 'Stego Lab' }).click()
      await page.locator('[data-panel="stego"] textarea').waitFor()
      await page.locator('[data-panel="stego"]').getByRole('button', { name: 'Embed', exact: true }).click()
      await page.locator('[data-panel="stego"] .rng-metrics').waitFor({ timeout: 15000 })
      await page.waitForTimeout(3000)
      const embed = await shot(page, '16-stego-height-fields')
      await assertFits(page, 'stego lab')
      await page.locator('[data-panel="stego"]').getByRole('button', { name: 'Extract', exact: true }).click()
      await page.locator('[data-panel="stego"] h3.rng-good', { hasText: 'Extracted' }).waitFor({ timeout: 10000 })
      const extracted = await page.locator('[data-panel="stego"] p', { hasText: 'Message:' }).innerText()
      if (!extracted.includes('matches the original')) throw new Error(`extract: ${extracted}`)
      await page.locator('[data-panel="stego"] input[type="range"]').fill('7')
      await page.waitForTimeout(500)
      const planes = await shot(page, '17-stego-bit-plane-7')
      await page.locator('[data-panel="stego"]').getByRole('button', { name: 'Wrong key' }).click()
      await page.locator('[data-panel="stego"] h3.rng-bad').waitFor({ timeout: 10000 })
      await page.waitForTimeout(1200)
      const wrong = await shot(page, '18-stego-wrong-key')
      await page.locator('[data-panel="stego"]').getByRole('button', { name: 'Over capacity' }).click()
      await page.locator('[data-panel="stego"] h3', { hasText: 'over capacity' }).waitFor({ timeout: 10000 })
      return { embed, planes, wrong }
    }, page)

    await step('results-export', async () => {
      await page.getByRole('tab', { name: /Results/ }).click()
      await page.locator('[data-panel="results"] table').first().waitFor({ timeout: 10000 })
      const groups = await page.locator('[data-panel="results"] .rng-section h3').allInnerTexts()
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-panel="results"] a', { hasText: 'CSV' }).click()])
      const screenshot = await shot(page, '19-results')
      await assertFits(page, 'results')
      return { groups, csv: download.suggestedFilename(), screenshot }
    }, page)

    await step('audit-verify-and-timeline', async () => {
      await page.getByRole('button', { name: 'Network', exact: true }).click()
      await page.waitForTimeout(1800)
      await page.getByRole('button', { name: /Verify chain/ }).click()
      await page.locator('.rng-clock .rng-good').waitFor({ timeout: 8000 })
      await page.locator('.rng-event').last().click()
      await page.locator('.rng-event-detail').waitFor({ timeout: 4000 })
      return { screenshot: await shot(page, '20-audit-verified') }
    }, page)

    await step('save-load-reset', async () => {
      await page.getByRole('button', { name: 'Session menu' }).click()
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Save JSON/ }).click()])
      const saved = join(out, 'session.json')
      await download.saveAs(saved)
      await page.locator('.rng-dialog').getByRole('button', { name: /Reset/ }).click()
      await page.waitForTimeout(1500)
      const afterReset = await lastEvent(page)
      await page.getByRole('button', { name: 'Session menu' }).click()
      await page.locator('.rng-dialog input[type="file"]').setInputFiles(saved)
      await page.locator('.rng-toast', { hasText: /matches the saved one|did not match|failed/i }).first().waitFor({ timeout: 20000 }).catch(() => {})
      const toast = await page.locator('.rng-toast').allInnerTexts()
      rmSync(saved, { force: true })
      if (!toast.some((t) => /matches the saved one/.test(t))) throw new Error(`load toast: ${toast.join(' | ')}`)
      return { resetEvents: afterReset.events, toast }
    }, page)

    await step('guided-demo', async () => {
      await page.goto(`${base}/app/console?quality=low&autoquality=0&fly=0&guide=1`, { waitUntil: 'domcontentloaded' })
      await page.locator('.rng-guide').waitFor({ timeout: 20000 })
      await page.getByRole('button', { name: 'Do it' }).click()
      await page.waitForTimeout(2500)
      await page.getByRole('button', { name: 'Do it' }).click()
      await page.waitForTimeout(2500)
      return { screenshot: await shot(page, '21-guided-demo') }
    }, page)

    await step('auto-adversary', async () => {
      await page.goto(`${base}/app/console?preset=office-40&mode=auto&seed=7&quality=low&autoquality=0&fly=0`, { waitUntil: 'domcontentloaded' })
      await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      await page.waitForFunction(() => window.__precogRange?.hosts().length > 30, null, { timeout: 30000 })
      await page.getByRole('button', { name: 'Run', exact: true }).click()
      await page.waitForTimeout(9000)
      const s = await lastEvent(page)
      return { events: s.events, status: s.status, screenshot: await shot(page, '22-auto-adversary-office-40') }
    }, page)

    await step('lite-2d', async () => {
      await page.keyboard.press('l')
      await page.locator('.rng-lite svg').waitFor({ timeout: 8000 })
      const file = await shot(page, '23-lite-2d')
      await page.keyboard.press('l')
      await page.locator('.rng-canvas').waitFor({ timeout: 15000 })
      return { screenshot: file }
    }, page)

    await step('light-theme-and-help', async () => {
      await page.evaluate(() => { window.localStorage.setItem('precog-color-theme', 'light') })
      await page.goto(`${base}/app/console?quality=low&autoquality=0&fly=0`, { waitUntil: 'domcontentloaded' })
      await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      await page.waitForTimeout(4000)
      const light = await shot(page, '24-light-theme')
      await page.keyboard.press('?')
      await page.locator('.rng-dialog', { hasText: 'How to read' }).waitFor({ timeout: 4000 })
      const help = await shot(page, '25-help')
      await page.keyboard.press('Escape')
      await page.evaluate(() => { window.localStorage.setItem('precog-color-theme', 'dark') })
      return { light, help }
    }, page)

    await step('high-quality', async () => {
      // Software WebGL renders High (SSAO, reflections, 2048² shadows) at well under 1 FPS at full size:
      // take this screenshot at a smaller size so it completes.
      await page.setViewportSize({ width: 960, height: 600 })
      await page.goto(`${base}/app/console?preset=demo-6&mode=sandbox&seed=1337&quality=high&autoquality=0&fly=0`, { waitUntil: 'domcontentloaded' })
      await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      await page.waitForTimeout(5000)
      const stats = await rangeStats(page)
      const path = join(shots, '26-high-quality.png')
      await page.screenshot({ path, timeout: 120000 })
      await page.setViewportSize(viewport)
      return { stats, screenshot: path }
    }, page)

    await step('responsive', async () => {
      // Tablet and phone: every rail control must be reachable without a hidden sideways scroll.
      const sizes = [{ width: 820, height: 1180, name: '27-tablet.png' }, { width: 390, height: 844, name: '28-phone.png' }]
      const out = []
      for (const size of sizes) {
        await page.setViewportSize({ width: size.width, height: size.height })
        await page.goto(`${base}/app/console?preset=demo-6&mode=sandbox&seed=1337&quality=low&autoquality=0&fly=0`, { waitUntil: 'domcontentloaded' })
        await page.locator('.rng-canvas, .rng-lite').first().waitFor({ timeout: 30000 })
        await page.waitForTimeout(1500)
        const fit = await page.evaluate(() => {
          const rail = document.querySelector('.rng-rail')
          return {
            pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
            railOverflow: rail ? rail.scrollWidth - rail.clientWidth : null,
          }
        })
        if (fit.pageOverflow > 1) throw new Error(`${size.width}px: page overflows sideways by ${fit.pageOverflow}px`)
        if (fit.railOverflow > 1) throw new Error(`${size.width}px: rail hides ${fit.railOverflow}px of controls`)
        const path = join(shots, size.name)
        await page.screenshot({ path, timeout: 120000 })
        out.push({ ...size, ...fit, screenshot: path })
      }
      await page.setViewportSize(viewport)
      return out
    }, page)

    if (perf) {
      for (const preset of ['office-40', 'enterprise-120', 'datacenter-150']) {
        for (const quality of (process.env.RANGE_E2E_PERF_QUALITY || 'low,medium').split(',')) {
          await step(`perf-${preset}-${quality}`, async () => {
            await page.goto(`${base}/app/console?preset=${preset}&mode=sandbox&seed=1337&quality=${quality}&autoquality=0&fly=0`, { waitUntil: 'domcontentloaded' })
            await page.locator('.rng-canvas').waitFor({ timeout: 40000 })
            await page.waitForFunction(() => window.__precogRange?.hosts().length > 30, null, { timeout: 40000 })
            await page.waitForTimeout(3000)
            const stats = await sampleFps(page, 5000)
            report.perf.push({ preset, quality, renderer: stats.renderer, fps: stats.fps, avgMs: stats.avgMs, p95Ms: stats.p95Ms, calls: stats.calls, triangles: stats.triangles, geometries: stats.geometries, textures: stats.textures, programs: stats.programs })
            return { stats, screenshot: await shot(page, `perf-${preset}-${quality}`) }
          }, page)
        }
      }
    }
    await page.close()
  } finally {
    await context?.close()
    await browser.close()
    proc.child.kill()
    await Promise.race([new Promise((done) => proc.child.once('exit', done)), new Promise((done) => setTimeout(done, 6000))])
    for (let i = 0; i < 5; i += 1) {
      try { rmSync(dir, { recursive: true, force: true }); break } catch { await new Promise((r) => setTimeout(r, 800)) }
    }
  }
  const vids = readdirSync(videos).filter((f) => f.endsWith('.webm'))
  if (vids.length) renameSync(join(videos, vids[0]), join(videos, 'range-e2e.webm'))
  const ignorable = (t) => /favicon|Download the React DevTools/.test(t)
  report.consoleErrors = report.consoleErrors.filter((t) => !ignorable(t))
  report.finished = new Date().toISOString()
  report.passed = report.steps.filter((s) => s.ok).length
  report.failed = report.steps.filter((s) => !s.ok).length
  writeFileSync(join(out, 'range-e2e-report.json'), `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify({ passed: report.passed, failed: report.failed, consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length, httpErrors: report.httpErrors.length }, null, 2))
  if (report.failed || report.pageErrors.length || report.consoleErrors.length) process.exitCode = 1
}

main().catch((err) => { console.error(err); process.exit(1) })
