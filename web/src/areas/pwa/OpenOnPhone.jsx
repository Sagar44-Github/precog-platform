// Beside the phone app on a computer: a code to scan, so the same page opens on a real phone.
import QrCode from './QrCode.jsx'

const HERE_ONLY = /^(localhost|127\.|\[::1\])/

export default function OpenOnPhone({ location = window.location }) {
  const local = HERE_ONLY.test(location.host)
  const address = `${location.origin}/app/start`
  return (
    <aside className="pwa-aside" aria-labelledby="pwa-aside-title">
      <h2 id="pwa-aside-title">On your own phone</h2>
      {local ? (
        <p>This address only works on this computer. Open the hosted site here, then scan the code that appears.</p>
      ) : (
        <><QrCode text={address} label={`Code that opens ${address}`} /><p>Scan this with the phone&rsquo;s camera, sign in, and choose Install.</p><p className="pwa-address">{address}</p></>
      )}
    </aside>
  )
}
