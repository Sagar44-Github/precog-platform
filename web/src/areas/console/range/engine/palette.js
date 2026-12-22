// Reads the range palette from CSS custom properties (src/shared/theme.css). No colour literals live in JS.
import { Color, SRGBColorSpace } from 'three'
import { readSceneNumbers, sceneTheme } from './sceneTheme.js'

export const PALETTE_TOKENS = {
  happened: '--range-happened',
  predicted: '--range-predicted',
  defended: '--range-defended',
  shadow: '--range-shadow',
  detected: '--range-detected',
  encrypted: '--range-encrypted',
  skyTop: '--range-sky-top',
  skyHorizon: '--range-sky-horizon',
  ground: '--range-ground',
  grid: '--range-grid',
  conduit: '--range-conduit',
  hostBody: '--range-host-body',
  hostTrim: '--range-host-trim',
  hostDark: '--range-host-dark',
  hostPaper: '--range-host-paper',
  screen: '--range-screen',
  floor: '--range-floor',
  slab: '--range-slab',
  brick: '--range-brick',
  hazard: '--range-hazard',
  plant: '--range-plant',
  glass: '--range-glass',
  label: '--range-label',
  outline: '--range-outline',
  muted: '--text-muted',
  zone_campus: '--range-zone-campus',
  zone_dmz: '--range-zone-dmz',
  zone_servers: '--range-zone-servers',
  zone_datacenter: '--range-zone-datacenter',
  zone_iot: '--range-zone-iot',
  zone_core: '--range-zone-core',
  zone_edge: '--range-zone-edge',
}

/** Resolves every token to a computed rgb() string using a probe element (handles var() chains and hsl()). */
export function readPaletteStrings(root = document.documentElement) {
  const probe = document.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.position = 'absolute'
  probe.style.visibility = 'hidden'
  root.append(probe)
  try {
    const out = {}
    for (const [key, token] of Object.entries(PALETTE_TOKENS)) {
      probe.style.color = ''
      probe.style.color = `var(${token})`
      const value = getComputedStyle(probe).color
      if (!value) throw new Error(`Design token ${token} is missing.`)
      out[key] = value
    }
    return out
  } finally {
    probe.remove()
  }
}

/** Parses a computed colour string ("r, g, b[, a]" in any functional notation) into a linear THREE.Color. */
export function parseComputed(value) {
  const nums = String(value).match(/-?[\d.]+/g)
  if (!nums || nums.length < 3) throw new Error(`Cannot read colour ${value}`)
  const [r, g, b] = nums.slice(0, 3).map(Number)
  const scale = r > 1 || g > 1 || b > 1 || !String(value).includes('srgb') ? 255 : 1
  return new Color().setRGB(r / scale, g / scale, b / scale, SRGBColorSpace)
}

export function toColors(strings, light = false) {
  const colors = { light }
  for (const [key, value] of Object.entries(strings)) colors[key] = parseComputed(value)
  return colors
}

export function readPalette() {
  const light = document.documentElement.getAttribute('data-theme') === 'light'
  const colors = toColors(readPaletteStrings(), light)
  colors.scene = sceneTheme(colors, readSceneNumbers())
  return colors
}
