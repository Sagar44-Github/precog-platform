// The decisions of the push-notification code as plain functions (owner: VIZ), so they can be tested without a browser.

/** The status the rest of the app sees: not_built | unsupported | prompt | enabled | denied. */
export function decidePushStatus({ supported, configured, permission, registered }) {
  if (!supported || !configured) return 'unsupported'
  if (permission === 'denied') return 'denied'
  if (permission === 'granted' && registered) return 'enabled'
  return 'prompt'
}

export function isPushSupported(win) {
  return Boolean(win && 'Notification' in win && win.navigator && 'serviceWorker' in win.navigator && 'PushManager' in win)
}
