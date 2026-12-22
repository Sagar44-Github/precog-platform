// The lab pages, end to end, in the dark and the light theme (headless; no mouse takeover):
//   Crypto Lab: the six-step tour in 3D (steps, arrow keys, own message, one changed bit), the cipher comparison,
//   all five attacks, locking a file and four ways to damage it, passwords, signatures, inside AES and the benchmark;
//   then once each: a phone-sized window, reduced motion, a browser without 3D. axe (WCAG 2.1 AA) on every section;
//   no console errors.
//
//   node scripts/labs-e2e.mjs                (needs a fresh `npm run build`; writes web/e2e-artifacts/labs/)
//   LABS_THEMES=dark LABS_ONLY=crypto node scripts/labs-e2e.mjs
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55330'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'labs')
const THEMES = (process.env.LABS_THEMES || 'dark,light').split(',')
const ONLY = (process.env.LABS_ONLY || 'crypto,narrow,calm,flat').split(',')
const SIZES = { dark: { width: 1366, height: 768 }, light: { width: 1600, height: 900 } }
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
    console.log(`FAIL ${name}: ${err.message.split('\n')[0]}`)
  }
}

/** axe-core, WCAG 2.1 A and AA, on the whole page as it is now. */
async function axe(page) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
  const found = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
    return r.violations.map((v) => `${v.id}(${v.impact}) x${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => { const d = n.any[0]?.data; return n.target.join(' ') + (d?.contrastRatio ? ` (${d.contrastRatio}: ${d.fgColor} on ${d.bgColor})` : '') }).join(' | ')}`)
  })
  assert(!found.length, `axe: ${found.join(' ; ')}`)
}
const button = (page, name) => page.getByRole('button', { name, exact: true })
const shows = (page, text, timeout = 15000) => page.locator('.lab-page').getByText(text).first().waitFor({ timeout })
const open = async (page, path, heading) => {
  await page.goto(`${base}/app${path}`, { waitUntil: 'domcontentloaded' })
  await page.locator('.lab-page h3', { hasText: heading }).first().waitFor({ timeout: 20000 })
}
const step = (page) => page.locator('.lab-steps [aria-current="step"] b').innerText()
const stageReady = (page) => page.locator('.lab-stage[data-state="ready"] canvas').waitFor({ timeout: 30000 })
/** Share of the stage's pixels that differ from its most common colour: a blank canvas is near 0. */
async function drawn(page) {
  const { PNG } = await import('pngjs')
  const png = PNG.sync.read(await page.locator('.lab-stage-3d').screenshot())
  const seen = new Map()
  for (let i = 0; i < png.data.length; i += 16) { const k = (png.data[i] >> 4) << 8 | (png.data[i + 1] >> 4) << 4 | (png.data[i + 2] >> 4); seen.set(k, (seen.get(k) || 0) + 1) }
  const total = png.data.length / 16
  return 1 - Math.max(...seen.values()) / total
}
const noOverflow = async (page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert(over <= 1, `the page scrolls sideways by ${over} px`)
}

