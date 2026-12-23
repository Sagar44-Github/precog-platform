// Takes the landing page's pictures from the running app, so they always show the real thing (headless):
//   web/public/landing/picture.jpg                             the live console, for the hiding demo
//   web/public/landing/phone-{home,forecast,confirm}-{dark,light}.webp   the phone app during the demo attack
//
//   node scripts/landing-pictures.mjs        (needs a fresh `npm run build`; build again afterwards)
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55360'
process.env.UX_DATA_MODE ||= 'live'
const { act, base, GL_ARGS, login, openConsole, startBackend, waitForBackend } = await import('./ux-audit.mjs')
const out = resolve(fileURLToPath(new URL('..', import.meta.url)), 'public', 'landing')
const ONLY = (process.env.PICTURES_ONLY || 'picture,phones').split(',')

/** Playwright saves PNG and JPEG only: the browser itself turns a screenshot into a small WebP. */
async function webp(page, png, quality) {
  const data = await page.evaluate(async ({ png, quality }) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', quality).split(',')[1]
  }, { png: png.toString('base64'), quality })
  return Buffer.from(data, 'base64')
}

async function picture(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.addInitScript(() => { localStorage.setItem('precog-color-theme', 'dark'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) })
  await login(page)
  await openConsole(page, '?preset=demo-6&mode=sandbox&seed=1337&quality=high&autoquality=0&ui=simple')
  const network = await page.evaluate(async () => (await fetch('/api/x/range/session?network=1')).json())
  await act(page, 'attacker', 'initial_access', network.network.entry_points[0])
  await page.addStyleTag({ content: '.rng-app * { visibility: hidden !important } .rng-app canvas.rng-canvas { visibility: visible !important }' })
  await page.waitForTimeout(9000)
  const box = await page.locator('.rng-canvas').boundingBox()
  const [width, height] = [800, 500]
  await page.screenshot({ path: join(out, 'picture.jpg'), type: 'jpeg', quality: 88, clip: { x: box.x + (box.width - width) / 2 + 80, y: box.y + (box.height - height) / 2 + 30, width, height } })
  await page.close()
}

async function phones(browser) {
  const plain = await browser.newPage()
  for (const theme of ['dark', 'light']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block', reducedMotion: 'reduce' })
    await context.addInitScript((t) => localStorage.setItem('precog-color-theme', t), theme)
    const page = await context.newPage()
    const save = async (name) => { await page.waitForTimeout(700); writeFileSync(join(out, `phone-${name}-${theme}.webp`), await webp(plain, await page.screenshot(), 0.82)) }
    await login(page)
    const post = (path, body) => page.evaluate(async ([p, b]) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(b) }); if (!r.ok) throw new Error(`${p}: ${await r.text()}`) }, [path, body])
    if (theme === 'dark') await post('/api/x/replay/start', { scenario_id: 'golden-path', speed: 3 })
    else await post('/api/x/replay/restart', {})
    const forecast = () => page.evaluate(async () => (await (await fetch('/api/x/state')).json()).forecast?.status)
    for (let i = 0; await forecast() !== 'pending'; i += 1) { if (i > 60) throw new Error('the demo attack made no forecast'); await page.waitForTimeout(500) }
    await page.goto(`${base}/app/mobile`)
    await page.locator('.m-screen').waitFor()
    await save('home')
    await page.goto(`${base}/app/mobile/forecast`)
    await page.locator('.m-bar-fill').first().waitFor()
    await save('forecast')
    await page.getByRole('button', { name: /^Contain/ }).first().click()
    await page.getByRole('dialog').waitFor()
    await save('confirm')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await context.close()
  }
}

mkdirSync(out, { recursive: true })
const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-pictures-')))
let browser
try {
  await waitForBackend(proc)
  browser = await chromium.launch({ headless: true, args: GL_ARGS })
  if (ONLY.includes('picture')) await picture(browser)
  if (ONLY.includes('phones')) await phones(browser)
  console.log(`Pictures written to ${out}`)
} finally {
  await browser?.close()
  proc.child.kill()
}
