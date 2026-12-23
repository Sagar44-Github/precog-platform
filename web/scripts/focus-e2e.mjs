// Focus view, end to end, in the dark and the light theme (headless Chromium; no mouse takeover):
//   the button and Shift+F enter it; the app shell's sidebar, header and strips are hidden; the SIMULATION badge
//   stays; the canvas fills the window and is not blank (nodes at 3:1 or better); the control bar works (Start,
//   Run/Pause, step, Reset, camera modes, Exit); Esc and Shift+F leave; the bar fades when idle and returns on mouse
//   move; "Always show controls" keeps it; the inspector and its tabs work; the Crypto Lab and Stego Lab pages open;
//   a tour runs to the end in Focus view; the preference persists and Focus view never turns itself on at load;
//   1024 px has no overlap between the floating panels; no console errors.
//
//   node scripts/focus-e2e.mjs            (needs a fresh `npm run build`; writes web/e2e-artifacts/focus/)
//   FOCUS_THEMES=dark node scripts/focus-e2e.mjs
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55310'
const { GL_ARGS, login, measure, openConsole, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'focus')
const THEMES = (process.env.FOCUS_THEMES || 'dark,light').split(',')
const QUERY = '?preset=demo-6&mode=sandbox&seed=1337&quality=medium&autoquality=0&fly=0&ui=advanced'
const IDLE_MS = 3000
const results = []
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

async function check(name, fn) {
  const t0 = Date.now()
  try {
    const detail = await fn()
    results.push({ name, ok: true, ms: Date.now() - t0, detail })
    console.log(`ok   ${name}${detail ? ` - ${detail}` : ''}`)
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: err.message })
    console.log(`FAIL ${name}: ${err.message}`)
  }
}

