// Every workspace page, end to end (headless; no mouse takeover):
//   look:  each page at 1440x900 in both themes, at 820x1180 and at 390x844: its name, the SIMULATION label, no
//          sideways scrolling, no text under 12 px, axe (WCAG 2.1 AA), no console errors;
//   moved: every old address opens its new page with its query, and the sidebar has eight pages;
//   work:  build, check and save a scenario, play it, read and compare the run; test the model again; write a note on
//          a case; preview, propose and confirm a response and take it back; routes between hosts and a cut link;
//          search with Ctrl K; the theme after a reload; a tour started from Help; a 30-host dataset and back.
//
//   node scripts/pages-e2e.mjs               (needs a fresh `npm run build`; writes web/e2e-artifacts/pages/)
//   PAGES_ONLY=look,moved,work PAGES_SHOTS=1 node scripts/pages-e2e.mjs
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { MOVED, PAGES } from '../src/shared/pages.js'

process.env.UX_PORT ||= '55340'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'pages')
const ONLY = (process.env.PAGES_ONLY || 'moved,work,look').split(',')
const VIEWS = [['dark', 1440, 900], ['light', 1440, 900], ['dark', 820, 1180], ['light', 390, 844]]
const SCENARIO = 'user-pages-e2e'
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
    console.log(`FAIL ${name}: ${err.message.split('\n').slice(0, 2).join(' ')}`)
  }
}

/** Goes to a page inside the running app, as a click on a link would. */
const go = (page, path) => page.evaluate((to) => { window.history.pushState({}, '', `/app${to}`); window.dispatchEvent(new PopStateEvent('popstate')) }, path)
const at = (page, path) => page.waitForURL((url) => url.pathname === `/app${path}`, { timeout: 10000 })
const button = (page, name) => page.getByRole('button', { name, exact: true })
const get = (page, path) => page.evaluate(async (p) => { const r = await fetch(p, { cache: 'no-store' }); return r.ok ? r.json() : null }, path)
const post = (page, path, body) => page.evaluate(async ([p, b]) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => null) } }, [path, body])
const settled = (page) => page.waitForFunction(() => !document.querySelector('.app-shell-content [aria-busy="true"], .app-shell-content .ops-loading-mark'), null, { timeout: 12000 })
async function until(page, path, ready, what, timeout = 40000) {
  for (const end = Date.now() + timeout; Date.now() < end;) { const value = await get(page, path); if (ready(value)) return value; await page.waitForTimeout(400) }
  throw new Error(`${what} did not happen in ${timeout / 1000} s`)
}
async function playDemo(page) {
  const started = await post(page, '/api/x/replay/start', { scenario_id: 'golden-path', speed: 8 })
  assert(started.status === 200, `start golden-path: HTTP ${started.status}`)
  await until(page, '/api/x/state', (s) => s?.forecast?.status === 'pending', 'a pending forecast')
}

