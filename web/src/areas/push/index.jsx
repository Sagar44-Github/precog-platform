import { useCallback, useEffect, useState } from 'react'
import { api } from '../../shared/api.js'
import { fromB64 } from '../pwa/base64.js'
import { decidePushStatus, isPushSupported } from './pushLogic.js'

// Notifications in the browser (owner: VIZ). The phone's screens call usePushRegistration() and read { status, enable }.
//   status: 'unsupported' | 'prompt' | 'enabled' | 'denied'
// The standard Web Push: the server has its own key (addons/phone/web_push.py), so no account with anyone is needed.

const KEY = 'precog-push-registered'
const remembered = () => { try { return window.localStorage.getItem(KEY) === 'yes' } catch (e) { return false } }
const remember = (on) => { try { if (on) window.localStorage.setItem(KEY, 'yes'); else window.localStorage.removeItem(KEY) } catch (e) { /* storage may be blocked */ } }

const LIMIT_MS = 30000
/** The browser may wait for its push service without end (a closed network, for example). */
const limited = (work) => Promise.race([work, new Promise((_, fail) => { setTimeout(() => fail(new Error('no answer')), LIMIT_MS) })])

/** Gives this phone's push address to the server. Safe to repeat: a hosted server forgets it whenever it slept. */
async function register() {
  const key = fromB64((await api.pushStatus()).public_key)
  const { pushManager } = await navigator.serviceWorker.ready
  let subscription
  try {
    subscription = await limited(pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  } catch (error) {
    // Subscribed earlier with another server's key: start again with this one.
    const old = await pushManager.getSubscription()
    if (!old) throw error
    await old.unsubscribe()
    subscription = await limited(pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }))
  }
  const { endpoint, keys } = subscription.toJSON()
  return api.pushSubscribe({ endpoint, keys })
}

export function usePushRegistration() {
  const [status, setStatus] = useState('unsupported')
  const [message, setMessage] = useState('')
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    const next = decidePushStatus({ supported: isPushSupported(window), configured: window.isSecureContext,
                                    permission: typeof Notification === 'undefined' ? 'default' : Notification.permission, registered: remembered() })
    setStatus(next)
    if (next === 'enabled') register().catch(() => {}) // offline, or signed out: the next visit tries again
  }, [])

  const enable = useCallback(async () => {
    setMessage('')
    setWaiting(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== 'granted') { setStatus(decidePushStatus({ supported: true, configured: true, permission, registered: false })); return }
      const { delivered } = await register()
      remember(true)
      setStatus('enabled')
      if (!delivered) setMessage('They are on, but the first message could not be delivered. Check the connection.')
    } catch (error) {
      setStatus('prompt') // something failed: let the person try again
      setMessage('The browser\u2019s push service did not answer. Check the connection and try again.')
    } finally { setWaiting(false) }
  }, [])

  const disable = useCallback(async () => {
    const { pushManager } = await navigator.serviceWorker.ready
    const old = await pushManager.getSubscription()
    if (old) { await api.pushUnsubscribe(old.endpoint).catch(() => {}); await old.unsubscribe() }
    remember(false)
    setStatus('prompt')
  }, [])

  return { status, message, waiting, enable, disable }
}
