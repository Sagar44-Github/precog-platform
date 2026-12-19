// Tour engine core, kept pure so it is unit-tested: progress storage, popover placement, spotlight geometry,
// tour validation and the shared registry the console uses to hand its scene and action hooks to the overlay.

export const TOUR_KEY = 'precog.range.tours'
export const WELCOME = 'welcome'

const emptyProgress = () => ({ done: [], skipped: [], active: null, presenter: false })

/** Reads progress from storage; anything unreadable is treated as a first visit. */
export function readProgress(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(TOUR_KEY) || 'null')
    if (!raw || typeof raw !== 'object') return emptyProgress()
    const list = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : [])
    const active = raw.active && typeof raw.active.id === 'string' && Number.isInteger(raw.active.index) ? { id: raw.active.id, index: Math.max(0, raw.active.index) } : null
    return { done: list(raw.done), skipped: list(raw.skipped), active, presenter: raw.presenter === true }
  } catch {
    return emptyProgress()
  }
}

export function writeProgress(progress, storage = globalThis.localStorage) {
  try { storage?.setItem(TOUR_KEY, JSON.stringify(progress)) } catch { /* storage is optional */ }
  return progress
}

export const markDone = (p, id) => ({ ...p, done: [...new Set([...p.done, id])], skipped: p.skipped.filter((x) => x !== id), active: null })
export const markSkipped = (p, id) => ({ ...p, skipped: [...new Set([...p.skipped, id])], active: null })
export const markActive = (p, id, index) => ({ ...p, active: { id, index } })
export const resetProgress = (p = emptyProgress()) => ({ ...emptyProgress(), presenter: p.presenter })

/** First visit: the welcome tour starts on its own unless it was finished or skipped before. */
export function shouldAutoStart(p) {
  return !p.active && !p.done.includes(WELCOME) && !p.skipped.includes(WELCOME)
}

/**
 * Where the popover goes: below, above, right or left of the target, the first side that fits, then clamped into
 * the viewport. No target: centred. Returns { top, left, side }.
 */
export function placePopover(target, size, viewport, { gap = 14, margin = 12 } = {}) {
  const { width: vw, height: vh } = viewport
  const { width: w, height: h } = size
  const clampX = (x) => Math.max(margin, Math.min(vw - w - margin, x))
  const clampY = (y) => Math.max(margin, Math.min(vh - h - margin, y))
  if (!target) return { top: clampY((vh - h) / 2), left: clampX((vw - w) / 2), side: 'center' }
  const cx = target.left + target.width / 2
  const cy = target.top + target.height / 2
  const sides = [
    ['bottom', vh - (target.top + target.height) - gap - margin >= h, () => ({ top: target.top + target.height + gap, left: clampX(cx - w / 2) })],
    ['top', target.top - gap - margin >= h, () => ({ top: target.top - gap - h, left: clampX(cx - w / 2) })],
    ['right', vw - (target.left + target.width) - gap - margin >= w, () => ({ top: clampY(cy - h / 2), left: target.left + target.width + gap })],
    ['left', target.left - gap - margin >= w, () => ({ top: clampY(cy - h / 2), left: target.left - gap - w })],
  ]
  for (const [side, fits, at] of sides) if (fits) return { ...at(), side }
  // Nothing fits (a huge target): overlap its lower part rather than leave the screen.
  return { top: clampY(target.top + target.height - h - gap), left: clampX(cx - w / 2), side: 'inside' }
}

/** The spotlight hole: the target padded, kept on screen. */
export function spotlightRect(target, viewport, pad = 8) {
  if (!target) return null
  const left = Math.max(0, target.left - pad)
  const top = Math.max(0, target.top - pad)
  const right = Math.min(viewport.width, target.left + target.width + pad)
  const bottom = Math.min(viewport.height, target.top + target.height + pad)
  if (right <= left || bottom <= top) return null
  return { left, top, width: right - left, height: bottom - top }
}

/**
 * What the spotlight shows on a step: the step's own target when it is on screen; otherwise the first of its
 * `fallback` targets that is (each with the note that says what to do), so a step never shows an empty spotlight;
 * otherwise nothing, with the step's `missing` note. `find(target)` returns an on-screen rectangle or null.
 */
export function pickSpot(step, find) {
  const own = step?.target ? find(step.target) : null
  if (own) return { rect: own, note: null, fallback: false }
  for (const option of step?.fallback || []) {
    const rect = option?.target ? find(option.target) : null
    if (rect) return { rect, note: option.note || null, fallback: true }
  }
  return { rect: null, note: null, fallback: false }
}

/** Reading time for presenter mode: about three words a second, at least five seconds. */
export function readingMs(text = '') {
  return Math.max(5000, Math.round((String(text).split(/\s+/).filter(Boolean).length / 3) * 1000))
}

/** Checks a tour definition; returns a list of problems (empty when fine). */
export function validateTour(tour) {
  const problems = []
  if (!tour?.id || !tour.title || !Array.isArray(tour.steps) || !tour.steps.length) return ['tour needs id, title and steps']
  const words = tour.steps.map((s) => `${s.title} ${s.text}`).join(' ')
  if (!/simulat/i.test(words)) problems.push(`${tour.id}: never says it is a simulation`)
  tour.steps.forEach((s, i) => {
    const at = `${tour.id}#${i}`
    if (!s.title || !s.text) problems.push(`${at}: title and text required`)
    if (/!/.test(`${s.title}${s.text}`)) problems.push(`${at}: exclamation mark`)
    if (!['read', 'do'].includes(s.kind || 'read')) problems.push(`${at}: kind must be read or do`)
    if (s.kind === 'do' && (typeof s.waitFor !== 'function' || typeof s.doIt !== 'function')) problems.push(`${at}: a do step needs waitFor and doIt`)
    // A target that can be absent (it has a `missing` note) needs a fallback, so the spotlight is never empty.
    if (s.missing && !(Array.isArray(s.fallback) && s.fallback.length && s.fallback.every((f) => f?.target && f?.note))) problems.push(`${at}: a step that can be missing needs fallback targets with notes`)
  })
  return problems
}

// ---- registry: the console registers hooks; the overlay and the Tours menu talk through it ----
const listeners = new Set()
const state = { hooks: null, request: null }

export const tourRegistry = {
  /** The console's scene and action hooks (null when the console is not mounted). */
  get hooks() { return state.hooks },
  setHooks(hooks) { state.hooks = hooks; emit() },
  clearHooks(hooks) { if (state.hooks === hooks) { state.hooks = null; emit() } },
  /** Asks the overlay to start a tour (from the Tours menu or a link). */
  start(id) { state.request = { id, at: Date.now() }; emit() },
  takeRequest() { const r = state.request; state.request = null; return r },
  /** Progress changed (a tour finished, was skipped or reset): menus re-read it. */
  changed() { emit() },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
}
function emit() { for (const fn of [...listeners]) { try { fn() } catch { /* a listener must not break others */ } } }
