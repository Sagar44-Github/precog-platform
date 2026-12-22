// The scene theme: every theme-dependent rendering choice in one object, built from CSS tokens (src/shared/theme.css).
// Dark keeps the glow look (additive light, bloom, emissive hosts). Light uses ordinary blending, no bloom, matte
// darker hosts with dark outlines, soft shadows and a light ground, so the scene reads on a white page.
// Colour meanings never change: red = happened, violet = predicted, teal = defender. Shapes and labels also carry
// the state, so colour is never the only cue.
import * as THREE from 'three'

export const SCENE_TOKENS = {
  glow: '--range-glow',
  fog: '--range-fog-scale',
  exposure: '--range-exposure',
}

/** Reads the numeric scene tokens. Missing or bad values fall back to the dark defaults. */
export function readSceneNumbers(root = document.documentElement) {
  const style = getComputedStyle(root)
  const out = {}
  for (const [key, token] of Object.entries(SCENE_TOKENS)) {
    const n = Number.parseFloat(style.getPropertyValue(token))
    if (Number.isFinite(n)) out[key] = n
  }
  return out
}

/** Pure: builds the scene theme from parsed colours and numeric tokens. */
export function sceneTheme(colors, numbers = {}) {
  const glow = (numbers.glow ?? (colors.light ? 0 : 1)) >= 0.5
  const exposure = numbers.exposure ?? (glow ? 1.05 : 1)
  const fogScale = numbers.fog ?? (glow ? 1 : 0.35)
  if (glow) {
    return {
      glow, exposure, fogScale,
      toneMapping: THREE.ACESFilmicToneMapping,
      blending: THREE.AdditiveBlending,
      bloom: true,
      environment: 0.55,
      hemisphere: 1.35, key: 3, rim: 0.9,
      host: { metalness: 0.32, roughness: 0.42, emissive: 0.14, envMapIntensity: 0.9 },
      model: { glow: 1.15, fill: 0.03, glass: 0.1 },
      gain: { compromised: 1.6, contained: 0.9, shadowed: 1.1, halo: 1.4, edge: 1.1, wire: 1, infraEmissive: 0.8 },
      selected: (base) => base.multiplyScalar(1.9),
      hover: (base) => base.multiplyScalar(1.45),
      district: { body: 0.16, zone: 0.022 },
      outline: null,
      shadowOpacity: 0.38,
      vignette: 0.9,
      conduitIntensity: 0.62,
      reflect: 0.22,
    }
  }
  const accent = colors.conduit
  return {
    glow, exposure, fogScale,
    toneMapping: THREE.NeutralToneMapping,
    blending: THREE.NormalBlending,
    bloom: false,
    environment: 0.2,
    hemisphere: 1.1, key: 1.6, rim: 0.25,
    host: { metalness: 0.08, roughness: 0.62, emissive: 0, envMapIntensity: 0.5 },
    model: { glow: 0.55, fill: 0.02, glass: 0.16 },
    gain: { compromised: 1, contained: 1, shadowed: 1, halo: 1, edge: 1, wire: 1, infraEmissive: 0.2 },
    selected: (base) => base.lerp(accent, 0.6),
    hover: (base) => base.lerp(accent, 0.3),
    district: { body: 0.08, zone: 0.14 },
    outline: colors.outline || new THREE.Color(0.06, 0.08, 0.11),
    shadowOpacity: 0.2,
    vignette: 0.3,
    conduitIntensity: 0.7,
    reflect: 0.12,
  }
}

// Shader factories (engine/shaders.js, world/effects.js, world/auditRibbon.js) ask for the glow blending here, so
// one switch moves every additive effect to normal blending in the light theme. Set by World before it builds.
let glowBlendingMode = THREE.AdditiveBlending
export function setGlowBlending(mode) { glowBlendingMode = mode }
export function glowBlending() { return glowBlendingMode }
