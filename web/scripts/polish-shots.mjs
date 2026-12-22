// Polish pass: screenshots and "visual noise" numbers of the live console, before and after.
// Light and dark, 1366x768 and 1920x1080; states: Simple idle, Network idle (Advanced), mid-attack, shadowed,
// Crypto Lab, Stego Lab, Results, Graphics, and Focus view once it exists.
//
//   POLISH_TAG=before node scripts/polish-shots.mjs     writes docs/polish/before-*.png and before-metrics.json
//   POLISH_TAG=after  node scripts/polish-shots.mjs
//
// It starts its own throwaway backend (ux-audit.mjs: random admin password, temp SQLite and data folder) and drives
// a headless Chromium: no mouse takeover. Serve web/dist: run `npx vite build` first.
import { chromium } from './browser.mjs'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.UX_PORT ||= '55300'
const { act, GL_ARGS, login, openConsole, session, startBackend, waitForBackend } = await import('./ux-audit.mjs')

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const tag = process.env.POLISH_TAG || 'before'
const out = resolve(repoRoot, process.env.POLISH_OUT || 'docs/polish')
const THEMES = (process.env.POLISH_THEMES || 'light,dark').split(',')
const VIEWPORTS = [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }].filter((v) => !process.env.POLISH_SIZES || process.env.POLISH_SIZES.split(',').includes(`${v.width}x${v.height}`))
const Q = 'quality=medium&autoquality=0&fly=0'

