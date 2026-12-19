// Headless tour checks (Playwright, no mouse takeover): in light and dark, the welcome tour starts on a first
// visit, every tour runs to the end ("Do it for me" on do steps), Skip and Esc work, progress persists across a
// reload and a tour can be replayed from the menu; focus stays in the popover, the live region announces steps,
// presenter mode advances by itself, reduced motion turns transitions off, the popover stays on screen when the
// window changes size, and no console errors. One screenshot per step to web/e2e-artifacts/tours/.
// Usage: node scripts/tours-e2e.mjs   (TOURS_ONLY=welcome,red to run some tours; UX_GPU=0 for software WebGL)
import { chromium } from 'playwright'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { base, GL_ARGS, login, startBackend, waitForBackend } from './ux-audit.mjs'

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'tours')
mkdirSync(shots, { recursive: true })
const only = process.env.TOURS_ONLY ? new Set(process.env.TOURS_ONLY.split(',')) : null
const results = []
const assert = (ok, msg) => { if (!ok) throw new Error(msg) }

async function check(name, fn) {
  const t0 = Date.now()
  try {
    const note = await fn()
    results.push({ name, ok: true, ms: Date.now() - t0, note: note || '' })
    console.log(`ok   ${name}${note ? ` - ${note}` : ''}`)
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: String(err?.message || err).slice(0, 600) })
    console.log(`FAIL ${name}: ${String(err?.message || err).split('\n')[0]}`)
  }
}

const pop = (page) => page.locator('.tour-pop')
const counter = async (page) => {
  const t = await page.locator('.tour-eyebrow').innerText()
  const m = t.match(/STEP (\d+) OF (\d+)/)
  return m ? [Number(m[1]), Number(m[2])] : null
}
const progress = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('precog.range.tours') || 'null'))
const CONSOLE = `${base}/app/console?quality=low&autoquality=0`
const repoRoot = resolve(webRoot, '..')

/** axe-core, WCAG 2.1 A and AA, on the whole page as it is now. Returns violation ids with their node counts. */
async function axe(page) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: join(repoRoot, 'web', 'node_modules', 'axe-core', 'axe.min.js') })
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    return r.violations.map((v) => `${v.id}(${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`)
  })
}

async function openMenu(page) {
  await page.getByRole('button', { name: 'Help and tours' }).click()
  await page.getByRole('dialog', { name: 'Help and tours' }).waitFor({ timeout: 4000 })
}

async function startTour(page, title) {
  if (await pop(page).count()) { await page.keyboard.press('Escape'); await pop(page).waitFor({ state: 'detached', timeout: 4000 }).catch(() => {}) }
  if (!page.url().includes('/app/console')) { await page.goto(CONSOLE, { waitUntil: 'domcontentloaded' }); await page.locator('.rng-canvas').waitFor({ timeout: 30000 }) }
  await openMenu(page)
  await page.getByRole('button', { name: new RegExp(`^(Start|Replay) the ${title} tour$`) }).click()
  await pop(page).waitFor({ timeout: 10000 })
}

/** Waits for the popover to be ready on a step (not "Getting the simulation ready"). */
async function settled(page, timeout = 45000) {
  await page.waitForFunction(() => {
    const p = document.querySelector('.tour-pop')
    return p && !/Getting the simulation ready/.test(p.innerText)
  }, null, { timeout })
  await page.waitForTimeout(350)
}

async function inViewport(page) {
  const r = await pop(page).boundingBox()
  const vp = page.viewportSize()
  assert(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= vp.width + 1 && r.y + r.height <= vp.height + 1, `popover off screen: ${JSON.stringify(r)}`)
}

/** Runs the tour now on screen to its end: Next on read steps, "Do it for me" on do steps. */
async function runToEnd(page, theme, id) {
  const [, total] = await counter(page)
  let last = 0
  for (let guard = 0; guard < total * 3 && await pop(page).count(); guard += 1) {
    await settled(page)
    const [n] = await counter(page)
    if (n === last) { await page.waitForTimeout(400); continue }
    last = n
    await inViewport(page)
    const focusInside = await page.evaluate(() => document.querySelector('.tour-pop')?.contains(document.activeElement))
    assert(focusInside, `step ${n}: focus is not in the popover`)
    const live = await page.locator('.tour-live').innerText()
    assert(live.includes(`step ${n} of ${total}`), `step ${n}: live region says "${live}"`)
    assert(await page.getByRole('button', { name: 'Skip tour' }).isVisible(), `step ${n}: no Skip`)
    await page.screenshot({ path: join(shots, `${theme}-${id}-${String(n).padStart(2, '0')}.png`) })
    const doIt = page.getByRole('button', { name: 'Do it for me' })
    if (await doIt.count()) {
      await doIt.click()
      await page.waitForFunction((k) => { const c = document.querySelector('.tour-eyebrow')?.innerText.match(/STEP (\d+)/); return !document.querySelector('.tour-pop') || (c && Number(c[1]) > k) }, n, { timeout: 60000 })
        .catch(async () => { throw new Error(`step ${n} did not complete: ${(await pop(page).innerText()).replace(/\s+/g, ' ').slice(0, 200)}`) })
    } else {
      await page.locator('.tour-next').click()
      if (n === total) break
    }
  }
  await pop(page).waitFor({ state: 'detached', timeout: 15000 })
  const p = await progress(page)
  assert(p?.done?.includes(id), `${id} not marked done: ${JSON.stringify(p)}`)
  return `${total} steps`
}

