import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { listFiles } from '../../../scripts/offline-files.mjs'
import { fromB64, toB64 } from './base64.js'
import { canUse } from './fingerprint.js'
import { installWay, startPage } from './install.js'

const publicFile = (name) => fileURLToPath(new URL(`../../../public/${name}`, import.meta.url))
const android = 'Mozilla/5.0 (Linux; Android 15) Chrome/140 Mobile Safari/537.36'

test('how this browser installs the app', () => {
  const way = (more) => installWay({ secure: true, agent: android, ...more })
  assert.equal(way({ standalone: true, offered: true }), 'running')
  assert.equal(way({ offered: true }), 'button')
  assert.equal(way({ installed: true }), 'installed')
  assert.equal(way({}), 'menu')
  assert.equal(way({ secure: false }), 'insecure')
  assert.equal(way({ agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), 'ios')
  assert.equal(way({ agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', touchPoints: 5 }), 'ios', 'an iPad says it is a Mac')
  assert.equal(way({ agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }), 'menu')
})

test('the installed app opens the phone app on a phone and the console on a computer', () => {
  assert.equal(startPage({ width: 390, coarse: true }), '/mobile')
  assert.equal(startPage({ width: 844, coarse: true }), '/mobile')
  assert.equal(startPage({ width: 1366, coarse: false }), '/console')
  assert.equal(startPage({ width: 1366, coarse: true }), '/console')
})

test('bytes survive the way to the server and back', () => {
  const bytes = Uint8Array.from([0, 255, 62, 63, 251, 1])
  assert.equal(toB64(bytes), Buffer.from(bytes).toString('base64url'))
  assert.deepEqual([...fromB64(toB64(bytes))], [...bytes])
})

test('a fingerprint needs a secure address with a name', async () => {
  const win = (hostname, more = {}) => ({ isSecureContext: true, location: { hostname }, PublicKeyCredential: { isUserVerifyingPlatformAuthenticatorAvailable: async () => true }, ...more })
  assert.equal(await canUse(win('precog.example.com')), true)
  assert.equal(await canUse(win('localhost')), true)
  assert.equal(await canUse(win('127.0.0.1')), false)
  assert.equal(await canUse(win('precog.example.com', { isSecureContext: false })), false)
  assert.equal(await canUse(win('precog.example.com', { PublicKeyCredential: undefined })), false)
})

test('the manifest is complete and its files exist', () => {
  const manifest = JSON.parse(readFileSync(publicFile('manifest.webmanifest'), 'utf8'))
  assert.equal(manifest.start_url, '/app/start')
  for (const purpose of ['any', 'maskable']) for (const sizes of ['192x192', '512x512']) assert.ok(manifest.icons.some((i) => i.purpose === purpose && i.sizes === sizes), `${purpose} ${sizes}`)
  for (const { src, sizes } of [...manifest.icons, { src: '/app/icons/apple-180.png', sizes: '180x180' }]) {
    const png = readFileSync(publicFile(src.replace('/app/', '')))
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, src)
  }
  for (const { src, sizes } of manifest.screenshots) {
    const webp = readFileSync(publicFile(src.replace('/app/', ''))) // an extended (VP8X) WebP keeps its size, minus one, at byte 24
    assert.equal(webp.toString('latin1', 12, 16), 'VP8X', src)
    assert.equal(`${webp.readUIntLE(24, 3) + 1}x${webp.readUIntLE(27, 3) + 1}`, sizes, src)
  }
})

test('the offline list holds the phone app and what it imports, not the console', () => {
  const chunk = (fileName, facadeModuleId, more = {}) => ({ type: 'chunk', fileName, facadeModuleId, imports: [], ...more })
  const files = listFiles({
    'main.js': chunk('main.js', '/x/index.html', { isEntry: true, imports: ['shared.js'] }),
    'shared.js': chunk('shared.js', null, { viteMetadata: { importedCss: new Set(['shared.css']) } }),
    'phone.js': chunk('phone.js', 'D:\\x\\src\\areas\\mobile\\index.jsx', { imports: ['shared.js', 'plan.js'] }),
    'plan.js': chunk('plan.js', null),
    'console.js': chunk('console.js', '/x/src/areas/console/range/RangeApp.jsx', { imports: ['three.js'] }),
    'three.js': chunk('three.js', null),
    'a.png': { type: 'asset', fileName: 'a.png' },
  })
  for (const file of ['', 'main.js', 'shared.js', 'shared.css', 'phone.js', 'plan.js']) assert.ok(files.includes(file), file)
  for (const file of ['console.js', 'three.js', 'a.png']) assert.ok(!files.includes(file), file)
})

// The real service worker with a made-up browser around it.
function worker({ network, kept = new Map() }) {
  const handlers = {}
  const self = { addEventListener: (type, f) => { handlers[type] = f }, skipWaiting() {}, location: { origin: 'https://x' }, clients: { claim() {} } }
  const text = readFileSync(publicFile('sw.js'), 'utf8').replace('/*offline*/null/*offline*/', JSON.stringify({ version: 'v1', files: ['/app/', '/app/assets/phone.js'] })).replace('SLOW_MS = 3000', 'SLOW_MS = 20')
  vm.runInNewContext(text, { self, URL, Promise, setTimeout, importScripts() {}, fetch: network, caches: { match: async (key) => kept.get(key) } })
  return (path, more = {}) => { let answer = null; handlers.fetch({ request: { url: `https://x${path}`, method: 'GET', mode: 'no-cors', ...more }, respondWith: (p) => { answer = p } }); return answer }
}
const page = { mode: 'navigate' }

test('offline: the phone app opens from the kept page; other pages and the data are left alone', async () => {
  const get = worker({ network: () => Promise.reject(new Error('offline')), kept: new Map([['/app/', 'kept page'], ['/app/assets/phone.js', 'kept script']]) })
  for (const path of ['/app/mobile', '/app/mobile/defend', '/app/start', '/app/join/AB12', '/app/login']) assert.equal(await get(path, page), 'kept page', path)
  assert.equal(await get('/app/assets/phone.js'), 'kept script')
  for (const path of ['/app/console', '/app/', '/app/mobiles']) assert.equal(get(path, page), null, path)
  assert.equal(get('/api/x/state'), null, 'data is never served from the store')
  assert.equal(get('/app/assets/phone.js', { method: 'POST' }), null)
})

test('online: the newest page wins, except when it is slow or an error page', async () => {
  const kept = new Map([['/app/', 'kept page']])
  const fresh = { status: 200 }
  assert.equal(await worker({ kept, network: async () => fresh })('/app/mobile', page), fresh)
  assert.equal(await worker({ kept, network: async () => ({ status: 502 }) })('/app/mobile', page), 'kept page')
  assert.equal(await worker({ kept, network: () => new Promise(() => {}) })('/app/mobile', page), 'kept page')
  assert.equal(await worker({ network: async () => fresh })('/app/mobile', page), fresh, 'nothing kept yet')
})
