// Headless check of every Attack Lab and defender action in the 3D cyber range (/app/console), in the dark and the
// light theme (Part 2 step E). Each action goes through the real UI path: the target is clicked in the Lite 2D plan
// (host, district or link), the action's shortcut is pressed (1-9 attacker, Shift+letter defender), a confirmation is
// answered when the action asks for one, and the script checks the server recorded the event and the state change.
// The 3D canvas is checked for non-blank pixels after the run, and the page for console errors.
//
//   node scripts/actions-e2e.mjs        (needs a fresh `npm run build`; writes web/e2e-artifacts/actions/)
//
// No mouse takeover: Playwright drives its own headless Chromium. The backend gets a random admin password.
import { chromium } from './browser.mjs'
import { PNG } from 'pngjs'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55260'
const { base, GL_ARGS, login, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const out = resolve(repoRoot, process.env.ACTIONS_E2E_OUT || 'web/e2e-artifacts/actions')
const results = []
const consoleErrors = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail) })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? ` - ${detail}` : ''}`)
  return Boolean(ok)
}

const range = (page) => page.evaluate(async () => (await fetch('/api/x/range/session?since=0&network=1', { credentials: 'same-origin' })).json())

async function canvasColours(page) {
  const png = PNG.sync.read(await page.locator('.rng-canvas').screenshot())
  const seen = new Set()
  for (let i = 0; i < png.data.length; i += 16) seen.add(`${png.data[i] >> 4},${png.data[i + 1] >> 4},${png.data[i + 2] >> 4}`)
  return seen.size
}

/** Select in the Lite 2D plan, press the shortcut, answer a confirmation, and return the new server event. */
async function act(page, id, key, select, { confirm = false } = {}) {
  const before = (await range(page)).events.length
  if (select) await select()
  await page.keyboard.press(key)
  if (confirm) {
    const dialog = page.locator('.rng-dialog', { hasText: 'Confirm' })
    await dialog.waitFor({ timeout: 10000 })
    await dialog.getByRole('button', { name: 'Confirm' }).click()
  }
  const end = Date.now() + 10000
  while (Date.now() < end) {
    const s = await range(page)
    const event = s.events.slice(before).find((e) => e.action === id)
    if (event) return { event, state: s }
    await page.waitForTimeout(200)
  }
  const toast = await page.locator('.rng-toast').allInnerTexts().catch(() => [])
  return { event: null, state: await range(page), toast: toast.join(' | ') }
}

// In the 2D plan, labels and forecast percentages can sit over a neighbouring host dot, so the click is fired on the
// element itself (React's own onClick runs, as for a pointer click) and the selection is checked before acting.
const host = (page, id) => async () => {
  await page.locator(`.rng-lite [data-host="${id}"]`).dispatchEvent('click')
  await page.locator(`.rng-lite [data-host="${id}"].is-selected`).waitFor({ timeout: 5000 })
}
const zone = (page, id) => () => page.locator(`.rng-lite [data-zone="${id}"]`).dispatchEvent('click')
const link = (page, id) => () => page.locator(`.rng-lite [data-link="${id}"]`).dispatchEvent('click')

async function runActions(page, theme) {
  const T = (name) => `${theme}: ${name}`
  await page.goto(`${base}/app/console?preset=demo-6&mode=sandbox&seed=1337&quality=low&autoquality=0&fly=0&ui=advanced`, { waitUntil: 'domcontentloaded' })
  await page.locator('.rng-canvas').waitFor({ timeout: 30000 })
  await page.waitForFunction(() => window.__precogRange && window.__precogRange.hosts().length > 0, null, { timeout: 30000 })
  await page.locator('.rng-loading').waitFor({ state: 'detached', timeout: 30000 }).catch(() => {})
  await page.getByRole('button', { name: 'Lite 2D' }).click()
  await page.locator('.rng-lite svg').waitFor({ timeout: 10000 })
  let s = await range(page)
  const net = s.network
  const zoneOf = Object.fromEntries(net.hosts.map((h) => [h.id, h.zone]))
  const hostLinks = (id) => net.links.filter((l) => l.a === id || l.b === id || l.a === `sw-${id}` || l.b === `sw-${id}`)

  // ---------- attacker ----------
  const entry = net.entry_points[0]
  let r = null
  for (let i = 0; i < 6; i += 1) {
    r = await act(page, 'initial_access', '1', host(page, entry))
    if (r.state.hosts[entry]?.state === 'compromised') break
  }
  check(T('attacker: Initial access takes the entry point'), r.state.hosts[entry]?.state === 'compromised', `${entry}: ${r.event?.result}`)
  s = r.state
  const others = net.hosts.map((h) => h.id).filter((id) => id !== entry && !s.hosts[id]?.decoy)
  const scanTarget = others.find((id) => s.hosts[id]?.state === 'normal')
  r = await act(page, 'scan', '2', host(page, scanTarget))
  check(T('attacker: Scan probes a host'), r.event && r.state.hosts[scanTarget]?.scanned, `${scanTarget}: ${r.event?.result} ${r.toast || ''}`)
  const bruteTarget = others.find((id) => id !== scanTarget && r.state.hosts[id]?.state === 'normal')
  r = await act(page, 'brute_force', '3', host(page, bruteTarget))
  check(T('attacker: Brute-force tries a login'), Boolean(r.event), `${bruteTarget}: ${r.event?.result} ${r.toast || ''}`)
  r = await act(page, 'exploit', '4', host(page, scanTarget))
  check(T('attacker: Exploit uses the scanned weakness'), Boolean(r.event), `${scanTarget}: ${r.event?.result} ${r.toast || ''}`)
  const moveTarget = others.find((id) => r.state.hosts[id]?.state === 'normal' && id !== scanTarget) || others.find((id) => r.state.hosts[id]?.state === 'normal')
  r = await act(page, 'lateral_move', '5', host(page, moveTarget))
  check(T('attacker: Lateral move tries a neighbour'), Boolean(r.event), `${moveTarget}: ${r.event?.result} ${r.toast || ''}`)
  r = await act(page, 'exfiltrate', '6', host(page, entry))
  check(T('attacker: Exfiltrate streams data out'), Boolean(r.event) && r.state.attacker.exfiltrated_mb >= 0, `${r.event?.result}, ${r.state.attacker.exfiltrated_mb} MB`)
  r = await act(page, 'persist', '7', host(page, entry))
  check(T('attacker: Plant persistence on the held host'), Boolean(r.event) && (r.event.result !== 'success' || r.state.hosts[entry]?.persistence), `${r.event?.result}`)
  r = await act(page, 'send_encrypted', '8', host(page, entry))
  check(T('attacker: Encrypted C2 sends a sealed packet'), Boolean(r.event), `${r.event?.result} ${r.event?.summary?.slice(0, 60) || r.toast || ''}`)
  r = await act(page, 'hide_in_image', '9', host(page, entry))
  check(T('attacker: Hide in image smuggles data in a PNG'), Boolean(r.event), `${r.event?.result} ${r.event?.summary?.slice(0, 60) || r.toast || ''}`)

  // ---------- defender ----------
  s = r.state
  const inspectLink = hostLinks(entry)[0]?.id || net.links[0].id
  r = await act(page, 'inspect', 'Shift+I', link(page, inspectLink))
  check(T('defender: Inspect traffic on a link'), Boolean(r.event), `${inspectLink}: ${r.event?.result} ${r.toast || ''}`)
  const patchTarget = net.hosts.find((h) => (h.vulns || []).some((v) => !(s.hosts[h.id]?.patched || []).includes(v.id)) && s.hosts[h.id]?.state === 'normal')?.id
  r = await act(page, 'patch', 'Shift+P', host(page, patchTarget))
  check(T('defender: Patch closes weaknesses'), r.event?.result === 'success' && (r.state.hosts[patchTarget]?.patched || []).length > 0, `${patchTarget}: ${r.event?.result}`)
  const decoyZone = zoneOf[patchTarget]
  const hostsBefore = Object.keys(r.state.hosts).length
  r = await act(page, 'deploy_decoy', 'Shift+D', zone(page, decoyZone))
  check(T('defender: Deploy decoy adds a honeypot in a district'), r.event?.result === 'success' && Object.keys(r.state.hosts).length > hostsBefore, `${decoyZone}: ${r.event?.result}`)
  r = await act(page, 'rotate_keys', 'Shift+R', null)
  check(T('defender: Rotate keys'), r.event?.result === 'success', `${r.event?.summary?.slice(0, 70)}`)
  const shadowTarget = Object.entries(r.state.hosts).find(([id, h]) => h.state === 'normal' && !h.decoy && id !== patchTarget)?.[0]
  r = await act(page, 'shadow', 'Shift+S', host(page, shadowTarget))
  check(T('defender: Shadow swaps in a decoy twin'), r.state.hosts[shadowTarget]?.state === 'shadowed', `${shadowTarget}: ${r.event?.result}`)
  const isolateZone = net.hosts.map((h) => h.zone).find((z) => z !== decoyZone && z !== zoneOf[entry] && z !== zoneOf[shadowTarget]) || decoyZone
  r = await act(page, 'isolate_zone', 'Shift+Z', zone(page, isolateZone), { confirm: true })
  check(T('defender: Isolate zone (confirmed) raises a barrier'), (r.state.isolated_zones || []).includes(isolateZone), `${isolateZone}: ${r.event?.result}`)
  const cutLink = net.links.find((l) => l.id !== inspectLink && r.state.links?.[l.id]?.state !== 'cut')?.id
  r = await act(page, 'cut_channel', 'Shift+X', link(page, cutLink), { confirm: true })
  check(T('defender: Cut channel (confirmed) severs a link'), r.state.links?.[cutLink]?.state === 'cut', `${cutLink}: ${r.event?.result}`)
  r = await act(page, 'contain', 'Shift+C', host(page, entry), { confirm: true })
  check(T('defender: Contain (confirmed) cuts the held host off'), r.state.hosts[entry]?.state === 'contained', `${entry}: ${r.event?.result}`)

  const timeline = await page.locator('.rng-event').count()
  const logged = new Set((await range(page)).events.map((e) => e.action))
  check(T('the server logged all 17 actions'), 17 === ['initial_access', 'scan', 'brute_force', 'exploit', 'lateral_move', 'exfiltrate', 'persist', 'send_encrypted', 'hide_in_image', 'inspect', 'patch', 'deploy_decoy', 'rotate_keys', 'shadow', 'isolate_zone', 'cut_channel', 'contain'].filter((a) => logged.has(a)).length, [...logged].join(','))
  check(T('the event timeline shows the actions'), timeline >= 10, `${timeline} timeline rows (repeats are grouped)`)
  await page.screenshot({ path: join(out, `${theme}-lite-after-actions.png`) })
  await page.getByRole('button', { name: '3D view' }).click()
  await page.waitForTimeout(2500)
  check(T('the 3D canvas is not blank after the actions'), (await canvasColours(page)) >= 40)
  await page.screenshot({ path: join(out, `${theme}-3d-after-actions.png`) })
  const verify = await page.evaluate(async () => (await fetch('/api/x/range/audit/verify', { credentials: 'same-origin' })).json())
  check(T('the range audit chain verifies after all actions'), verify.ok === true, `${verify.entries} events`)
}

async function main() {
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'precog-actions-'))
  const proc = startBackend(dir)
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  try {
    await waitForBackend(proc)
    for (const theme of ['dark', 'light']) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } }, theme)
      const page = await context.newPage()
      page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${theme}: ${m.text().slice(0, 200)}`) })
      page.on('pageerror', (e) => consoleErrors.push(`${theme} pageerror: ${String(e.message).slice(0, 200)}`))
      await login(page)
      try { await runActions(page, theme) } catch (err) { check(`${theme}: the action run finished`, false, err.message.split('\n')[0]); await page.screenshot({ path: join(out, `${theme}-failure.png`) }).catch(() => {}) }
      await context.close()
    }
    check('no console errors', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  } catch (err) {
    check('the run finished', false, err.message.split('\n')[0])
    console.error(proc.log().slice(-3000))
  } finally {
    await browser.close()
    proc.child.kill()
    writeFileSync(join(out, 'actions-e2e.json'), JSON.stringify({ when: new Date().toISOString(), results, consoleErrors }, null, 2))
    await new Promise((r) => setTimeout(r, 1500))
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  if (failed.length) process.exitCode = 1
}

main().catch((err) => { console.error(err); process.exitCode = 1 })
