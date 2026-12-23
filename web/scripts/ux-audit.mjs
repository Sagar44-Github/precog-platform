// Headless UX audit of the live console (/app/console). Captures the Network view in light and dark themes, at
// 1366x768 and 1920x1080, in three states (idle, mid-attack, shadowed), and measures what the UX review complained
// about: node-versus-background contrast on the bare canvas, how many labels are visible, how many overlap, FPS.
//
//   node scripts/ux-audit.mjs                     writes docs/ux/<tag>-*.png and docs/ux/<tag>-metrics.json
//   UX_TAG=after node scripts/ux-audit.mjs        label the run (default "before")
//   UX_ASSERT=1 node scripts/ux-audit.mjs         fail when contrast or overlaps miss the targets
//   UX_GPU=0 node scripts/ux-audit.mjs            SwiftShader instead of the headless GPU
//
// It starts a throwaway backend (random admin password, never printed; own SQLite and data folder), so the
// developer's .env is never read. No mouse takeover: Playwright drives its own headless Chromium.
import { chromium } from './browser.mjs'
import { PNG } from 'pngjs'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const tag = process.env.UX_TAG || 'before'
const out = resolve(repoRoot, process.env.UX_OUT || 'docs/ux')
const port = Number(process.env.UX_PORT || 55190)
export const base = `http://127.0.0.1:${port}`
export const password = randomBytes(18).toString('hex')
const gpu = process.env.UX_GPU !== '0'
// UX_ASSERT=contrast,labels (or 1 for all): which targets fail the run.
const checks = new Set(process.env.UX_ASSERT === '1' ? ['contrast', 'labels'] : String(process.env.UX_ASSERT || '').split(',').filter(Boolean))
const THEMES = ['light', 'dark']
const VIEWPORTS = [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]
const NODE_CONTRAST = 3
const MAX_OVERLAPS = 1

