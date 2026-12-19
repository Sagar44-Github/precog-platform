// Focus view: the 3D console alone, full screen, for a projector. Pure state logic (reducer and preference storage)
// so it can be unit tested; RangeApp.jsx wires it to the Fullscreen API, the keyboard and the pointer.
//
// on          Focus view is showing (the app shell's sidebar, header and strips are hidden).
// fullscreen  The browser granted document-level fullscreen. When it is false Focus view still fills the window
//             (graceful fallback: no Fullscreen API, a refused request, or an embedded page).
// controls    The floating control bar is showing. It fades after a few idle seconds unless alwaysShow is set.
// inspector   The right-hand inspector is open. It starts folded every time Focus view opens; a tab, a lab or a
//             tour step opens it.
// timeline    The event timeline is open.

export const FOCUS_IDLE_MS = 3000
export const FOCUS_STORE_KEY = 'precog.range.focus'

/** Preferences that persist between visits. Focus view itself never turns on by itself at load. */
export const DEFAULT_FOCUS_PREFS = Object.freeze({ alwaysShow: false, timeline: true })

export function initialFocus(prefs = DEFAULT_FOCUS_PREFS) {
  return { on: false, fullscreen: false, controls: true, inspector: false, ...pickPrefs(prefs) }
}

function pickPrefs(p = {}) {
  return {
    alwaysShow: typeof p.alwaysShow === 'boolean' ? p.alwaysShow : DEFAULT_FOCUS_PREFS.alwaysShow,
    timeline: typeof p.timeline === 'boolean' ? p.timeline : DEFAULT_FOCUS_PREFS.timeline,
  }
}

/** The part of the state that is saved. */
export function focusPrefs(state) {
  return pickPrefs(state)
}

/**
 * Actions:
 *   enter / exit / toggle              user asked (button, Shift+F)
 *   escape                             Esc key while Focus view is on
 *   fullscreen { active }              fullscreenchange (also Esc or F11 handled by the browser); and the result of
 *                                      the request (active false when it was refused)
 *   activity / idle                    pointer or key activity, and the idle timer
 *   alwaysShow { value }, inspector { value? }, timeline { value? }
 */
export function focusReducer(state, action) {
  switch (action.type) {
    case 'enter':
      return state.on ? state : { ...state, on: true, controls: true, inspector: false }
    case 'exit':
      return state.on ? { ...state, on: false, fullscreen: false, controls: true } : state
    case 'toggle':
      return focusReducer(state, { type: state.on ? 'exit' : 'enter' })
    case 'escape':
      return focusReducer(state, { type: 'exit' })
    case 'fullscreen': {
      const active = Boolean(action.active)
      // Leaving browser fullscreen (Esc, F11, the browser's own button) leaves Focus view too. A request that was
      // refused (active false while fullscreen was never granted) keeps the in-window Focus view.
      if (!active && state.fullscreen) return { ...state, on: false, fullscreen: false, controls: true }
      if (active && !state.on) return state
      return { ...state, fullscreen: active && state.on }
    }
    case 'activity':
      return state.controls ? state : { ...state, controls: true }
    case 'idle':
      return !state.on || state.alwaysShow || !state.controls ? state : { ...state, controls: false }
    case 'alwaysShow':
      return { ...state, alwaysShow: Boolean(action.value), controls: true }
    case 'inspector':
      return { ...state, inspector: action.value === undefined ? !state.inspector : Boolean(action.value) }
    case 'timeline':
      return { ...state, timeline: action.value === undefined ? !state.timeline : Boolean(action.value) }
    default:
      return state
  }
}

/** Reads the saved preferences; any storage error (private mode, quota, bad JSON) gives the defaults. */
export function readFocusPrefs(storage) {
  try {
    const raw = storage?.getItem(FOCUS_STORE_KEY)
    return raw ? pickPrefs(JSON.parse(raw)) : { ...DEFAULT_FOCUS_PREFS }
  } catch {
    return { ...DEFAULT_FOCUS_PREFS }
  }
}

/** Saves the preferences; storage errors are ignored. Returns true when it was written. */
export function writeFocusPrefs(storage, state) {
  try {
    storage?.setItem(FOCUS_STORE_KEY, JSON.stringify(focusPrefs(state)))
    return Boolean(storage)
  } catch {
    return false
  }
}
