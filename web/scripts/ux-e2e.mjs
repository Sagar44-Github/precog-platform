// Headless end-to-end checks for the console (camera, arrange, simple/advanced, side panel, breach flight). Starts a throwaway backend
// (ux-audit.mjs helpers), drives its own headless Chromium; never the user's mouse or screen.
//   node scripts/ux-e2e.mjs                 all sections
//   UX_ONLY=camera node scripts/ux-e2e.mjs  one section
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GL_ARGS, login, openConsole, startBackend, waitForBackend } from './ux-audit.mjs'
import { MAP_ELEVATION } from '../src/areas/console/range/engine/cameraMath.js'

const webRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const shots = join(webRoot, 'e2e-artifacts', 'ux')
const only = process.env.UX_ONLY ? new Set(process.env.UX_ONLY.split(',')) : null
const QUERY = '?preset=demo-6&mode=sandbox&seed=1337&quality=low&autoquality=0&fly=0'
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
  await check(`camera: Map is the default mode at about ${MAP_ELEVATION} degrees tilt`, async () => {
    await settle(page, 1500)
    const s = await cameraState(page)
    assert(s.mode === 'map', `mode ${s.mode}`)
    assert(Math.abs(90 - s.polar - MAP_ELEVATION) < 4, `tilt ${(90 - s.polar).toFixed(1)}`)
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
    assert(reset.mode === 'map' && Math.abs(90 - reset.polar - MAP_ELEVATION) < 3, `reset tilt ${(90 - reset.polar).toFixed(1)}`)
    // Reset frames the whole city: the overview view, which aims below the Simple-mode goal banner when it is shown
    // (engine/cameraMath.test.js covers that framing); without the banner it aims at the city centre.
    const view = await page.evaluate(() => window.__precogRange.internals().rig.overview())
    assert(Math.hypot(reset.target[0] - view.target[0], reset.target[2] - view.target[2]) < 1, 'reset does not frame the city')
    await page.keyboard.down('d'); await page.waitForTimeout(500); await page.keyboard.up('d')
    await page.getByRole('button', { name: 'Fit view' }).click()
    await settle(page, 1600)
    const fit = await cameraState(page)
    // D pans without turning, so Fit (which keeps the heading) lands on the same overview framing as Reset.
    assert(Math.hypot(fit.target[0] - view.target[0], fit.target[2] - view.target[2]) < 1, 'fit does not frame the city')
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

/** Screen point of a ground position, through the live camera (no three.js import needed in the page). */
async function groundToScreen(page, x, z, y = 0) {
  return page.evaluate(([gx, gy, gz]) => {
    const { rig } = window.__precogRange.internals()
    const V = rig.camera.position.constructor
    const v = new V(gx, gy, gz).project(rig.camera)
    const r = document.querySelector('.rng-canvas').getBoundingClientRect()
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }
  }, [x, y, z])
}
const nodeAt = (page, id) => page.evaluate((nid) => { const n = window.__precogRange.internals().world.layout.nodes[nid]; return [n.position[0], n.position[2]] }, id)
const baseAt = (page, id) => page.evaluate((nid) => { const n = window.__precogRange.internals().world.baseLayout.nodes[nid]; return [n.position[0], n.position[2]] }, id)
const eventCount = (page) => page.evaluate(async () => ((await (await fetch('/api/x/range/session?since=0', { credentials: 'same-origin' })).json()).events || []).length)
const LAYOUT_KEY = 'precog.range.layout.demo-6.1337'

async function arrangeSection(page) {
  await page.evaluate((k) => localStorage.removeItem(k), LAYOUT_KEY)
  await openConsole(page, QUERY)
  await check('arrange: with Arrange off, a drag on a host pans and moves nothing', async () => {
    const before = await nodeAt(page, 'host-a')
    const cam = await cameraState(page)
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-a'))
    await drag(page, pt, 90, 30)
    await settle(page)
    const after = await nodeAt(page, 'host-a')
    const cam2 = await cameraState(page)
    assert(Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.01, 'host moved')
    assert(Math.hypot(cam2.target[0] - cam.target[0], cam2.target[2] - cam.target[2]) > 1, 'did not pan')
    await page.getByRole('button', { name: 'Reset camera' }).click()
    await settle(page, 1500)
  })
  await check('arrange: dragging a host moves it, links follow, nothing runs', async () => {
    await page.getByRole('button', { name: 'Arrange layout' }).click()
    await page.locator('.rng-arrange').waitFor({ timeout: 3000 })
    const events = await eventCount(page)
    const before = await nodeAt(page, 'host-a')
    const cam = await cameraState(page)
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-a'))
    await drag(page, pt, 130, 40)
    await settle(page, 700)
    const after = await nodeAt(page, 'host-a')
    const cam2 = await cameraState(page)
    assert(Math.hypot(after[0] - before[0], after[1] - before[1]) > 2, `host moved ${Math.hypot(after[0] - before[0], after[1] - before[1]).toFixed(2)}`)
    assert(Math.hypot(cam2.target[0] - cam.target[0], cam2.target[2] - cam.target[2]) < 0.05, 'the camera panned during a node drag')
    const linkFollows = await page.evaluate(() => {
      const { world } = window.__precogRange.internals()
      const lp = world.linkPaths.get('sw-campus~host-a')
      const end = lp.path.point(lp.b === 'host-a' ? 1 : 0)
      const n = world.layout.nodes['host-a'].position
      return Math.hypot(end[0] - n[0], end[2] - n[2])
    })
    assert(linkFollows < 0.5, `link end is ${linkFollows.toFixed(2)} from the host`)
    assert((await eventCount(page)) === events, 'a drag created a simulation event')
    assert(!(await page.locator('.rng-radial').count()), 'a drag opened the action ring')
    const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), LAYOUT_KEY)
    assert(stored?.nodes?.['host-a'], 'not stored')
    return `moved to ${after.map((v) => v.toFixed(1)).join(', ')}`
  })
  await check('arrange: the layout survives a reload', async () => {
    const moved = await nodeAt(page, 'host-a')
    await openConsole(page, QUERY)
    const again = await nodeAt(page, 'host-a')
    assert(Math.hypot(again[0] - moved[0], again[1] - moved[1]) < 0.01, `after reload ${again} vs ${moved}`)
  })
  await check('arrange: undo and redo the move', async () => {
    await page.getByRole('button', { name: 'Arrange layout' }).click()
    await page.locator('.rng-arrange').waitFor({ timeout: 3000 })
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-a'))
    await drag(page, pt, -60, 20)
    await settle(page, 500)
    const second = await nodeAt(page, 'host-a')
    assert(await page.getByRole('button', { name: 'Undo' }).isEnabled(), 'undo is not available after a move')
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(400)
    const back = await nodeAt(page, 'host-a')
    assert(Math.hypot(back[0] - second[0], back[1] - second[1]) > 1, 'Ctrl+Z did not undo')
    await page.getByRole('button', { name: 'Redo' }).click()
    await page.waitForTimeout(400)
    const redone = await nodeAt(page, 'host-a')
    assert(Math.hypot(redone[0] - second[0], redone[1] - second[1]) < 0.01, 'redo did not restore the move')
  })
  await check('arrange: dragging a district floor moves the district and its hosts', async () => {
    const d = await page.evaluate(() => window.__precogRange.internals().world.layout.districts.find((it) => it.id === 'dmz'))
    const before = await nodeAt(page, 'server-b')
    const grab = await groundToScreen(page, d.center[0] + d.size[0] / 2 - 0.8, d.center[1] + d.size[1] / 2 - 0.8, 0.4)
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [grab.x, grab.y])
    assert(String(hit).includes('rng-canvas'), `district corner covered by ${hit}`)
    await drag(page, grab, 0, 80)
    await settle(page, 700)
    const d2 = await page.evaluate(() => window.__precogRange.internals().world.layout.districts.find((it) => it.id === 'dmz'))
    const after = await nodeAt(page, 'server-b')
    const dz = [d2.center[0] - d.center[0], d2.center[1] - d.center[1]]
    assert(Math.hypot(...dz) > 2, 'district did not move')
    assert(Math.abs(after[0] - before[0] - dz[0]) < 0.05 && Math.abs(after[1] - before[1] - dz[1]) < 0.05, 'host did not move with its district')
  })
  await check('arrange: auto-tidy leaves no overlapping districts', async () => {
    await page.getByRole('button', { name: 'Auto-tidy' }).click()
    await page.waitForTimeout(500)
    const overlaps = await page.evaluate(() => {
      const ds = window.__precogRange.internals().world.layout.districts
      let n = 0
      for (let i = 0; i < ds.length; i += 1) for (let j = i + 1; j < ds.length; j += 1) {
        if (Math.abs(ds[i].center[0] - ds[j].center[0]) < (ds[i].size[0] + ds[j].size[0]) / 2 && Math.abs(ds[i].center[1] - ds[j].center[1]) < (ds[i].size[1] + ds[j].size[1]) / 2) n += 1
      }
      return n
    })
    assert(overlaps === 0, `${overlaps} overlapping districts`)
  })
  await check('arrange: Lock layout stops moves; Reset layout restores the original', async () => {
    await page.getByRole('button', { name: 'Lock layout' }).click()
    const before = await nodeAt(page, 'host-b')
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-b'))
    await drag(page, pt, 80, 0)
    await settle(page, 500)
    const after = await nodeAt(page, 'host-b')
    assert(Math.hypot(after[0] - before[0], after[1] - before[1]) < 0.01, 'locked layout moved')
    await page.getByRole('button', { name: 'Unlock' }).click()
    await page.getByRole('button', { name: 'Reset layout' }).click()
    await page.waitForTimeout(500)
    for (const id of ['host-a', 'host-b', 'server-b']) {
      const [a, b] = [await nodeAt(page, id), await baseAt(page, id)]
      assert(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.01, `${id} not reset`)
    }
    await page.getByRole('button', { name: 'Done' }).click()
    await page.screenshot({ path: join(shots, 'arrange-done.png') })
  })
  await check('arrange: a saved session carries the layout and restores it on load', async () => {
    await page.getByRole('button', { name: 'Arrange layout' }).click()
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-b'))
    await drag(page, pt, 100, 30)
    await settle(page, 600)
    const moved = await nodeAt(page, 'host-b')
    await page.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('button', { name: 'Session menu' }).click()
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save JSON' }).click()])
    const file = join(shots, 'saved-session.json')
    await download.saveAs(file)
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    assert(saved.ui_layout?.nodes?.['host-b'], 'layout not in the saved file')
    // Forget the stored layout, then load the file: the layout must come back from the file.
    await page.evaluate((k) => localStorage.removeItem(k), LAYOUT_KEY)
    await page.locator('input[type="file"][accept*="json"]').first().setInputFiles(file)
    await page.waitForTimeout(2500)
    const back = await nodeAt(page, 'host-b')
    assert(Math.hypot(back[0] - moved[0], back[1] - moved[1]) < 0.05, `after load ${back} vs ${moved}`)
    await page.keyboard.press('Escape')
    await page.evaluate((k) => localStorage.removeItem(k), LAYOUT_KEY)
  })
}