const app = (page) => page.locator('.rng-app')
const focusOn = async (page) => (await app(page).getAttribute('data-focus-view')) === 'on'
const shown = (page, sel) => page.locator(sel).first().isVisible().catch(() => false)
async function wake(page) {
  await page.mouse.move(400 + Math.random() * 100, 400)
  await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-controls') !== 'hidden', null, { timeout: 4000 })
  await page.waitForTimeout(300)
}
async function enterByButton(page) {
  await page.getByRole('button', { name: 'Focus view', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-view') === 'on', null, { timeout: 5000 })
  await page.waitForTimeout(500)
}
async function exitAll(page) {
  if (await focusOn(page)) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  if (await focusOn(page)) { await wake(page); await page.getByRole('button', { name: 'Exit focus view' }).click() }
}
/** Rectangles of the floating panels that are showing; any pair that overlaps by more than 2 px is reported. */
async function overlaps(page) {
  return page.evaluate(() => {
    const sels = ['.c-top-state', '.rng-session-control', '.rng-rail', '.rng-status', '.rng-tools', '.rng-inspector', '.rng-timeline', '.rng-corner', '.c-map-heading > div:first-child', '.c-map-totals']
    const boxes = sels.map((s) => [s, document.querySelector(s)]).filter(([, el]) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0)
      .map(([s, el]) => [s, el.getBoundingClientRect()])
    const bad = []
    for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
      const [sa, a] = boxes[i]; const [sb, b] = boxes[j]
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (w > 2 && h > 2) bad.push(`${sa} × ${sb}`)
    }
    const off = boxes.filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(([s]) => s)
    return { bad, off }
  })
}

async function themeRun(browser, theme, errors) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
  await context.addInitScript((t) => {
    try {
      localStorage.setItem('precog-color-theme', t)
      localStorage.setItem('precog.range.hint-camera', 'done')
      localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] }))
    } catch { /* ignore */ }
  }, theme)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && !/service worker|favicon/i.test(m.text())) errors.push(`${theme}: ${m.text().slice(0, 200)}`) })
  await login(page)
  await openConsole(page, QUERY)
  console.log(`-- ${theme}`)

  await check(`${theme}: Focus view hides the sidebar and header; the canvas fills the window`, async () => {
    assert(await shown(page, '.app-sidebar') && await shown(page, '.app-topbar'), 'shell chrome not showing before Focus view')
    assert(!(await focusOn(page)), 'Focus view on at load')
    await enterByButton(page)
    for (const sel of ['.app-sidebar', '.app-topbar', '.app-breadcrumb']) assert(!(await shown(page, sel)), `${sel} still visible`)
    assert(await shown(page, '.rng-sim'), 'SIMULATION badge hidden')
    const box = await page.locator('.rng-canvas').boundingBox()
    const vp = page.viewportSize()
    assert(box && box.x <= 1 && box.y <= 1 && box.width >= vp.width - 2 && box.height >= vp.height - 2, `canvas ${JSON.stringify(box)} does not fill ${vp.width}x${vp.height}`)
    const fs = await page.evaluate(() => Boolean(document.fullscreenElement))
    await page.screenshot({ path: join(shots, `${theme}-focus.png`) })
    return `canvas ${Math.round(box.width)}x${Math.round(box.height)}, browser fullscreen ${fs ? 'granted' : 'refused, in-window fallback'}`
  })

  await check(`${theme}: the scene is not blank and every host has 3:1 contrast`, async () => {
    const m = await measure(page)
    assert(m.nodes >= 5, `only ${m.nodes} hosts on screen`)
    assert(m.minNodeContrast >= 3, `min node contrast ${m.minNodeContrast} (${m.nodesBelow3.join(', ')})`)
    return `${m.nodes} hosts, min contrast ${m.minNodeContrast}, ${m.labels.visible} labels, label contrast ${m.labels.minContrast}`
  })

  await check(`${theme}: the control bar works: Start, Run and Pause, step, Reset, camera modes`, async () => {
    await wake(page)
    await page.locator('.c-btn-start').click()
    await page.waitForFunction(() => window.__precogRange?.hosts().length > 0, null, { timeout: 30000 })
    await page.waitForTimeout(1500)
    assert(await focusOn(page), 'Start left Focus view')
    await wake(page)
    const tick0 = await page.locator('.rng-status .c-replay-word').first().innerText()
    await page.getByRole('button', { name: 'Advance one tick' }).click()
    await page.waitForTimeout(1200)
    await wake(page)
    await page.getByRole('button', { name: 'Run', exact: true }).click()
    await page.getByRole('button', { name: 'Pause', exact: true }).waitFor({ timeout: 5000 })
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.getByRole('button', { name: 'Run', exact: true }).waitFor({ timeout: 5000 })
    const word = await page.locator('.rng-status .c-replay-word').first().innerText()
    assert(/tick [1-9]/.test(word), `clock did not move: "${word}" (before: "${tick0}")`)
    const camera = page.getByRole('combobox', { name: 'Camera mode' })
    for (const mode of ['orbit', 'tactical', 'map']) {
      await wake(page)
      await camera.selectOption(mode)
      await page.waitForTimeout(400)
      const now = await page.evaluate(() => window.__precogRange.internals().rig.mode)
      assert(now === mode, `camera ${now} instead of ${mode}`)
    }
    await wake(page)
    await page.getByRole('button', { name: 'Reset session' }).click()
    await page.waitForFunction(() => /tick 0\//.test(document.querySelector('.rng-status .c-replay-word')?.textContent || ''), null, { timeout: 15000 })
    assert(await focusOn(page), 'the controls left Focus view')
    return word
  })

  await check(`${theme}: the bar fades after ${IDLE_MS / 1000} s idle, comes back on mouse move; Always show keeps it`, async () => {
    await page.mouse.move(700, 420)
    await page.locator('.rng-canvas').focus().catch(() => {})
    await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-controls') === 'hidden', null, { timeout: IDLE_MS + 4000 })
    const faded = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.rng-rail')).opacity))
    await page.waitForTimeout(400)
    const opacity = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.rng-rail')).opacity))
    assert(opacity < 0.05, `bar still showing (opacity ${opacity}, ${faded})`)
    assert(await shown(page, '.rng-sim') && await shown(page, '.rng-status'), 'the badge or the status strip faded too')
    await wake(page)
    assert(await page.evaluate(() => Number(getComputedStyle(document.querySelector('.rng-rail')).opacity)) > 0.9, 'bar did not come back')
    await page.getByRole('button', { name: 'Always show controls' }).click()
    await page.mouse.move(650, 400)
    await page.waitForTimeout(IDLE_MS + 1200)
    assert(await app(page).getAttribute('data-focus-controls') === 'shown', 'Always show did not keep the bar')
    await page.getByRole('button', { name: 'Always show controls' }).click()
    return 'faded, returned, pinned'
  })

  await check(`${theme}: a keyboard user keeps the bar while tabbing through it`, async () => {
    await wake(page)
    await page.getByRole('button', { name: 'Exit focus view' }).focus()
    await page.keyboard.press('Shift+Tab')
    await page.waitForTimeout(IDLE_MS + 1200)
    const state = await app(page).getAttribute('data-focus-controls')
    const opacity = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.rng-rail')).opacity))
    assert(state === 'shown' || opacity > 0.9, `bar faded under keyboard focus (${state}, ${opacity})`)
    await page.locator('.rng-canvas').focus().catch(() => {})
    return state
  })

  await check(`${theme}: inspector and timeline fold and come back; the tabs work`, async () => {
    await wake(page)
    if ((await app(page).getAttribute('data-focus-inspector')) === 'open') await page.getByRole('button', { name: 'Inspector panel' }).click()
    assert(!(await shown(page, '.rng-inspector')), 'inspector not folded')
    await page.getByRole('button', { name: 'Timeline panel' }).click()
    assert(!(await shown(page, '.rng-timeline')), 'timeline not folded')
    await wake(page)
    await page.getByRole('button', { name: 'Timeline panel' }).click()
    assert(await shown(page, '.rng-timeline'), 'timeline did not come back')
    await wake(page)
    await page.getByRole('button', { name: 'Inspector panel' }).click()
    assert(await shown(page, '.rng-inspector'), 'inspector did not come back')
    await page.locator('#rng-tab-forecast').click()
    assert(await shown(page, '#rng-tabpanel-forecast'), 'the Forecast tab did not open')
    assert(await focusOn(page), 'the tab left Focus view')
    return 'ok'
  })

  await check(`${theme}: no floating panel overlaps another at 1366 and 1024 px`, async () => {
    await wake(page)
    const wide = await overlaps(page)
    // A window in browser fullscreen cannot be resized, so 1024 px gets its own page (same sign-in).
    const small = await context.newPage()
    await small.setViewportSize({ width: 1024, height: 700 })
    small.on('pageerror', (e) => errors.push(`${theme} 1024: ${e.message}`))
    await small.goto(page.url(), { waitUntil: 'domcontentloaded' })
    await small.locator('.rng-canvas').waitFor({ timeout: 30000 })
    await small.waitForTimeout(2500)
    await enterByButton(small)
    await wake(small)
    const narrow = await overlaps(small)
    await small.screenshot({ path: join(shots, `${theme}-focus-1024.png`) })
    await small.close()
    await page.bringToFront()
    assert(!wide.bad.length && !wide.off.length, `1366: ${[...wide.bad, ...wide.off].join(', ')}`)
    assert(!narrow.bad.length && !narrow.off.length, `1024: ${[...narrow.bad, ...narrow.off].join(', ')}`)
    return 'clear'
  })

  await check(`${theme}: Esc leaves; Shift+F enters and leaves; the shell comes back`, async () => {
    await page.locator('.rng-canvas').focus().catch(() => {})
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-view') === 'off', null, { timeout: 4000 })
    assert(await shown(page, '.app-sidebar') && await shown(page, '.app-topbar'), 'shell did not come back after Esc')
    const left = await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 3000 }).then(() => true, () => false)
    assert(left, 'still in browser fullscreen 3 s after Esc')
    await page.keyboard.press('Shift+F')
    await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-view') === 'on', null, { timeout: 4000 })
    await page.keyboard.press('Shift+F')
    await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-view') === 'off', null, { timeout: 4000 })
    assert(!(await page.evaluate(() => document.documentElement.hasAttribute('data-precog-focus'))), 'html still marked')
    return 'ok'
  })

  await check(`${theme}: the help overlay lists Shift+F`, async () => {
    await page.keyboard.press('?')
    const text = await page.locator('.rng-dialog').innerText()
    await page.keyboard.press('Escape')
    assert(/Shift\+F/.test(text) && /Focus view/.test(text), 'Shift+F missing from the help overlay')
  })

  await check(`${theme}: a tour runs to the end in Focus view and Focus view stays on`, async () => {
    await page.keyboard.press('Shift+F')
    await page.waitForFunction(() => document.querySelector('.rng-app')?.getAttribute('data-focus-view') === 'on', null, { timeout: 4000 })
    await wake(page)
    await page.getByRole('button', { name: 'Help and tours' }).click()
    await page.getByRole('dialog', { name: 'Help and tours' }).waitFor({ timeout: 4000 })
    await page.getByRole('button', { name: /^(Start|Replay) the Both teams tour$/ }).click()
    const pop = page.locator('.tour-pop')
    await pop.waitFor({ timeout: 10000 })
    let steps = 0
    let spotless = 0
    for (let guard = 0; guard < 40 && await pop.count(); guard += 1) {
      await page.waitForFunction(() => { const p = document.querySelector('.tour-pop'); return !p || !/Getting the simulation ready/.test(p.innerText) }, null, { timeout: 45000 })
      if (!(await pop.count())) break
      await page.waitForTimeout(400)
      const eyebrow = await page.locator('.tour-eyebrow').innerText().catch(() => '')
      const m = eyebrow.match(/STEP (\d+) OF (\d+)/)
      if (!m) continue
      const n = Number(m[1])
      if (n > steps) {
        steps = n
        if (!(await page.locator('.tour-spot').count())) spotless += 1
        assert(await focusOn(page), `step ${n} left Focus view`)
        const ctl = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.rng-rail')).opacity))
        assert(ctl > 0.9, `step ${n}: the control bar faded during the tour`)
        await page.screenshot({ path: join(shots, `${theme}-focus-tour-${String(n).padStart(2, '0')}.png`) })
      }
      const doIt = page.getByRole('button', { name: 'Do it for me' })
      if (await doIt.count()) {
        await doIt.click()
        await page.waitForFunction((k) => { const c = document.querySelector('.tour-eyebrow')?.innerText.match(/STEP (\d+)/); return !document.querySelector('.tour-pop') || (c && Number(c[1]) > k) }, n, { timeout: 60000 })
      } else {
        await page.locator('.tour-next').click()
        if (n === Number(m[2])) break
      }
    }
    await pop.waitFor({ state: 'detached', timeout: 15000 })
    assert(steps >= 6, `only ${steps} steps`)
    assert(await focusOn(page), 'the tour ended Focus view')
    return `${steps} steps, ${spotless} without a spotlight (a step with no target)`
  })

  await check(`${theme}: the choice to always show controls persists; Focus view never turns on by itself at load`, async () => {
    await wake(page)
    await page.getByRole('button', { name: 'Always show controls' }).click()
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('precog.range.focus') || 'null'))
    assert(saved?.alwaysShow === true, `not saved: ${JSON.stringify(saved)}`)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
    await page.waitForTimeout(1500)
    assert(!(await focusOn(page)), 'Focus view turned itself on at load')
    assert(!(await page.evaluate(() => Boolean(document.fullscreenElement))), 'fullscreen at load')
    await enterByButton(page)
    await page.mouse.move(600, 400)
    await page.waitForTimeout(IDLE_MS + 1200)
    assert(await app(page).getAttribute('data-focus-controls') === 'shown', 'the saved Always show did not apply')
    await page.getByRole('button', { name: 'Always show controls' }).click()
    await exitAll(page)
    return JSON.stringify(saved)
  })

  await check(`${theme}: Simple mode in Focus view shows the goal, the short action bar and Start`, async () => {
    await page.goto(page.url().replace(/ui=advanced/, 'ui=simple'), { waitUntil: 'domcontentloaded' })
    await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
    await page.waitForTimeout(2500)
    await enterByButton(page)
    for (const sel of ['.rng-goal', '.rng-actionbar', '.c-btn-start', '.rng-sim', '.rng-status']) assert(await shown(page, sel), `${sel} missing`)
    const o = await overlaps(page)
    await page.screenshot({ path: join(shots, `${theme}-focus-simple.png`) })
    await exitAll(page)
    assert(!o.bad.length && !o.off.length, [...o.bad, ...o.off].join(', '))
    return 'ok'
  })

  await check(`${theme}: from Focus view the Crypto Lab and Stego Lab pages open with the normal shell, and the session waits`, async () => {
    const events = () => page.locator('.rng-timeline .rng-event').count()
    const before = await events()
    for (const lab of ['Crypto Lab', 'Stego Lab']) {
      await enterByButton(page)
      await wake(page)
      await page.locator('.rng-rail').getByRole('link', { name: lab, exact: true }).click()
      await page.locator('.lab-page h2', { hasText: lab }).waitFor({ timeout: 15000 })
      assert(await shown(page, '.app-sidebar') && await shown(page, '.app-topbar'), `${lab}: the shell is still hidden`)
      assert(await page.waitForFunction(() => !document.fullscreenElement, null, { timeout: 3000 }).then(() => true, () => false), `${lab}: still in browser fullscreen`)
      await page.goBack()
      await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      await page.waitForTimeout(2000)
      assert(!(await focusOn(page)), 'Focus view turned itself on')
    }
    assert(await events() === before, `the session changed: ${before} events before, ${await events()} after`)
    return `${before} events before and after`
  })
  await context.close()
}

export async function run() {
  mkdirSync(shots, { recursive: true })
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-focus-')))
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  const errors = []
  try {
    await waitForBackend(proc)
    for (const theme of THEMES) await themeRun(browser, theme, errors)
  } finally {
    await browser.close()
    proc.child.kill()
  }
  results.push(errors.length ? { name: 'no console errors', ok: false, error: errors.slice(0, 5).join(' | ') } : { name: 'no console errors', ok: true })
  console.log(errors.length ? `FAIL no console errors: ${errors.slice(0, 5).join(' | ')}` : 'ok   no console errors')
  writeFileSync(join(shots, 'results.json'), JSON.stringify(results, null, 2))
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} passed`)
  if (failed.length) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch((err) => { console.error(err); process.exitCode = 1 })
