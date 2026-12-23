// "This phone": install the app, turn on the fingerprint, turn on notifications. Each row says what it gives and, when this
// browser cannot do it, why not.
import { useEffect, useState } from 'react'
import { Icon } from '../../shared/icons.jsx'
import { useToast } from '../../shared/components.jsx'
import { usePushRegistration } from '../push/index.jsx'
import { canUse, held, setUp, switchOff } from './fingerprint.js'
import { useInstall } from './install.js'
import './pwa.css'

const HIDDEN = 'precog-phone-setup'
const isHidden = () => { try { return window.localStorage.getItem(HIDDEN) === 'no' } catch { return false } }

const INSTALL = {
  button: 'Opens full screen from the home screen, also without a connection.',
  ios: 'Tap the Share button, then Add to Home Screen. Open Precog from there: only then can an iPhone show its notifications.',
  menu: 'Open the browser menu and choose Install app or Add to Home screen.',
  insecure: 'Needs a secure address. Open the hosted site (https), not this computer\u2019s Wi-Fi address.',
  installed: 'Installed. Open Precog from the home screen.',
  running: 'You are using the installed app.',
}
const NOTIFY = {
  unsupported: { running: 'This browser cannot show them.', ios: 'First add the app to the home screen, then open it from there.', insecure: 'Needs a secure address (https).' },
  denied: 'Blocked for this site. Allow notifications in the browser\u2019s site settings.',
  prompt: 'Tells you when a computer falls and what is probably next, also when the app is closed.',
  enabled: 'On. A message arrives when a computer falls.',
}

function Row({ icon, title, text, done, children }) {
  return (
    <li className="pwa-row" data-done={done || undefined}>
      <span className="pwa-icon"><Icon name={done ? 'check' : icon} size={20} /></span>
      <div><h3>{title}{done ? <span className="pwa-done">Done</span> : null}</h3><p>{text}</p></div>
      {children}
    </li>
  )
}

export default function PhoneSetup({ always = false }) {
  const toast = useToast()
  const { way, install } = useInstall()
  const push = usePushRegistration()
  const [mine, setMine] = useState(held)
  const [able, setAble] = useState(null)
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(isHidden)
  useEffect(() => { canUse().then(setAble) }, [])

  const installed = way === 'running' || way === 'installed'
  const open = !installed || (able && !mine) || push.status === 'prompt'
  if (!always && (hidden || able === null || !open)) return null

  async function run(work, done) {
    setBusy(true)
    try { await work(); setMine(held()); if (done) toast.show(done) } catch (error) { toast.show(error.message || 'That did not work.') } finally { setBusy(false) }
  }
  function hide() {
    try { window.localStorage.setItem(HIDDEN, 'no') } catch { /* asks again next time */ }
    setHidden(true)
  }
  const notify = push.status === 'unsupported' ? NOTIFY.unsupported[way] || NOTIFY.unsupported.running : NOTIFY[push.status]
  return (
    <section className="m-card pwa-setup" aria-labelledby="pwa-title">
      <h2 id="pwa-title">Set up this phone</h2>
      <ul>
        <Row icon="smartphone" title="Install the app" done={installed} text={INSTALL[way]}>
          {way === 'button' ? <button type="button" className="m-btn" onClick={install}>Install</button> : null}
        </Row>
        <Row icon="fingerprint" title="Use my fingerprint" done={Boolean(mine)}
             text={mine ? 'It confirms every defence and signs you in without the password.' : able ? 'Confirm a defence and sign in with your fingerprint, face or screen lock.' : way === 'insecure' ? 'Needs a secure address (https).' : 'This device has no fingerprint, face or screen lock the browser can ask for.'}>
          {mine ? <button type="button" className="m-btn m-btn-text" disabled={busy} onClick={() => run(switchOff, 'The fingerprint is off for this phone.')}>Turn off</button>
            : able ? <button type="button" className="m-btn" disabled={busy} onClick={() => run(setUp, 'From now on, a defence needs your fingerprint.')}>Turn on</button> : null}
        </Row>
        <Row icon="bell" title="Notifications" done={push.status === 'enabled'} text={push.message || notify}>
          {push.status === 'prompt' ? <button type="button" className="m-btn" disabled={busy} onClick={() => run(push.enable)}>{push.waiting ? 'Turning on' : 'Turn on'}</button>
            : push.status === 'enabled' ? <button type="button" className="m-btn m-btn-text" disabled={busy} onClick={() => run(push.disable, 'Notifications are off.')}>Turn off</button> : null}
        </Row>
      </ul>
      {always ? null : <button type="button" className="m-btn m-btn-text" onClick={hide}>Not now</button>}
    </section>
  )
}
