// Headless check of the containment fixes from VIZ's review (Part 2 step C), with real clicks in the replay
// (/app/scenarios/replay, where the signed Propose -> Confirm dialog lives) against a throwaway DATA_MODE=live backend:
//   1. the countdown starts from the backend's expires_at (server_time paired with it), not a fresh local 60 s;
//   2. Cancel waits for the backend: a failing cancel keeps the dialog open and shows the error, a working one closes
//      the dialog only once the backend has cancelled the action;
//   3. an action pending for ANY host disables every Propose, with the reason as a tooltip (title) and a note;
//   4. an automatic reset (the panel unmounts on navigation) cancels the open request on the backend;
//   5. after Shadow the panel offers only Cut, and the backend refuses Contain on the shadowed host (409 shadowed).
//
//   node scripts/containment-e2e.mjs        (needs a fresh `npm run build`; writes web/e2e-artifacts/containment/)
//
// No mouse takeover: Playwright drives its own headless Chromium. The backend gets a random admin password.
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55230'
process.env.UX_DATA_MODE ||= 'live'
process.env.CONTAINMENT_CONFIRM_SECONDS ||= '30'
const { base, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const out = resolve(repoRoot, process.env.CONTAIN_E2E_OUT || 'web/e2e-artifacts/containment')
const CONFIRM_SECONDS = Number(process.env.CONTAINMENT_CONFIRM_SECONDS)
const results = []
const consoleErrors = []
// Requests this script makes fail on purpose (the simulated cancel outage, the refused Contain on a shadowed host).
const EXPECTED_FAILURES = [/status of 500/, /status of 409/]

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`)
}

async function api(page, path, payload) {
  return page.evaluate(async ({ path, payload }) => {
    const init = payload === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(payload) }
    const response = await fetch(path, init)
    return { status: response.status, body: await response.json().catch(() => null) }
  }, { path, payload })
}

const actionById = async (page, id) => (await api(page, '/api/x/containment/actions')).body.find((a) => a.action_id === id)
const pendingActions = async (page) => (await api(page, '/api/x/containment/actions')).body.filter((a) => a.status === 'pending_confirmation')

// Asks from here until it is true: Playwright's waitForFunction does not wait for an async condition.
async function until(what, condition, ms = 60000) {
  const end = Date.now() + ms
  while (!(await condition())) {
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for: ${what}`)
    await new Promise((r) => setTimeout(r, 250))
  }
}

async function openReplay(page) {
  await page.goto(`${base}/app/scenarios/replay`, { waitUntil: 'domcontentloaded' })
  await page.locator('.c-app').waitFor({ timeout: 15000 })
}

// A cancelled request ends the replay's decision point (GRAPH carries on with the attack), so every step that needs an
// open forecast restarts the scenario, waits for the new forecast and reloads the console.
async function freshForecast(page, targetName) {
  const restarted = await api(page, '/api/x/replay/restart', {})
  if (restarted.status !== 200) throw new Error(`replay restart returned ${restarted.status}`)
  await until('a new forecast', async () => {
    const state = (await api(page, '/api/x/state')).body
    return state.forecast?.status === 'pending' && !(state.actions || []).some((a) => a.status === 'pending_confirmation')
  })
  await openReplay(page)
  await page.waitForFunction((name) => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === `Shadow ${name}`)
    return button && !button.disabled
  }, targetName, { timeout: 15000 })
}

