// Headless end-to-end run of the 7-step live demo (Part 2 step E) against a throwaway DATA_MODE=live backend, in the
// dark and the light theme, with video. The signed Shadow / Cut flow, the channel feed and the packet inspector live
// in the classic console (/app/console-classic):
//   1. start golden-path-shadow and open the handshake panel (cipher suite, key fingerprint, session)
//   2. inspect a REAL packet: wire frame next to the tap-decrypted plaintext
//   3. Propose + Confirm Shadow: the host becomes a wireframe cube, same session id, no reconnect
//   4. three or more DECOY commands with the DECOY badge, and the engagement timer
//   5. the steganography exfil alert (T1027.003) and the honeytoken trace of the stolen PNG
//   6. Propose + Confirm Cut: the blocked attempt, the contained host, and the forecast hit while shadowed
//   7. audit verify green, the tamper demo red on a copy (real log intact), then verify green again
//   plus the replay-rejection demo, the results export (CSV and LaTeX), the stale-connection banner of both consoles,
//   no console errors and a non-blank 3D canvas in both themes.
//
//   node scripts/demo-e2e.mjs        (needs a fresh `npm run build`; writes web/e2e-artifacts/demo/)
//   DEMO_THEMES=dark node scripts/demo-e2e.mjs
//
// No mouse takeover: Playwright drives its own headless Chromium. The backend gets a random admin password.
import { chromium, videoOptions } from './browser.mjs'
import { PNG } from 'pngjs'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55250'
process.env.UX_DATA_MODE ||= 'live'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const out = resolve(repoRoot, process.env.DEMO_E2E_OUT || 'web/e2e-artifacts/demo')
const THEMES = (process.env.DEMO_THEMES || 'dark,light').split(',')
const SPEED = Number(process.env.DEMO_SPEED || 4)
const results = []
const consoleErrors = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` - ${detail}` : ''}`)
  return Boolean(ok)
}

async function api(page, path, payload) {
  return page.evaluate(async ({ path, payload }) => {
    const init = payload === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(payload) }
    const response = await fetch(path, init)
    const text = await response.text()
    let body = text
    try { body = JSON.parse(text) } catch { /* text body */ }
    return { status: response.status, body, type: response.headers.get('content-type') || '' }
  }, { path, payload })
}

async function waitApi(page, path, predicate, timeout = 60000, what = path) {
  const end = Date.now() + timeout
  let last = null
  while (Date.now() < end) {
    last = (await api(page, path)).body
    try { if (predicate(last)) return last } catch { /* keep waiting */ }
    await page.waitForTimeout(250)
  }
  throw new Error(`timed out waiting for ${what}`)
}

const decision = (minPosition) => (s) => s.replay?.state === 'waiting_for_decision' && (s.replay?.position ?? 0) >= minPosition

async function canvasColours(page, selector) {
  const png = PNG.sync.read(await page.locator(selector).first().screenshot())
  const seen = new Set()
  for (let i = 0; i < png.data.length; i += 16) seen.add(`${png.data[i] >> 4},${png.data[i + 1] >> 4},${png.data[i + 2] >> 4}`)
  return seen.size
}

async function sceneHost(page, hostId) {
  return page.evaluate((id) => window.__precogConsoleScene?.hosts().find((h) => h.id === id) || null, hostId)
}

async function rail(page, label) {
  await page.getByRole('navigation', { name: 'Console views' }).getByRole('button', { name: label }).click()
}

function channelItem(page, kind, text) {
  return page.locator('li.c-channel-item').filter({ has: page.locator('.c-channel-kind', { hasText: kind }) }).filter({ hasText: text }).first()
}

async function runDemo(browser, theme, first) {
  const tag = (step) => join(out, `${theme}-${step}.png`)
  const video = await videoOptions(browser, { dir: join(out, 'videos'), size: { width: 1440, height: 900 } })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...video, acceptDownloads: true })
  await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })); localStorage.setItem('precog.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } }, theme)
  const page = await context.newPage()
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${theme}: ${m.text().slice(0, 200)}`) })
  page.on('pageerror', (e) => consoleErrors.push(`${theme} pageerror: ${String(e.message).slice(0, 200)}`))
  const T = (name) => `${theme}: ${name}`
  try {
    await login(page)
    await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
    await page.locator('.c-app').waitFor({ timeout: 15000 })
    check(T('the classic console uses the theme'), await page.locator('.c-scene').getAttribute('data-theme') === theme)

    // 1. start golden-path-shadow, open the handshake panel
    const started = first
      ? await api(page, '/api/x/replay/start', { scenario_id: 'golden-path-shadow', speed: SPEED })
      : await api(page, '/api/x/replay/restart', {})
    check(T('1 golden-path-shadow starts'), started.status === 200, `status ${started.status}`)
    const firstDecision = await waitApi(page, '/api/x/state', decision(4), 60000, 'decision 1')
    const target = firstDecision.forecast?.targets?.[0]?.host_id
    const targetName = firstDecision.graph.hosts.find((h) => h.host_id === target)?.name
    const status = (await api(page, '/api/x/channel/status')).body
    const handshake = page.locator('section[aria-label="Channel handshake"]').first()
    await handshake.waitFor({ timeout: 15000 })
    const hsText = await handshake.innerText()
    const fingerprint = (hsText.match(/Key fingerprint\s+([0-9a-f]{16})/) || [])[1]
    check(T('1 handshake shows the cipher suite'), hsText.includes('X25519-HKDF-SHA256-AES-256-GCM'))
    check(T('1 handshake shows the key only as a 16-hex fingerprint'), Boolean(fingerprint), fingerprint)
    check(T('1 handshake shows the live session id'), status.session_id && hsText.includes(status.session_id), status.session_id)
    await handshake.scrollIntoViewIfNeeded()
    await page.screenshot({ path: tag('1-handshake') })

    // 2. inspect a REAL packet: wire frame versus tap-decrypted plaintext
    const whoami = channelItem(page, 'Command', 'whoami')
    await whoami.getByRole('button', { name: 'Inspect encrypted packet' }).click()
    const wireBox = whoami.locator('section[aria-label="Wire frame"]')
    await wireBox.waitFor({ timeout: 10000 })
    const wireText = await wireBox.innerText()
    const plain = await whoami.locator('section[aria-label="Tap-decrypted plaintext"] pre').innerText()
    check(T('2 the wire frame carries the REAL badge'), /REAL/.test(wireText))
    check(T('2 the wire frame shows nonce, AAD, ciphertext and tag'), /Nonce\s+[0-9a-f]{24}/.test(wireText) && /AAD\s+\S+/.test(wireText) && /Tag\s+[0-9a-f]{32}/.test(wireText), wireText.split('\n').slice(1, 4).join(' | '))
    check(T('2 the wire frame names the same key fingerprint'), fingerprint && wireText.includes(fingerprint))
    check(T('2 the tap-decrypted plaintext is the command'), plain.includes('whoami'), plain.replace(/\s+/g, ' ').slice(0, 80))
    check(T('2 the plaintext is not visible in the wire frame'), !wireText.includes('whoami'))
    await whoami.scrollIntoViewIfNeeded()
    await page.screenshot({ path: tag('2-real-packet') })

    // 3. Propose + Confirm Shadow
    const openedBefore = (await api(page, '/api/x/channel/feed?since=0')).body.events.filter((e) => e.kind === 'opened').length
    await page.getByRole('button', { name: `Shadow ${targetName}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm shadow' }).click()
    await waitApi(page, '/api/x/graph', (g) => g.hosts.find((h) => h.host_id === target)?.state === 'shadowed', 20000, 'shadowed host')
    await page.waitForFunction((id) => window.__precogConsoleScene?.hosts().find((h) => h.id === id)?.state === 'shadowed', target, { timeout: 15000 })
    const cube = await sceneHost(page, target)
    check(T('3 the shadowed host is drawn as a wireframe cube'), cube?.geometry === 'BoxGeometry' && cube.wireframe === true, JSON.stringify(cube))
    const after = (await api(page, '/api/x/channel/status')).body
    const openedAfter = (await api(page, '/api/x/channel/feed?since=0')).body.events.filter((e) => e.kind === 'opened').length
    check(T('3 same session id after Shadow'), after.session_id === status.session_id, `${status.session_id} -> ${after.session_id}`)
    check(T('3 no reconnect: still one opened event, route now decoy'), openedBefore === 1 && openedAfter === 1 && after.route === 'decoy', `opened ${openedBefore}/${openedAfter}, route ${after.route}`)
    check(T('3 the 3D canvas is not blank'), (await canvasColours(page, '.c-scene canvas')) >= 12)
    await page.screenshot({ path: tag('3-shadowed') })

    // 4. three DECOY commands with the DECOY badge, engagement timer
    const secondDecision = await waitApi(page, '/api/x/state', decision(8), 60000, 'decision 2')
    const decoyFeed = (await api(page, '/api/x/channel/feed?since=0')).body.events.filter((e) => e.route === 'decoy' && e.kind === 'command')
    check(T('4 at least three DECOY commands went through the channel'), decoyFeed.length >= 3, decoyFeed.map((e) => e.text).join(', '))
    await page.waitForFunction(() => document.querySelectorAll('li.c-channel-item-decoy').length >= 3, null, { timeout: 15000 })
    const decoyItems = page.locator('li.c-channel-item-decoy')
    const shownDecoy = []
    for (const e of decoyFeed) {
      const item = decoyItems.filter({ has: page.locator('.c-channel-kind', { hasText: 'Command' }) }).filter({ hasText: e.text }).first()
      shownDecoy.push((await item.locator('.c-route-badge').first().textContent().catch(() => '')) || '')
    }
    check(T('4 each decoy command shows the DECOY badge in the feed'), shownDecoy.length >= 3 && shownDecoy.every((b) => b.includes('DECOY')), shownDecoy.map((b) => b.trim()).join(', '))
    const timer = page.locator('section[aria-label="Attacker engagement timer"]').first()
    // The panel refreshes on the page's own poll, so give the count time to catch up with the feed.
    await page.waitForFunction(() => Number((document.querySelector('section[aria-label="Attacker engagement timer"]')?.textContent || '').match(/Commands after shadow\s*(\d+)/)?.[1]) >= 3, null, { timeout: 15000 }).catch(() => {})
    const timerText = (await timer.textContent()) || ''
    const afterShadow = Number((timerText.match(/Commands after shadow\s*(\d+)/) || [])[1])
    const clock = (text) => (text.match(/Attacker engaged for (\d+):(\d+)/) || []).slice(1).reduce((m, v) => m * 60 + Number(v), 0)
    await page.waitForTimeout(2600)
    const laterText = (await timer.textContent()) || ''
    check(T('4 the engagement timer is live and counting'), /live/i.test(timerText) && clock(laterText) >= clock(timerText) + 2,
      `${(timerText.match(/engaged for \S+/) || [''])[0]} -> ${(laterText.match(/engaged for \S+/) || [''])[0]}`)
    check(T('4 the timer counts the commands after Shadow'), afterShadow >= 3, `${afterShadow}`)
    await timer.scrollIntoViewIfNeeded()
    await page.screenshot({ path: tag('4-decoy-and-timer') })

    // 5. stego exfil alert and honeytoken trace
    const alerts = (await api(page, '/api/x/alerts?limit=200')).body
    const stego = alerts.find((a) => a.technique_id === 'T1027.003')
    check(T('5 the stego exfil alert is raised by the detector'), stego && stego.source === 'nids_detector', stego ? `${stego.technique_id} ${stego.source}` : 'none')
    // payroll.png is the honeytoken image (org-chart.png carries the LSB payload behind the T1027.003 alert)
    const payroll = channelItem(page, 'Exfil', 'payroll.png')
    await payroll.getByRole('button', { name: 'Honeytoken trace' }).click()
    const honey = payroll.locator('section[aria-label="Honeytoken trace"]')
    await honey.waitFor({ timeout: 15000 })
    const honeyText = await honey.innerText()
    check(T('5 the honeytoken HMAC is valid and names this session'), /✓ valid/.test(honeyText) && honeyText.includes(status.session_id), honeyText.split('\n').slice(0, 2).join(' | '))
    await payroll.scrollIntoViewIfNeeded()
    await page.screenshot({ path: tag('5-honeytoken') })
    await rail(page, 'Events')
    await page.getByText('T1027.003').first().waitFor({ timeout: 10000 })
    check(T('5 the Events view lists the T1027.003 alert'), true)
    await page.screenshot({ path: tag('5-stego-alert') })
    await rail(page, 'Network')

    // 6. Propose + Confirm Cut
    const hitWhileShadowed = (await api(page, '/api/x/forecasts')).body.find((f) => f.status === 'hit' && f.outcome?.shadowed)
    check(T('6 the forecast hit while shadowed (attempt reached the decoy)'), Boolean(hitWhileShadowed) && secondDecision.replay.position >= 8, hitWhileShadowed?.forecast_id)
    const outcomeMeta = await page.locator('details', { has: page.locator('summary', { hasText: 'Latest forecast outcome' }) }).locator('summary small').innerText().catch(() => '')
    check(T('6 the panel shows the hit as "Hit · Decoy"'), outcomeMeta === 'Hit · Decoy', outcomeMeta)
    await page.getByRole('button', { name: `Cut channel on ${targetName}` }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm cut' }).click()
    const final = await waitApi(page, '/api/x/state', (s) => s.replay?.state === 'finished', 60000, 'replay finished')
    check(T('6 the host is contained'), final.graph.hosts.find((h) => h.host_id === target)?.state === 'contained')
    const blocked = final.alerts.find((a) => /was blocked/.test(a.explanation || ''))
    check(T('6 the attempt after Cut was blocked'), Boolean(blocked), blocked?.explanation?.slice(0, 90))
    const feed = (await api(page, '/api/x/channel/feed?since=0')).body.events
    check(T('6 the channel ends with the cut event'), feed.at(-1)?.kind === 'cut')
    await page.waitForFunction((id) => window.__precogConsoleScene?.hosts().find((h) => h.id === id)?.state === 'contained', target, { timeout: 15000 })
    const contained = await sceneHost(page, target)
    check(T('6 the contained host is a solid cube'), contained?.geometry === 'BoxGeometry' && contained.wireframe === false, JSON.stringify(contained))
    await page.screenshot({ path: tag('6-cut-contained') })

    // 7. audit verify green, tamper demo red, replay rejection
    await rail(page, 'Metrics')
    const verifyBox = page.locator('.c-audit-verify')
    await verifyBox.getByRole('button', { name: 'Verify' }).click().catch(() => {})
    await page.locator('.c-audit-verify.is-verified').waitFor({ timeout: 15000 })
    check(T('7 audit verify is green'), true, await verifyBox.locator('.c-audit-verify-badge').innerText())
    await page.getByRole('button', { name: 'Tamper a copy of the audit log' }).click()
    const tamper = page.locator('.c-sec-result').filter({ hasText: 'Temporary copy' })
    await tamper.waitFor({ timeout: 15000 })
    const tamperText = await tamper.innerText()
    check(T('7 the tampered copy breaks the chain (red)'), /chain broken at entry \d+/.test(tamperText) && await tamper.locator('.is-bad, [class*="bad"]').count() > 0, tamperText.split('\n')[0])
    check(T('7 the real audit log stays intact and unchanged'), /Real audit log: intact/.test(tamperText) && /real log was not changed/.test(tamperText))
    await page.getByRole('button', { name: 'Replay a used confirmation' }).click()
    const replay = page.locator('.c-sec-result').filter({ hasText: 'Same token again' })
    await replay.waitFor({ timeout: 15000 })
    const replayText = await replay.innerText()
    check(T('+ replay rejection: the used token is refused'), /accepted \(HTTP 200\)/.test(replayText) && /Same token again: HTTP 401 bad_signature/.test(replayText), replayText.split('\n')[1])
    const verified = (await api(page, '/api/x/audit/verify')).body
    check(T('7 audit verify is still green after the demos'), verified.ok === true, `${verified.entries} entries`)
    await page.screenshot({ path: tag('7-audit-and-security') })
  } catch (err) {
    check(T('the demo finished'), false, err.message.split('\n')[0])
    await page.screenshot({ path: tag('failure') }).catch(() => {})
  }
  return { context, page }
}

async function extras(page, theme) {
  const T = (name) => `${theme}: ${name}`
  // results export: the same CSV / LaTeX links the 3D console's Results tab offers
  for (const [format, needle] of [['csv', ','], ['latex', '\\begin{tabular}']]) {
    const reply = await api(page, `/api/x/results?format=${format}`)
    const lines = typeof reply.body === 'string' ? reply.body.trim().split('\n') : []
    check(T(`+ results export (${format})`), reply.status === 200 && lines.length >= 2 && reply.body.includes(needle), `${reply.status}, ${lines.length} lines, ${reply.type}`)
  }
  await page.goto(`${base}/app/console`, { waitUntil: 'domcontentloaded' })
  await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
  // A fresh backend opens the session picker first; a reused one shows the city straight away.
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Start session') || (window.__precogRange && window.__precogRange.hosts().length > 0), null, { timeout: 30000 })
  const start = page.getByRole('button', { name: 'Start session' })
  if (await start.isVisible().catch(() => false)) await start.click()
  await page.waitForFunction(() => window.__precogRange && window.__precogRange.hosts().length > 0, null, { timeout: 30000 })
  await page.getByRole('tab', { name: /Results/ }).click()
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-panel="results"] a', { hasText: 'CSV' }).click()])
  const file = await download.path()
  const csv = file ? readFileSync(file, 'utf8') : ''
  check(T('+ the Results tab downloads the CSV'), download.suggestedFilename() === 'precog-results.csv' && csv.split('\n').length >= 2, `${csv.split('\n').length} lines`)
  check(T('+ the 3D range canvas is not blank'), (await canvasColours(page, '.rng-canvas canvas, canvas.rng-canvas')) >= 12)

  // stale-connection banners: cut the polling endpoint, see the banner, restore, see it recover
  // The 3D console calls the backend on each action, so a step while the backend is unreachable raises the banner.
  await page.route(/\/api\/x\/range\//, (route) => route.abort('connectionrefused'))
  await page.getByRole('button', { name: 'Advance one tick' }).click()
  await page.locator('.c-conn', { hasText: 'Offline · stale data' }).waitFor({ timeout: 30000 }).then(() => check(T('+ 3D console shows "Offline · stale data" when the backend is unreachable'), true))
    .catch(() => check(T('+ 3D console shows "Offline · stale data" when the backend is unreachable'), false))
  await page.screenshot({ path: join(out, `${theme}-stale-range.png`) })
  await page.unroute(/\/api\/x\/range\//)
  await page.locator('.c-conn', { hasText: 'Connected' }).waitFor({ timeout: 30000 }).then(() => check(T('+ 3D console recovers to "Connected"'), true))
    .catch(() => check(T('+ 3D console recovers to "Connected"'), false))
  await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
  await page.locator('.c-app').waitFor({ timeout: 15000 })
  await page.route(/\/api\/x\/state(\?|$)/, (route) => route.abort('connectionrefused'))
  const banner = page.locator('.stale-banner', { hasText: 'Connection lost' })
  await banner.waitFor({ timeout: 30000 }).then(async () => check(T('+ classic console shows the stale-connection banner'), true, (await banner.innerText()).slice(0, 80)))
    .catch(() => check(T('+ classic console shows the stale-connection banner'), false))
  await page.screenshot({ path: join(out, `${theme}-stale-classic.png`) })
  await page.unroute(/\/api\/x\/state(\?|$)/)
  await banner.waitFor({ state: 'detached', timeout: 30000 }).then(() => check(T('+ the classic banner clears once the backend answers'), true))
    .catch(async () => check(T('+ the classic banner clears once the backend answers'), !(await banner.isVisible().catch(() => false))))
}

async function main() {
  mkdirSync(join(out, 'videos'), { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'precog-demo-'))
  const proc = startBackend(dir)
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  try {
    await waitForBackend(proc)
    let first = true
    for (const theme of THEMES) {
      const { context, page } = await runDemo(browser, theme, first)
      first = false
      try { await extras(page, theme) } catch (err) { check(`${theme}: the extra checks finished`, false, err.message.split('\n')[0]) }
      const video = page.video()
      await context.close()
      if (video) {
        const path = await video.path().catch(() => null)
        if (path) results.push({ name: `${theme}: video`, ok: true, detail: path })
      }
    }
    const expected = consoleErrors.filter((e) => !/net::ERR_CONNECTION_REFUSED|Failed to load resource/.test(e))
    check('no console errors (apart from the deliberate stale-connection cut)', expected.length === 0, expected.slice(0, 3).join(' | '))
  } catch (err) {
    check('the run finished', false, err.message.split('\n')[0])
    console.error(proc.log().slice(-3000))
  } finally {
    await browser.close()
    proc.child.kill()
    writeFileSync(join(out, 'demo-e2e.json'), JSON.stringify({ when: new Date().toISOString(), themes: THEMES, results, consoleErrors }, null, 2))
    await new Promise((r) => setTimeout(r, 1500))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

main().catch((err) => { console.error(err); process.exitCode = 1 })