async function simpleSection(page, theme) {
  await page.evaluate(() => { localStorage.removeItem('precog.range.ui'); localStorage.removeItem('precog.range.minimap') })
  await openConsole(page, QUERY)
  await check('simple: Simple is the default, with the goal, a short action bar and the minimap folded', async () => {
    assert((await page.locator('.rng-app').getAttribute('data-ui')) === 'simple', 'not simple by default')
    const goal = await page.locator('.rng-goal').innerText()
    assert(/your goal/i.test(goal) && /simulation/i.test(goal), 'goal banner missing or does not say simulation')
    assert(!/!/.test(goal), 'goal uses an exclamation mark')
    const n = await page.locator('.rng-actionbar .rng-next').count()
    assert(n >= 1 && n <= 4, `${n} actions in the bar`)
    assert(await page.locator('.rng-actionbar .rng-next').first().locator('.rng-tool.is-recommended').count() === 1, 'the first action is not the suggested one')
    assert(!(await page.locator('.rng-minimap').count()), 'minimap open by default in Simple mode')
    const tabs = await page.locator('.rng-tabs [role="tab"]').allInnerTexts()
    assert(tabs.join(',') === 'Host,Forecast,Results', `tabs: ${tabs}`)
    assert(!(await page.locator('select[aria-label="Speed"]').count()) && !(await page.locator('.rng-scores').count()) && !(await page.locator('.c-map-totals').isVisible()), 'counters visible in Simple')
    assert(await page.locator('.rng-goal .rng-term').count() > 0, 'no glossary terms in the goal')
    await page.screenshot({ path: join(shots, `simple-${theme}.png`) })
  })
  await check('simple: glossary term shows its definition on keyboard focus', async () => {
    const term = page.locator('.rng-goal .rng-term').first()
    await term.focus()
    const tip = await term.evaluate((el) => getComputedStyle(el, '::after').content)
    assert(tip && tip !== 'none' && tip.length > 10, `tip: ${tip}`)
  })
  await check('simple: the suggested action runs on its own target and the timeline shows it as the latest', async () => {
    const before = await eventCount(page)
    await page.locator('.rng-actionbar .rng-tool.is-recommended').click()
    await page.waitForFunction((b) => document.querySelectorAll('.rng-events li.is-latest').length === 1, before, { timeout: 8000 })
    assert((await eventCount(page)) > before, 'no event')
    assert(await page.locator('.rng-events li.is-latest').count() === 1, 'no latest entry')
  })
  await check('simple: the legend lists colours and shapes', async () => {
    await page.locator('.rng-legend summary').click()
    assert(await page.locator('.rng-legend li').count() === 6, 'legend items')
    await page.locator('.rng-legend summary').click()
  })
  await check('simple: the top bar fits at 1366 px in both modes', async () => {
    for (const mode of ['Simple', 'Advanced']) {
      await page.getByRole('group', { name: 'Interface' }).getByRole('button', { name: mode }).click()
      await page.waitForTimeout(300)
      const over = await page.evaluate(() => [...document.querySelectorAll('.rng-top, .rng-rail, .rng-session-control')].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map((el) => el.className))
      assert(!over.length, `${mode}: overflow in ${over}`)
    }
  })
  await check('simple: Advanced shows every action, the Graphics tab and counters, with the suggestion highlighted', async () => {
    assert((await page.locator('.rng-app').getAttribute('data-ui')) === 'advanced', 'not advanced')
    assert(await page.locator('.rng-tools .rng-tool').count() === 17, 'not all actions')
    assert(await page.locator('.rng-tools .rng-tool.is-recommended').count() <= 1, 'more than one suggestion')
    assert(await page.getByRole('tab', { name: 'Graphics' }).count() === 1, 'no Graphics tab')
    assert(await page.locator('select[aria-label="Speed"]').count() === 1, 'no speed control')
    // Every disabled action says why in its tooltip.
    const titles = await page.locator('.rng-tools .rng-tool:disabled').evaluateAll((els) => els.map((el) => el.title))
    assert(titles.length > 3, `${titles.length} disabled`)
    for (const t of titles) assert(/ — .{6,}/.test(t), `no reason in "${t}"`)
    await page.screenshot({ path: join(shots, `advanced-${theme}.png`) })
    await openConsole(page, QUERY)
    assert((await page.locator('.rng-app').getAttribute('data-ui')) === 'advanced', 'the choice was not remembered')
    await page.getByRole('group', { name: 'Interface' }).getByRole('button', { name: 'Simple' }).click()
  })
}

