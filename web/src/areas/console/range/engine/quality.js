// Quality presets and the automatic downgrade rule. Pure logic so it can be unit tested.
// No preset turns on the cinematic effects (vignette, chromatic aberration, heat distortion): they are separate
// switches under Graphics > Effects, off by default (see DEFAULT_EFFECTS).

export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra']

/** Cinematic post effects: off unless the user turns them on in the Graphics tab. */
export const DEFAULT_EFFECTS = Object.freeze({ vignette: false, chromatic: false, heat: false })

/** Bloom: a low resting strength, raised briefly by events (compromise, shadow, cut, outcome). */
export const BLOOM = Object.freeze({ strength: 0.32, threshold: 0.74, eventBoost: 0.6 })

export const QUALITY_PRESETS = {
  low: { label: 'Low', pixelRatio: 0.75, shadows: false, shadowMapSize: 512, ssao: false, bloom: false, dof: false, antialias: 'none', reflections: false, particles: 400, labels: 'selected', lodNear: 26, heat: false, chromatic: false },
  medium: { label: 'Medium', pixelRatio: 1, shadows: true, shadowMapSize: 1024, ssao: false, bloom: true, dof: false, antialias: 'msaa', samples: 4, reflections: false, particles: 1200, labels: 'important', lodNear: 50, heat: false, chromatic: false },
  high: { label: 'High', pixelRatio: 1.25, shadows: true, shadowMapSize: 2048, ssao: true, bloom: true, dof: false, antialias: 'msaa', samples: 4, reflections: true, particles: 2400, labels: 'important', lodNear: 78, heat: false, chromatic: false },
  ultra: { label: 'Ultra', pixelRatio: 2, shadows: true, shadowMapSize: 4096, ssao: true, bloom: true, dof: true, antialias: 'taa', reflections: true, particles: 6000, labels: 'all', lodNear: 130, heat: false, chromatic: false },
}

export function presetFor(level, devicePixelRatio = 1) {
  const preset = QUALITY_PRESETS[level] || QUALITY_PRESETS.medium
  return { level: QUALITY_PRESETS[level] ? level : 'medium', ...preset, pixelRatio: Math.min(preset.pixelRatio, Math.max(devicePixelRatio, 0.5)) }
}

/** Picks a starting level from what the GPU and screen report. */
export function initialQuality({ webgl2 = true, maxTextureSize = 4096, cores = 4, mobile = false, reducedMotion = false } = {}) {
  if (!webgl2) return 'low'
  if (mobile || cores <= 2 || maxTextureSize < 4096) return 'low'
  if (reducedMotion || cores <= 4) return 'medium'
  return 'high'
}

/**
 * Auto quality: keeps a window of frame times. When the average falls under minFps for `holdSeconds`,
 * it asks for one level lower (never below low). It never raises the level by itself: the user does that.
 * Returns a new state object; `change` is the level to switch to, or null.
 */
export function createAutoQuality({ minFps = 30, holdSeconds = 2, windowSize = 90 } = {}) {
  return { minFps, holdSeconds, windowSize, frames: [], lowFor: 0, cooldown: 0, downgrades: 0 }
}

export function stepAutoQuality(state, level, frameMs, enabled = true) {
  const frames = state.frames.concat([Math.max(0.1, frameMs)]).slice(-state.windowSize)
  const avgMs = frames.reduce((s, v) => s + v, 0) / frames.length
  const fps = 1000 / avgMs
  const dt = frameMs / 1000
  const cooldown = Math.max(0, state.cooldown - dt)
  let lowFor = frames.length >= Math.min(30, state.windowSize) && fps < state.minFps ? state.lowFor + dt : 0
  let change = null
  let downgrades = state.downgrades
  const index = QUALITY_ORDER.indexOf(level)
  if (enabled && cooldown === 0 && lowFor >= state.holdSeconds && index > 0) {
    change = QUALITY_ORDER[index - 1]
    lowFor = 0
    downgrades += 1
    return { next: { ...state, frames: [], lowFor, cooldown: 3, downgrades }, change, fps }
  }
  return { next: { ...state, frames, lowFor, cooldown, downgrades }, change, fps }
}

/** Frame statistics for the Graphics Inspector graph. */
export function frameStats(frames) {
  if (!frames.length) return { fps: 0, avgMs: 0, minFps: 0, p95Ms: 0 }
  const sorted = [...frames].sort((a, b) => a - b)
  const avgMs = frames.reduce((s, v) => s + v, 0) / frames.length
  const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
  return { fps: 1000 / avgMs, avgMs, minFps: 1000 / sorted[sorted.length - 1], p95Ms }
}
