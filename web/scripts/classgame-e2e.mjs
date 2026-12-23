// The class game in a browser (headless; no mouse takeover): one big screen and three phones without an account play
// three rounds, with a reload, a removed player and a second game; then the looks in both themes.
//
//   node scripts/classgame-e2e.mjs        (needs a fresh `npm run build`; writes web/e2e-artifacts/classgame/)
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from './browser.mjs'

process.env.UX_PORT ||= '55381'
process.env.UX_DATA_MODE ||= 'live'
const { password, startBackend, waitForBackend } = await import('./ux-audit.mjs')
const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'classgame')
const site = `http://class.test:${process.env.UX_PORT}` // a name, as on the hosted site: only then is there a code to scan
const results = []
const errors = []
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

/** The steps build on each other: after the first failure the rest is skipped. */
async function check(name, fn) {
  if (results.some((r) => !r.ok)) { results.push({ name, ok: false, error: 'skipped' }); return }
  try {
    const detail = await fn()
    results.push({ name, ok: true })
    console.log(`ok   ${name}${detail ? ` - ${detail}` : ''}`)
  } catch (err) {
    results.push({ name, ok: false, error: err.message })
    console.log(`FAIL ${name}: ${err.message.split('\n').slice(0, 4).join(' ')}`)
  }
}

async function open(browser, { width = 390, height = 844, theme = 'dark' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block' })
  await context.addInitScript((t) => localStorage.setItem('precog-color-theme', t), theme)
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(`${width}: ${e.message}`))
  return page
}

