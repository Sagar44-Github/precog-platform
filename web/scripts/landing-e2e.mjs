// The landing page and the sign-in page, end to end (headless; no mouse takeover):
//   look:  four sizes, both themes: one h1, the SIMULATION label, no sideways scrolling, no text under 12 px, no layout
//          jumps, axe (WCAG 2.1 AA), no console errors; the same for the sign-in page;
//   story: scrolling moves the 3D network through its five moments, no host label under the text, memory does not grow;
//   try:   a message is locked, damaged and refused; a message goes into a picture, comes out, dies in a JPEG, and the
//          saved picture opens in the real Stego Lab;
//   ways:  the menu, the skip link, "Open the console" through sign-in, the flat plan, less motion, no WebGL.
//
//   node scripts/landing-e2e.mjs              (needs a fresh `npm run build`; writes web/e2e-artifacts/landing/)
//   LANDING_ONLY=look,story,try,ways LANDING_SHOTS=1 node scripts/landing-e2e.mjs
import { chromium } from './browser.mjs'
import { PNG } from 'pngjs'
import { gzipSync } from 'node:zlib'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55350'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'landing')
const dist = process.env.UX_WEB_DIST && process.env.UX_WEB_DIST !== 'bundle' ? resolve(process.env.UX_WEB_DIST) : join(webRoot, 'dist')
const ONLY = (process.env.LANDING_ONLY || 'look,story,try,ways').split(',')
const VIEWS = [['dark', 1440, 900], ['light', 1440, 900], ['dark', 820, 1180], ['light', 390, 844]]
const STEPS = ['network', 'breach', 'forecast', 'response', 'result']
const FIRST_JS = 130 // KB gzip before the 3D parts
const results = []
const errors = []
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

async function check(name, fn) {
  try {
    const detail = await fn()
    results.push({ name, ok: true, detail })
    console.log(`ok   ${name}${detail ? ` - ${detail}` : ''}`)
  } catch (err) {
    results.push({ name, ok: false, error: err.message })
    console.log(`FAIL ${name}: ${err.message.split('\n').slice(0, 2).join(' ')}`)
  }
}

async function visit(browser, { theme = 'dark', width = 1440, height = 900, path = '/', init, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, serviceWorkers: 'block', acceptDownloads: true, ...options })
  await context.addInitScript((t) => { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) }, theme)
  if (init) await context.addInitScript(init)
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(`${theme} ${width}: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${theme} ${width}: ${m.text().slice(0, 250)}`) })
  await page.goto(`${base}/app${path}`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { level: 1 }).waitFor()
  return page
}
const stage = (page) => page.locator('.ld-stage .landing-city')
const drawn = (page, step) => page.waitForFunction((id) => document.querySelector('.landing-city')?.dataset.step === id, step, { timeout: 30000 })
/** Scrolls so that this moment of the story is the one being read. */
const readStep = (page, i) => page.evaluate((n) => { const el = n ? document.querySelectorAll('.ld-steps > ol > li')[n - 1] : document.querySelector('.ld-hero'); window.scrollTo({ top: n ? el.getBoundingClientRect().top + window.scrollY - window.innerHeight * (window.innerWidth > 900 ? 0.08 : 0.55) : 0, behavior: 'instant' }) }, i)

function colours(bytes) {
  const image = PNG.sync.read(bytes)
  const seen = new Set()
  for (let i = 0; i < image.data.length; i += 4 * 29) seen.add(`${image.data[i]},${image.data[i + 1]},${image.data[i + 2]}`)
  return seen.size
}

const inspect = (page) => page.evaluate(async () => {
  const small = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const el = walker.currentNode.parentElement
    if (!walker.currentNode.textContent.trim() || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || el.closest('svg, script, style')) continue
    if (Number.parseFloat(getComputedStyle(el).fontSize) < 12) small.add(`${el.tagName.toLowerCase()}.${el.className} ${getComputedStyle(el).fontSize}`)
  }
  const violations = (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations
  return {
    over: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelectorAll('h1').length, label: document.body.innerText.includes('SIMULATION'), small: [...small].slice(0, 5),
    shift: performance.getEntriesByType('layout-shift').reduce((sum, e) => sum + (e.hadRecentInput ? 0 : e.value), 0),
    axe: violations.map((v) => `${v.id} x${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => { const d = n.any[0]?.data; return n.target.join(' ') + (d?.contrastRatio ? ` (${d.contrastRatio}: ${d.fgColor} on ${d.bgColor})` : '') }).join(', ')}`),
  }
})
function judge(seen) {
  assert(seen.h1 === 1, `${seen.h1} h1 headings`)
  assert(seen.label, 'no SIMULATION label')
  assert(seen.over <= 1, `scrolls sideways by ${seen.over} px`)
  assert(!seen.small.length, `text under 12 px: ${seen.small.join(', ')}`)
  assert(!seen.axe.length, `axe: ${seen.axe.join(' ; ')}`)
  assert(seen.shift < 0.1, `the layout jumps (${seen.shift.toFixed(3)})`)
}