async function cryptoRun(page, theme) {
  const T = (s) => `${theme} crypto: ${s}`
  const shot = (name, fullPage = false) => page.screenshot({ path: join(shots, `${theme}-crypto-${name}.png`), fullPage })

  await check(T('the sidebar opens the page with its seven sections'), async () => {
    await page.locator('.app-sidebar a, .sidebar a, nav a').filter({ hasText: /^Crypto Lab$/ }).first().click()
    await page.waitForURL('**/app/console/crypto')
    assert(await page.locator('.lab-page h2').innerText() === 'Crypto Lab', 'wrong title')
    assert(await page.locator('.lab-tabs a').count() === 7, 'not seven sections')
  })
  await check(T('the tour draws in 3D, plays by itself and shows this message\u2019s values'), async () => {
    await stageReady(page)
    await page.locator('.lab-values .lab-facts').waitFor({ timeout: 15000 })
    const share = await drawn(page)
    assert(share > 0.15, `the 3D view is nearly blank (${share.toFixed(2)})`)
    await page.waitForFunction(() => document.querySelector('.lab-steps [aria-current="step"] b')?.textContent === '2', null, { timeout: 20000 })
    return `${Math.round(share * 100)}% of the view is drawn`
  })
  await check(T('the six steps by button and by arrow key, ending in an opened message'), async () => {
    await page.locator('.lab-steps button').first().click()
    const titles = []
    for (let i = 1; i <= 6; i += 1) {
      assert(await step(page) === String(i), `step ${i} is not shown`)
      titles.push(await page.locator('.lab-explain h3').innerText())
      assert(await page.locator('.lab-values dt').count() >= 2, `step ${i} shows no values`)
      if (i === 3) await shot('tour-scramble')
      if (i < 6) await (i % 2 ? button(page, 'Next').click() : page.locator('.lab-steps [aria-current="step"]').press('ArrowRight'))
    }
    assert(new Set(titles).size === 6, 'two steps share a title')
    await shows(page, 'Opened. The message arrived exactly as it was sent.')
    assert(await button(page, 'Next').isDisabled(), 'Next is active after the last step')
  })
  await check(T('one changed bit is refused'), async () => {
    await page.locator('.lab-switch').click()
    assert(await step(page) === '5', 'it does not go to the sending step')
    await button(page, 'Next').click()
    await shows(page, 'Refused. One changed bit was enough')
    const differ = await page.locator('.lab-values dd', { hasText: 'of 128' }).innerText()
    await page.waitForTimeout(2500)
    await shot('tour-refused')
    await page.locator('.lab-switch').click()
    return differ
  })
  await check(T('a message of your own; no key on the page, only fingerprints'), async () => {
    const answer = page.waitForResponse((r) => r.url().endsWith('/lab/crypto/encrypt'))
    await page.locator('.lab-controls textarea').fill('Gr\u00fc\u00dfe aus dem Labor \u2603')
    await button(page, 'Encrypt this message').click()
    const body = JSON.stringify(await (await answer).json())
    assert(!/"(key|session_key|shared_secret|private_key|okm|prk)":\s*"[0-9a-f]{64}"/i.test(body), 'the answer carries key bytes')
    await page.waitForFunction(() => document.querySelector('.lab-steps [aria-current="step"] b')?.textContent === '1')
    await page.locator('.lab-steps button').nth(5).click()
    await shows(page, 'Gr\u00fc\u00dfe aus dem Labor \u2603')
  })
  await check(T('axe finds nothing on the tour'), () => axe(page))

  await check(T('four ciphers: ECB keeps the picture, the others do not, two notice a changed bit'), async () => {
    await open(page, '/console/crypto/ciphers', 'One picture')
    await page.locator('.lab-mode img').nth(4).waitFor({ timeout: 20000 })
    await page.waitForFunction(() => [...document.querySelectorAll('.lab-mode img, .lab-pictures img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 })
    assert(await page.getByText('You can still see the picture').count() === 1, 'ECB is not marked as readable')
    assert(await page.getByText('Nothing of the picture is left').count() === 3, 'not three clean ciphers')
    assert(await page.getByText('A changed bit is refused').count() === 2, 'not two ciphers with a check')
    await button(page, 'Measure the speed').click()
    await page.locator('.lab-chart canvas').waitFor({ timeout: 30000 })
    await page.waitForTimeout(500)
    await shot('ciphers', true)
    await axe(page)
  })
  await check(T('five attacks: each one works without the protection and fails with it'), async () => {
    await open(page, '/console/crypto/attacks', 'Break it')
    const wanted = {
      'Change the message': ['reads exactly as the attacker wanted', 'Refused; nothing is read'],
      'Send it again': ['One order, carried out', 'Carried out once'],
      'Stand in the middle': ['Mallory reads and rewrites everything', 'refused at once'],
      'Use a number twice': ['Both messages are open', 'never leaves with a used number'],
      'Ask the server': ['Read in full by asking', 'always the same answer'],
    }
    for (const [name, [bad, good]] of Object.entries(wanted)) {
      await button(page, name).click()
      await page.locator('.is-without').getByText(bad).first().waitFor({ timeout: 20000 })
      await page.locator('.is-with').getByText(good).first().waitFor({ timeout: 5000 })
      await axe(page)
    }
    await shot('attacks', true)
  })
  await check(T('a file is locked, opened again, and damaged in four ways that are all refused'), async () => {
    await open(page, '/console/crypto/files', 'Lock a file')
    await button(page, 'Use a sample file').click()
    await button(page, 'Lock the file').click()
    await shows(page, /Locked in/, 30000)
    await button(page, 'Open it again').click()
    await shows(page, /Opened: sample-report\.txt/, 30000)
    for (const [i, name] of ['Wrong password', 'Change one byte', 'Cut off the end', 'Swap two blocks'].entries()) {
      await button(page, name).click()
      await page.waitForFunction((n) => document.querySelectorAll('.lab-tests .lab-verdict').length === n, i + 1, { timeout: 30000 })
    }
    assert(await page.locator('.lab-tests .lab-verdict.is-good', { hasText: 'Refused' }).count() === 4, 'one of the damaged files was opened')
    await shot('files', true)
    await axe(page)
  })
  await check(T('passwords: five ways to store one, measured; the same password twice with and without a salt'), async () => {
    await open(page, '/console/crypto/passwords', 'How long would your password last')
    await button(page, 'Measure five ways to store it').click()
    await page.locator('.lab-dots-row:not(.is-axis, .is-head)').nth(4).waitFor({ timeout: 40000 })
    await shows(page, 'The same value twice')
    await shot('passwords', true)
    await axe(page)
  })
  await check(T('signatures: a changed letter makes it invalid, putting it back makes it valid'), async () => {
    await open(page, '/console/crypto/signatures', 'Prove who wrote it')
    await button(page, 'Sign this text').click()
    await page.locator('.lab-verdict.is-good').first().waitFor({ timeout: 15000 })
    const box = page.locator('.lab-section textarea').first()
    await box.fill((await box.inputValue()).replace(/[a-z]/, 'X'))
    await shows(page, /Not valid/)
    await button(page, 'Put the signed text back').click()
    await page.locator('.lab-verdict.is-good').first().waitFor({ timeout: 15000 })
    await button(page, 'Measure all three').click()
    await page.locator('.lab-table tbody tr').nth(2).waitFor({ timeout: 30000 })
    await shot('signatures', true)
    await axe(page)
  })
  await check(T('inside AES: the rounds play, the numbers match the 3D step, the benchmark runs'), async () => {
    await open(page, '/console/crypto/aes', 'The block AES starts from')
    await stageReady(page)
    await button(page, 'Next').click()
    const before = await page.locator('.lab-values .lab-bytes').innerText()
    await button(page, 'Play the rounds').click()
    await page.waitForFunction(() => Number(document.querySelector('.lab-player input[type="range"]').value) >= 3, null, { timeout: 20000 })
    await button(page, 'Pause').click()
    assert(await page.locator('.lab-values .lab-bytes').innerText() !== before, 'the block did not change')
    assert(await page.locator('.lab-equations .katex').count() >= 10, 'the equations are missing')
    await button(page, 'Run the benchmark').click()
    await shows(page, /Agreeing on a key/, 40000)
    await page.waitForTimeout(400)
    await shot('aes', true)
    await axe(page)
  })
  await check(T('no sideways scrolling'), () => noOverflow(page))
}

const SECTIONS = { crypto: ['', '/ciphers', '/attacks', '/files', '/passwords', '/signatures', '/aes'] }

async function main() {
  mkdirSync(shots, { recursive: true })
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-labs-')))
  let browser
  try {
    await waitForBackend(proc)
    browser = await chromium.launch({ headless: true, args: GL_ARGS })
    const start = async (theme, options = {}, prepare) => {
      const context = await browser.newContext({ viewport: SIZES[theme], deviceScaleFactor: 1, colorScheme: theme, ...options })
      await context.addInitScript((t) => { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', '1') }, theme)
      if (prepare) await context.addInitScript(prepare)
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', (e) => errors.push(String(e)))
      page.on('console', (m) => { if (m.type() === 'error' && !/status of 422/.test(m.text())) errors.push(m.text()) })
      await login(page)
      return { context, page, errors }
    }
    const themeRun = async (theme) => {
      const { context, page, errors } = await start(theme)
      if (ONLY.includes('crypto')) await cryptoRun(page, theme)
      await check(`${theme}: no console errors`, async () => assert(!errors.length, errors.slice(0, 3).join(' | ')))
      await context.close()
    }
    await Promise.all(THEMES.map(themeRun))

    const small = async () => {
      const { context, page, errors } = await start('dark', { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true })
      for (const [lab, paths] of Object.entries(SECTIONS)) {
        await check(`phone width: every ${lab} section fits 375 px`, async () => {
          for (const path of paths) {
            await page.goto(`${base}/app/console/${lab}${path}`, { waitUntil: 'domcontentloaded' })
            await page.locator('.lab-page h3').first().waitFor({ timeout: 20000 })
            await page.waitForTimeout(900)
            await noOverflow(page).catch((e) => { throw new Error(`${path || '/'}: ${e.message}`) })
            await page.screenshot({ path: join(shots, `phone-${lab}${path.replace('/', '-') || '-first'}.png`), fullPage: true })
          }
        })
      }
      await check('phone width: no console errors', async () => assert(!errors.length, errors.slice(0, 3).join(' | ')))
      await context.close()
    }
    const calm = async () => {
      const { context, page } = await start('light', { reducedMotion: 'reduce' })
      await check('reduced motion: the tour waits, and each step shows its end state at once', async () => {
        await open(page, '/console/crypto', 'Agree on a secret')
        await stageReady(page)
        await page.waitForTimeout(6000)
        assert(await step(page) === '1', 'the tour moved on by itself')
        await button(page, 'Next').click()
        assert(await step(page) === '2', 'Next does not work')
      })
      await context.close()
    }
    const flat = async () => {
      const { context, page } = await start('dark', {}, () => {
        const real = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function getContext(kind, ...rest) { return /webgl/.test(kind) ? null : real.call(this, kind, ...rest) }
      })
      await check('without 3D: the tour shows the same bytes as a table and still works', async () => {
        await open(page, '/console/crypto', 'Agree on a secret')
        await page.locator('.lab-stage[data-state="flat"] .lab-bytes').waitFor({ timeout: 20000 })
        for (let i = 0; i < 5; i += 1) await button(page, 'Next').click()
        await shows(page, 'Opened. The message arrived exactly as it was sent.')
        await page.screenshot({ path: join(shots, 'flat-crypto.png') })
      })
      await context.close()
    }
    await Promise.all([ONLY.includes('narrow') && small(), ONLY.includes('calm') && calm()].filter(Boolean))
    if (ONLY.includes('flat')) await flat()
  } finally {
    await browser?.close()
    proc.child.kill()
  }
  const failed = results.filter((r) => !r.ok)
  writeFileSync(join(shots, 'report.json'), JSON.stringify(results, null, 2))
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}
main().catch((err) => { console.error(err); process.exitCode = 1 })
