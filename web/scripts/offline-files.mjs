// Build step: writes into dist/sw.js which files the phone app needs, so the service worker can keep them and the app
// opens without a connection. The list follows the phone screens' own imports; the 3D console is not part of it.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PHONE = ['/areas/mobile/index.jsx', '/areas/classgame/JoinPage.jsx']
const ALWAYS = ['', 'manifest.webmanifest', 'icons/icon-192.png', 'brand/project-logo-dark.svg', 'brand/project-logo-light.svg', 'fonts/GeistSans.woff2', 'fonts/GeistMono.woff2']
const MARK = '/*offline*/null/*offline*/'

export function listFiles(bundle) {
  const files = new Set(ALWAYS)
  const add = (chunk) => {
    if (!chunk || files.has(chunk.fileName)) return
    files.add(chunk.fileName)
    for (const css of chunk.viteMetadata?.importedCss || []) files.add(css)
    for (const asset of chunk.viteMetadata?.importedAssets || []) files.add(asset)
    for (const name of chunk.imports || []) add(bundle[name])
  }
  for (const chunk of Object.values(bundle)) {
    if (chunk.type !== 'chunk') continue
    const id = (chunk.facadeModuleId || '').replaceAll('\\', '/')
    if (chunk.isEntry || PHONE.some((page) => id.endsWith(page))) add(chunk)
  }
  return [...files]
}

export function offlineFiles() {
  let config
  return {
    name: 'precog-offline-files',
    apply: 'build',
    configResolved(resolved) { config = resolved },
    writeBundle(options, bundle) {
      const out = options.dir || join(config.root, config.build.outDir)
      const files = listFiles(bundle)
      const hash = createHash('sha256')
      for (const file of files) hash.update(file).update(readFileSync(join(out, file || 'index.html')))
      const worker = join(out, 'sw.js')
      const text = readFileSync(worker, 'utf8')
      if (!text.includes(MARK)) throw new Error('public/sw.js has no place for the list of offline files')
      writeFileSync(worker, text.replace(MARK, JSON.stringify({ version: hash.digest('hex').slice(0, 12), files: files.map((file) => config.base + file) })))
    },
  }
}
