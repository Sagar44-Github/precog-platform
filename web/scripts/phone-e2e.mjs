// The phone as the defender (headless; no mouse takeover). Two browsers share one account: the "laptop" has the Live
// console, the "phone" is 390 x 844 with the Android app's fingerprint channel played by this script.
//   defend:  no session yet; the laptop breaks in, the phone shows it, shadows the predicted host, refuses and then
//            gives the fingerprint to contain the taken one, and the laptop shows both;
//   replay:  the same fingerprint in the replay's confirm sheet: refused sends nothing, confirmed contains;
//   look:    every phone screen in both themes at 390 and 360 px: no sideways scrolling, no text under 12 px, axe.
//
//   node scripts/phone-e2e.mjs        (needs a fresh `npm run build`; writes web/e2e-artifacts/phone/)
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55370'
process.env.UX_DATA_MODE ||= 'live'
const { act, base, GL_ARGS, login, openConsole, startBackend, waitForBackend } = await import('./ux-audit.mjs')
const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'phone')
const ONLY = (process.env.PHONE_ONLY || 'defend,replay,secret,look').split(',')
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
    console.log(`FAIL ${name}: ${err.message.split('\n').slice(0, 4).join(' ')}`)
  }
}

/** The Android app's side of the channel: answers with window.__finger ("confirmed" or "refused"). */
function fakeApp() {
  const hearers = new Set()
  window.__asked = []
  window.__finger = 'confirmed'
  window.precogAndroid = {
    addEventListener: (_, f) => hearers.add(f),
    removeEventListener: (_, f) => hearers.delete(f),
    postMessage: (text) => {
      const ask = JSON.parse(text)
      window.__asked.push(ask)
      setTimeout(() => hearers.forEach((f) => f({ data: JSON.stringify({ id: ask.id, result: window.__finger }) })), 60)
    },
  }
}

