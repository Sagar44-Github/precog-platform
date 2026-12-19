// The live console's visual system (tokens.css) and the rules range.css must keep: five type sizes, two weights,
// two radii, one shadow, sentence case, no gradients or blur, every colour through a token, 16 and 20 px icons.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const tokens = strip(readFileSync(join(here, 'tokens.css'), 'utf8'))
const range = strip(readFileSync(join(here, 'range.css'), 'utf8'))
/** Declarations of the stylesheet as [selector, property, value]; the 2D map's SVG user units are left out. */
function declarations(css) {
  const out = []
  for (const block of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = block[1].trim()
    if (/(^|,|\s)\.(rng-lite|lite-)/.test(selector) || selector.startsWith('@')) continue
    for (const d of block[2].split(';')) {
      const i = d.indexOf(':')
      if (i > 0) out.push([selector, d.slice(0, i).trim(), d.slice(i + 1).trim()])
    }
  }
  return out
}
const decls = declarations(range)

test('the token set: three surfaces, three text levels, five sizes, two weights, two radii', () => {
  const names = [...tokens.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1])
  for (const n of ['--ui-sunken', '--ui-surface', '--ui-raised', '--ui-text', '--ui-text-2', '--ui-text-3', '--ui-border', '--ui-border-strong', '--ui-accent', '--ui-red', '--ui-violet', '--ui-teal', '--ui-font', '--ui-mono', '--ui-shadow', '--ui-focus']) assert.ok(names.includes(n), n)
  assert.equal(names.filter((n) => /^--fs-\d$/.test(n)).length, 5)
  assert.equal(names.filter((n) => /^--fw-\d$/.test(n)).length, 2)
  assert.equal(names.filter((n) => /^--r-/.test(n)).length, 2)
  assert.deepEqual(names.filter((n) => /^--icon-/.test(n)), ['--icon-1', '--icon-2'])
  assert.match(tokens, /--icon-1: 16px;[\s\S]*--icon-2: 20px;/)
  assert.match(tokens, /--sp-1: 4px;[\s\S]*--sp-2: 8px;[\s\S]*--sp-3: 12px;[\s\S]*--sp-4: 16px;/)
})

test('range.css sizes text only with the type scale and weights only with the two weights', () => {
  for (const [sel, prop, value] of decls) {
    if (prop === 'font-size') assert.match(value, /^(var\(--fs-[1-5]\)|inherit|0\.92em)$/, `${sel} font-size ${value}`)
    if (prop === 'font') assert.doesNotMatch(value.replace(/var\(--[a-z0-9-]+\)/g, ''), /\d+(\.\d+)?px|\b[1-9]00\b|650/, `${sel} font ${value}`)
    if (prop === 'font-weight') assert.match(value, /^var\(--fw-[12]\)$/, `${sel} font-weight ${value}`)
  }
})

test('range.css: sentence case, two radii, one shadow, no gradients, blur or loose colours', () => {
  for (const [sel, prop, value] of decls) {
    const where = `${sel} ${prop}: ${value}`
    if (prop === 'text-transform') assert.ok(value === 'none' || (value === 'uppercase' && /::first-letter/.test(sel)), where)
    if (prop === 'letter-spacing') assert.match(value, /^(0|-0\.01em|0\.04em)$/, where)
    if (prop === 'border-radius') assert.match(value, /^(var\(--r-(sm|md)\)|50%|0|1px|2px)$/, where)
    if (prop === 'box-shadow') assert.ok(value === 'var(--ui-shadow)' || value === 'none' || /^inset /.test(value) || /^0 0 0 1px /.test(value), where)
    assert.doesNotMatch(value, /gradient\(/, where)
    assert.notEqual(prop, 'backdrop-filter', where)
    assert.doesNotMatch(value, /\b(hsla?|rgba?|oklch)\(/, where)
  }
})

test('console icons are 16 or 20 px', () => {
  const files = ['', 'hud', 'labs'].flatMap((sub) => readdirSync(join(here, sub)).filter((f) => f.endsWith('.jsx') && !f.includes('.test.')).map((f) => join(here, sub, f)))
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(/<Glyph [^>]*size=\{(\d+)\}/g)) assert.ok(['16', '20'].includes(m[1]), `${file}: Glyph size ${m[1]}`)
  }
})