async function panelSection(page) {
  await openConsole(page, `${QUERY}&ui=advanced`)
  const width = () => page.evaluate(() => Math.round(document.querySelector('.rng-inspector').getBoundingClientRect().width))
  const inspector = () => page.locator('.rng-app').getAttribute('data-inspector')
  await check('side panel: folded until something is selected; opens on a host, folds again on Esc', async () => {
    assert((await inspector()) === 'folded' && (await width()) <= 80, `starts ${await inspector()}, ${await width()} px`)
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-b'))
    await page.mouse.click(pt.x, pt.y)
    await page.locator('#rng-tabpanel-host').getByText('Workstation B').first().waitFor({ timeout: 5000 })
    const open = await width()
    assert((await inspector()) === 'open' && open > 280, `after a click ${await inspector()}, ${open} px`)
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('.rng-app').dataset.inspector === 'folded', null, { timeout: 5000 })
    return `${open} px open`
  })
  await check('side panel: a tab opens it without a selection; the fold button closes it', async () => {
    await page.getByRole('tab', { name: 'Forecast' }).click()
    await page.locator('#rng-tabpanel-forecast').waitFor({ timeout: 5000 })
    assert((await inspector()) === 'open', 'the Forecast tab did not open the panel')
    await page.getByRole('button', { name: 'Fold the side panel' }).click()
    await page.waitForFunction(() => document.querySelector('.rng-app').dataset.inspector === 'folded', null, { timeout: 5000 })
    assert(!(await page.locator('#rng-tabpanel-forecast').isVisible()), 'the panel body is still visible')
  })
}

