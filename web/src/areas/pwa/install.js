// Installing the app (PWA). The browser announces once, early, that it can install; main.jsx loads this file first so the
// announcement is not missed. The rest reads it through useInstall().
import { useSyncExternalStore } from 'react'

let offer = null
let state = 'none' // none | offered | installed
const hearers = new Set()
const set = (next, event = null) => { state = next; offer = event; hearers.forEach((f) => f()) }

export function listen(win) {
  win.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); set('offered', event) })
  win.addEventListener('appinstalled', () => set('installed'))
}

/** How this browser installs the app: running | installed | button | ios | menu | insecure. Pure, for the tests. */
export function installWay({ standalone, secure, offered, installed, agent, touchPoints = 0 }) {
  if (standalone) return 'running'
  if (installed) return 'installed'
  if (!secure) return 'insecure'
  if (offered) return 'button'
  // iPadOS calls itself a Mac, but Macs have no touch screen.
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touchPoints > 1)) return 'ios'
  return 'menu'
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true

export function useInstall() {
  const now = useSyncExternalStore((f) => { hearers.add(f); return () => hearers.delete(f) }, () => state, () => 'none')
  const way = typeof window === 'undefined' ? 'menu' : installWay({
    standalone: isStandalone(), secure: window.isSecureContext, offered: now === 'offered', installed: now === 'installed',
    agent: navigator.userAgent, touchPoints: navigator.maxTouchPoints,
  })
  async function install() {
    const event = offer
    if (!event) return
    event.prompt()
    const { outcome } = await event.userChoice
    set(outcome === 'accepted' ? 'installed' : 'none') // an offer works once
  }
  return { way, install }
}

/** Where the installed app opens: the phone app on a phone, the console on a computer. */
export const startPage = ({ width, coarse }) => (width < (coarse ? 900 : 700) ? '/mobile' : '/console')