async function look(page, theme, width, height, ids) {
  const paths = ['/scenarios', '/scenarios/new', `/scenarios/${SCENARIO}/edit`, '/scenarios/replay', '/incidents', '/incidents/alerts', `/incidents/alerts/${ids.alert}`, '/incidents/responses', `/incidents/${ids.incident}`,
    '/hosts', '/hosts/paths', '/hosts/server-b', '/forecasts', '/forecasts/accuracy', '/forecasts/data', '/forecasts/data/demo-6', `/forecasts/${ids.forecast}`,
    '/reports', '/reports/runs', `/reports/runs/${ids.run}`, `/reports/runs/compare?a=${ids.run}&b=${ids.run}`, `/reports/${ids.session}`, '/audit', '/settings', '/settings/system', '/help', '/help/about']
  await page.evaluate((t) => localStorage.setItem('precog-color-theme', t), theme)
  await page.setViewportSize({ width, height })
  await page.goto(`${base}/app/scenarios`, { waitUntil: 'domcontentloaded' })
  await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
  for (const path of paths) {
    const name = path.replace(/[/?=&]+/g, '-').slice(1)
    await check(`${theme} ${width}: ${path}`, async () => {
      await go(page, path)
      await page.waitForFunction((p) => window.location.pathname === `/app${p.split('?')[0]}` && document.querySelector('.app-shell-content > * + *, .app-shell-content > :only-child'), path, { timeout: 10000 })
      await settled(page)
      if (path === '/scenarios/replay') await page.locator('.replay-map canvas, .replay-map svg').first().waitFor({ timeout: 20000 })
      await page.waitForTimeout(250)
      const seen = await page.evaluate(() => {
        const shown = (el) => el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? el.offsetParent !== null
        const small = new Set()
        const walker = document.createTreeWalker(document.querySelector('.app-shell'), NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const el = walker.currentNode.parentElement
          if (!walker.currentNode.textContent.trim() || !shown(el) || el.closest('svg, .sr-only, option')) continue
          if (Number.parseFloat(getComputedStyle(el).fontSize) < 12) small.add(`${el.tagName.toLowerCase()}.${el.className}`)
        }
        return {
          over: document.documentElement.scrollWidth - window.innerWidth, small: [...small].slice(0, 4), h1: document.querySelectorAll('h1').length,
          name: document.querySelector('h1')?.textContent || '', failed: Boolean(document.querySelector('.page-failed')), label: document.body.innerText.includes('SIMULATION'),
          text: document.querySelector('.app-shell-content').innerText.trim().length, error: document.querySelector('.app-shell-content [role="alert"]:not(:empty)')?.textContent || '',
        }
      })
      if (process.env.PAGES_SHOTS) await page.screenshot({ path: join(shots, `${theme}-${width}-${name}.png`) })
      assert(!seen.failed, 'the page stopped working')
      assert(!seen.error, `the page shows an error: ${seen.error}`)
      assert(seen.text > 40, 'the page is empty')
      assert(seen.h1 === 1 && seen.name, `${seen.h1} h1 headings`)
      assert(seen.label, 'no SIMULATION label')
      assert(seen.over <= 1, `scrolls sideways by ${seen.over} px`)
      assert(!seen.small.length, `text under 12 px: ${seen.small.join(', ')}`)
      const found = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map((v) => `${v.id} x${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => { const d = n.any[0]?.data; return n.target.join(' ') + (d?.contrastRatio ? ` (${d.contrastRatio}: ${d.fgColor} on ${d.bgColor})` : '') }).join(', ')}`))
      assert(!found.length, `axe: ${found.join(' ; ')}`)
    })
  }
}

async function moved(page) {
  await check('the sidebar has eight pages, then Settings and Help', async () => {
    await go(page, '/reports')
    const names = await page.locator('.app-primary-nav .app-nav-link:not(.is-sub) span:first-of-type').allInnerTexts()
    assert(names.join() === PAGES.map((p) => p.label).join(), names.join())
    assert((await page.locator('.app-foot-nav .app-nav-link').count()) === 2, 'Settings and Help')
    for (const p of PAGES.filter((x) => !['/mobile', '/console'].includes(x.to))) {
      await page.locator('.app-primary-nav').getByRole('link', { name: p.label, exact: false }).first().click()
      await at(page, p.to)
      assert((await page.locator('.app-nav-link.is-active').innerText()).startsWith(p.label), `${p.label} is not marked`)
    }
  })
  await check('every old address opens its new page and keeps its query', async () => {
    const seen = []
    for (const [from, to] of Object.entries(MOVED)) {
      const [old, now] = [from, to].map((p) => p.replace('/*', '').replace(/:\w+/g, 'x-1'))
      await go(page, `${old}?from=test`)
      await at(page, now)
      assert(new URL(page.url()).search === '?from=test', `${old} lost its query`)
      seen.push(old)
    }
    return `${seen.length} addresses`
  })
}

