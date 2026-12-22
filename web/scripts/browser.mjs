// The browser every check in this folder uses: Playwright's own Chromium when it is installed, otherwise the Chrome
// (or Edge) already on this machine, so the checks run without a browser download. UX_BROWSER=chrome picks one.
//
//   import { chromium, videoOptions } from './browser.mjs'
import { chromium as playwright } from 'playwright'

const MISSING = /Executable doesn't exist|is not found at/i
const INSTALLED = ['chrome', 'msedge']
let note = ''

async function launch(options = {}) {
  if (process.env.UX_BROWSER) return playwright.launch({ ...options, channel: process.env.UX_BROWSER })
  try {
    return await playwright.launch(options)
  } catch (err) {
    if (!MISSING.test(err.message)) throw err
    for (const channel of INSTALLED) {
      try {
        const browser = await playwright.launch({ ...options, channel })
        if (!note) { note = channel; console.log(`(Playwright's Chromium is not installed: using ${channel} ${browser.version()})`) }
        return browser
      } catch (other) {
        if (!MISSING.test(other.message)) throw other
      }
    }
    // No browser, no check. Exiting here also stops the backend the script may have started (see startBackend).
    console.error(`No browser to run the checks in: ${err.message.split('\n')[0]}`)
    process.exit(1)
  }
}

export const chromium = { launch, executablePath: () => playwright.executablePath() }

/** recordVideo needs Playwright's ffmpeg. Returns { recordVideo } when a recording can start, otherwise {}. */
export async function videoOptions(browser, recordVideo) {
  try {
    const probe = await browser.newContext({ recordVideo })
    await probe.newPage()
    await probe.close()
    return { recordVideo }
  } catch (err) {
    if (!MISSING.test(err.message) && !/ffmpeg/i.test(err.message)) throw err
    return {}
  }
}
