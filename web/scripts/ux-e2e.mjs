// Headless end-to-end checks for the UX pass (camera, arrange, simple/advanced, tours). Starts a throwaway backend
// (ux-audit.mjs helpers), drives its own headless Chromium; never the user's mouse or screen.
//   node scripts/ux-e2e.mjs                 all sections
//   UX_ONLY=camera node scripts/ux-e2e.mjs  one section
import { chromium } from 'playwright'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GL_ARGS, login, openConsole, startBackend, waitForBackend } from './ux-audit.mjs'

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'ux')
const only = process.env.UX_ONLY ? new Set(process.env.UX_ONLY.split(',')) : null
const QUERY = '?preset=demo-6&mode=sandbox&seed=1337&quality=low&autoquality=0'
const results = []

async function check(name, fn) {
  const t0 = Date.now()
  try {
    const detail = await fn()
    results.push({ name, ok: true, ms: Date.now() - t0, detail })
    console.log(`ok   ${name}${detail ? ` - ${detail}` : ''}`)
  } catch (err) {
    results.push({ name, ok: false, ms: Date.now() - t0, error: err.message })
    console.log(`FAIL ${name}: ${err.message}`)
  }
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg) }

/** Camera state through the read-only test hook. */
export async function cameraState(page) {
  return page.evaluate(() => {
    const { rig } = window.__precogRange.internals()
    const t = rig.controls.target
    const p = rig.camera.position
    const o = [p.x - t.x, p.y - t.y, p.z - t.z]
    const d = Math.hypot(...o)
    return { mode: rig.mode, target: [t.x, t.y, t.z], distance: d, polar: Math.acos(o[1] / d) * 180 / Math.PI, yaw: Math.atan2(o[0], o[2]) * 180 / Math.PI, moving: Boolean(rig.transition) }
  })
}

async function settle(page, ms = 900) {
  await page.waitForTimeout(ms)
  await page.waitForFunction(() => !window.__precogRange.internals().rig.transition, null, { timeout: 5000 }).catch(() => {})
}

/** A canvas point with nothing (label, HUD) on top of it, near the given fraction of the stage. */
export async function emptyPoint(page, fx = 0.62, fy = 0.35) {
  return page.evaluate(([ax, ay]) => {
    const r = document.querySelector('.rng-canvas').getBoundingClientRect()
    for (let i = 0; i < 60; i += 1) {
      const x = r.left + r.width * (ax + ((i % 6) - 3) * 0.03)
      const y = r.top + r.height * (ay + (Math.floor(i / 6) - 3) * 0.03)
      if (document.elementFromPoint(x, y)?.classList.contains('rng-canvas')) return { x, y }
    }
    return null
  }, [fx, fy])
}

async function drag(page, from, dx, dy, { button = 'left', modifiers = [] } = {}) {
  for (const m of modifiers) await page.keyboard.down(m)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down({ button })
  for (let i = 1; i <= 12; i += 1) await page.mouse.move(from.x + (dx * i) / 12, from.y + (dy * i) / 12)
  await page.mouse.up({ button })
  for (const m of modifiers) await page.keyboard.up(m)
}

