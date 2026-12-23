// A code that opens a page of this app on a phone. On a local address there is nothing to scan, and it says so.
import QrCode from './QrCode.jsx'

const HERE_ONLY = /^(localhost|127\.|\[::1\])/

export default function PhoneCode({ path, children, location = window.location }) {
  const address = `${location.origin}/app${path}`
  if (HERE_ONLY.test(location.host)) return <p>This address only works on this computer. Open the hosted site here, then scan the code that appears.</p>
  return <><QrCode text={address} label={`Code that opens ${address}`} />{children}<p className="pwa-address">{address}</p></>
}