async function breachSection(page) {
  await openConsole(page, `${QUERY.replace('&fly=0', '')}&ui=advanced`)
  const compromised = () => page.evaluate(async () => ((await (await fetch('/api/x/range/session?since=0', { credentials: 'same-origin' })).json()).hosts || {})['host-a']?.state)
  await check('breach: the camera flies to the compromised host, then back to where it was', async () => {
    const before = await cameraState(page)
    const pt = await page.evaluate(() => window.__precogRange.screenPoint('host-a'))
    await page.mouse.click(pt.x, pt.y)
    await settle(page, 700)
    const home = await cameraState(page)
    let nearest = before.distance
    let state = null
    for (let i = 0; i < 8 && state !== 'compromised'; i += 1) {
      await page.keyboard.press('1')
      await page.waitForTimeout(900)
      state = await compromised()
    }
    assert(state === 'compromised', `host-a is ${state} after 8 tries`)
    for (let i = 0; i < 14; i += 1) { nearest = Math.min(nearest, (await cameraState(page)).distance); await page.waitForTimeout(120) }
    assert(nearest < home.distance * 0.75, `closest ${nearest.toFixed(1)}, home ${home.distance.toFixed(1)}`)
    await page.waitForTimeout(3600)
    await settle(page, 300)
    const after = await cameraState(page)
    assert(Math.abs(after.distance - home.distance) < 1.5 && Math.hypot(after.target[0] - home.target[0], after.target[2] - home.target[2]) < 1.5, `ended at distance ${after.distance.toFixed(1)}, home ${home.distance.toFixed(1)}`)
    return `distance ${home.distance.toFixed(0)} -> ${nearest.toFixed(0)} -> ${after.distance.toFixed(0)}`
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
      await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } }, theme)
      const page = await context.newPage()
      page.on('pageerror', (e) => errors.push(`${theme}: ${e.message}`))
      page.on('console', (m) => { if (m.type() === 'error' && !/service worker|favicon/i.test(m.text())) errors.push(`${theme}: ${m.text().slice(0, 200)}`) })
      await login(page)
      await page.evaluate(() => { localStorage.setItem('precog.range.hint-camera', 'done') })
      await openConsole(page, QUERY)
      console.log(`-- ${theme}`)
      if (!only || only.has('camera')) await cameraSection(page)
      if (!only || only.has('hint')) await hintSection(page)
      if (!only || only.has('arrange')) await arrangeSection(page)
      if (!only || only.has('simple')) await simpleSection(page, theme)
      if (!only || only.has('panel')) await panelSection(page)
      if (!only || only.has('breach')) await breachSection(page)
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
