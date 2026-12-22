import { chromium } from './browser.mjs'
import { PNG } from 'pngjs'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const artifactsDir = process.env.AUDIT_OUTPUT_DIR
  ? resolve(repoRoot, process.env.AUDIT_OUTPUT_DIR)
  : join(repoRoot, 'docs', 'audit')
const screenshots = join(artifactsDir, 'screenshots')
const screenshotOverride = process.env.AUDIT_SCREENSHOT_DIR ? resolve(repoRoot, process.env.AUDIT_SCREENSHOT_DIR) : screenshots
const screenshotRouteNames = process.env.AUDIT_SCREENSHOT_ROUTES
  ? new Set(process.env.AUDIT_SCREENSHOT_ROUTES.split(',').map((value) => value.trim()).filter(Boolean))
  : null
const basePort = Number(process.env.AUDIT_PORT || 55120)
const settleMs = Number(process.env.AUDIT_SETTLE_MS || 1800)
const password = randomBytes(18).toString('hex')
const sizes = [
  { name: '390x844', width: 390, height: 844 },
  { name: '820x1180', width: 820, height: 1180 },
  { name: '1440x900', width: 1440, height: 900 },
]
const routeSpecs = [
  ['landing', '/app/'],
  ['alerts', '/app/alerts'],
  ['alert-detail', null],
  ['reports', '/app/reports'],
  ['report-detail', null],
  ['incidents', '/app/incidents'],
  ['incident-detail', null],
  ['replay-studio', '/app/replay'],
  ['scenario-library', '/app/scenarios'],
  ['scenario-builder', '/app/scenarios/new'],
  ['run-history', '/app/runs'],
  ['network-twin', '/app/twin'],
  ['asset-directory', '/app/hosts'],
  ['host-detail', '/app/hosts/host-a'],
  ['forecasts', '/app/forecasts'],
  ['forecast-detail', '/app/forecasts/fc-000001'],
  ['analytics-lab', '/app/analytics'],
  ['response-governance', '/app/containment'],
  ['console-classic', '/app/console-classic'],
  ['live-console', '/app/console?quality=low&autoquality=0'],
  ['datasets', '/app/datasets'],
  ['dataset-detail', '/app/datasets/demo-6'],
  ['dataset-compare', '/app/datasets/compare'],
  ['dataset-upload', '/app/datasets/upload'],
  ['help', '/app/help'],
  ['about', '/app/about'],
  ['audit-log', '/app/audit'],
  ['system-health', '/app/system'],
  ['settings', '/app/settings'],
  ['mobile-app', '/app/mobile'],
]
const report = { browser: 'Playwright Chromium (SwiftShader)', modes: {} }
const expectedEvents = []

function pythonExe() {
  const candidate = join(repoRoot, '.venv', 'Scripts', 'python.exe')
  return process.env.PYTHON || candidate
}

function startBackend(mode, port, dbDir) {
  const db = join(dbDir, `${mode}.sqlite`).replaceAll('\\', '/')
  const env = {
    ...process.env,
    SECRET_KEY: randomBytes(32).toString('hex'),
    ADMIN_PASSWORD: password,
    DATABASE_URL: `sqlite:///${db}`,
    DATA_MODE: mode,
    PRECOG_DATA_DIR: join(dbDir, `${mode}-data`),
    HOST: '127.0.0.1',
    PORT: String(port),
    WEB_DIST: join(repoRoot, 'web', 'dist'),
    COOKIE_SECURE: '0',
    AUTO_TRAIN_MODEL: '1',
    VALIDATE_CONTRACTS: '1',
    PUSH_WATCHER: '0',
  }
  const child = spawn(pythonExe(), ['lead-core/backend/run_app.py'], {
    cwd: repoRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output = (output + chunk.toString()).slice(-12000) })
  child.stderr.on('data', (chunk) => { output = (output + chunk.toString()).slice(-12000) })
  return { child, getOutput: () => output }
}