export function startBackend(dir) {
  const env = {
    ...process.env,
    SECRET_KEY: randomBytes(32).toString('hex'), ADMIN_PASSWORD: password,
    DATABASE_URL: `sqlite:///${join(dir, 'ux.sqlite').replaceAll('\\', '/')}`, DATA_MODE: process.env.UX_DATA_MODE || 'sample',
    PRECOG_DATA_DIR: join(dir, 'data'), HOST: '127.0.0.1', PORT: String(port), WEB_DIST: join(repoRoot, 'web', 'dist'),
    COOKIE_SECURE: '0', AUTO_TRAIN_MODEL: '1', VALIDATE_CONTRACTS: '1', PUSH_WATCHER: '0',
  }
  // UX_WEB_DIST=bundle serves the hosted Flask bundle (lead-core/backend/web_dist) instead of web/dist; any other
  // value is a path to another build (a work-in-progress build while web/dist is busy).
  if (process.env.UX_WEB_DIST === 'bundle') delete env.WEB_DIST
  else if (process.env.UX_WEB_DIST) env.WEB_DIST = resolve(process.env.UX_WEB_DIST)
  const python = process.env.PYTHON || join(repoRoot, '.venv', 'Scripts', 'python.exe')
  const child = spawn(python, ['lead-core/backend/run_app.py'], { cwd: repoRoot, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let log = ''
  child.stdout.on('data', (c) => { log = (log + c).slice(-20000) })
  child.stderr.on('data', (c) => { log = (log + c).slice(-20000) })
  // Whatever ends this script also ends its backend: a leftover one would keep the port with another password.
  process.once('exit', () => { try { child.kill() } catch { /* already gone */ } })
  return { child, log: () => log }
}

export async function waitForBackend(proc) {
  const deadline = Date.now() + 150000
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) throw new Error(`Backend exited early:\n${proc.log()}`)
    try { const r = await fetch(`${base}/api/x/health`); if (r.ok) return r.json() } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Backend did not start:\n${proc.log()}`)
}

// ---------- colour maths (WCAG 2.x relative luminance) ----------
function channel(v) { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
export function luminance([r, g, b]) { return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b) }
export function contrast(a, b) { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

/** Parses a computed CSS colour (rgb/rgba/color(srgb ...)) and composites it over `under`. */
export function rgba(value, under = [255, 255, 255]) {
  const nums = String(value).match(/-?[\d.]+/g)?.map(Number) || [0, 0, 0, 0]
  const unit = String(value).startsWith('color(')
  const [r, g, b] = nums.slice(0, 3).map((n) => (unit ? n * 255 : n))
  const a = nums.length > 3 ? nums[3] : 1
  return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a)]
}

function pixel(png, x, y) {
  const i = (png.width * Math.round(y) + Math.round(x)) * 4
  return [png.data[i], png.data[i + 1], png.data[i + 2]]
}

/** The most common colour of the canvas: the background the nodes have to stand out from. */
function dominant(png) {
  const counts = new Map()
  for (let i = 0; i < png.data.length; i += 4 * 9) {
    const key = (png.data[i] >> 2) << 12 | (png.data[i + 1] >> 2) << 6 | (png.data[i + 2] >> 2)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  let best = 0; let key = 0
  for (const [k, n] of counts) if (n > best) { best = n; key = k }
  return [((key >> 12) & 63) << 2, ((key >> 6) & 63) << 2, (key & 63) << 2]
}

/** Best contrast within a small disc around a host's screen point (the host body may not sit exactly on it). */
function nodeContrast(png, x, y, bg) {
  let best = 1
  for (let dy = -6; dy <= 6; dy += 2) for (let dx = -6; dx <= 6; dx += 2) {
    const px = x + dx; const py = y + dy
    if (px < 0 || py < 0 || px >= png.width || py >= png.height) continue
    best = Math.max(best, contrast(pixel(png, px, py), bg))
  }
  return best
}

export async function canvasOnly(page) {
  // Hide every DOM layer over the canvas (labels, HUD) for the shot, then restore it.
  await page.addStyleTag({ content: '.rng-app * { visibility: hidden !important } .rng-app canvas.rng-canvas { visibility: visible !important }' }).then((h) => h.evaluate((el) => el.setAttribute('data-ux-hide', '1')))
  await page.waitForTimeout(150)
  const box = await page.locator('.rng-canvas').boundingBox()
  const buffer = await page.screenshot({ clip: box })
  await page.evaluate(() => document.querySelector('style[data-ux-hide]')?.remove())
  return { png: PNG.sync.read(buffer), box }
}

export async function measure(page) {
  const { png, box } = await canvasOnly(page)
  const bg = dominant(png)
  const points = await page.evaluate(() => {
    const api = window.__precogRange
    return api.hosts().map((id) => ({ id, ...(api.screenPoint(id) || {}) }))
  })
  const nodes = points.filter((p) => p.visible !== false && p.x >= box.x && p.y >= box.y && p.x < box.x + box.width && p.y < box.y + box.height)
    .map((p) => ({ id: p.id, contrast: Number(nodeContrast(png, p.x - box.x, p.y - box.y, bg).toFixed(2)) }))
  const labels = await page.evaluate(() => {
    const stage = document.querySelector('.rng-canvas').getBoundingClientRect()
    const els = [...document.querySelectorAll('.rng-labels .rng-label')].filter((el) => {
      const s = getComputedStyle(el)
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.05) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.right > stage.left && r.left < stage.right && r.bottom > stage.top && r.top < stage.bottom
    })
    const rects = els.map((el) => el.getBoundingClientRect())
    let overlaps = 0
    for (let i = 0; i < rects.length; i += 1) for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i]; const b = rects[j]
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (w > 2 && h > 2) overlaps += 1
    }
    const map = document.querySelector('.rng-minimap-wrap, .rng-minimap')?.getBoundingClientRect()
    const hostPts = window.__precogRange.hosts().map((id) => window.__precogRange.screenPoint(id)).filter((p) => p && p.visible !== false)
    const coveringHosts = rects.filter((r) => hostPts.some((p) => p.x > r.left + 2 && p.x < r.right - 2 && p.y > r.top + 2 && p.y < r.bottom - 2)).length
    const colours = els.slice(0, 30).flatMap((el) => [el.querySelector('b') || el, el.querySelector('span')].filter(Boolean).map((t) => ({ fg: getComputedStyle(t).color, bg: getComputedStyle(el).backgroundColor })))
    return { visible: rects.length, overlaps, coveringHosts, colours, minimapShare: map ? Number(((map.width * map.height) / (stage.width * stage.height)).toFixed(3)) : 0 }
  })
  const stats = await page.evaluate(() => window.__precogRange.stats())
  const labelContrasts = labels.colours.map(({ fg, bg: lb }) => contrast(rgba(fg, bg), rgba(lb, bg)))
  delete labels.colours
  labels.minContrast = labelContrasts.length ? Number(Math.min(...labelContrasts).toFixed(2)) : null
  const sorted = nodes.map((n) => n.contrast).sort((a, b) => a - b)
  return {
    background: bg, nodes: nodes.length, minNodeContrast: sorted[0] ?? null, medianNodeContrast: sorted[Math.floor(sorted.length / 2)] ?? null,
    nodesBelow3: nodes.filter((n) => n.contrast < NODE_CONTRAST).map((n) => n.id),
    labels, fps: Number((stats?.fps || 0).toFixed(1)), drawCalls: stats?.calls ?? stats?.drawCalls ?? null, renderer: stats?.renderer,
  }
}

export async function act(page, side, action, target) {
  return page.evaluate(async ([s, a, t]) => {
    const r = await fetch('/api/x/range/action', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify({ side: s, action: a, target: t }) })
    return r.json()
  }, [side, action, target])
}

export async function session(page) {
  return page.evaluate(async () => (await fetch('/api/x/range/session?since=0', { credentials: 'same-origin' })).json())
}

export async function openConsole(page, query = '') {
  await page.goto(`${base}/app/console${query}`, { waitUntil: 'domcontentloaded' })
  await page.locator('.rng-canvas').waitFor({ timeout: 30000 }).catch(async (err) => {
    await page.screenshot({ path: join(out, `${tag}-failure.png`) }).catch(() => {})
    throw new Error(`no 3D canvas at ${page.url()}: ${(await page.locator('body').innerText().catch(() => '')).slice(0, 300).replace(/\s+/g, ' ')}`)
  })
  await page.waitForFunction(() => window.__precogRange && window.__precogRange.hosts().length > 0, null, { timeout: 30000 })
  await page.locator('.rng-loading').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(3000)
}

export async function login(page) {
  await page.goto(`${base}/app/login`, { waitUntil: 'domcontentloaded' })
  await page.locator('#login-username').fill('admin')
  await page.locator('#login-password').fill(password)
  await page.locator('button[type="submit"]').click()
  await page.waitForURL('**/app/console', { timeout: 30000 }).catch(async (err) => {
    const text = (await page.locator('body').innerText().catch(() => '')).slice(0, 400).replace(/\s+/g, ' ')
    throw new Error(`sign-in did not reach the console (${err.message.split('\n')[0]}) at ${page.url()}: ${text}`)
  })
}

export const GL_ARGS = gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']

async function main() {
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'precog-ux-'))
  const proc = startBackend(dir)
  const args = gpu ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader']
  const browser = await chromium.launch({ headless: true, args })
  const report = { tag, started: new Date().toISOString(), gpu, runs: [], consoleErrors: [], failures: [] }
  try {
    await waitForBackend(proc)
    for (const theme of THEMES) {
      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
        await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } }, theme)
        const page = await context.newPage()
        page.on('console', (m) => { if (m.type() === 'error') report.consoleErrors.push(`${theme} ${viewport.width}: ${m.text().slice(0, 200)}`) })
        page.on('pageerror', (e) => report.consoleErrors.push(`${theme} ${viewport.width} pageerror: ${String(e.message).slice(0, 200)}`))
        await page.goto(`${base}/app/login`, { waitUntil: 'domcontentloaded' })
        await page.locator('#login-username').fill('admin')
        await page.locator('#login-password').fill(password)
        await page.locator('button[type="submit"]').click()
        await page.waitForURL('**/app/console', { timeout: 60000 })
        const size = `${viewport.width}x${viewport.height}`
        const record = async (state) => {
          const m = await measure(page)
          const file = `${tag}-${theme}-${size}-${state}.png`
          await page.screenshot({ path: join(out, file) })
          report.runs.push({ theme, viewport: size, state, file, ...m })
          console.log(`${theme} ${size} ${state}: nodes ${m.nodes}, min contrast ${m.minNodeContrast}, labels ${m.labels.visible} (${m.labels.overlaps} overlapping, ${m.labels.coveringHosts} over a host, min text contrast ${m.labels.minContrast}), minimap ${m.labels.minimapShare}, ${m.fps} FPS, ${m.drawCalls} calls`)
          if (checks.has('contrast') && m.labels.minContrast !== null && m.labels.minContrast < 4.5) report.failures.push(`${file}: label text contrast ${m.labels.minContrast} < 4.5`)
          if (checks.has('contrast') && m.minNodeContrast !== null && m.minNodeContrast < NODE_CONTRAST) report.failures.push(`${file}: node contrast ${m.minNodeContrast} < ${NODE_CONTRAST} (${m.nodesBelow3.join(', ')})`)
          if (checks.has('labels') && m.labels.overlaps > MAX_OVERLAPS) report.failures.push(`${file}: ${m.labels.overlaps} overlapping label pairs`)
        }
        await openConsole(page, '?preset=demo-6&mode=sandbox&seed=1337&quality=medium&autoquality=0&fly=0')
        await record('idle')
        let compromised = false
        for (let i = 0; i < 8 && !compromised; i += 1) {
          await act(page, 'attacker', 'initial_access', 'host-a')
          compromised = (await session(page)).hosts?.['host-a']?.state === 'compromised'
        }
        await act(page, 'attacker', 'scan', 'host-a')
        await openConsole(page)
        await record('mid-attack')
        const s = await session(page)
        const target = s.forecast?.targets?.[0]?.host_id
        if (target) await act(page, 'defender', 'shadow', target)
        await openConsole(page)
        await record('shadowed')
        await context.close()
      }
    }
  } catch (err) {
    report.failures.push(`run aborted: ${err.message}`)
    console.error(err)
  } finally {
    await browser.close()
    proc.child.kill()
    await new Promise((r) => { if (proc.child.exitCode !== null) r(); else proc.child.once('exit', r); setTimeout(r, 5000) })
    try { rmSync(dir, { recursive: true, force: true }) } catch { /* the OS may still hold the SQLite file */ }
    writeFileSync(join(out, `${tag}-metrics.json`), JSON.stringify(report, null, 2))
  }
  if (report.failures.length) {
    console.log(`FAIL\n${report.failures.join('\n')}`)
    process.exitCode = 1
  } else console.log(`done: ${report.runs.length} captures, ${report.consoleErrors.length} console errors`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err); process.exitCode = 1 })
}
