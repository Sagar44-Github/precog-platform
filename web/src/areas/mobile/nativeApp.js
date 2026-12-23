// The Android app (android/) shows these pages and adds what a web page cannot do on a classroom network: asking for the
// fingerprint. It offers one channel, window.precogAndroid, to pages of its own server only. In a browser it is absent.
const WAIT_MS = 90000
let last = 0

export const inAndroidApp = () => typeof window !== 'undefined' && Boolean(window.precogAndroid?.postMessage)

/** Resolves true when the person confirmed (or when the phone has no screen lock to ask for), false when they did not. */
export function confirmWithFingerprint(title, text, app = typeof window === 'undefined' ? null : window.precogAndroid, wait = WAIT_MS) {
  if (!app?.postMessage) return Promise.resolve(true)
  const id = `confirm-${Date.now()}-${last += 1}`
  return new Promise((resolve) => {
    const finish = (ok) => { clearTimeout(timer); app.removeEventListener('message', hear); resolve(ok) }
    const hear = (event) => {
      let answer
      try { answer = JSON.parse(event.data) } catch { return }
      if (answer.id === id) finish(answer.result === 'confirmed' || answer.result === 'not_set_up')
    }
    const timer = setTimeout(() => finish(false), wait)
    app.addEventListener('message', hear)
    app.postMessage(JSON.stringify({ type: 'confirm', id, title, text }))
  })
}