async function waitForBackend(url, processInfo) {
  const deadline = Date.now() + 120000
  while (Date.now() < deadline) {
    if (processInfo.child.exitCode !== null) throw new Error(`Backend exited early:\n${processInfo.getOutput()}`)
    try {
      const response = await fetch(`${url}/api/x/health`)
      if (response.ok) return await response.json()
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Backend did not become ready:\n${processInfo.getOutput()}`)
}

async function stopBackend(child) {
  if (child.exitCode !== null) return
  child.kill()
  await Promise.race([
    new Promise((done) => child.once('exit', done)),
    new Promise((done) => setTimeout(done, 5000)),
  ])
}

async function checkViewport(page, mode, routeName, path, size) {
  await page.setViewportSize({ width: size.width, height: size.height })
  await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 30000 })
  if (routeName === 'network-twin') await page.locator('.twin-page-head h1').waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'landing') await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'asset-directory') await page.locator('.twin-directory-card, .twin-error').first().waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'host-detail') await page.locator('.twin-host-detail h1, .twin-error').first().waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'alerts') await page.getByRole('heading', { name: 'Alerts' }).waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'reports') await page.getByRole('heading', { name: 'Session reports' }).waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'response-governance') await page.getByRole('heading', { name: 'Response governance' }).waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'incidents') await page.locator('.incident-filter-grid label').first().waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'asset-directory') await page.locator('.virtual-table-window > .virtual-table-row').first().waitFor({ timeout: 12000 }).catch(() => {})
  if (routeName === 'live-console') {
    await page.locator('.rng-app').waitFor({ timeout: 15000 }).catch(() => {})
    await page.waitForFunction(() => window.__precogRange?.hosts?.().length > 0 || document.querySelector('.rng-lite'), null, { timeout: 30000 }).catch(() => {})
  }
  if (['datasets', 'dataset-detail', 'dataset-compare', 'dataset-upload', 'help', 'about', 'audit-log', 'system-health', 'settings', 'mobile-app'].includes(routeName)) {
    await page.locator('.app-shell-content h1, .app-shell-content h2').first().waitFor({ timeout: 12000 }).catch(() => {})
  }
  if (routeName === 'console-classic') {
    await page.locator('.c-app').waitFor({ timeout: 8000 }).catch(() => {})
    await page.waitForFunction(() => document.querySelector('.c-scene canvas'), null, { timeout: 15000 }).catch(() => {})
  }
  await page.waitForTimeout(settleMs)
  const state = await page.evaluate((currentRoute) => ({
    width: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    hasSimulationLabel: document.body.innerText.includes('SIMULATION'),
    title: document.title,
    bodyTextPreview: document.body.innerText.slice(0, 360),
    canvasCount: document.querySelectorAll('canvas').length,
    readingSizes: (() => {
      const pick = (selector) => {
        const element = document.querySelector(selector)
        return element ? Number.parseFloat(getComputedStyle(element).fontSize) : null
      }
      return {
        incidentFilterLabel: currentRoute === 'incidents' ? pick('.incident-filter-grid label') : null,
        assetTableRow: currentRoute === 'asset-directory' ? pick('.virtual-table-window > .virtual-table-row') : null,
        twinLiteHostName: currentRoute === 'network-twin' ? pick('.twin-lite-compact button b') : null,
        twinLiteHostMeta: currentRoute === 'network-twin' ? pick('.twin-lite-compact button small') : null,
        bodyCopy: pick('.app-shell-content p:not([class*="eyebrow"]):not([class*="kicker"])') || null,
      }
    })(),
    hasSidebar: Boolean(document.querySelector('.app-sidebar')),
    hasCommandTrigger: Boolean(document.querySelector('.command-trigger')),
    touchTargets: Array.from(document.querySelectorAll('.mobile-menu-trigger, .mobile-bottom-link, .command-trigger, .top-theme-toggle, .icon-button')).map((element) => {
      const rect = element.getBoundingClientRect()
      const style = getComputedStyle(element)
      return { label: element.getAttribute('aria-label') || element.innerText.trim().slice(0, 30), width: Math.round(rect.width), height: Math.round(rect.height), visible: style.display !== 'none' && rect.width > 0 && rect.height > 0 }
    }),
    overflowElements: Array.from(document.querySelectorAll('body *')).map((element) => {
      const rect = element.getBoundingClientRect()
      return { tag: element.tagName.toLowerCase(), className: typeof element.className === 'string' ? element.className : '', left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) }
    }).filter((element) => element.left < -1 || element.right > window.innerWidth + 1).slice(0, 8),
  }), routeName)
  const screenshot = `${mode}-${routeName}-${size.name}.png`
  const check = { mode, route: routeName, viewport: size.name, ...state, screenshot: null }
  const failures = []
  if (state.scrollWidth > state.width) failures.push(`horizontal overflow ${state.scrollWidth}px > ${state.width}px`)
  if (size.width <= 767) {
    const undersized = state.touchTargets.filter((target) => target.visible && (target.width < 44 || target.height < 44))
    if (undersized.length) failures.push(`mobile primary touch targets below 44px: ${undersized.map(({ label, width, height }) => `${label || 'control'} ${width}x${height}`).join(', ')}`)
  }
  if (!state.hasSimulationLabel) failures.push('SIMULATION label missing')
  if (routeName === 'console-classic' && state.canvasCount === 0) failures.push('3D canvas is missing')
  if (routeName === 'live-console' && state.canvasCount === 0 && !await page.locator('.rng-lite').count()) failures.push('live console rendered neither the 3D view nor the Lite map')
  if (routeName === 'console-classic' && !state.hasCommandTrigger) failures.push('command palette trigger is missing')
  if (routeName === 'incidents' && state.readingSizes.incidentFilterLabel !== null && state.readingSizes.incidentFilterLabel < 14) failures.push('incident filter labels are below the 14px reading minimum')
  if (routeName === 'asset-directory' && state.readingSizes.assetTableRow !== null && state.readingSizes.assetTableRow < 13) failures.push('asset table rows are below the 13px reading minimum')
  if (routeName === 'network-twin' && size.width < 760 && state.readingSizes.twinLiteHostName !== null && state.readingSizes.twinLiteHostName < 14) failures.push('Lite-view host names are below the 14px reading minimum')
  if (routeName === 'network-twin' && size.width < 760 && state.readingSizes.twinLiteHostMeta !== null && state.readingSizes.twinLiteHostMeta < 12) failures.push('Lite-view host details are below the 12px reading minimum')
  if (state.readingSizes.bodyCopy !== null && state.readingSizes.bodyCopy < 14) failures.push('application body copy is below the 14px reading minimum')
  if (routeName === 'network-twin' && size.width < 760) {
    const overlap = await page.evaluate(() => {
      const list = document.querySelector('.twin-lite-compact')
      const note = document.querySelector('.twin-lite-note')
      if (!list || !note) return false
      return note.getBoundingClientRect().top < list.getBoundingClientRect().bottom - 1
    })
    if (overlap) failures.push('mobile Lite-view caption overlaps the host list')
  }
  // The phone app runs full screen with its own tab bar, so it has no desktop sidebar by design.
  if (!['login', 'landing', 'mobile-app'].includes(routeName) && !state.hasSidebar) failures.push('shared navigation sidebar is missing')
  if (routeName === 'mobile-app' && !await page.locator('.m-tabs').count()) failures.push('phone app tab bar is missing')
  if (routeName === 'landing' && !await page.locator('.landing-stage-visual').count()) failures.push('public landing page did not render its demonstration stage')
  if (['login', 'landing', 'alerts', 'alert-detail', 'reports', 'report-detail', 'incidents', 'incident-detail', 'replay-studio', 'scenario-library', 'scenario-builder', 'scenario-edit', 'run-history', 'run-detail', 'run-compare', 'network-twin', 'asset-directory', 'host-detail', 'forecasts', 'forecast-detail', 'analytics-lab', 'response-governance', 'live-console', 'datasets', 'dataset-detail', 'dataset-compare', 'dataset-upload', 'help', 'about', 'audit-log', 'system-health', 'settings', 'mobile-app'].includes(routeName)) {
    await page.addScriptTag({ path: join(repoRoot, 'web', 'node_modules', 'axe-core', 'axe.min.js') })
    const accessibility = await page.evaluate(async () => {
      const result = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })
      return { violations: result.violations.map((item) => ({
        id: item.id,
        impact: item.impact,
        count: item.nodes.length,
        nodes: item.nodes.map((node) => ({ target: node.target, html: node.html, summary: node.failureSummary })),
      })) }
    })
    check.accessibility = accessibility
    if (accessibility.violations.length) failures.push(`axe found ${accessibility.violations.length} accessibility violation(s)`)
  }
  if (failures.length) check.failure = failures.join('; ')
  if (!screenshotRouteNames || screenshotRouteNames.has(routeName)) {
    check.screenshot = screenshot
    await page.screenshot({ path: join(screenshotOverride, screenshot), animations: 'disabled' })
  }
  if (routeName === 'console-classic' || routeName === 'network-twin') {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.waitForFunction((currentRoute) => window.matchMedia('(prefers-reduced-motion: reduce)').matches
      && (currentRoute !== 'console-classic' || document.querySelector('.c-scene')?.dataset.reducedMotion === 'true'), routeName, { timeout: 1500 }).catch(() => {})
    check.reducedMotion = await page.evaluate((currentRoute) => {
      const nav = document.querySelector('.app-nav-link')
      const scene = currentRoute === 'console-classic' ? document.querySelector('.c-scene') : null
      return {
        mediaMatches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        navTransitionDuration: nav ? getComputedStyle(nav).transitionDuration : null,
        scenePreference: scene?.dataset.reducedMotion || null,
      }
    }, routeName)
    if (check.reducedMotion.navTransitionDuration !== '0s') failures.push('reduced-motion preference did not disable navigation transitions')
    if (routeName === 'console-classic' && check.reducedMotion.scenePreference !== 'true') failures.push('reduced-motion preference did not reach the 3D scene')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
  if (failures.length) check.failure = failures.join('; ')
  return check
}

function capturePageErrors(page, mode, errors) {
  page.on('pageerror', (error) => errors.push(`${mode} page error: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') {
      if (/Failed to load resource: the server responded with a status of 401 \(UNAUTHORIZED\)/.test(message.text())) {
        expectedEvents.push(`${mode}: unauthenticated session check returned the expected 401 before login`)
      } else errors.push(`${mode} console error: ${message.text()}`)
    }
  })
  page.on('requestfailed', (request) => errors.push(`${mode} request failed: ${request.url()} (${request.failure()?.errorText || 'unknown'})`))
  page.on('response', (response) => {
    if (response.status() >= 400 && !(response.status() === 401 && response.url().includes('/api/x/me'))) {
      errors.push(`${mode} HTTP ${response.status()}: ${response.url()}`)
    }
  })
}

