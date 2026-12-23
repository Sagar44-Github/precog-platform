// The lab pages, end to end, in the dark and the light theme (headless; no mouse takeover):
//   Crypto Lab: the six-step tour in 3D (steps, arrow keys, own message, one changed bit), the cipher comparison,
//   all five attacks, locking a file and four ways to damage it, passwords, signatures, inside AES and the benchmark;
//   Stego Lab: the slider and the magnifier, any file in an own picture and back again, how it works in 3D, the
//   detectors, seventeen kinds of damage, a sound, the measurements;
//   then once each: a phone-sized window, reduced motion, a browser without 3D. axe (WCAG 2.1 AA) on every section;
//   no console errors.
//
//   node scripts/labs-e2e.mjs                (needs a fresh `npm run build`; writes web/e2e-artifacts/labs/)
//   LABS_THEMES=dark LABS_ONLY=stego node scripts/labs-e2e.mjs
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55330'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'labs')
const THEMES = (process.env.LABS_THEMES || 'dark,light').split(',')
const ONLY = (process.env.LABS_ONLY || 'crypto,stego,narrow,calm,flat,walk').split(',')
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

/** A 1200 by 900 picture with soft colours and a little noise, as a PNG file. */
async function ownPicture() {
  const { PNG } = await import('pngjs')
  const png = new PNG({ width: 1200, height: 900 })
  for (let y = 0; y < 900; y += 1) for (let x = 0; x < 1200; x += 1) {
    const i = (y * 1200 + x) * 4
    const noise = ((x * 7919 + y * 104729) % 13) - 6
    png.data.set([90 + x / 10 + noise, 130 + 60 * Math.sin(y / 90) + noise, 200 - y / 8 + noise, 255], i)
  }
  return { name: 'holiday.png', mimeType: 'image/png', buffer: PNG.sync.write(png) }
}