async function run() {
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-tours-')))
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  const errors = []
  try {
    await waitForBackend(proc)
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
      await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', 'done') } catch { /* ignore */ } }, theme)
      const page = await context.newPage()
      page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`))
      page.on('console', (m) => { if (m.type() === 'error' && !/service worker|favicon/i.test(m.text())) errors.push(`${theme}: ${m.text().slice(0, 200)}`) })
      await login(page)
      await page.evaluate(() => localStorage.removeItem('precog.range.tours'))

      await check(`${theme}: the welcome tour starts by itself on a first visit and runs to the end`, async () => {
        await page.goto(CONSOLE, { waitUntil: 'domcontentloaded' })
        await pop(page).waitFor({ timeout: 30000 })
        await settled(page)
        assert((await counter(page))?.[0] === 1, 'not at step 1')
        assert(await page.locator('.tour-spot').count() === 1, 'no spotlight')
        assert(/simulation/i.test(await pop(page).innerText()), 'step 1 does not say simulation')
        const v = await axe(page)
        assert(!v.length, `axe with the tour open: ${v.join(' ; ')}`)
        return runToEnd(page, theme, 'welcome')
      })
      await check(`${theme}: axe finds nothing in the Tours menu, Simple mode or Advanced mode`, async () => {
        await page.waitForTimeout(800)
        const simple = await axe(page)
        await openMenu(page)
        const menu = await axe(page)
        await page.keyboard.press('Escape')
        await page.getByRole('group', { name: 'Interface' }).getByRole('button', { name: 'Advanced' }).click()
        await page.waitForTimeout(800)
        const advanced = await axe(page)
        await page.getByRole('group', { name: 'Interface' }).getByRole('button', { name: 'Simple' }).click()
        const all = [...simple.map((x) => `simple: ${x}`), ...menu.map((x) => `menu: ${x}`), ...advanced.map((x) => `advanced: ${x}`)]
        assert(!all.length, all.join(' ; '))
        return 'WCAG 2.1 A/AA'
      })
      await check(`${theme}: after finishing, a reload does not start it again`, async () => {
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
        await page.waitForTimeout(4000)
        assert(!(await pop(page).count()), 'welcome started again')
      })
      await check(`${theme}: the menu shows a checkmark and replays a finished tour from step 1`, async () => {
        await openMenu(page)
        const item = page.getByRole('dialog', { name: 'Help and tours' }).locator('li', { hasText: 'Welcome' })
        assert((await item.locator('.tour-check').innerText()).includes('✓'), 'no checkmark')
        await page.getByRole('button', { name: 'Replay the Welcome tour' }).click()
        await settled(page)
        assert((await counter(page))?.[0] === 1, 'replay did not start at step 1')
      })
      await check(`${theme}: Esc skips the tour; Skip works on a later step`, async () => {
        await page.keyboard.press('Escape')
        await pop(page).waitFor({ state: 'detached', timeout: 4000 })
        await startTour(page, 'Welcome')
        await settled(page)
        await page.locator('.tour-next').click()
        await settled(page)
        await page.getByRole('button', { name: 'Skip tour' }).click()
        await pop(page).waitFor({ state: 'detached', timeout: 4000 })
      })
      await check(`${theme}: Tab stays inside the popover`, async () => {
        await startTour(page, 'Welcome')
        await settled(page)
        for (let i = 0; i < 8; i += 1) await page.keyboard.press('Tab')
        assert(await page.evaluate(() => document.querySelector('.tour-pop')?.contains(document.activeElement)), 'focus left the popover')
        await page.keyboard.press('Shift+Tab')
        assert(await page.evaluate(() => document.querySelector('.tour-pop')?.contains(document.activeElement)), 'focus left the popover on Shift+Tab')
      })
      await check(`${theme}: the popover repositions when the window changes size`, async () => {
        await page.setViewportSize({ width: 1024, height: 700 })
        await page.waitForTimeout(500)
        await inViewport(page)
        await page.setViewportSize({ width: 1366, height: 768 })
        await page.waitForTimeout(400)
        await inViewport(page)
        await page.keyboard.press('Escape')
      })
      await check(`${theme}: a tour resumes at the same step after a reload`, async () => {
        await startTour(page, 'Welcome')
        await settled(page)
        await page.locator('.tour-next').click()
        await settled(page)
        await page.locator('.tour-next').click()
        await settled(page)
        const [n] = await counter(page)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await pop(page).waitFor({ timeout: 30000 })
        await settled(page)
        assert((await counter(page))?.[0] === n, `resumed at ${(await counter(page))?.[0]}, expected ${n}`)
        await page.keyboard.press('Escape')
      })
      await check(`${theme}: leaving the page mid-tour closes it and never pulls you back`, async () => {
        await startTour(page, 'Red team')
        await settled(page)
        await page.locator('nav').getByRole('link', { name: /^Incidents/ }).first().click()
        await page.waitForURL('**/app/incidents**', { timeout: 10000 })
        await page.waitForTimeout(2500)
        assert(page.url().includes('/app/incidents'), `pulled back to ${page.url()}`)
        assert(!(await pop(page).count()), 'the tour is still open')
        await startTour(page, 'Red team')
        await settled(page)
        await page.goto(`${base}/app/alerts`, { waitUntil: 'domcontentloaded' })
        await page.waitForTimeout(3000)
        assert(page.url().includes('/app/alerts'), `pulled back to ${page.url()} after loading another page`)
        assert(!(await pop(page).count()), 'the tour resumed on another page')
        assert(!(await progress(page))?.active, 'the stored position was not cleared')
        await page.goto(CONSOLE, { waitUntil: 'domcontentloaded' })
        await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
      })
      await check(`${theme}: presenter mode moves on by itself`, async () => {
        await openMenu(page)
        await page.getByRole('dialog', { name: 'Help and tours' }).getByRole('checkbox').check()
        await page.getByRole('button', { name: 'Replay the Welcome tour' }).click()
        await settled(page)
        assert(await page.locator('.tour-layer.is-presenter').count() === 1, 'no presenter style')
        await page.waitForFunction(() => /STEP 2 OF/.test(document.querySelector('.tour-eyebrow')?.innerText || ''), null, { timeout: 15000 })
        await page.keyboard.press('Escape')
        await openMenu(page)
        await page.getByRole('dialog', { name: 'Help and tours' }).getByRole('checkbox').uncheck()
        await page.keyboard.press('Escape')
      })
      for (const [id, title] of [['red', 'Red team'], ['blue', 'Blue team'], ['both', 'Both teams'], ['pages', 'Other pages']]) {
        if (only && !only.has(id)) continue
        await check(`${theme}: the ${title} tour runs to the end`, async () => {
          await startTour(page, title)
          return runToEnd(page, theme, id)
        })
      }
      await check(`${theme}: Reset tour progress clears the checkmarks`, async () => {
        await page.goto(CONSOLE, { waitUntil: 'domcontentloaded' })
        await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
        await openMenu(page)
        await page.getByRole('button', { name: 'Reset tour progress' }).click()
        assert(await page.getByRole('dialog', { name: 'Help and tours' }).locator('.tour-check', { hasText: '✓' }).count() === 0, 'checkmarks remain')
        assert(((await progress(page))?.done || []).length === 0, 'progress not cleared')
        await page.keyboard.press('Escape')
        await page.evaluate(() => localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })))
      })
      await context.close()
    }
    await check('reduced motion turns the tour transitions off', async () => {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
      await context.addInitScript(() => { try { localStorage.setItem('precog.range.hint-camera', 'done') } catch { /* ignore */ } })
      const page = await context.newPage()
      await login(page)
      await page.evaluate(() => localStorage.removeItem('precog.range.tours'))
      await page.goto(CONSOLE, { waitUntil: 'domcontentloaded' })
      await pop(page).waitFor({ timeout: 30000 })
      const t = await page.locator('.tour-pop').evaluate((el) => getComputedStyle(el).transitionDuration)
      assert(/^0s(, 0s)*$/.test(t), `transition ${t}`)
      await context.close()
    })
  } finally {
    await browser.close()
    proc.child.kill()
  }
  if (errors.length) results.push({ name: 'no console errors', ok: false, error: errors.slice(0, 6).join(' | ') })
  else results.push({ name: 'no console errors', ok: true })
  writeFileSync(join(shots, 'results.json'), JSON.stringify(results, null, 2))
  const passed = results.filter((r) => r.ok).length
  console.log(`${passed}/${results.length} passed`)
  if (errors.length) console.log(errors.slice(0, 6).join('\n'))
  process.exitCode = passed === results.length ? 0 : 1
}

run().catch((err) => { console.error(err); process.exitCode = 1 })