async function look(browser) {
  for (const [theme, width, height] of VIEWS) {
    await check(`${theme} ${width}: the landing page`, async () => {
      const page = await visit(browser, { theme, width, height })
      await drawn(page, 'network')
      await page.locator('#ld-secret').scrollIntoViewIfNeeded()
      await page.locator('.ld-letters').waitFor({ timeout: 15000 })
      await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
      for (const image of await page.locator('.ld-phones img').all()) { await image.scrollIntoViewIfNeeded(); await page.waitForFunction((el) => el.complete && el.naturalWidth > 0, await image.elementHandle(), { timeout: 10000 }) }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
      await page.waitForTimeout(600)
      const seen = await inspect(page)
      if (process.env.LANDING_SHOTS) {
        for (let i = 0; i < STEPS.length; i += 1) { await readStep(page, i); await page.waitForTimeout(2300); await page.screenshot({ path: join(shots, `${theme}-${width}-${i}-${STEPS[i]}.png`) }) }
        for (const id of ['try', 'phone', 'results', 'team']) { await page.evaluate((x) => document.getElementById(x).scrollIntoView({ behavior: 'instant' }), id); await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${theme}-${width}-${id}.png`) }) }
      }
      if (width === 1440 && theme === 'dark') {
        // What the browser asked for before it asked for the 3D stage.
        const first = await page.evaluate(() => {
          const scripts = performance.getEntriesByType('resource').filter((r) => /\/assets\/[^?]+\.js$/.test(r.name))
          const stage = scripts.find((r) => r.name.includes('CityStage')).startTime
          return [...new Set(scripts.filter((r) => r.startTime < stage).map((r) => r.name.split('/').pop()))]
        })
        const size = first.reduce((sum, n) => sum + gzipSync(readFileSync(join(dist, 'assets', n))).length, 0) / 1024
        seen.first = `${size.toFixed(0)} KB of scripts before the 3D`
        assert(size < FIRST_JS, `${seen.first}: ${first.join(', ')}`)
      }
      await page.context().close()
      judge(seen)
      return seen.first
    })
    await check(`${theme} ${width}: the sign-in page`, async () => {
      const page = await visit(browser, { theme, width, height, path: '/login' })
      await page.locator('.landing-city[data-step]').waitFor({ timeout: 30000 })
      await page.waitForTimeout(1500)
      await page.addScriptTag({ path: join(webRoot, 'node_modules', 'axe-core', 'axe.min.js') })
      const seen = await inspect(page)
      if (process.env.LANDING_SHOTS) await page.screenshot({ path: join(shots, `${theme}-${width}-login.png`) })
      await page.context().close()
      judge(seen)
    })
  }
}

async function story(browser) {
  for (const [theme, width, height] of [['dark', 1440, 900], ['light', 390, 844]]) {
    const page = await visit(browser, { theme, width, height })
    await drawn(page, 'network')
    await page.waitForTimeout(1500)
    const start = await stage(page).evaluate((el) => ({ ...el.dataset }))
    await check(`${theme} ${width}: the network follows the text through five moments`, async () => {
      const seen = []
      for (let i = 0; i < STEPS.length; i += 1) {
        await readStep(page, i)
        await drawn(page, STEPS[i])
        await page.waitForTimeout(1900)
        const n = colours(await stage(page).screenshot())
        assert(n > 60, `${STEPS[i]}: the picture has ${n} colours`)
        const hidden = await page.evaluate(() => {
          const box = (el) => el.getBoundingClientRect()
          const texts = [...document.querySelectorAll('.ld-hero > *, .ld-steps li > div, .ld-steps h2')].map(box)
          return [...document.querySelectorAll('.landing-city .rng-label')].filter((l) => l.checkVisibility({ checkOpacity: true }) && l.innerText.trim()).filter((l) => { const a = box(l); return texts.some((b) => a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1) }).map((l) => l.innerText.replace(/\s+/g, ' '))
        })
        if (width > 900) assert(!hidden.length, `${STEPS[i]}: labels touch the text: ${hidden.join(', ')}`)
        seen.push(n)
      }
      return `${seen.join('/')} colours`
    })
    await check(`${theme} ${width}: scrolling up and down 40 times leaves nothing behind`, async () => {
      const max = await page.evaluate(() => document.querySelector('.ld-story').offsetHeight)
      for (let i = 0; i < 40; i += 1) { await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), i % 2 ? 0 : max); await page.waitForTimeout(40) }
      await page.waitForTimeout(6000)
      const end = await stage(page).evaluate((el) => ({ ...el.dataset }))
      assert(Number(end.geometries) - Number(start.geometries) <= 30, `geometries ${start.geometries} -> ${end.geometries}`)
      assert(Number(end.textures) - Number(start.textures) <= 4, `textures ${start.textures} -> ${end.textures}`)
      return `geometries ${start.geometries} -> ${end.geometries}, textures ${start.textures} -> ${end.textures}`
    })
    await page.context().close()
  }
}

async function tryIt(browser) {
  const page = await visit(browser)
  await check('lock a message, change one bit, send it unchanged again', async () => {
    const receiver = page.locator('.ld-crypto-end').nth(1)
    await page.locator('#ld-message').fill('Only for you ✓')
    await receiver.getByText('Only for you ✓').waitFor({ timeout: 10000 })
    assert((await page.locator('.ld-bytes.is-body small').innerText()) === `${new TextEncoder().encode('Only for you ✓').length} bytes`, 'the size is wrong')
    await page.getByRole('button', { name: 'Change one bit on the way' }).click()
    await receiver.getByText('Refused').waitFor()
    assert((await page.locator('.ld-bytes i.is-changed').count()) === 1, 'the changed byte is not marked')
    await page.getByRole('button', { name: 'Send it unchanged' }).click()
    await receiver.getByText('Only for you ✓').waitFor()
  })
  let saved
  await check('hide a message in the picture, read it back, lose it in a JPEG', async () => {
    await page.locator('.ld-stego .lab-compare').waitFor({ timeout: 20000 })
    await page.locator('#ld-secret').fill('Hello from the landing page')
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: 'Read it back' }).click()
    await page.locator('.ld-answer').getByText('Hello from the landing page').waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Send it as a JPEG' }).click()
    await page.locator('.ld-answer.is-lost').waitFor({ timeout: 10000 })
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save the picture' }).click()])
    saved = readFileSync(await file.path())
  })
  await check('the saved picture opens in the real Stego Lab', async () => {
    await login(page)
    const reply = await page.evaluate(async (data) => {
      const form = new FormData()
      form.append('carrier', new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: 'image/png' }), 'saved.png')
      const r = await fetch('/api/x/lab/stego/reveal', { method: 'POST', headers: { 'X-Precog-Request': '1' }, body: form })
      return { status: r.status, body: await r.text() }
    }, saved.toString('base64'))
    assert(reply.status === 200 && reply.body.includes('Hello from the landing page'), `HTTP ${reply.status}: ${reply.body.slice(0, 200)}`)
  })
  await page.context().close()
}

async function ways(browser) {
  await check('skip link, menu, and "Open the console" through sign-in', async () => {
    const page = await visit(browser)
    await page.keyboard.press('Tab')
    assert((await page.evaluate(() => document.activeElement.textContent)) === 'Skip to content', 'the first Tab stop is not the skip link')
    for (const id of ['how', 'try', 'phone', 'results', 'team']) {
      await page.locator(`.ld-header a[href="#${id}"]`).click()
      await page.waitForFunction((x) => { const top = document.getElementById(x).getBoundingClientRect().top; return top > 20 && top < 260 }, id, { timeout: 8000 })
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.getByRole('link', { name: 'Open the console' }).first().click()
    await page.waitForURL('**/app/login')
    await login(page)
    await page.goto(`${base}/app/`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('link', { name: 'Open the console' }).first().click()
    await page.waitForURL('**/app/console', { timeout: 15000 })
    await page.context().close()
  })
  await check('the flat plan tells the same story and is remembered', async () => {
    const page = await visit(browser)
    await page.getByRole('button', { name: 'Show a flat plan' }).click()
    await page.locator('.is-plan .lite-host').first().waitFor()
    await readStep(page, 4)
    await page.locator('.is-plan .lite-route').first().waitFor({ timeout: 5000 })
    assert(await page.locator('.is-plan .state-contained').count() === 1, 'the contained host is not shown')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.locator('.is-plan .lite-host').first().waitFor()
    await page.getByRole('button', { name: 'Show it in 3D' }).click()
    await page.locator('.ld-stage canvas').first().waitFor({ timeout: 20000 })
    await page.context().close()
  })
  await check('less motion: the camera jumps instead of flying', async () => {
    const page = await visit(browser, { reducedMotion: 'reduce' })
    await drawn(page, 'network')
    await readStep(page, 2)
    await drawn(page, 'forecast')
    const [a, b] = [await stage(page).screenshot(), (await page.waitForTimeout(900), await stage(page).screenshot())].map((x) => PNG.sync.read(x).data)
    let moved = 0
    for (let i = 0; i < a.length; i += 4 * 37) if (Math.abs(a[i] - b[i]) > 24) moved += 1
    assert(moved / (a.length / 148) < 0.01, `${((moved / (a.length / 148)) * 100).toFixed(1)}% of the picture still moves`)
    await page.context().close()
  })
  await check('without WebGL the plan is shown', async () => {
    const page = await visit(browser, { init: () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return /webgl/.test(kind) ? null : get.call(this, kind, ...rest) } } })
    await page.locator('.is-plan .lite-host').first().waitFor({ timeout: 10000 })
    await page.context().close()
  })
}

async function main() {
  mkdirSync(shots, { recursive: true })
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-landing-')))
  let browser
  try {
    await waitForBackend(proc)
    browser = await chromium.launch({ headless: true, args: GL_ARGS })
    if (ONLY.includes('try')) await tryIt(browser)
    if (ONLY.includes('ways')) await ways(browser)
    if (ONLY.includes('story')) await story(browser)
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
}

await main()