async function looks(page, name, fullPage = false) {
  await page.screenshot({ path: join(shots, `${name}.png`), fullPage })
  await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
  const seen = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    return { over: document.documentElement.scrollWidth - innerWidth, axe: violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => `${n.target.join(' ')} ${n.failureSummary?.split('\n')[1] || ''}`).join(', ')}`) }
  })
  assert(seen.over <= 1, `${name} scrolls sideways by ${seen.over} px`)
  assert(!seen.axe.length, `${name}: axe: ${seen.axe.join(' ; ')}`)
}

mkdirSync(shots, { recursive: true })
const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-class-')))
let browser
try {
  await waitForBackend(proc)
  browser = await chromium.launch({ headless: true, args: ['--host-resolver-rules=MAP class.test 127.0.0.1'] })
  const host = await open(browser, { width: 1366, height: 768 })
  await host.goto(`${site}/app/login`)
  await host.evaluate(async (pw) => { await fetch('/api/x/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: pw }) }) }, password)
  const names = ['Asha', 'Ben', 'Chitra']
  const phones = []
  let code

  await check('the host opens a room with a code to scan', async () => {
    await host.goto(`${site}/app/class`)
    await host.getByText('Can the class stop the attack?').waitFor()
    await looks(host, '1-host-setup')
    await host.getByRole('radio', { name: '3', exact: true }).check()
    await host.getByRole('button', { name: 'Open a room' }).click()
    code = (await host.locator('.cg-code').innerText()).trim()
    assert(/^[A-Z2-9]{5}$/.test(code), code)
    assert((await host.locator('.qr').getAttribute('aria-label')) === `Code that opens ${site}/app/join/${code}`, 'the QR code points somewhere else')
    assert(await host.getByRole('button', { name: 'Start the game' }).isDisabled(), 'can start without players')
    return code
  })
  await check('classmates join without an account; a wrong code and a used name are explained', async () => {
    for (const [i, name] of names.entries()) {
      const phone = await open(browser, { theme: i === 1 ? 'light' : 'dark', width: i === 2 ? 360 : 390 })
      phones.push(phone)
      await phone.goto(i === 1 ? `${site}/app/join` : `${site}/app/join/${code}`)
      if (i === 1) {
        await phone.getByLabel('Code from the big screen').fill('zzzzz')
        await phone.getByLabel('Your nickname').fill('asha')
        await phone.getByRole('button', { name: 'Join' }).click()
        await phone.getByText('There is no game with this code').waitFor()
        await phone.getByLabel('Code from the big screen').fill(code.toLowerCase())
        await phone.getByRole('button', { name: 'Join' }).click()
        await phone.getByText('This name is taken').waitFor()
        await looks(phone, '2-phone-join-light')
      }
      await phone.getByLabel('Your nickname').fill(name)
      await phone.getByRole('button', { name: 'Join' }).click()
      await phone.getByText('You are in').waitFor()
    }
    await host.getByText('3 players').waitFor()
    await host.waitForTimeout(400)
    await looks(host, '3-host-lobby')
  })

  const names4 = () => host.locator('.cg-options strong').allInnerTexts()
  await check('round 1: a vote on each phone, and nobody learns the answer early', async () => {
    await host.getByRole('button', { name: 'Start the game' }).click()
    await host.getByText('Where does the attacker go next?').waitFor()
    await host.locator('.cg-plan .lite-mark').first().waitFor()
    assert(await host.locator('.cg-plan .lite-mark').count() === 4, 'not four letters on the plan')
    const map = await host.locator('.cg-plan .lite-host .tile').first().evaluate((el) => getComputedStyle(el).fill)
    assert(map !== 'rgb(0, 0, 0)', 'the plan has no colours')
    await looks(host, '4-host-vote')
    for (const phone of phones) await phone.getByText('Which computer do you protect?').waitFor()
    await looks(phones[0], '5-phone-vote', true)
    await looks(phones[1], '5-phone-vote-light', true)
    await phones[0].locator('button.cg-option').nth(0).click()
    await phones[0].getByRole('heading', { name: /^You protect/ }).waitFor()
    await looks(phones[0], '6-phone-voted')
    const secret = await host.evaluate(async () => { const r = await (await fetch('/api/x/class/room')).json(); return [r.result, r.forecast] })
    assert(secret[0] === null && secret[1] === null, 'the answer is already there')
    await phones[1].locator('button.cg-option').nth(0).click()
    await phones[2].locator('button.cg-option').nth(1).click()
    await host.locator('.cg-side h2.is-good, .cg-side h2.is-bad').waitFor()
    for (const phone of phones) await phone.locator('.cg-standing').waitFor()
    await host.waitForTimeout(400)
    await looks(host, '7-host-result', true)
    await looks(phones[0], '8-phone-result')
    return (await host.locator('.cg-side h2').innerText()).trim()
  })
  await check('a reloaded phone keeps its seat; the host can close the vote', async () => {
    await phones[0].reload()
    await phones[0].locator('.cg-standing').waitFor()
    const before = await names4()
    await host.getByRole('button', { name: 'Next round' }).click()
    await phones[0].getByText('Round 2 of 3').waitFor()
    assert((await names4()).join() !== before.join(), 'the same question again')
    await phones[0].locator('button.cg-option').nth(2).click()
    await host.getByRole('button', { name: 'Close the vote now' }).click()
    await phones[1].getByText('No vote').waitFor()
  })
  await check('a removed player is out, and the rest play on', async () => {
    await host.getByRole('button', { name: 'Remove Chitra' }).click()
    await phones[2].getByText('You are not in this room any more').waitFor()
    await host.getByRole('button', { name: 'Next round' }).click()
    await phones[0].getByText('Round 3 of 3').waitFor()
    await phones[1].getByText('Round 3 of 3').waitFor()
    await phones[0].locator('button.cg-option').nth(0).click()
    await phones[1].locator('button.cg-option').nth(0).click()
    await host.getByRole('button', { name: 'Show the result' }).click()
  })
  await check('the end: class against Precog, and the best players', async () => {
    const verdict = host.getByText(/The class beat Precog|Precog beat the class|A draw between/)
    await verdict.waitFor()
    await phones[0].getByText(/You came \dst|You came \dnd/).waitFor()
    await looks(host, '9-host-end')
    await looks(phones[0], '10-phone-end')
    return (await verdict.innerText()).trim()
  })
  await check('play again with the same class', async () => {
    await host.getByRole('button', { name: 'Play again with this class' }).click()
    await phones[0].getByText('You are in').waitFor({ timeout: 15000 })
    await host.getByText('2 players').waitFor()
    await host.getByRole('button', { name: 'Start the game' }).click()
    await phones[1].getByText('Round 1 of 3').waitFor()
  })
  await check('the big screen in the light theme, and full HD', async () => {
    await host.evaluate(() => localStorage.setItem('precog-color-theme', 'light'))
    const light = await host.context().newPage()
    await light.addInitScript(() => localStorage.setItem('precog-color-theme', 'light'))
    await light.setViewportSize({ width: 1920, height: 1080 })
    await light.goto(`${site}/app/class`)
    await light.locator('.cg-plan .lite-mark').first().waitFor()
    await looks(light, '11-host-vote-light')
    for (const phone of phones.slice(0, 2)) await phone.locator('button.cg-option').nth(1).click()
    await light.locator('.cg-score').waitFor()
    await light.waitForTimeout(400)
    await looks(light, '12-host-result-light')
    await light.close()
  })
  await check('closing the room ends it for everybody', async () => {
    await host.getByRole('button', { name: 'Close the room' }).click()
    await host.getByText('Can the class stop the attack?').waitFor()
    await phones[0].getByText('There is no game with this code').waitFor()
  })
  await check('no page errors', async () => assert(!errors.length, [...new Set(errors)].slice(0, 5).join(' | ')))
} finally {
  await browser?.close()
  proc.child.kill()
}
const failed = results.filter((r) => !r.ok)
writeFileSync(join(shots, 'results.json'), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results }, null, 2))
console.log(`${results.length - failed.length}/${results.length} checks passed`)
process.exitCode = failed.length ? 1 : 0
