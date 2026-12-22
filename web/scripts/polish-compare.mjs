// Compares docs/polish/before-metrics.json with after-metrics.json (both from polish-shots.mjs) and prints Markdown
// tables for docs/polish/POLISH_REPORT.md: the busy-ness counts per state (dark, 1366x768) and the ranges over every
// capture, plus the scene numbers. Usage: node scripts/polish-compare.mjs [before.json] [after.json]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const read = (p) => JSON.parse(readFileSync(resolve(repoRoot, p), 'utf8'))
const before = read(process.argv[2] || 'docs/polish/before-metrics.json')
const after = read(process.argv[3] || 'docs/polish/after-metrics.json')
const KEYS = ['colours', 'hues', 'fontSizes', 'fontWeights', 'fontFamilies', 'radii', 'iconSizes', 'borders', 'boxes', 'shadows', 'gradients', 'backdropBlur', 'capsLabels', 'letterSpaced', 'badges', 'animated', 'controls', 'panels', 'sceneLabels']
const key = (r) => `${r.theme}|${r.viewport}|${r.state}`
const index = (runs) => new Map(runs.map((r) => [key(r), r]))
const b = index(before.runs)
const a = index(after.runs)
const pairs = [...a.keys()].filter((k) => b.has(k)).map((k) => [b.get(k), a.get(k)])

function range(runs, pick) {
  const v = runs.map(pick).filter((x) => typeof x === 'number')
  return v.length ? (Math.min(...v) === Math.max(...v) ? String(Math.min(...v)) : `${Math.min(...v)}–${Math.max(...v)}`) : '—'
}

const lines = []
lines.push('| Measure | Before (all captures) | After (all captures) |', '|---|---|---|')
for (const k of KEYS) lines.push(`| ${k} | ${range(pairs.map(([x]) => x), (r) => r.dom[k])} | ${range(pairs.map(([, y]) => y), (r) => r.dom[k])} |`)
lines.push('', `Captures compared: ${pairs.length} (same theme, size and state). Console errors: before ${before.consoleErrors.length}, after ${after.consoleErrors.length}.`, '')

lines.push('| State (dark, 1366×768) | Colours | Font sizes | Weights | Bordered | Boxes | Caps labels | Badges | Controls | Scene labels |', '|---|---|---|---|---|---|---|---|---|---|')
for (const [x, y] of pairs.filter(([r]) => r.theme === 'dark' && r.viewport === '1366x768')) {
  const c = (k) => `${x.dom[k]} → ${y.dom[k]}`
  lines.push(`| ${x.state} | ${c('colours')} | ${c('fontSizes')} | ${c('fontWeights')} | ${c('borders')} | ${c('boxes')} | ${c('capsLabels')} | ${c('badges')} | ${c('controls')} | ${c('sceneLabels')} |`)
}
lines.push('')
lines.push('| State (theme, 1366×768) | Passes before → after | Bloom | Vignette | Aberration | Draw calls | FPS (capture) |', '|---|---|---|---|---|---|---|')
for (const [x, y] of pairs.filter(([r]) => r.viewport === '1366x768' && ['network-idle', 'mid-attack'].includes(r.state))) {
  const s = (r) => r.scene || {}
  lines.push(`| ${x.state} (${x.theme}) | ${(s(x).passes || []).join('+')} → ${(s(y).passes || []).join('+')} | ${s(x).bloomStrength} → ${s(y).bloomStrength} | ${s(x).vignette} → ${s(y).vignette} | ${s(x).aberration} → ${s(y).aberration} | ${s(x).calls} → ${s(y).calls} | ${s(x).fps} → ${s(y).fps} |`)
}
const focus = after.runs.filter((r) => r.state === 'focus')
if (focus.length) {
  lines.push('', '| Focus view capture | Sidebar shown | Controls | Bordered | Scene labels | FPS |', '|---|---|---|---|---|---|')
  for (const r of focus) lines.push(`| ${r.theme} ${r.viewport} | ${r.dom.sidebar ? 'yes' : 'no'} | ${r.dom.controls} | ${r.dom.borders} | ${r.dom.sceneLabels} | ${r.scene?.fps ?? '—'} |`)
}
console.log(lines.join('\n'))