async function stegoRun(page, theme) {
  const T = (s) => `${theme} stego: ${s}`
  const shot = (name, fullPage = false) => page.screenshot({ path: join(shots, `${theme}-stego-${name}.png`), fullPage })
  const loaded = () => page.waitForFunction(() => { const all = [...document.querySelectorAll('.lab-compare img')]; return all.length > 1 && all.every((i) => i.complete && i.naturalWidth > 0) }, null, { timeout: 20000 })
  const pick = (value) => page.locator(`.lab-panel input[type="radio"][value="${value}"]`).check()

  await check(T('the sidebar opens the page with its eight sections, and an example is there at once'), async () => {
    await page.locator('.app-sidebar a, .sidebar a, nav a').filter({ hasText: /^Stego Lab$/ }).first().click()
    await page.waitForURL('**/app/console/stego')
    await shows(page, 'Hide something in a picture')
    assert(await page.locator('.lab-tabs a').count() === 8, 'not eight sections')
    await shows(page, /The two pictures look the same\. [\d,]+ of 819,840 colour values changed, each by 1\./)
    await loaded()
  })
  await check(T('the slider moves by mouse and by keyboard; the magnifier shows a changed last bit'), async () => {
    const line = page.getByRole('slider', { name: 'Line between the two pictures' })
    const at = async () => Number(await line.getAttribute('aria-valuenow'))
    await line.press('ArrowRight')
    assert(await at() === 52, `the arrow key moved it to ${await at()}`)
    const box = await page.locator('.lab-compare').boundingBox()
    await page.mouse.move(box.x + box.width * 0.52, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()
    assert(Math.abs(await at() - 20) <= 1, `the mouse moved it to ${await at()}`)
    await button(page, 'Next changed pixel').click()
    await page.locator('.lab-bit-table .is-changed .is-last.is-new').first().waitFor({ timeout: 8000 })
    await page.locator('.lab-compare').scrollIntoViewIfNeeded()
    const now = await page.locator('.lab-compare').boundingBox()
    await page.mouse.click(now.x + now.width * 0.7, now.y + now.height * 0.5)
    const column = Number(await page.getByLabel('Column', { exact: true }).inputValue())
    assert(Math.abs(column - 640 * 0.7) <= 2, `a press on the picture went to column ${column}`)
    await shot('hide', true)
    await axe(page)
  })
  await check(T('any file in a picture of your own, scattered by a password; read back from the saved PNG'), async () => {
    await page.locator('.lab-panel input[type="file"]').first().setInputFiles(await ownPicture())
    await shows(page, /of 3,240,000 colour values changed/, 30000)
    await pick('file')
    const secret = Buffer.from(Array.from({ length: 9000 }, (_, i) => (i * 31 + (i >> 5)) % 256))
    await page.locator('.lab-panel input[type="file"]').nth(1).setInputFiles({ name: 'north gate.zip', mimeType: 'application/zip', buffer: secret })
    await pick('scatter')
    await page.waitForTimeout(300)
    if (await button(page, 'Hide it').isEnabled()) await button(page, 'Hide it').click()
    await shows(page, /^Scattered, /, 30000)
    const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save this picture' }).click()])
    const path = await saved.path()
    await open(page, '/console/stego/reveal', 'Read it back')
    await page.locator('.lab-work input[type="file"]').first().setInputFiles({ name: saved.suggestedFilename(), mimeType: 'image/png', buffer: readFileSync(path) })
    await page.getByLabel('Password').fill('not this one')
    await button(page, 'Look for a message').click()
    await page.locator('.lab-problem, [role="alert"]').first().waitFor({ timeout: 30000 })
    assert(!(await page.locator('.lab-card.is-with').count()), 'a wrong password opened it')
    await page.getByLabel('Password').fill('lighthouse')
    await button(page, 'Look for a message').click()
    await shows(page, 'Found a file: north gate.zip', 30000)
    const [back] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save the file' }).or(page.getByRole('link', { name: 'Save the file' })).click()])
    assert(readFileSync(await back.path()).equals(secret), 'the file came back changed')
    await shot('reveal', true)
    await axe(page)
    return `${secret.length} bytes, identical`
  })
  await check(T('how it works: six steps in 3D with the real pixels, then the four methods'), async () => {
    await open(page, '/console/stego/how', 'A picture is a grid of pixels')
    await stageReady(page)
    await page.locator('.lab-values .lab-facts').waitFor({ timeout: 15000 })
    await page.waitForTimeout(1500)
    const share = await drawn(page)
    assert(share > 0.15, `the 3D view is nearly blank (${share.toFixed(2)})`)
    await page.locator('.lab-steps button').first().click()
    for (let i = 1; i <= 6; i += 1) {
      assert(await step(page) === String(i), `step ${i} is not shown`)
      assert(await page.locator('.lab-values dt').count() >= 2, `step ${i} shows no values`)
      if (i === 5) { await page.waitForTimeout(6500); await shot('how-swap') }
      if (i < 6) await (i % 2 ? button(page, 'Next').click() : page.locator('.lab-steps [aria-current="step"]').press('ArrowRight'))
    }
    await page.waitForFunction(() => { const all = [...document.querySelectorAll('.lab-way-picture img')]; return all.length === 4 && all.every((i) => i.complete && i.naturalWidth > 0) }, null, { timeout: 30000 })
    await shot('how', true)
    await axe(page)
    return `${Math.round(share * 100)}% of the view is drawn`
  })
  await check(T('detect: the original is clean, the picture with the message is caught and read'), async () => {
    await open(page, '/console/stego', 'Hide something in a picture')
    await shows(page, /The two pictures look the same/)
    await page.locator('.lab-tabs a', { hasText: 'Detect' }).click()
    await shows(page, 'Something is hidden here', 30000)
    await shows(page, 'Nothing suspicious')
    await shows(page, /89 bytes, 0\.09% of the picture\. It could be read/)
    await page.locator('.lab-chart canvas').waitFor({ timeout: 40000 })
    if (theme === 'dark') {
      await button(page, 'Run the comparison').click()
      await page.locator('.lab-score tbody tr').first().waitFor({ timeout: 60000 })
      await button(page, 'Run it again').waitFor({ timeout: 120000 })
      assert(await page.locator('.lab-score tbody tr').count() >= 12, 'rows are missing')
    }
    await page.waitForTimeout(500)
    await shot('detect', true)
    await axe(page)
  })
  await check(T('survival: seventeen kinds of damage; only the JPEG-safe method lives through most of them'), async () => {
    await open(page, '/console/stego/survive', 'Does it survive?')
    await button(page, 'Run the test again').waitFor({ timeout: 90000 })
    const [row, scatter, , robust] = (await page.locator('.lab-tally b').allInnerTexts()).map(Number)
    const total = await page.locator('.lab-matrix tbody tr').count()
    assert(total === 17, `${total} tests`)
    assert(robust >= 14 && row <= 3 && scatter <= 3, `row by row ${row}, scattered ${scatter}, JPEG-safe ${robust}`)
    await shot('survive', true)
    await axe(page)
    return `JPEG-safe ${robust}, row by row ${row} of ${total}`
  })
  await check(T('sound: a message goes in and comes back out'), async () => {
    await open(page, '/console/stego/sound', 'Hide something in a sound')
    await shows(page, /Nobody can hear the difference/, 20000)
    await button(page, 'Read it back').click()
    await shows(page, /Read back: .Meet me at the old lighthouse/, 20000)
    const wave = await page.locator('.lab-track canvas').first().evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) ink += 1; return ink / (d.length / 4) })
    assert(wave > 0.02, 'the waveform is empty')
    await shot('sound', true)
    await axe(page)
  })
  await check(T('measurements: quality, eight bit pictures, the curve, and a CSV file'), async () => {
    await page.locator('.lab-tabs a', { hasText: 'Measurements' }).click()
    await page.locator('.lab-chart canvas').waitFor({ timeout: 40000 })
    assert(await page.locator('.lab-planes img').count() === 8, 'not eight bit pictures')
    assert(await page.locator('.katex').count() >= 4, 'the equations are missing')
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save as CSV').click()])
    const rows = readFileSync(await file.path(), 'utf8').trim().split('\n')
    assert(/^Bytes,Filled,MSE/.test(rows[0]) && rows.length >= 6, `the CSV has ${rows.length} rows`)
    await shot('numbers', true)
    await axe(page)
  })
  await check(T('no sideways scrolling'), () => noOverflow(page))
}

