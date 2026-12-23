// Release check (Part 2 step D): start a throwaway DATA_MODE=live backend that serves the committed Flask bundle
// (lead-core/backend/web_dist), confirm /app/ and /api/x/health answer 200, that the served page is this bundle (same
// entry script as web_dist/index.html, and it carries this release's strings), and capture the 3D console and the
// replay in light and dark themes with a non-blank canvas and no console errors.
//
//   node scripts/release-check.mjs           (writes web/e2e-artifacts/release/)
import { chromium } from './browser.mjs'
import { PNG } from 'pngjs'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55240'
process.env.UX_DATA_MODE = 'live'
process.env.UX_WEB_DIST = 'bundle'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const bundle = join(repoRoot, 'lead-core', 'backend', 'web_dist')
const out = resolve(repoRoot, 'web/e2e-artifacts/release')
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`) }

// Distinct colours (4 bits per channel) in a screenshot of the 3D canvas: a blank or single-colour canvas scores 1-2.
async function canvasPixels(page) {
  const png = PNG.sync.read(await page.locator('.rng-canvas canvas, canvas.rng-canvas').first().screenshot())
  const seen = new Set()
  for (let i = 0; i < png.data.length; i += 16) seen.add(`${png.data[i] >> 4},${png.data[i + 1] >> 4},${png.data[i + 2] >> 4}`)
  return { colours: seen.size }
}

async function main() {
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'precog-release-'))
  const proc = startBackend(dir)
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  try {
    const health = await waitForBackend(proc)
    const healthReply = await fetch(`${base}/api/x/health`)
    check('/api/x/health answers 200', healthReply.status === 200, JSON.stringify({ data_mode: health.data_mode ?? health.mode ?? null }))
    check('the backend runs in DATA_MODE=live', JSON.stringify(health).includes('live'))
    const appReply = await fetch(`${base}/app/`)
    const served = await appReply.text()
    check('/app/ answers 200', appReply.status === 200)
    const entry = (readFileSync(join(bundle, 'index.html'), 'utf8').match(/src="([^"]+index-[^"]+\.js)"/) || [])[1]
    check('/app/ serves the committed bundle (same entry script)', entry && served.includes(entry), entry)
    const assets = readdirSync(join(bundle, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(bundle, 'assets', f), 'utf8')).join('\n')
    for (const text of ['Expiry not reported by the server', 'Live channel frame', 'not recorded on this event', 'Exit focus view', 'Always show controls',
      'What we measured', 'Does it survive?', 'No attack to answer yet', 'Best possible']) {
      check(`the bundle carries this release's text "${text}"`, assets.includes(text))
    }
    const errors = []
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } }, theme)
      const page = await context.newPage()
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`${theme}: ${m.text().slice(0, 160)}`) })
      page.on('pageerror', (e) => errors.push(`${theme} pageerror: ${String(e.message).slice(0, 160)}`))
      await login(page)
      await page.goto(`${base}/app/console`, { waitUntil: 'domcontentloaded' })
      await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      await page.locator('.rng-loading').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {})
      const start = page.getByRole('button', { name: 'Start session' })
      if (await start.isVisible().catch(() => false)) await start.click()
      await page.waitForFunction(() => window.__precogRange && window.__precogRange.hosts().length > 0, null, { timeout: 30000 }).catch(() => {})
      await page.waitForTimeout(3000)
      const hosts = await page.evaluate(() => window.__precogRange?.hosts?.().length ?? null)
      check(`${theme}: the 3D console shows its hosts`, hosts > 0, `${hosts} hosts`)
      const applied = await page.evaluate(() => document.documentElement.dataset.theme || document.documentElement.className)
      check(`${theme}: the 3D console opens with the ${theme} theme`, String(applied).includes(theme), String(applied))
      const pixels = await canvasPixels(page)
      check(`${theme}: the 3D canvas is not blank`, pixels.colours >= 12, `${pixels.colours} distinct colours`)
      await page.screenshot({ path: join(out, `console-${theme}.png`) })
      await page.goto(`${base}/app/scenarios/replay`, { waitUntil: 'domcontentloaded' })
      await page.locator('.c-app').waitFor({ timeout: 15000 })
      await page.waitForTimeout(1500)
      check(`${theme}: the replay opens`, await page.locator('.c-app').isVisible())
      await page.screenshot({ path: join(out, `replay-${theme}.png`) })
      await context.close()
    }
    check('no console errors in either theme', errors.length === 0, errors.slice(0, 3).join(' | '))
  } catch (err) {
    check('the run finished', false, err.message.split('\n')[0])
    console.error(proc.log().slice(-2000))
  } finally {
    await browser.close()
    proc.child.kill()
    writeFileSync(join(out, 'release-check.json'), JSON.stringify({ when: new Date().toISOString(), results }, null, 2))
    await new Promise((r) => setTimeout(r, 1500))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

main().catch((err) => { console.error(err); process.exitCode = 1 })
