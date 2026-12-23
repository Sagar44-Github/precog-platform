// The phone app as an installed app (PWA), in a real Chrome profile at 390 x 844 (headless; no mouse takeover):
//   install:      Chrome itself finds nothing that stops installing; the app opens on the right page;
//   fingerprint:  a virtual fingerprint reader; a defence needs it, a refused one sends nothing, and it signs in;
//   notify:       the browser's real push service carries one hello and the news of a break-in (needs the internet);
//   offline:      without a connection, and with the server really gone, the app opens with its last data, read-only.
//
//   node scripts/pwa-e2e.mjs        (needs a fresh `npm run build`; writes web/e2e-artifacts/pwa/)
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

process.env.UX_PORT ||= '55371'
process.env.UX_DATA_MODE ||= 'live'
const { password, startBackend, waitForBackend } = await import('./ux-audit.mjs')
const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'pwa')
const site = `http://localhost:${process.env.UX_PORT}` // a passkey belongs to a name, so not 127.0.0.1
const results = []
const errors = []
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

async function check(name, fn) {
  try {
    const detail = await fn()
    results.push({ name, ok: true })
    console.log(`ok   ${name}${detail ? ` - ${detail}` : ''}`)
  } catch (err) {
    results.push({ name, ok: false, error: err.message })
    console.log(`FAIL ${name}: ${err.message.split('\n').slice(0, 2).join(' ')}`)
  }
}
/** Asks again until the answer is truthy. */
async function until(work, what, ms = 15000) {
  const end = Date.now() + ms
  for (;;) {
    const answer = await work()
    if (answer) return answer
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s: ${what}`)
    await new Promise((r) => { setTimeout(r, 250) })
  }
}
const get = (page, path) => page.evaluate(async (p) => (await fetch(p)).json(), path)
const post = (page, path, body = {}) => page.evaluate(async ([p, b]) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() } }, [path, body])
const signIn = (page) => post(page, '/api/x/login', { username: 'admin', password })
const setupCard = (page) => page.locator('.pwa-setup')
const row = (page, title) => setupCard(page).locator('.pwa-row', { hasText: title })
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) })

async function accessible(page) {
  await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
  const found = await page.evaluate(async () => (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map((v) => `${v.id}: ${v.nodes[0].target.join(' ')}`))
  assert(!found.length, `axe: ${found.join(' ; ')}`)
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert(over <= 1, `scrolls sideways by ${over} px`)
}

mkdirSync(shots, { recursive: true })
const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-pwa-')))
let context
try {
  await waitForBackend(proc)
  // A real profile: a private window can neither install nor receive notifications.
  // Playwright's usual switches turn the browser's push service off, so this Chrome starts with its own defaults.
  const options = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['notifications'] }
  const profile = mkdtempSync(join(tmpdir(), 'precog-pwa-profile-'))
  const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank']
  context = await chromium.launchPersistentContext(profile, { ...options, ignoreDefaultArgs: true, args, channel: process.env.UX_BROWSER || 'chrome' })
  await context.addInitScript(() => localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })))
  context.setDefaultTimeout(8000)
  const page = context.pages()[0] || await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  const finger = (isUserVerified) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified })

  await page.goto(`${site}/app/login`)
  await signIn(page)

  await check('Chrome finds nothing that stops installing', async () => {
    const worker = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return r.active.scriptURL })
    const { errors: wrong, data } = await cdp.send('Page.getAppManifest')
    assert(!wrong.length && data, `manifest: ${JSON.stringify(wrong)}`)
    const stops = (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors
    assert(!stops.length, JSON.stringify(stops))
    return worker.replace(site, '')
  })
  await check('every file the phone app needs is kept for offline', async () => until(async () => {
    const [kept, wanted] = await page.evaluate(async () => {
      const text = await (await fetch('/app/sw.js')).text()
      const names = (await caches.keys()).filter((n) => n.startsWith('precog-'))
      const keys = names.length ? await (await caches.open(names[0])).keys() : []
      return [keys.length, JSON.parse(text.match(/OFFLINE = (\{.*\})/)[1]).files.length]
    })
    return kept === wanted && kept > 10 ? `${kept} files` : ''
  }, 'files in the store'))
  await check('the installed app opens the phone app on a phone', async () => {
    await page.goto(`${site}/app/start`)
    await page.waitForURL('**/app/mobile')
    await setupCard(page).waitFor()
    await shot(page, '1-setup')
    await accessible(page)
  })

  let network
  // The laptop's side, without a second tab: a browser gives no fingerprint to a tab that is not in front.
  const laptop = async (path, data) => (await context.request.fetch(`${site}/api/x/range/${path}`, data ? { method: 'POST', data, headers: { 'X-Precog-Request': '1' } } : {})).json()
  async function breakIn() {
    network = (await laptop('session', { preset: 'demo-6', mode: 'sandbox', seed: 1337 })).network
    for (let i = 0; i < 12; i += 1) if ((await laptop('action', { side: 'attacker', action: 'initial_access', target: network.entry_points[0] })).event?.result === 'success') return
    throw new Error('no break-in in 12 tries')
  }
  const stateOf = async (id) => (await laptop('session')).hosts[id].state

  await check('the fingerprint is turned on from the phone', async () => {
    await row(page, 'Use my fingerprint').getByRole('button', { name: 'Turn on' }).click()
    await row(page, 'Use my fingerprint').getByText('Done').waitFor({ timeout: 8000 })
    const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
    assert(credentials.length === 1 && credentials[0].rpId === 'localhost', JSON.stringify(credentials))
    assert(!(await page.evaluate(() => localStorage.getItem('precog-passkey'))).includes('PRIVATE'), 'a private key in the page')
  })
  await check('a defence without the fingerprint is refused by the server', async () => {
    await breakIn()
    const { body } = await post(page, '/api/x/range/action', { side: 'defender', action: 'contain', target: network.entry_points[0] })
    const answer = await post(page, '/api/x/range/confirm', { confirm_token: body.confirm_token })
    assert(answer.status === 403 && answer.body.error.code === 'fingerprint_needed', JSON.stringify(answer))
    await post(page, '/api/x/range/cancel', { confirm_token: body.confirm_token })
  })
  await check('Contain: a wrong finger sends nothing, the right one contains', async () => {
    await page.goto(`${site}/app/mobile/defend`)
    await page.getByRole('button', { name: /^Contain Workstation A/ }).click()
    const sheet = page.getByRole('dialog')
    await finger(false)
    await sheet.getByRole('button', { name: 'Confirm without sliding' }).click()
    await page.waitForTimeout(1200)
    assert(await stateOf(network.entry_points[0]) === 'compromised' && await sheet.isVisible(), 'contained, or the sheet is gone')
    await finger(true)
    await sheet.getByRole('button', { name: 'Confirm without sliding' }).click()
    await page.getByText('is cut off (simulated)').waitFor({ timeout: 8000 })
    assert(await stateOf(network.entry_points[0]) === 'contained', 'not contained')
  })
  await check('signing in with the fingerprint', async () => {
    await post(page, '/api/x/logout')
    await page.goto(`${site}/app/start`)
    const button = page.getByRole('button', { name: 'Use my fingerprint' })
    await button.waitFor()
    await shot(page, '2-sign-in')
    await button.click()
    await page.waitForURL('**/app/mobile', { timeout: 8000 })
    assert((await get(page, '/api/x/me')).username === 'admin', 'not signed in')
  })

  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body, url: n.data?.url })))
  await check('notifications: the first message comes through the real push service', async () => {
    // A new browser profile first has to introduce itself to the push service, which sometimes takes a second try.
    const line = row(page, 'Notifications')
    for (let tries = 1; ; tries += 1) {
      await line.getByRole('button', { name: 'Turn on' }).click()
      const answer = await until(async () => (/Done|did not answer/.exec(await line.innerText()) || [])[0], 'an answer from the push service', 35000)
      if (answer === 'Done') break
      assert(tries < 3, 'the push service did not answer three times')
      console.log('     (the push service did not answer, trying again)')
    }
    const found = await until(async () => (await shown()).find((n) => n.title === 'Notifications are on'), 'the hello message', 20000)
    return found.body
  })
  await check('notifications: a break-in is told, with what is probably next', async () => {
    await breakIn()
    const list = await until(async () => { const all = await shown(); return all.some((n) => /was taken over/.test(n.title)) && all.some((n) => /is probably next/.test(n.title)) ? all : null }, 'the two messages', 25000)
    assert(list.every((n) => n.url.startsWith('/app/mobile')), JSON.stringify(list))
    return list.map((n) => n.title).join(' / ')
  })

  const quiet = page.locator('.pwa-offline')
  await check('without a connection the app opens with its last data, read-only', async () => {
    await page.goto(`${site}/app/mobile`)
    await page.locator('.m-threat-word').waitFor()
    await until(() => page.evaluate(() => localStorage.getItem('precog-phone-last')), 'the saved data')
    await context.setOffline(true)
    await page.goto(`${site}/app/start`)
    await quiet.waitFor({ timeout: 10000 })
    assert(/saved at \d/.test(await quiet.innerText()), await quiet.innerText())
    await page.locator('.m-threat-word').waitFor()
    for (const tab of ['Alerts', 'Forecast', 'History', 'Defend']) { await page.locator('.m-tabs').getByText(tab, { exact: true }).click(); await page.locator('.m-screen').waitFor() }
    await shot(page, '3-offline')
    const buttons = await page.getByRole('button', { name: /^(Contain|Shadow|Start)/ }).count()
    assert(buttons === 0, `${buttons} buttons that change something`)
    return quiet.innerText()
  })
  await check('the connection comes back: live data again, still signed in', async () => {
    await context.setOffline(false)
    await quiet.waitFor({ state: 'detached', timeout: 10000 })
    assert((await get(page, '/api/x/me')).username === 'admin', 'signed out')
  })
  await check('signing out leaves nothing on the phone', async () => {
    await post(page, '/api/x/logout')
    await page.goto(`${site}/app/login`)
    await page.locator('#login-password').waitFor()
    assert(await page.evaluate(() => !localStorage.getItem('precog-phone-last') && !localStorage.getItem('precog-phone-user')), 'data is still there')
    await signIn(page)
  })
  await check('on a computer, the phone app shows how to open it on a phone', async () => {
    const wide = await context.newPage()
    await wide.setViewportSize({ width: 1366, height: 768 })
    await wide.goto(`${site}/app/mobile`)
    await wide.locator('.pwa-aside').getByText('only works on this computer').waitFor({ timeout: 8000 })
    await wide.screenshot({ path: join(shots, '4-computer.png') })
    await wide.close()
  })
  await check('the server is really gone: the app still opens', async () => {
    await page.goto(`${site}/app/mobile`)
    await until(() => page.evaluate(() => localStorage.getItem('precog-phone-last')), 'the saved data')
    proc.child.kill()
    await new Promise((r) => { setTimeout(r, 1500) })
    await page.goto(`${site}/app/start`)
    await quiet.waitFor({ timeout: 10000 })
  })
  await check('no page errors', async () => assert(!errors.length, [...new Set(errors)].slice(0, 5).join(' | ')))
} finally {
  await context?.close()
  proc.child.kill()
}
const failed = results.filter((r) => !r.ok)
writeFileSync(join(shots, 'results.json'), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results }, null, 2))
console.log(`${results.length - failed.length}/${results.length} checks passed`)
process.exitCode = failed.length ? 1 : 0
