// Beside the phone app on a computer: a code to scan, so the same page opens on a real phone.
import PhoneCode from './PhoneCode.jsx'

export default function OpenOnPhone() {
  return (
    <aside className="pwa-aside" aria-labelledby="pwa-aside-title">
      <h2 id="pwa-aside-title">On your own phone</h2>
      <PhoneCode path="/start"><p>Scan this with the phone&rsquo;s camera, sign in, and choose Install.</p></PhoneCode>
    </aside>
  )
}