const SECTIONS = { crypto: ['', '/ciphers', '/attacks', '/files', '/passwords', '/signatures', '/aes'], stego: ['', '/how', '/reveal', '/detect', '/phone', '/survive', '/sound', '/numbers'] }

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
      if (ONLY.includes('stego')) await stegoRun(page, theme)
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
      await check('without 3D: how hiding works shows the same bits as a table', async () => {
        await open(page, '/console/stego/how', 'A picture is a grid of pixels')
        await page.locator('.lab-stage[data-state="flat"] .lab-letter').waitFor({ timeout: 20000 })
        for (let i = 0; i < 5; i += 1) await button(page, 'Next').click()
        await shows(page, 'The picture looks the same')
        await page.screenshot({ path: join(shots, 'flat-stego.png') })
      })
      await context.close()
    }
    // Moving about by clicking, as a person does: every 3D view is taken down while the page stays open.
    const walk = async () => {
      const { context, page, errors } = await start('dark')
      await check('walking: every section opens by its tab, then the console and back, and nothing breaks', async () => {
        for (const [lab, first] of [['crypto', 'Agree on a secret'], ['stego', 'Hide something in a picture']]) {
          await open(page, `/console/${lab}`, first)
          for (const path of [...SECTIONS[lab].slice(1), '']) {
            if (await page.locator('.lab-stage').count()) await stageReady(page)
            await page.locator(`.lab-tabs a[href$="/console/${lab}${path}"]`).click()
            await page.locator('.lab-page h3').first().waitFor({ timeout: 20000 })
            await page.waitForTimeout(500)
          }
        }
        await open(page, '/console/crypto', 'Agree on a secret')
        await stageReady(page)
        await page.locator('.app-sidebar').getByRole('link', { name: 'Live console', exact: true }).click()
        await page.locator('.c-app').waitFor({ timeout: 30000 })
        await page.goBack()
        await stageReady(page)
        assert(!errors.length, errors.slice(0, 2).join(' | '))
      })
      await context.close()
    }
    await Promise.all([ONLY.includes('narrow') && small(), ONLY.includes('calm') && calm()].filter(Boolean))
    if (ONLY.includes('walk')) await walk()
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