/** Counts what makes a screen feel busy. Runs in the page; everything visible counts, the app chrome included. */
function noise() {
  const shown = (el) => {
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false
    return el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true
  }
  const els = [...document.querySelectorAll('body *')].filter((el) => !el.closest('svg') && el.tagName !== 'CANVAS' && shown(el))
  const parse = (v) => {
    const n = String(v).match(/-?[\d.]+/g)?.map(Number) || []
    const unit = String(v).startsWith('color(')
    const [r, g, b] = n.slice(0, 3).map((x) => (unit ? x * 255 : x))
    return { r, g, b, a: n.length > 3 ? n[3] : 1 }
  }
  const key = (c) => `${Math.round(c.r / 8)},${Math.round(c.g / 8)},${Math.round(c.b / 8)},${Math.round(c.a * 10)}`
  const hue = ({ r, g, b }) => {
    const mx = Math.max(r, g, b) / 255; const mn = Math.min(r, g, b) / 255
    const l = (mx + mn) / 2; const d = mx - mn
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
    if (s < 0.18 || d < 0.08) return null // a neutral grey
    let h
    if (mx === r / 255) h = ((g - b) / 255 / d) % 6
    else if (mx === g / 255) h = (b - r) / 255 / d + 2
    else h = (r - g) / 255 / d + 4
    return Math.round(((h * 60 + 360) % 360) / 30) % 12 // 30-degree bins
  }
  const colours = new Set(); const hues = new Set(); const sizes = new Set(); const weights = new Set(); const families = new Set(); const radii = new Set()
  let borders = 0; let boxes = 0; let shadows = 0; let gradients = 0; let caps = 0; let spaced = 0; let badges = 0; let animated = 0; let blur = 0
  const addColour = (v) => { const c = parse(v); if (c.a < 0.05) return; colours.add(key(c)); const h = hue(c); if (h !== null) hues.add(h) }
  for (const el of els) {
    const s = getComputedStyle(el)
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim()
    if (text) {
      addColour(s.color)
      sizes.add(s.fontSize)
      weights.add(s.fontWeight)
      families.add(s.fontFamily.split(',')[0].replace(/['"]/g, '').trim())
      const letters = text.replace(/[^A-Za-z]/g, '')
      const upper = s.textTransform === 'uppercase' || (letters.length >= 3 && letters === letters.toUpperCase())
      if (upper && parseFloat(s.fontSize) <= 12) caps += 1
      if (parseFloat(s.letterSpacing) > 0.5) spaced += 1
    }
    const bg = parse(s.backgroundColor)
    if (bg.a >= 0.05) addColour(s.backgroundColor)
    const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((d) => parseFloat(s[`border${d}Width`]) > 0 && s[`border${d}Style`] !== 'none' && parse(s[`border${d}Color`]).a >= 0.05)
    sides.forEach((d) => addColour(s[`border${d}Color`]))
    if (sides.length) borders += 1
    const r = el.getBoundingClientRect()
    if (sides.length && bg.a >= 0.05 && r.width * r.height > 2500) boxes += 1
    if (sides.length || bg.a >= 0.05) radii.add(s.borderRadius)
    if (s.boxShadow !== 'none' || s.textShadow !== 'none' || /drop-shadow/.test(s.filter)) shadows += 1
    if (/gradient/.test(s.backgroundImage)) gradients += 1
    if (s.backdropFilter && s.backdropFilter !== 'none') blur += 1
    if (s.animationName && s.animationName !== 'none' && s.animationPlayState === 'running') animated += 1
    const pill = parseFloat(s.borderTopLeftRadius) >= 9 && r.height <= 26 && (sides.length || bg.a >= 0.05)
    if (pill || /(^|\s)(rng-score|rng-badge|sim-badge|c-badge|rng-count|rng-tags)/.test(el.className || '')) badges += 1
  }
  const controls = els.filter((el) => el.matches('button, select, input:not([type=hidden]), a[href], [role=tab]')).length
  const iconSizes = new Set(els.filter((el) => el.matches('svg.rng-glyph, .rng-glyph svg, svg[class*=icon]')).map((el) => `${Math.round(el.getBoundingClientRect().width)}`))
  document.querySelectorAll('svg').forEach((svg) => { if (svg.closest('button') && shown(svg)) iconSizes.add(`${Math.round(svg.getBoundingClientRect().width)}`) })
  const panels = els.filter((el) => el.matches('header, nav, aside, footer, section, [role=dialog], [role=tabpanel], .rng-tools, .rng-guide, .rng-corner, .rng-goal, .c-map-heading, .c-summary, .rng-hint')).length
  const labels = [...document.querySelectorAll('.rng-labels .rng-label')].filter(shown).length
  return {
    colours: colours.size, hues: hues.size, fontSizes: sizes.size, fontWeights: weights.size, fontFamilies: families.size,
    radii: radii.size, iconSizes: iconSizes.size, borders, boxes, shadows, gradients, backdropBlur: blur, capsLabels: caps,
    letterSpaced: spaced, badges, animated, controls, panels, sceneLabels: labels,
    sidebar: Boolean(document.querySelector('.app-sidebar, .app-shell-sidebar, [aria-label="Main navigation"]')?.getBoundingClientRect().width),
  }
}

async function scene(page) {
  return page.evaluate(() => {
    const api = window.__precogRange
    if (!api) return null
    const stats = api.stats()
    const { engine } = api.internals()
    const passes = Object.entries(engine.passes || {}).filter(([, p]) => p && p.enabled !== false).map(([k]) => k)
    const bloom = engine.passes?.bloom
    return {
      fps: Number((stats.fps || 0).toFixed(1)), calls: stats.calls ?? stats.drawCalls ?? null, triangles: stats.triangles ?? null,
      quality: stats.quality, passes, bloomStrength: bloom ? Number(bloom.strength.toFixed(2)) : 0,
      vignette: engine.passes?.finish?.uniforms?.uVignette?.value ?? null, aberration: engine.passes?.finish?.uniforms?.uAberration?.value ?? null,
    }
  })
}

const errors = []
async function run() {
  mkdirSync(out, { recursive: true })
  const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-polish-')))
  const browser = await chromium.launch({ headless: true, args: GL_ARGS })
  const report = { tag, date: new Date().toISOString(), runs: [] }
  try {
    await waitForBackend(proc)
    for (const theme of THEMES) {
      for (const viewport of VIEWPORTS) {
        const size = `${viewport.width}x${viewport.height}`
        const context = await browser.newContext({ viewport, serviceWorkers: 'block' })
        await context.addInitScript((t) => { try { localStorage.setItem('precog-color-theme', t); localStorage.setItem('precog.range.hint-camera', 'done'); localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } }, theme)
        const page = await context.newPage()
        page.on('pageerror', (e) => errors.push(`${theme} ${size}: ${e.message}`))
        page.on('console', (m) => { if (m.type() === 'error' && !/service worker|favicon/i.test(m.text())) errors.push(`${theme} ${size}: ${m.text().slice(0, 200)}`) })
        await login(page)
        const record = async (state) => {
          await page.waitForTimeout(600)
          const file = `${tag}-${theme}-${size}-${state}.png`
          await page.screenshot({ path: join(out, file) })
          const m = { theme, viewport: size, state, file, dom: await page.evaluate(noise), scene: await scene(page) }
          report.runs.push(m)
          console.log(`${theme} ${size} ${state}: ${m.dom.colours} colours (${m.dom.hues} hues), ${m.dom.fontSizes} sizes, ${m.dom.borders} bordered, ${m.dom.controls} controls, ${m.dom.sceneLabels} labels, ${m.scene?.fps} FPS, ${m.scene?.calls} calls`)
        }
        const view = async (name) => { await page.getByRole('button', { name, exact: true }).first().click(); await page.waitForTimeout(2500) }
        await openConsole(page, `?preset=demo-6&mode=sandbox&seed=1337&${Q}&ui=simple`)
        await record('simple-idle')
        await openConsole(page, `?${Q}&ui=advanced`)
        await record('network-idle')
        let compromised = false
        for (let i = 0; i < 8 && !compromised; i += 1) {
          await act(page, 'attacker', 'initial_access', 'host-a')
          compromised = (await session(page)).hosts?.['host-a']?.state === 'compromised'
        }
        await act(page, 'attacker', 'scan', 'host-a')
        await openConsole(page, `?${Q}&ui=advanced`)
        await record('mid-attack')
        const target = (await session(page)).forecast?.targets?.[0]?.host_id
        if (target) await act(page, 'defender', 'shadow', target)
        await openConsole(page, `?${Q}&ui=advanced`)
        await record('shadowed')
        await view('Crypto Lab')
        await record('crypto-lab')
        await view('Stego Lab')
        await record('stego-lab')
        await view('Network')
        await page.locator('#rng-tab-results').click()
        await record('results')
        await page.locator('#rng-tab-graphics').click()
        await record('graphics')
        const focus = page.getByRole('button', { name: 'Focus view', exact: true })
        if (await focus.count()) {
          await page.locator('#rng-tab-host').click()
          await focus.first().click()
          await page.waitForTimeout(1500)
          await page.mouse.move(viewport.width / 2, viewport.height / 3) // the control bar fades after 3 s idle
          await record('focus')
          await page.keyboard.press('Escape')
        }
        await context.close()
      }
    }
  } finally {
    await browser.close()
    proc.child.kill()
    writeFileSync(join(out, `${tag}-metrics.json`), `${JSON.stringify({ ...report, consoleErrors: errors }, null, 2)}\n`)
  }
  console.log(`${report.runs.length} captures, ${errors.length} console errors`)
  if (errors.length) { console.log(errors.slice(0, 8).join('\n')); process.exitCode = 1 }
}

run().catch((err) => { console.error(err); process.exitCode = 1 })
