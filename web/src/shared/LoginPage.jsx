// Sign-in: the form, next to the demo network at the moment of a forecast.
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ApiError } from './api.js'
import { useAuth } from './AuthContext.jsx'
import { SimulationBadge } from './components.jsx'
import { Icon } from './icons.jsx'
import { canUse, held } from '../areas/pwa/fingerprint.js'
import { ThemeToggle, useTheme } from './theme-context.jsx'
import ThemeLogo from './ThemeLogo.jsx'
import './login.css'

const CityStage = lazy(() => import('../three/CityStage.jsx'))
const FORECAST = 2

export default function LoginPage() {
  const { login, loginWithFingerprint, username } = useAuth()
  const { theme } = useTheme()
  const from = useLocation().state?.from || '/console'
  const [name, setName] = useState('admin')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  const [finger, setFinger] = useState(false)
  useEffect(() => { if (held()) canUse().then(setFinger) }, [])

  if (username) return <Navigate to={from} replace />

  async function enter(work) {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'Cannot reach the server.')
      setFinger((on) => on && Boolean(held()))
      setBusy(false)
    }
  }
  const submit = (event) => { event.preventDefault(); enter(() => login(name, password)) }

  return (
    <div className="login-page">
      <main>
        <header><Link to="/" className="login-brand"><ThemeLogo /><span><b>Precog</b> SOC</span></Link><ThemeToggle /></header>
        <form onSubmit={submit}>
          <h1>Sign in</h1>
          <p>Use your demo account. Everything behind this page is simulated.</p>
          <label htmlFor="login-username">Username</label>
          <input id="login-username" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} />
          <label htmlFor="login-password">Password</label>
          <div className="login-password">
            <input id="login-password" type={shown ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            <button type="button" onClick={() => setShown((s) => !s)} aria-label={shown ? 'Hide password' : 'Show password'}><Icon name={shown ? 'eye-off' : 'eye'} size={18} /></button>
          </div>
          <p className="login-error" role="alert">{message}</p>
          <button className="login-submit" type="submit" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
          {finger ? <button className="login-finger" type="button" disabled={busy} onClick={() => enter(loginWithFingerprint)}><Icon name="fingerprint" size={20} />Use my fingerprint</button> : null}
        </form>
        <footer><Link to="/">Back to the front page</Link><SimulationBadge /></footer>
      </main>
      <div className="login-stage"><Suspense fallback={null}><CityStage key={theme} step={FORECAST} /></Suspense></div>
    </div>
  )
}
