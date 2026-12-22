// Light-theme root-cause experiment (docs/ux/ROOT_CAUSES.md). Switches one suspect off at a time on the live
// engine (through the read-only __precogRange.internals() test hook) and measures node-versus-background contrast.
//   node scripts/ux-diagnose.mjs        prints a table and writes docs/ux/diagnosis.json
import { chromium } from './browser.mjs'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GL_ARGS, login, measure, openConsole, startBackend, waitForBackend } from './ux-audit.mjs'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const EXPERIMENTS = {
  baseline: '',
  'fog off': 'engine.scene.fog = null',
  'tone mapping off': 'engine.renderer.toneMapping = 0; engine.renderer.toneMappingExposure = 1',
  'host emissive off': "world.root.traverse((o) => { if (o.isMesh && o.material && o.material.emissive && /^hosts-|^host-|^infra/.test(o.name || '')) o.material.emissive.setScalar(0) })",
  'env map off': 'engine.scene.environmentIntensity = 0',
  'metalness 0': "world.root.traverse((o) => { if (o.isMesh && o.material && 'metalness' in o.material) o.material.metalness = 0 })",
  'bloom off': 'if (engine.passes.bloom) engine.passes.bloom.enabled = false',
  'lights halved': 'world.ambient.intensity *= 0.5; world.keyLight.intensity *= 0.5',
  'additive -> normal': "world.root.traverse((o) => { if (o.material && o.material.blending === 2) { o.material.blending = 1; o.material.needsUpdate = true } })",
}

const proc = startBackend(mkdtempSync(join(tmpdir(), 'precog-uxdiag-')))
const browser = await chromium.launch({ headless: true, args: GL_ARGS })
const rows = []
try {
  await waitForBackend(proc)
  for (const quality of ['low', 'medium']) {
    let combined = []
    for (const [name, code] of [...Object.entries(EXPERIMENTS), ['all of the above', '__ALL__']]) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
      await context.addInitScript(() => { try { localStorage.setItem('precog-color-theme', 'light') } catch { /* ignore */ } })
      const page = await context.newPage()
      await login(page)
      await openConsole(page, `?preset=demo-6&mode=sandbox&seed=1337&quality=${quality}&autoquality=0`)
      const body = code === '__ALL__' ? combined.join(';') : code
      if (code && code !== '__ALL__') combined.push(code)
      if (body) await page.evaluate(`(() => { const { engine, world } = window.__precogRange.internals(); ${body} })()`)
      await page.waitForTimeout(600)
      const m = await measure(page)
      rows.push({ quality, experiment: name, min: m.minNodeContrast, median: m.medianNodeContrast, background: m.background })
      console.log(`${quality.padEnd(7)} ${name.padEnd(20)} min ${m.minNodeContrast}  median ${m.medianNodeContrast}  bg ${m.background}`)
      await context.close()
    }
  }
} finally {
  await browser.close()
  proc.child.kill()
  writeFileSync(join(repoRoot, 'docs/ux/diagnosis.json'), JSON.stringify(rows, null, 2))
}
