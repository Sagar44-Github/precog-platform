import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { SimulationBadge, StaleBanner, ToastProvider } from '../../shared/components.jsx'
import { Icon } from '../../shared/icons.jsx'
import { ThemeToggle } from '../../shared/theme-context.jsx'
import { useWorldState } from '../../shared/usePolling.js'
import DefendScreen from './DefendScreen.jsx'
import SecretPhoto from './SecretPhoto.jsx'
import { AlertDetailScreen, AlertsScreen, ForecastScreen, HistoryScreen, HomeScreen } from './screens.jsx'
import { highAlertCount } from './logic.js'
import { useAuth } from '../../shared/AuthContext.jsx'
import OpenOnPhone from '../pwa/OpenOnPhone.jsx'
import { keepState, savedState } from '../pwa/saved.js'
import './mobile.css'

// The phone app (owner: GRAPH). Exports MobileApp plus reusable widgets.
export { AccuracyCounter, AttackPath2D, ForecastBars, OutcomeCard, SeverityBadge, StateChip } from './components.jsx'

export function TabBar({ state }) {
  const high = state ? highAlertCount(state.alerts) : 0
  const pending = Boolean(state && state.forecast)
  const tabs = [
    ['/mobile', 'Home', 'home', true],
    ['/mobile/alerts', 'Alerts', 'alerts', false],
    ['/mobile/forecast', 'Forecast', 'radar', false],
    ['/mobile/defend', 'Defend', 'shield', false],
    ['/mobile/history', 'History', 'clock', false],
  ]
  return (
    <nav className="m-tabs" aria-label="Main">
      {tabs.map(([to, label, icon, end]) => (
        <NavLink key={to} to={to} end={end} className="m-tab">
          <Icon name={icon} size={21} /><span>{label}</span>
          {label === 'Alerts' && high > 0 && <span className="m-tab-badge" aria-label={`${high} high alerts`}>{high}</span>}
          {label === 'Forecast' && pending && <span className="m-tab-dot" aria-label="A forecast is pending" />}
        </NavLink>
      ))}
    </nav>
  )
}

/** "at 10:42" today, "on 23 Dec, 10:42" before. */
export function savedAt(at, now = new Date()) {
  const then = new Date(at)
  const time = then.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return then.toDateString() === now.toDateString() ? `at ${time}` : `on ${then.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`
}

export default function MobileApp() {
  const { role, username, offlineUser, check } = useAuth()
  const { state: live, stale, loggedOut } = useWorldState()
  const [kept] = useState(savedState)
  useEffect(() => { keepState(live) }, [live])
  // The server answers again after the app was opened without a connection: find out who is signed in.
  useEffect(() => { if (live && !username) check() }, [live, username, check])
  const offline = !live && Boolean(offlineUser)
  const state = live || (offline ? kept?.state : null)
  const canOperate = role !== 'viewer' && !offline
  if (loggedOut) return <Navigate to="/login" replace />
  return (
    <ToastProvider>
      <div className="m-app">
        <header className="m-top"><h1>Precog SOC</h1><div className="m-top-actions"><Link className="m-desktop-link" to="/console" title="Open the desktop workspace">Desktop</Link><ThemeToggle className="m-theme-toggle" /><SimulationBadge /></div></header>
        {offline ? <p className="pwa-offline" role="status">{kept ? `No connection. This is what the phone saved ${savedAt(kept.at)}.` : 'No connection, and nothing is saved on this phone yet.'}</p> : <StaleBanner stale={stale} />}
        <Routes>
          <Route index element={<HomeScreen state={state} stale={stale} canOperate={canOperate} />} />
          <Route path="alerts" element={<AlertsScreen state={state} />} />
          <Route path="alerts/:id" element={<AlertDetailScreen state={state} />} />
          <Route path="forecast" element={<ForecastScreen state={state} canOperate={canOperate} />} />
          <Route path="defend" element={<DefendScreen canOperate={canOperate} offline={offline} />} />
          <Route path="secret" element={<SecretPhoto offline={offline} />} />
          <Route path="history" element={<HistoryScreen state={state} />} />
          <Route path="*" element={<Navigate to="/mobile" replace />} />
        </Routes>
        <TabBar state={state} />
      </div>
      <OpenOnPhone />
    </ToastProvider>
  )
}