async function cameraSection(page) {
  await check('camera: Map is the default mode at about 55 degrees tilt', async () => {
    await settle(page, 1500)
    const s = await cameraState(page)
    assert(s.mode === 'map', `mode ${s.mode}`)
    assert(Math.abs(90 - s.polar - 55) < 4, `tilt ${(90 - s.polar).toFixed(1)}`)
    return `tilt ${(90 - s.polar).toFixed(1)}°`
  })
  await check('camera: left-drag pans the ground without rotating', async () => {
    const before = await cameraState(page)
    const p = await emptyPoint(page)
    assert(p, 'no empty canvas point')
    await drag(page, p, -160, 60)
    await settle(page)
    const after = await cameraState(page)
    const moved = Math.hypot(after.target[0] - before.target[0], after.target[2] - before.target[2])
    assert(moved > 2, `target moved ${moved.toFixed(2)}`)
    assert(Math.abs(after.polar - before.polar) < 1 && Math.abs(after.yaw - before.yaw) < 1, 'drag rotated the camera')
    assert(Math.abs(after.target[1]) < 0.01, 'target left the ground plane')
    return `moved ${moved.toFixed(1)} units`
  })
  await check('camera: right-drag rotates and does not open the action ring', async () => {
    const before = await cameraState(page)
    const p = await emptyPoint(page)
    await drag(page, p, 140, 0, { button: 'right' })
    await settle(page)
    const after = await cameraState(page)
    assert(Math.abs(after.yaw - before.yaw) > 5, `yaw ${before.yaw.toFixed(1)} -> ${after.yaw.toFixed(1)}`)
    assert(!(await page.locator('.rng-radial').count()), 'action ring opened')
    return `yaw +${Math.abs(after.yaw - before.yaw).toFixed(0)}°`
  })
  await check('camera: Alt+drag rotates', async () => {
    const before = await cameraState(page)
    const p = await emptyPoint(page)
    await drag(page, p, -120, 0, { modifiers: ['Alt'] })
    await settle(page)
    const after = await cameraState(page)
    assert(Math.abs(after.yaw - before.yaw) > 5, `yaw unchanged (${(after.yaw - before.yaw).toFixed(1)})`)
  })
  await check('camera: wheel zooms toward the cursor', async () => {
    const before = await cameraState(page)
    const p = await emptyPoint(page, 0.7, 0.6)
    await page.mouse.move(p.x, p.y)
    for (let i = 0; i < 4; i += 1) { await page.mouse.wheel(0, -200); await page.waitForTimeout(60) }
    await settle(page)
    const after = await cameraState(page)
    assert(after.distance < before.distance * 0.9, `distance ${before.distance.toFixed(1)} -> ${after.distance.toFixed(1)}`)
    const shift = Math.hypot(after.target[0] - before.target[0], after.target[2] - before.target[2])
    assert(shift > 0.2, 'zoom did not move toward the cursor')
    return `distance ${before.distance.toFixed(0)} -> ${after.distance.toFixed(0)}`
  })
  await check('camera: WASD pans, Q/E rotate, +/- zoom', async () => {
    await page.locator('.rng-canvas').click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})
    const a = await cameraState(page)
    await page.keyboard.down('d'); await page.waitForTimeout(450); await page.keyboard.up('d')
    await settle(page, 400)
    const b = await cameraState(page)
    assert(Math.hypot(b.target[0] - a.target[0], b.target[2] - a.target[2]) > 1, 'D did not pan')
    await page.keyboard.down('q'); await page.waitForTimeout(400); await page.keyboard.up('q')
    await settle(page, 400)
    const c = await cameraState(page)
    assert(Math.abs(c.yaw - b.yaw) > 10, 'Q did not rotate')
    await page.keyboard.down('Minus'); await page.waitForTimeout(400); await page.keyboard.up('Minus')
    await settle(page, 400)
    const d = await cameraState(page)
    assert(d.distance > c.distance * 1.1, 'minus did not zoom out')
  })
  await check('camera: Top-down button looks straight down; Fit and Reset frame the city', async () => {
    await page.getByRole('button', { name: 'Top-down' }).click()
    await settle(page, 1600)
    const top = await cameraState(page)
    assert(top.mode === 'tactical' && top.polar < 1, `top-down polar ${top.polar.toFixed(2)}`)
    const p = await emptyPoint(page)
    await drag(page, p, 100, 0)
    await settle(page)
    const topMoved = await cameraState(page)
    assert(topMoved.polar < 1, 'top-down drag tilted the camera')
    await page.getByRole('button', { name: 'Reset camera' }).click()
    await settle(page, 1600)
    const reset = await cameraState(page)
    assert(reset.mode === 'map' && Math.abs(90 - reset.polar - 55) < 3, `reset tilt ${(90 - reset.polar).toFixed(1)}`)
    const center = await page.evaluate(() => window.__precogRange.internals().world.layout.bounds.center)
    assert(Math.hypot(reset.target[0] - center[0], reset.target[2] - center[2]) < 1, 'reset is not centred')
    await page.keyboard.down('d'); await page.waitForTimeout(500); await page.keyboard.up('d')
    await page.getByRole('button', { name: 'Fit view' }).click()
    await settle(page, 1600)
    const fit = await cameraState(page)
    assert(Math.hypot(fit.target[0] - center[0], fit.target[2] - center[2]) < 1, 'fit is not centred')
  })
  await check('camera: double-click a host focuses it', async () => {
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-a'))
    const before = await cameraState(page)
    await page.mouse.dblclick(pt.x, pt.y)
    await settle(page, 1800)
    const after = await cameraState(page)
    assert(after.distance < before.distance * 0.6, `distance ${before.distance.toFixed(0)} -> ${after.distance.toFixed(0)}`)
    await page.keyboard.press('Escape')
  })
  await check('camera: other modes still work (orbit, fly, follow, tour)', async () => {
    for (const [key, mode] of [['o', 'orbit'], ['v', 'fly'], ['g', 'follow'], ['k', 'tour'], ['m', 'map']]) {
      await page.keyboard.press(key)
      await page.waitForTimeout(250)
      const s = await cameraState(page)
      assert(s.mode === mode, `${key} -> ${s.mode}`)
    }
  })
}

async function hintSection(page) {
  await check('camera hint: shown on first visit, dismissed once, stays dismissed', async () => {
    await page.evaluate(() => localStorage.removeItem('precog.range.hint-camera'))
    await openConsole(page, QUERY)
    await page.locator('.rng-hint').waitFor({ timeout: 5000 })
    await page.getByRole('button', { name: 'Got it' }).click()
    assert(!(await page.locator('.rng-hint').count()), 'hint still shown')
    await openConsole(page, QUERY)
    assert(!(await page.locator('.rng-hint').count()), 'hint came back after reload')
  })
}

export async function run() {
  mkdirSync(shots, { recursive: true })
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-uxe2e-')))
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  const errors = []
  try {
    await waitForBackend(proc)
    for (const theme of ['dark', 'light']) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
      await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t) } catch { /* ignore */ } }, theme)
      const page = await context.newPage()
      page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`))
      page.on('console', (m) => { if (m.type() === 'error' && !/service worker|favicon/i.test(m.text())) errors.push(`${theme}: ${m.text().slice(0, 200)}`) })
      await login(page)
      await page.evaluate(() => { localStorage.setItem('precog.range.hint-camera', 'done') })
      await openConsole(page, QUERY)
      console.log(`-- ${theme}`)
      if (!only || only.has('camera')) await cameraSection(page)
      if (!only || only.has('hint')) await hintSection(page)
      await page.screenshot({ path: join(shots, `camera-${theme}.png`) })
      await context.close()
    }
  } finally {
    await browser.close()
    proc.child.kill()
  }
  if (errors.length) results.push({ name: 'no console errors', ok: false, error: errors.slice(0, 5).join(' | ') })
  writeFileSync(join(shots, 'results.json'), JSON.stringify(results, null, 2))
  const failed = results.filter((r) => !r.ok)
  console.log(`${results.length - failed.length}/${results.length} passed`)
  if (failed.length) process.exitCode = 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run().catch((err) => { console.error(err); process.exitCode = 1 })