async function open(browser, { width = 390, height = 844, theme = 'dark', app = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' })
  await context.addInitScript((t) => { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) }, theme)
  if (app) await context.addInitScript(fakeApp)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${width}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${width}: ${m.text().slice(0, 250)}`) })
  await login(page)
  return page
}
const get = (page, path) => page.evaluate(async (p) => (await fetch(p)).json(), path)
const post = (page, path, body = {}) => page.evaluate(async ([p, b]) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() } }, [path, body])
const finger = (page, answer) => page.evaluate((a) => { window.__finger = a }, answer)
const asked = (page) => page.evaluate(() => window.__asked.length)

async function defend(browser) {
  const phone = await open(browser)
  await phone.goto(`${base}/app/mobile/defend`)
  await check('before the laptop starts, the phone says what to do', async () => {
    await phone.getByText('No attack to answer yet').waitFor({ timeout: 8000 })
    await phone.screenshot({ path: join(shots, 'defend-0-waiting.png') })
  })
  const laptop = await open(browser, { width: 1366, height: 768, app: false })
  await openConsole(laptop, '?preset=demo-6&mode=sandbox&seed=1337&quality=low&autoquality=0&ui=simple&fly=0')
  let network
  await check('the laptop breaks in and the phone shows it by itself', async () => {
    network = (await get(laptop, '/api/x/range/session?network=1')).network
    for (let i = 0; i < 12; i += 1) if ((await act(laptop, 'attacker', 'initial_access', network.entry_points[0])).event?.result === 'success') break
    await phone.getByText('Under attack').waitFor({ timeout: 8000 })
    await phone.getByText('Precog predicts the next target').waitFor()
    assert(await phone.locator('.why li').count() === 3 && /^Why .+\?/.test(await phone.locator('.why h3').innerText()), 'the three reasons are missing')
    await phone.screenshot({ path: join(shots, 'defend-1-attack.png'), fullPage: true })
  })
  await check('the closed app is told about it (GET /api/x/mobile/news)', async () => {
    const { news } = await get(phone, '/api/x/mobile/news')
    const console_ = news.filter((n) => n.id.startsWith('console:'))
    assert(console_.length >= 2 && console_.every((n) => n.page === '/app/mobile/defend'), JSON.stringify(news))
    return console_.map((n) => n.title).join(' / ')
  })
  await check('the phone shadows the predicted host; the laptop knows', async () => {
    const button = phone.getByRole('button', { name: /^Shadow / }).first()
    const name = (await button.innerText()).split('\n')[0].replace('Shadow ', '')
    const id = network.hosts.find((h) => h.name === name).id
    await button.click()
    await phone.getByText(`${name} is now a decoy (simulated)`).waitFor({ timeout: 8000 })
    await laptop.waitForFunction((x) => window.__precogRange.internals().world.session.hosts[x].state === 'shadowed', id, { timeout: 15000 })
    assert((await asked(phone)) === 0, 'Shadow needs no fingerprint')
    return name
  })
  await check('contain: a refused fingerprint sends nothing, a given one contains', async () => {
    await phone.getByRole('button', { name: /^Contain Workstation A/ }).click()
    const sheet = phone.getByRole('dialog')
    await sheet.waitFor()
    await phone.screenshot({ path: join(shots, 'defend-2-confirm.png') })
    await finger(phone, 'refused')
    await sheet.getByRole('button', { name: 'Confirm without sliding' }).click()
    await phone.waitForTimeout(900)
    const id = network.entry_points[0]
    assert((await asked(phone)) === 1, 'the fingerprint was not asked')
    assert((await get(phone, '/api/x/range/session')).hosts[id].state === 'compromised', 'contained without the fingerprint')
    assert(await sheet.isVisible(), 'the sheet closed')
    await finger(phone, 'confirmed')
    // Now with the slide itself.
    const knob = await sheet.locator('.m-slider').boundingBox()
    await phone.mouse.move(knob.x + 24, knob.y + knob.height / 2)
    await phone.mouse.down()
    await phone.mouse.move(knob.x + knob.width - 10, knob.y + knob.height / 2, { steps: 8 })
    await phone.mouse.up()
    await phone.getByText('is cut off (simulated)').waitFor({ timeout: 8000 })
    await laptop.waitForFunction((x) => window.__precogRange.internals().world.session.hosts[x].state === 'contained', id, { timeout: 15000 })
    await phone.getByText('The attacker holds nothing').first().waitFor({ timeout: 8000 })
    await phone.screenshot({ path: join(shots, 'defend-3-after.png'), fullPage: true })
  })
  await laptop.context().close()
  await phone.context().close()
}

async function replay(browser) {
  const phone = await open(browser)
  await check('the replay asks for the fingerprint too', async () => {
    const started = await post(phone, '/api/x/replay/start', { scenario_id: 'golden-path', speed: 4 })
    assert(started.status === 200, `start: HTTP ${started.status}`)
    for (let i = 0; (await get(phone, '/api/x/state')).forecast?.status !== 'pending'; i += 1) { assert(i < 60, 'no forecast'); await phone.waitForTimeout(500) }
    await phone.goto(`${base}/app/mobile/forecast`)
    await phone.getByRole('button', { name: /^Contain/ }).click()
    const sheet = phone.getByRole('dialog')
    await sheet.waitFor()
    await finger(phone, 'refused')
    await sheet.getByRole('button', { name: 'Confirm without sliding' }).click()
    await phone.waitForTimeout(900)
    assert((await asked(phone)) === 1 && await sheet.isVisible(), 'refused, but the sheet is gone')
    assert((await get(phone, '/api/x/containment/actions')).some((a) => a.status === 'pending_confirmation'), 'the request is no longer pending')
    await finger(phone, 'confirmed')
    await sheet.getByRole('button', { name: 'Confirm without sliding' }).click()
    await phone.getByText('contained (simulated)').first().waitFor({ timeout: 10000 })
  })
  await phone.context().close()
}

async function secret(browser) {
  const phone = await open(browser)
  const laptop = await open(browser, { width: 1366, height: 768, app: false })
  await check('secret photo: sent from the phone, caught by the laptop, then the truth', async () => {
    const sample = await laptop.request.get(`${base}/api/x/lab/pictures/tower?side=1024`)
    assert(sample.ok(), `no sample picture: ${sample.status()}`)
    const photo = await sample.body()
    await laptop.goto(`${base}/app/console/stego/phone`)
    await laptop.getByText('No photo yet').waitFor({ timeout: 10000 })
    await phone.goto(`${base}/app/mobile`)
    await phone.getByRole('link', { name: 'Take a secret photo' }).click()
    const send = async (way, text) => {
      await phone.locator('input[type=file]').first().setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: photo })
      await phone.locator('.m-secret-photo').waitFor()
      await phone.getByRole('radio', { name: way }).check()
      if (text) await phone.getByLabel('Secret message').fill(text)
      if (way === 'Hide it simply') await phone.screenshot({ path: join(shots, 'secret-1-phone.png'), fullPage: true })
      await phone.getByRole('button', { name: 'Send to the laptop' }).click()
      await phone.getByText('Sent to the laptop').waitFor({ timeout: 20000 })
    }
    await send('Hide it simply', 'Nine at the lighthouse')
    await laptop.getByText('Something is hidden here').waitFor({ timeout: 20000 })
    assert(!(await laptop.getByText('Nine at the lighthouse').count()), 'the laptop shows the message before the truth')
    await laptop.getByRole('button', { name: 'Show the truth' }).click()
    await laptop.getByText('Nine at the lighthouse').waitFor()
    await laptop.screenshot({ path: join(shots, 'secret-2-laptop.png'), fullPage: true })
    await phone.getByText('The laptop caught you').waitFor({ timeout: 8000 })
    await send('Hide it in disguise', 'Nobody finds this')
    await phone.getByText('You fooled the laptop').waitFor({ timeout: 20000 })
    await phone.screenshot({ path: join(shots, 'secret-3-fooled.png'), fullPage: true })
    await laptop.getByRole('button', { name: 'Show the truth' }).click()
    await laptop.getByText('they missed it').waitFor()
  })
  await phone.context().close()
  await laptop.context().close()
}

async function look(browser) {
  for (const [theme, width] of [['dark', 390], ['light', 390], ['light', 360]]) {
    const page = await open(browser, { theme, width, height: 800 })
    for (const path of ['', '/alerts', '/forecast', '/defend', '/secret', '/history']) {
      await check(`${theme} ${width}: /mobile${path}`, async () => {
        await page.goto(`${base}/app/mobile${path}`)
        await page.locator('.m-screen').waitFor()
        if (path === '/secret') { await page.locator('input[type=file]').first().setInputFiles(join(webRoot, 'public', 'icons', 'icon-512.png')); await page.locator('.m-secret-photo').waitFor() }
        await page.waitForTimeout(700)
        await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
        const seen = await page.evaluate(async () => {
          const small = new Set()
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          while (walker.nextNode()) {
            const el = walker.currentNode.parentElement
            if (!walker.currentNode.textContent.trim() || !el.checkVisibility({ checkOpacity: true }) || el.closest('svg, script, style')) continue
            if (Number.parseFloat(getComputedStyle(el).fontSize) < 12) small.add(`${el.className || el.tagName} ${getComputedStyle(el).fontSize}`)
          }
          const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
          return { over: document.documentElement.scrollWidth - innerWidth, small: [...small], axe: violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(', ')}`) }
        })
        await page.screenshot({ path: join(shots, `${theme}-${width}${path.replace('/', '-') || '-home'}.png`), fullPage: true })
        assert(seen.over <= 1, `scrolls sideways by ${seen.over} px`)
        assert(!seen.small.length, `text under 12 px: ${seen.small.join(', ')}`)
        assert(!seen.axe.length, `axe: ${seen.axe.join(' ; ')}`)
      })
    }
    await page.context().close()
  }
}

mkdirSync(shots, { recursive: true })
const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-phone-')))
let browser
try {
  await waitForBackend(proc)
  browser = await chromium.launch({ headless: true, args: GL_ARGS })
  if (ONLY.includes('defend')) await defend(browser)
  if (ONLY.includes('replay')) await replay(browser)
  if (ONLY.includes('secret')) await secret(browser)
  if (ONLY.includes('look')) await look(browser)
  await check('no page errors and no console errors', async () => assert(!errors.length, [...new Set(errors)].slice(0, 5).join(' | ')))
} finally {
  await browser?.close()
  proc.child.kill()
}
const failed = results.filter((r) => !r.ok)
writeFileSync(join(shots, 'results.json'), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results }, null, 2))
console.log(`${results.length - failed.length}/${results.length} checks passed`)
process.exitCode = failed.length ? 1 : 0