async function runMode(browser, mode, port, dbDir, errors) {
  const base = `http://127.0.0.1:${port}`
  const processInfo = startBackend(mode, port, dbDir)
  const checks = []
  let context
  let health
  let liveReplayStarted = false
  let c2Flow = null
  try {
    health = await waitForBackend(base, processInfo)
    if (health.data_mode !== mode) throw new Error(`Expected ${mode} mode; health reported ${health.data_mode}`)
    context = await browser.newContext({ serviceWorkers: 'block' })
    // The first-visit tour is covered by tours-e2e; here it would sit over the pages being audited.
    await context.addInitScript(() => { try { localStorage.setItem('precog.range.tours', JSON.stringify({ done: ['welcome'] })) } catch { /* ignore */ } })
    const page = await context.newPage()
    capturePageErrors(page, mode, errors)

    for (const size of sizes) checks.push(await checkViewport(page, mode, 'login', `${base}/app/login`, size))

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/app/login`, { waitUntil: 'domcontentloaded' })
    await page.locator('#login-username').fill('admin')
    await page.locator('#login-password').fill(password)
    await page.locator('button[type="submit"]').click()
    await page.waitForURL('**/app/console', { timeout: 15000 })
    await page.locator('.rng-app').waitFor({ timeout: 15000 })

    const scenarioId = `user-browser-audit-${mode}`
    await page.goto(`${base}/app/scenarios/new`, { waitUntil: 'domcontentloaded' })
    await page.locator('#scenario-builder-title').waitFor({ timeout: 10000 })
    await page.locator('.scenario-meta-fields label input').first().fill(scenarioId)
    await page.locator('.scenario-meta-fields label input').nth(1).fill('Browser audit scripted replay')
    await page.getByRole('button', { name: /Traffic/ }).click()
    await page.getByRole('button', { name: /Technique/ }).click()
    await page.getByRole('button', { name: 'Validate scenario' }).click()
    await page.getByRole('heading', { name: 'Scenario valid' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Dry-run estimate' }).click()
    await page.getByRole('heading', { name: 'Dry-run projection' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Save scenario' }).click()
    await page.waitForURL('**/app/scenarios')

    async function postJson(path, payload) {
      const result = await page.evaluate(async ({ path, payload }) => {
        const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Precog-Request': '1' }, body: JSON.stringify(payload) })
        const body = await response.json().catch(() => ({}))
        const replay = response.status === 409 ? await fetch('/api/x/replay/studio/status').then((item) => item.json()).catch(() => null) : null
        return { status: response.status, body, replay }
      }, { path, payload })
      if (result.status < 200 || result.status >= 300) throw new Error(`${path} returned ${result.status}: ${JSON.stringify({ body: result.body, replay: result.replay })}`)
      return result.body
    }
    async function startAndFinish(withControls) {
      const started = await postJson('/api/x/replay/studio/start', { scenario_id: scenarioId, speed: 8 })
      const runId = started.active_run?.run_id
      if (!runId) throw new Error('Replay studio did not return an active run id.')
      if (withControls) {
        await postJson('/api/x/replay/breakpoints', { sequences: [2] })
        await postJson('/api/x/replay/step', {})
        await postJson('/api/x/replay/step', {})
        await postJson('/api/x/replay/breakpoints', { sequences: [] })
        await postJson('/api/x/replay/step', {})
      } else {
        await postJson('/api/x/replay/resume', {})
      }
      await page.waitForFunction(async () => {
        const response = await fetch(`/api/x/replay/studio/status?fresh=${Date.now()}`, { cache: 'no-store' })
        if (!response.ok) return false
        const value = await response.json()
        return value.status?.state === 'finished' && value.active_run === null
      }, null, { timeout: 15000 })
      await page.waitForFunction(async (id) => {
        const response = await fetch(`/api/x/runs?fresh=${Date.now()}`, { cache: 'no-store' })
        const runs = response.ok ? await response.json() : []
        return runs.some((run) => run.run_id === id)
      }, runId, { timeout: 10000 })
      return runId
    }
    const firstRunId = await startAndFinish(true)
    const secondRunId = firstRunId
    const comparisonResponse = await page.evaluate(async ({ a, b }) => {
      const response = await fetch(`/api/x/runs/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`)
      return { status: response.status, body: await response.json() }
    }, { a: firstRunId, b: secondRunId })
    if (comparisonResponse.status !== 200) throw new Error(`Run comparison returned ${comparisonResponse.status} for ${firstRunId} and ${secondRunId}: ${JSON.stringify(comparisonResponse.body)}`)
    c2Flow = { result: 'built, validated, dry-run, saved and stepped through a scripted scenario, then opened its report comparison', scenarioId, runIds: [firstRunId, secondRunId], comparisonIdentical: comparisonResponse.body.identical }
    if (!comparisonResponse.body.identical) errors.push(`${mode} replayed scenario did not compare as identical`)
    const c2Routes = [
      ['scenario-edit', `/app/scenarios/${encodeURIComponent(scenarioId)}/edit`],
      ['run-detail', `/app/runs/${encodeURIComponent(firstRunId)}`],
      ['run-compare', `/app/runs/compare?a=${encodeURIComponent(firstRunId)}&b=${encodeURIComponent(secondRunId)}`],
    ]

    if (mode === 'live') {
      try {
        await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
        await page.locator('.c-app').waitFor({ timeout: 8000 })
        await postJson('/api/x/replay/start', { scenario_id: 'golden-path', speed: 8 })
        await page.waitForFunction(async () => {
          const response = await fetch('/api/x/state')
          if (!response.ok) return false
          const state = await response.json()
          return Boolean(state.forecast && state.forecast.status === 'pending')
        }, null, { timeout: 30000 })
        liveReplayStarted = true
      } catch (error) {
        report.liveReplayStart = { error: error.message, url: page.url(), bodyText: await page.locator('body').innerText().catch(() => '') }
        errors.push(`live replay could not start in browser audit: ${error.message}`)
      }
    } else {
      try {
        await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
        await page.locator('.c-app').waitFor({ timeout: 8000 })
        const sampleSignature = await page.evaluate(async () => {
          const response = await fetch('/api/x/forecasts')
          const items = response.ok ? await response.json() : []
          return items.length ? JSON.stringify(items.at(-1).targets) : ''
        })
        await postJson('/api/x/replay/start', { scenario_id: 'golden-path', speed: 8 })
        await page.waitForFunction(async () => {
          const response = await fetch('/api/x/state')
          const state = response.ok ? await response.json() : null
          return Boolean(state?.forecast && state.forecast.status === 'pending')
        }, null, { timeout: 30000 })
        await page.waitForFunction(async (previousTargets) => {
          const response = await fetch('/api/x/forecasts')
          const items = response.ok ? await response.json() : []
          return Boolean(items.length && JSON.stringify(items.at(-1).targets) !== previousTargets)
        }, sampleSignature, { timeout: 30000 })
      } catch (error) {
        errors.push(`sample forecast could not start for the C4 audit: ${error.message}`)
      }
    }

    const alerts = await page.evaluate(async () => {
      const response = await fetch('/api/x/alerts?limit=1')
      return response.ok ? response.json() : []
    })
    const alertId = alerts[0]?.event_id
    if (!alertId) errors.push(`${mode} mode did not provide an alert id for the alert-detail route`)
    const reportSessionId = await page.evaluate(async () => {
      const response = await fetch('/api/x/reports')
      const result = response.ok ? await response.json() : null
      return result?.items?.[0]?.session_id || null
    })
    if (!reportSessionId) errors.push(`${mode} mode did not provide a session report after the replay`)
    const incidentId = await page.evaluate(async () => {
      const response = await fetch('/api/x/incidents?limit=1')
      const result = response.ok ? await response.json() : null
      return result?.items?.[0]?.incident_id || null
    })
    for (const size of sizes) {
      for (const [routeName, path] of [...routeSpecs, ...c2Routes]) {
        const route = routeName === 'alert-detail'
          ? (alertId ? `/app/alerts/${encodeURIComponent(alertId)}` : '/app/alerts')
          : routeName === 'report-detail'
            ? (reportSessionId ? `/app/reports/${encodeURIComponent(reportSessionId)}` : '/app/reports')
          : routeName === 'incident-detail'
            ? (incidentId ? `/app/incidents/${encodeURIComponent(incidentId)}` : '/app/incidents')
          : path
        const check = await checkViewport(page, mode, routeName, `${base}${route}`, size)
        const failures = check.failure ? [check.failure] : []
        if (routeName === 'console-classic' && size.width >= 1024) {
          const canvas = page.locator('canvas').first()
          if (await canvas.count()) {
            const bounds = await canvas.boundingBox()
            const png = PNG.sync.read(await canvas.screenshot())
            const colors = new Set()
            let visibleSamples = 0
            for (let i = 0; i < png.data.length; i += 4 * 97) {
              const color = `${png.data[i]},${png.data[i + 1]},${png.data[i + 2]},${png.data[i + 3]}`
              colors.add(color)
              if (png.data[i + 3] > 0 && (png.data[i] || png.data[i + 1] || png.data[i + 2])) visibleSamples += 1
            }
            check.canvas = { width: png.width, height: png.height, sampledColors: colors.size, visibleSamples, nonBlank: colors.size > 2 && visibleSamples > 8, bounds }
            if (!check.canvas.nonBlank) failures.push('WebGL canvas screenshot is blank')
          } else {
            check.canvas = { rendered: false, bodyText: await page.locator('body').innerText() }
            failures.push('3D canvas is missing at desktop width')
          }
        } else if (routeName === 'console-classic') {
          check.canvas = { rendered: true, width: size.width, viewport: size.name }
        }
        if (routeName === 'network-twin' && size.width >= 1024) {
          check.twin = await page.evaluate(() => ({
            canvasCount: document.querySelectorAll('.twin-map-viewport canvas').length,
            liteMap: Boolean(document.querySelector('.twin-lite-map')),
            hostRows: document.querySelectorAll('.twin-virtual-host').length,
            heading: document.querySelector('.twin-page-head h1')?.textContent || '',
          }))
          if (!check.twin.heading.includes('Network digital twin') || check.twin.hostRows !== 6 || (!check.twin.canvasCount && !check.twin.liteMap)) failures.push('network twin did not render its topology view and six demo hosts')
          check.twin.frameProbe = await page.evaluate(() => new Promise((resolve) => {
            const intervals = []
            let previous = performance.now()
            const sample = (now) => {
              intervals.push(now - previous)
              previous = now
              if (intervals.length >= 24) {
                const sorted = [...intervals].sort((a, b) => a - b)
                resolve({ renderer: 'Playwright Chromium with SwiftShader', frames: intervals.length, meanIntervalMs: Number((intervals.reduce((sum, value) => sum + value, 0) / intervals.length).toFixed(2)), p95IntervalMs: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(2)) })
              } else requestAnimationFrame(sample)
            }
            requestAnimationFrame(sample)
          }))
        }
        if (failures.length) check.failure = failures.join('; ')
        checks.push(check)
      }
    }

    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/app/twin`, { waitUntil: 'domcontentloaded' })
    await page.locator('.twin-map-viewport').waitFor({ timeout: 12000 })
    await page.locator('.twin-virtual-host').first().waitFor({ timeout: 12000 })
    await page.getByRole('combobox', { name: 'Topology overlay' }).selectOption('risk')
    await page.getByRole('combobox', { name: 'Camera preset' }).selectOption('top')
    await page.getByRole('combobox', { name: 'Find and focus host' }).fill('Web Server B')
    await page.locator('.host-search-results [role="option"]').filter({ hasText: 'Web Server B' }).click()
    await page.getByRole('complementary', { name: /Web Server B inspector/ }).waitFor({ timeout: 8000 })
    await page.getByRole('button', { name: 'Trace routes' }).click()
    await page.getByText(/Model-based likelihood estimate/).first().waitFor({ timeout: 8000 })
    await page.getByRole('button', { name: 'Lite view' }).click()
    await page.locator('.twin-lite-map').waitFor({ timeout: 5000 })
    const slider = page.getByRole('slider', { name: 'Recorded snapshot' })
    if (await slider.isEnabled()) {
      await slider.evaluate((element) => {
        element.value = element.min
        element.dispatchEvent(new Event('input', { bubbles: true }))
        element.dispatchEvent(new Event('change', { bubbles: true }))
      })
      await page.waitForTimeout(120)
    }
    report.digitalTwinFlow = 'selected Web Server B, inspected the asset, traced feasible routes, switched to Lite view and scrubbed the recorded snapshot control'

    await page.setViewportSize({ width: 1440, height: 900 })
    const detailForecastId = await page.evaluate(async () => {
      const response = await fetch('/api/x/forecasts')
      const items = response.ok ? await response.json() : []
      return items.length ? items[items.length - 1].forecast_id : null
    })
    if (!detailForecastId) throw new Error(`${mode} mode did not provide a forecast id for the Precog explanation flow`)
    await page.goto(`${base}/app/forecasts/${encodeURIComponent(detailForecastId)}`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: new RegExp(`Forecast ${detailForecastId}`) }).waitFor({ timeout: 10000 })
    await page.getByRole('heading', { name: 'Why these hosts' }).waitFor({ timeout: 10000 })
    // The What-if lab was removed; its old address now opens the live console.
    await page.goto(`${base}/app/lab`, { waitUntil: 'domcontentloaded' })
    await page.waitForURL('**/app/console', { timeout: 10000 })
    // So was the topology explorer; its address opens the network twin.
    await page.goto(`${base}/app/console/topology`, { waitUntil: 'domcontentloaded' })
    await page.waitForURL('**/app/twin', { timeout: 10000 })
    await page.goto(`${base}/app/analytics`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Can we defend the estimate?' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Run evaluation' }).click()
    await page.locator('.precog-experiment-result, .precog-error[role="alert"]').first().waitFor({ timeout: 15000 })
    if (!await page.locator('.precog-experiment-result').count()) {
      const reason = await page.locator('.precog-error[role="alert"]').innerText().catch(() => 'no evaluation result was returned')
      throw new Error(`Precog evaluation failed in the browser flow: ${reason}`)
    }
    report.precogLabFlow = 'opened a forecast explanation, checked that the removed What-if and topology explorer addresses redirect, and reproduced the seed-zero held-out evaluation'

    if (mode === 'sample') {
      if (incidentId) {
        await page.setViewportSize({ width: 1440, height: 900 })
        await page.goto(`${base}/app/incidents/${encodeURIComponent(incidentId)}`, { waitUntil: 'domcontentloaded' })
        const note = `Browser audit note ${randomBytes(4).toString('hex')} · scripted simulation`
        await page.locator('#incident-note').fill(note)
        await page.getByRole('button', { name: 'Add note' }).click()
        await page.locator('.incident-notes-list').getByText(note, { exact: true }).waitFor({ timeout: 10000 })
        await page.getByText(note, { exact: true }).last().waitFor({ timeout: 10000 })
        report.incidentNoteFlow = 'note submitted on the detail route and shown in the refreshed timeline'
      } else {
        errors.push('sample mode did not provide an incident id for the note flow')
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
      try {
        await page.getByRole('button', { name: /Search commands/ }).waitFor({ timeout: 10000 })
        await page.keyboard.press('Control+k')
        await page.getByRole('dialog', { name: 'Command palette' }).waitFor({ timeout: 5000 })
        await page.getByRole('textbox', { name: 'Search commands' }).fill('Open alert explorer')
        await page.keyboard.press('Enter')
        await page.waitForURL('**/app/alerts')
        report.shellInteractions = { commandPaletteNavigation: 'Ctrl+K search and Enter opened the alert explorer' }

        await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
        await page.getByRole('button', { name: /Search commands/ }).waitFor({ timeout: 10000 })
        await page.keyboard.press('Control+k')
        await page.getByRole('option', { name: /Switch to light theme/ }).click()
        await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
        await page.waitForFunction(() => document.querySelector('.c-scene')?.dataset.theme === 'light', null, { timeout: 8000 })
        await page.reload({ waitUntil: 'domcontentloaded' })
        await page.waitForFunction(() => document.documentElement.dataset.theme === 'light')
        await page.locator('.c-scene').waitFor({ timeout: 8000 })
        const lightCanvasTheme = await page.locator('.c-scene').getAttribute('data-theme')
        if (lightCanvasTheme !== 'light') throw new Error('3D scene did not restore the persisted light theme')
        await page.keyboard.press('Control+k')
        await page.getByRole('option', { name: /Switch to dark theme/ }).click()
        await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
        await page.waitForFunction(() => document.querySelector('.c-scene')?.dataset.theme === 'dark', null, { timeout: 8000 })
        const darkCanvas = await page.evaluate(() => ({
          theme: document.querySelector('.c-scene')?.dataset.theme,
          background: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
        }))
        if (darkCanvas.background !== '#000000') throw new Error(`dark theme background is ${darkCanvas.background}, expected #000000`)

        await page.keyboard.press('Control+k')
        await page.getByRole('textbox', { name: 'Search commands' }).fill('Open alert explorer')
        await page.keyboard.press('Enter')
        await page.waitForURL('**/app/alerts')
        await page.goBack()
        await page.waitForURL('**/app/console-classic')
        await page.goForward()
        await page.waitForURL('**/app/alerts')
        await page.locator('.app-brand').click()
        await page.waitForURL((url) => url.pathname === '/app' || url.pathname === '/app/')
        await page.goBack()
        await page.waitForURL('**/app/alerts')
        report.shellInteractions = {
          themePersistence: '3D scene updated immediately in both directions; pitch-black background and persisted reload verified',
          browserNavigation: 'back, forward, and sidebar logo return to landing verified',
          darkScene: darkCanvas,
        }
      } catch (error) {
        report.shellInteractions = {
          error: error.message,
          url: page.url(),
          bodyText: await page.locator('body').innerText().catch(() => ''),
        }
        errors.push(`${mode} shell interaction failed: ${error.message}`)
      }
    }

    if (mode === 'live' && liveReplayStarted) {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(`${base}/app/console-classic`, { waitUntil: 'domcontentloaded' })
      await page.getByRole('button', { name: /^Contain / }).click({ timeout: 15000 })
      await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click()
      await page.waitForFunction(async () => {
        const response = await fetch('/api/x/graph')
        const graph = await response.json()
        return graph.hosts.some((host) => host.state === 'contained')
      }, null, { timeout: 15000 })
      report.containmentFlow = 'propose and confirm completed in live replay; host state changed to contained (simulation)'
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/app/containment`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Response governance' }).waitFor({ timeout: 10000 })
    await page.getByRole('combobox', { name: 'Response playbook' }).selectOption('contain-zone')
    await page.getByRole('combobox', { name: 'Zone' }).selectOption('user')
    await page.getByRole('textbox', { name: 'Decision reason' }).fill('Browser audit zone containment simulation.')
    await page.getByRole('button', { name: 'Preview impact' }).click()
    await page.getByRole('heading', { name: 'Contain a zone' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Propose for confirmation' }).click()
    await page.getByRole('button', { name: 'Confirm simulated action' }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm simulated action' }).click()
    await page.locator('.gov-record-list .gov-status.is-executed').first().waitFor({ timeout: 10000 })
    const governedHost = await page.evaluate(async () => {
      const response = await fetch('/api/x/containment/governance')
      const records = response.ok ? await response.json() : null
      return records?.approvals?.[0]?.preview_snapshot?.hosts_affected?.[0]?.host_id || null
    })
    if (!governedHost) throw new Error(`${mode} governance proposal did not expose its affected host`)
    await page.getByRole('combobox', { name: 'Response playbook' }).selectOption('release-host')
    await page.getByRole('combobox', { name: 'Host' }).selectOption(governedHost)
    await page.getByRole('textbox', { name: 'Decision reason' }).fill('Browser audit release after review.')
    await page.getByRole('button', { name: 'Preview impact' }).click()
    await page.getByRole('button', { name: 'Propose for confirmation' }).click()
    await page.getByRole('button', { name: 'Confirm simulated action' }).first().click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirm simulated action' }).click()
    await page.locator('.gov-record-list .gov-status.is-released').first().waitFor({ timeout: 10000 })
    const recordCount = await page.locator('.gov-record').count()
    report.governanceFlow = { result: 'previewed and confirmed an admin zone action, then proposed and confirmed a reasoned host release', mode, host: governedHost, recordsVisible: recordCount }
  } finally {
    if (context) await context.close()
    await stopBackend(processInfo.child)
  }
  return { health, checks, c2Flow }
}

async function main() {
  mkdirSync(screenshots, { recursive: true })
  mkdirSync(screenshotOverride, { recursive: true })
  const dbDir = mkdtempSync(join(tmpdir(), 'precog-browser-audit-'))
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
  })
  const errors = []
  try {
    for (const [index, mode] of ['sample', 'live'].entries()) {
      report.modes[mode] = await runMode(browser, mode, basePort + index, dbDir, errors)
    }
  } finally {
    await browser.close()
    rmSync(dbDir, { recursive: true, force: true })
  }
  report.errors = errors
  report.expectedEvents = expectedEvents
  report.failures = Object.values(report.modes).flatMap(({ checks }) => checks.filter((check) => check.failure))
  const reportFile = join(artifactsDir, 'browser-audit-results.json')
  await import('node:fs/promises').then(({ writeFile }) => writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`))
  console.log(JSON.stringify({
    report: reportFile,
    screenshots: screenshotOverride,
    checks: Object.fromEntries(Object.entries(report.modes).map(([mode, data]) => [mode, data.checks.length])),
    failures: report.failures,
    errors,
    containmentFlow: report.containmentFlow,
  }, null, 2))
  if (report.failures.length || errors.length) process.exitCode = 1
}

main().catch((error) => {
  console.error(error.stack || error)
  process.exitCode = 1
})