async function main() {
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'precog-contain-'))
  const proc = startBackend(dir)
  const browser = await chromium.launch({ headless: true })
  try {
    await waitForBackend(proc)
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !EXPECTED_FAILURES.some((re) => re.test(msg.text()))) consoleErrors.push(msg.text())
    })
    page.on('pageerror', (err) => consoleErrors.push(String(err)))
    await login(page)
    await openReplay(page)
    const started = await api(page, '/api/x/replay/start', { scenario_id: 'golden-path-shadow', speed: 8 })
    check('golden-path-shadow starts in live mode', started.status === 200, `status ${started.status}`)
    await until('the first forecast', async () => (await api(page, '/api/x/state')).body.forecast?.status === 'pending')
    const state = (await api(page, '/api/x/state')).body
    const target = state.forecast.targets[0].host_id
    const targetName = state.graph.hosts.find((h) => h.host_id === target)?.name
    const shadowButton = page.getByRole('button', { name: `Shadow ${targetName}` })
    await shadowButton.waitFor({ timeout: 15000 })

    // 1. countdown from the backend deadline
    await shadowButton.click()
    const dialog = page.getByRole('dialog')
    await dialog.waitFor({ timeout: 10000 })
    const expiryText = await dialog.getByTestId('contain-expiry').innerText()
    const [pending] = await pendingActions(page)
    const shown = Number((expiryText.match(/(\d+)s/) || [])[1])
    const backendLeft = (Date.parse(pending.expires_at) - Date.now()) / 1000
    check('the dialog counts down from the backend expires_at', pending?.expires_at && Math.abs(shown - backendLeft) <= 2 && shown <= CONFIRM_SECONDS,
      `shown ${shown}s, backend ${backendLeft.toFixed(1)}s left, window ${CONFIRM_SECONDS}s`)
    await page.waitForTimeout(2200)
    const later = Number(((await dialog.getByTestId('contain-expiry').innerText()).match(/(\d+)s/) || [])[1])
    check('the countdown keeps ticking down', later <= shown - 1 && later >= shown - 4, `${shown}s -> ${later}s`)
    await page.screenshot({ path: join(out, 'countdown.png') })

    // 2a. a failing cancel keeps the dialog open and shows the error
    await page.route('**/api/x/containment/cancel', (route) => route.fulfill({
      status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'internal', message: 'Simulated outage' } }),
    }))
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await dialog.getByRole('alert').filter({ hasText: 'Could not cancel' }).waitFor({ timeout: 8000 })
    check('a failed cancel shows the error and keeps the dialog open', await dialog.isVisible(), await dialog.getByRole('alert').innerText())
    check('the action is still pending after the failed cancel', (await actionById(page, pending.action_id))?.status === 'pending_confirmation')
    await page.screenshot({ path: join(out, 'cancel-failed.png') })

    // 2b. a working cancel closes the dialog only after the backend cancelled
    await page.unroute('**/api/x/containment/cancel')
    let releaseCancel
    const held = new Promise((r) => { releaseCancel = r })
    await page.route('**/api/x/containment/cancel', async (route) => { await held; await route.continue() })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(600)
    const whileWaiting = await dialog.getByRole('button', { name: 'Cancelling…' }).isVisible().catch(() => false)
    check('while the backend has not answered, the dialog stays open as "Cancelling…"', whileWaiting && await dialog.isVisible())
    releaseCancel()
    await dialog.waitFor({ state: 'detached', timeout: 8000 })
    check('the dialog closed only once the backend cancelled the action', (await actionById(page, pending.action_id))?.status === 'cancelled')
    await page.unroute('**/api/x/containment/cancel')

    // 3. an action pending for another host disables every Propose here, with a tooltip
    await freshForecast(page, targetName)
    const other = state.graph.hosts.find((h) => h.host_id !== target && ['normal', 'compromised'].includes(h.state))
    const elsewhere = await api(page, '/api/x/containment/propose', { target_host: other.host_id, forecast_id: null, requested_by: 'mobile', mode: 'contain' })
    check('a request for another host is pending', elsewhere.status === 200, `${other.name}: ${elsewhere.status}`)
    // Wait for the console's state poll to show the new pending request (the just-cancelled one may linger one poll).
    await page.waitForFunction(({ name, otherName }) => {
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === `Shadow ${name}`)
      return button && button.disabled && button.title.includes(otherName)
    }, { name: targetName, otherName: other.name }, { timeout: 10000 }).catch(async (err) => {
      const titles = await page.evaluate(() => [...document.querySelectorAll('.c-action-group button')].map((b) => `${b.textContent.trim()} [${b.disabled}] ${b.title}`))
      const actions = (await api(page, '/api/x/state')).body.actions?.map((x) => `${x.action_id} ${x.target_host} ${x.mode} ${x.status}`)
      console.log('buttons', titles, 'state.actions', actions)
      throw err
    })
    const lock = await page.evaluate((name) => [...document.querySelectorAll('.c-action-group button')].map((b) => ({
      text: b.textContent.trim(), disabled: b.disabled, title: b.title,
      note: document.getElementById(b.getAttribute('aria-describedby') || '')?.textContent || '',
    })).filter((b) => b.text.includes(name)), targetName)
    check('every Propose for the forecast target is disabled', lock.length >= 1 && lock.every((b) => b.disabled), lock.map((b) => b.text).join(', '))
    check('the disabled buttons explain why in a tooltip naming the pending host',
      lock.every((b) => b.title.includes(other.name) && /one pending request at a time/.test(b.title)), lock[0]?.title)
    check('the note the buttons point to says the same', lock.every((b) => b.note.includes(other.name)))
    await shadowButton.hover({ force: true })
    await page.screenshot({ path: join(out, 'global-pending-lock.png') })
    await api(page, '/api/x/containment/cancel', { action_id: elsewhere.body.action_id })
    await freshForecast(page, targetName)
    const free = await page.evaluate(() => [...document.querySelectorAll('.c-action-group button')].map((b) => ({ disabled: b.disabled, title: b.title })))
    check('with nothing pending the buttons are enabled and carry no lock tooltip', free.length > 0 && free.every((b) => !b.disabled && !b.title))

    // 4. an automatic reset (the panel unmounts on navigation) cancels the open request on the backend
    await shadowButton.click()
    await dialog.waitFor({ timeout: 10000 })
    const [orphan] = await pendingActions(page)
    await page.evaluate(() => { window.history.pushState({}, '', '/app/incidents/alerts'); window.dispatchEvent(new PopStateEvent('popstate')) })
    await until('the cancelled request', async () => (await actionById(page, orphan.action_id))?.status === 'cancelled', 10000).catch(() => {})
    const orphanStatus = (await actionById(page, orphan.action_id))?.status
    check('leaving the panel with the dialog open cancels the request on the backend', orphanStatus === 'cancelled', `${orphan.action_id}: ${orphanStatus}`)

    // 5. Shadow, then only Cut is offered and the backend refuses Contain on the shadowed host
    await freshForecast(page, targetName)
    await shadowButton.click()
    await dialog.getByRole('button', { name: 'Confirm shadow' }).click()
    await until('the shadowed host', async () => (await api(page, '/api/x/graph')).body.hosts.find((h) => h.host_id === target)?.state === 'shadowed', 20000)
    check('Shadow confirmed: the host is shadowed', true)
    const cutButton = page.getByRole('button', { name: `Cut channel on ${targetName}` })
    await cutButton.waitFor({ timeout: 15000 })
    const offered = await page.evaluate(() => [...document.querySelectorAll('.c-action-group button')].map((b) => b.textContent.trim()))
    check('after Shadow the panel offers only Cut', offered.length > 0 && offered.every((t) => t.startsWith('Cut channel')), offered.join(', '))
    const refused = await api(page, '/api/x/containment/propose', { target_host: target, forecast_id: null, requested_by: 'mobile', mode: 'contain' })
    check('the backend refuses Contain on the shadowed host', refused.status === 409 && refused.body?.error?.code === 'shadowed', `${refused.status} ${refused.body?.error?.code}`)
    await page.screenshot({ path: join(out, 'shadowed-cut-only.png') })

    check('no unexpected console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } catch (err) {
    check('the run finished', false, err.message.split('\n')[0])
    console.error(proc.log().slice(-3000))
  } finally {
    await browser.close()
    proc.child.kill()
    writeFileSync(join(out, 'containment-e2e.json'), JSON.stringify({ when: new Date().toISOString(), results, consoleErrors }, null, 2))
    await new Promise((r) => setTimeout(r, 1500))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

main().catch((err) => { console.error(err); process.exitCode = 1 })