async function work(page, ids) {
  await check('build a scenario: check it, estimate it and save it', async () => {
    await go(page, '/scenarios/new')
    await page.locator('.scenario-meta-fields label input').first().fill(SCENARIO)
    await page.locator('.scenario-meta-fields label input').nth(1).fill('Built by the page test')
    await page.getByRole('button', { name: /Traffic/ }).click()
    await page.getByRole('button', { name: /Technique/ }).click()
    await page.getByRole('button', { name: 'Validate scenario' }).click()
    await page.getByRole('heading', { name: 'Scenario valid' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Dry-run estimate' }).click()
    await page.getByRole('heading', { name: 'Dry-run projection' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Save scenario' }).click()
    await at(page, '/scenarios')
  })
  await check('play it from its card, one step at a time, and read the run', async () => {
    await page.locator('.scenario-card', { hasText: SCENARIO }).getByRole('button', { name: 'Play' }).click()
    await at(page, '/scenarios/replay')
    // The sample data starts with a replay that waits for a decision, so the page offers to end it first.
    await page.getByRole('button', { name: /^(Start paused|End it and start )/ }).click()
    await page.waitForFunction((id) => document.querySelector('.c-steps-list')?.getAttribute('aria-label')?.endsWith(id), SCENARIO, { timeout: 10000 })
    const total = await page.locator('.c-steps-list li').count()
    for (let i = 0; i < total; i += 1) {
      await page.waitForFunction((n) => document.querySelectorAll('.c-steps-list li.is-done').length >= n || !document.querySelector('.c-steps-buttons'), i, { timeout: 10000 })
      if (!(await button(page, 'Next step').isVisible().catch(() => false))) break
      await button(page, 'Next step').click()
    }
    const runs = await until(page, '/api/x/runs', (list) => list?.some((r) => r.scenario_id === SCENARIO), 'the finished run')
    ids.run = runs.find((r) => r.scenario_id === SCENARIO).run_id
    await go(page, `/reports/runs/compare?a=${ids.run}&b=${ids.run}`)
    await page.getByRole('heading', { name: 'Two runs side by side' }).waitFor()
    const same = await get(page, `/api/x/runs/compare?a=${ids.run}&b=${ids.run}`)
    assert(same.identical, 'a run differs from itself')
    return `${ids.run}, ${total} events`
  })
  await check('test the model again', async () => {
    await go(page, '/forecasts/accuracy')
    await button(page, 'Run evaluation').click()
    await page.locator('.precog-experiment-result').waitFor({ timeout: 20000 })
    return (await page.locator('.precog-experiment-result p').innerText()).slice(0, 60)
  })
  await check('play the demo to its decision and read the forecast', async () => {
    await playDemo(page)
    ids.forecast = (await get(page, '/api/x/forecasts')).at(-1).forecast_id
    ids.alert = (await get(page, '/api/x/alerts?limit=1'))[0].event_id
    ids.incident = (await get(page, '/api/x/incidents?limit=1')).items[0].incident_id
    ids.session = (await get(page, '/api/x/reports')).items[0].session_id
    await go(page, '/forecasts')
    await page.locator(`a[href$="/forecasts/${ids.forecast}"]`).first().click()
    await page.getByRole('heading', { name: 'Why these hosts' }).waitFor()
  })
  await check('write a note on a case', async () => {
    await go(page, `/incidents/${ids.incident}`)
    const note = `Checked by the page test ${Date.now()}`
    await page.locator('#incident-note').fill(note)
    await page.getByRole('button', { name: 'Add note' }).click()
    await page.locator('.incident-notes-list').getByText(note).waitFor({ timeout: 10000 })
  })
  await check('contain a zone with preview, proposal and confirmation, then release a host', async () => {
    await go(page, '/incidents/responses')
    const run = async (playbook, field, value, status) => {
      await page.getByRole('combobox', { name: 'Response playbook' }).selectOption(playbook)
      await page.getByRole('combobox', { name: field, exact: true }).selectOption(value)
      await page.getByRole('textbox', { name: 'Decision reason' }).fill('Page test: simulated response.')
      await button(page, 'Preview impact').click()
      await button(page, 'Propose for confirmation').click()
      await button(page, 'Confirm simulated action').first().click()
      await page.getByRole('dialog').getByRole('button', { name: 'Confirm simulated action' }).click()
      await page.locator(`.gov-record-list .gov-status.is-${status}`).first().waitFor({ timeout: 10000 })
    }
    await run('contain-zone', 'Zone', 'user', 'executed')
    const host = (await get(page, '/api/x/containment/governance')).approvals[0].preview_snapshot.hosts_affected[0].host_id
    await run('release-host', 'Host', host, 'released')
    return `released ${host}`
  })
  await check('ways between two hosts, and what one cut changes', async () => {
    await go(page, '/hosts/paths?from=host-a&to=db-server')
    await page.locator('.paths-way').first().waitFor()
    assert((await page.locator('.lite-route').count()) >= 1, 'no way is drawn')
    await page.locator('.paths-way').nth(1).click()
    await button(page, 'Show the effect').click()
    await page.locator('.paths-effect').waitFor()
    assert((await page.locator('.lite-route.is-cut').count()) === 1, 'the cut is not marked')
    return (await page.locator('.paths-effect p').innerText()).slice(0, 80)
  })
  await check('search with Ctrl K, back and forward, and the theme after a reload', async () => {
    await page.keyboard.press('Control+k')
    await page.getByRole('textbox', { name: 'Search commands' }).fill('governance')
    await page.keyboard.press('Enter')
    await at(page, '/incidents/responses')
    await page.goBack()
    await at(page, '/hosts/paths')
    await page.goForward()
    await at(page, '/incidents/responses')
    const before = await page.evaluate(() => document.documentElement.dataset.theme)
    await page.locator('.top-theme-toggle').click()
    await page.waitForFunction((t) => document.documentElement.dataset.theme !== t, before)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForFunction((t) => document.documentElement.dataset.theme && document.documentElement.dataset.theme !== t, before)
    await page.locator('.top-theme-toggle').click()
  })
  await check('Help starts a tour', async () => {
    await go(page, '/help')
    await page.getByRole('button', { name: 'Start the Other pages tour' }).click()
    await page.locator('.tour-pop').waitFor({ timeout: 15000 })
    await page.keyboard.press('Escape')
    await page.locator('.tour-pop').waitFor({ state: 'detached' })
  })
  await check('switch to a 30-host dataset: list, paths and replay show it; switch back', async () => {
    const choose = async (id, hosts) => {
      await page.getByRole('combobox', { name: 'Active dataset workspace' }).first().selectOption(id)
      await until(page, '/api/x/topology', (t) => t?.hosts?.length === hosts, `${hosts} hosts`)
    }
    await go(page, '/hosts')
    await choose('synth-enterprise-30', 30)
    await page.getByText('30 hosts', { exact: true }).waitFor({ timeout: 10000 })
    await go(page, '/hosts/paths')
    await page.locator('.rng-lite svg').first().waitFor()
    await page.waitForFunction(() => document.querySelectorAll('.lite-host').length === 30, null, { timeout: 10000 })
    await go(page, '/scenarios/replay')
    await page.waitForFunction(() => window.__precogConsoleScene?.hosts().length === 30, null, { timeout: 20000 })
    if (process.env.PAGES_SHOTS) { await page.waitForTimeout(2500); await page.screenshot({ path: join(shots, 'replay-30-hosts.png') }) }
    await go(page, '/hosts')
    await choose('demo-6', 6)
    await page.getByText('6 hosts', { exact: true }).waitFor({ timeout: 10000 })
  })
}

async function main() {
  mkdirSync(shots, { recursive: true })
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-pages-')))
  let browser
  try {
    await waitForBackend(proc)
    browser = await chromium.launch({ headless: true, args: GL_ARGS })
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
    await context.addInitScript(() => { localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(`page error: ${e.message}`))
    page.on('console', (m) => { if (m.type() === 'error' && !/401|x-1/.test(m.text() + m.location().url)) errors.push(m.text().slice(0, 300)) })
    page.on('dialog', (d) => d.accept())
    await login(page)
    const ids = {}
    if (ONLY.includes('work') || ONLY.includes('look')) await work(page, ids)
    if (ONLY.includes('moved')) await moved(page)
    if (ONLY.includes('look')) { await playDemo(page); for (const view of VIEWS) await look(page, ...view, ids) }
    await check('no page errors and no console errors', async () => assert(!errors.length, [...new Set(errors)].slice(0, 5).join(' | ')))
  } finally {
    await browser?.close()
    proc.child.kill()
  }
  const failed = results.filter((r) => !r.ok)
  writeFileSync(join(shots, 'results.json'), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results }, null, 2))
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  process.exitCode = failed.length ? 1 : 0
}

await main()
