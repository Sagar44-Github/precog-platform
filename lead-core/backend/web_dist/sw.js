// Service worker for the Precog web app (owner: LEAD-CORE).
// It makes the app installable, opens the phone app without a connection, and shows the notifications.
// Answers of the server (/api/...) are never kept here, so data is never silently out of date: the phone app keeps its last
// screen itself and says how old it is. VIZ's notification code lives in /app/push/push-sw.js and is loaded below.
try {
  importScripts('/app/push/push-sw.js')
} catch (error) {
  // The push file is optional. The app works without it.
}

// The build writes { version, files } here: the page and every file the phone app needs (web/vite.config.js).
const OFFLINE = {"version":"3541fe062fb3","files":["/app/","/app/manifest.webmanifest","/app/icons/icon-192.png","/app/brand/project-logo-dark.svg","/app/brand/project-logo-light.svg","/app/fonts/GeistSans.woff2","/app/fonts/GeistMono.woff2","/app/assets/index-CAmZVwfC.js","/app/assets/index-OVRQF7sT.css","/app/assets/JoinPage-BObqDM2E.js","/app/assets/classgame-DhI46ihh.js","/app/assets/classgame-9xp4GaXf.css","/app/assets/mobile-BBi4eL82.js","/app/assets/mobile-Dlwrb7Np.css","/app/assets/tokens-B41vok8-.css","/app/assets/usePolling-C-tVVkrH.js","/app/assets/why-Bdl0msKe.js","/app/assets/why-VBop-2Jx.css","/app/assets/LiteMap-aYJALjoi.js","/app/assets/range-DEJbuR1c.js","/app/assets/range-o22KHsvc.css","/app/assets/scale-Rp-UkJ-t.js","/app/assets/confirm-clock-9u4gtXcL.js","/app/assets/actions-BI2QRB_O.js","/app/assets/charts-DNzHCLRm.js","/app/assets/chart-rX2uJuhK.js","/app/assets/pwa-tqa24rCa.js","/app/assets/pwa-Nygydf_O.css"]}
const CACHE = OFFLINE ? 'precog-' + OFFLINE.version : null
const FILES = new Set(OFFLINE ? OFFLINE.files : [])
const PAGE = '/app/'
const PHONE_PAGES = /^\/app\/(mobile|start|join|login)(\/|$)/
const SLOW_MS = 3000 // a hosted server that slept needs about a minute; the app opens before that

self.addEventListener('install', (event) => {
  self.skipWaiting()
  if (!OFFLINE) return
  // Without these files the app still installs; it only does not open offline.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(OFFLINE.files.map((file) => new Request(file, { cache: 'reload' })))).catch(() => {}))
})

self.addEventListener('activate', (event) => event.waitUntil(
  caches.keys().then((names) => Promise.all(names.filter((name) => name.startsWith('precog-') && name !== CACHE).map((name) => caches.delete(name))))
    .then(() => self.clients.claim()),
))

/** The newest page from the server; the kept one when there is no answer, no quick answer, or an error page. */
async function phonePage(request) {
  const kept = await caches.match(PAGE)
  const live = fetch(request)
  if (!kept) return live
  live.catch(() => {})
  try {
    const first = await Promise.race([live, new Promise((resolve) => { setTimeout(resolve, SLOW_MS) })])
    if (first && first.status < 500) return first
  } catch (error) {
    // No connection.
  }
  return kept
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || !CACHE) return
  if (request.mode === 'navigate') {
    if (PHONE_PAGES.test(url.pathname)) event.respondWith(phonePage(request))
    return
  }
  // These files carry their version in their name, or never change, so the kept copy is always right.
  if (FILES.has(url.pathname) && url.pathname !== PAGE) event.respondWith(caches.match(url.pathname).then((kept) => kept || fetch(request)))
})
