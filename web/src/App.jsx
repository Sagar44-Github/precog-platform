import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, generatePath, useLocation, useParams } from 'react-router-dom'
import AppShell from './shared/AppShell.jsx'
import { RequireAuth } from './shared/AuthContext.jsx'
import LoginPage from './shared/LoginPage.jsx'
import { LoadingState } from './shared/components.jsx'
import ErrorBoundary from './shared/ErrorBoundary.jsx'
import { MOVED } from './shared/pages.js'
import { startPage } from './areas/pwa/install.js'
import { ThemeProvider } from './shared/theme-context.jsx'
import { UiPreferencesProvider } from './shared/ui-preferences.jsx'

const page = (load, name = 'default') => lazy(() => load().then((module) => ({ default: module[name] })))
const replay = () => import('./areas/replay/index.jsx')
const hosts = () => import('./areas/hosts/index.jsx')
const precog = () => import('./areas/precog/index.jsx')
const datasets = () => import('./areas/datasets/index.jsx')

/** Every page inside the shell. shared/pages.js names them for the sidebar, the tabs and the search. */
const WORKSPACE = {
  '/console': page(() => import('./areas/console/range/RangeApp.jsx')),
  '/console/crypto/:section?': page(() => import('./areas/labs/crypto/CryptoPage.jsx')),
  '/console/stego/:section?': page(() => import('./areas/labs/stego/StegoPage.jsx')),
  '/scenarios': page(replay, 'ScenarioLibraryPage'),
  '/scenarios/replay': page(() => import('./areas/console/index.jsx')),
  '/scenarios/new': page(replay, 'ScenarioBuilderPage'),
  '/scenarios/:scenarioId/edit': page(replay, 'ScenarioBuilderPage'),
  '/incidents': page(() => import('./areas/incidents/index.jsx')),
  '/incidents/alerts': page(() => import('./areas/ops/alerts.jsx')),
  '/incidents/alerts/:alertId': page(() => import('./areas/ops/alert-detail.jsx')),
  '/incidents/responses': page(() => import('./areas/containment/index.jsx')),
  '/incidents/:incidentId': page(() => import('./areas/incidents/index.jsx'), 'IncidentPage'),
  '/hosts': page(hosts),
  '/hosts/paths': page(() => import('./areas/hosts/paths.jsx')),
  '/hosts/:id': page(hosts, 'HostDetailPage'),
  '/forecasts': page(precog, 'ForecastsPage'),
  '/forecasts/accuracy': page(precog, 'AccuracyPage'),
  '/forecasts/data': page(datasets),
  '/forecasts/data/:id': page(datasets, 'DatasetDetailPage'),
  '/forecasts/:id': page(precog, 'ForecastDetailPage'),
  '/class': page(() => import('./areas/classgame/HostPage.jsx')),
  '/reports': page(() => import('./areas/ops/reports.jsx')),
  '/reports/runs': page(replay, 'RunListPage'),
  '/reports/runs/compare': page(replay, 'RunComparePage'),
  '/reports/runs/:runId': page(replay, 'RunDetailPage'),
  '/reports/:sessionId': page(() => import('./areas/ops/report-detail.jsx')),
  '/audit': page(() => import('./areas/ops/audit.jsx')),
  '/settings': page(() => import('./areas/ops/settings.jsx')),
  '/settings/system': page(() => import('./areas/ops/system.jsx')),
  '/help': page(() => import('./areas/ops/help.jsx')),
  '/help/about': page(() => import('./areas/ops/about.jsx')),
}

const LandingPage = lazy(() => import('./landing/LandingPage.jsx'))
const JoinPage = lazy(() => import('./areas/classgame/JoinPage.jsx'))
const MobileApp = lazy(() => import('./areas/mobile/index.jsx'))
const loading = <LoadingState />

function WorkspacePage({ children }) {
  const { pathname } = useLocation()
  return <RequireAuth><AppShell><ErrorBoundary at={pathname}><Suspense fallback={loading}>{children}</Suspense></ErrorBoundary></AppShell></RequireAuth>
}

/** Sends an old address to its new page, with the same record, query and hash. */
function Moved({ to }) {
  const params = useParams()
  const { search, hash, state } = useLocation()
  return <Navigate to={{ pathname: generatePath(to, params), search, hash }} state={state} replace />
}

/** The first page of the installed app: the phone app on a phone, the console on a computer. */
const Start = () => <Navigate to={startPage({ width: window.innerWidth, coarse: window.matchMedia('(pointer: coarse)').matches })} replace />

export default function App() {
  return (
    <ThemeProvider>
      <UiPreferencesProvider>
        <Routes>
          <Route path="/" element={<Suspense fallback={loading}><LandingPage /></Suspense>} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/start" element={<Start />} />
          {Object.entries(WORKSPACE).map(([path, Page]) => <Route key={path} path={path} element={<WorkspacePage><Page /></WorkspacePage>} />)}
          <Route path="/join/:code?" element={<Suspense fallback={loading}><JoinPage /></Suspense>} />
          {/* The phone app has its own header and tab bar, so it runs full screen rather than inside the desktop shell. */}
          <Route path="/mobile/*" element={<RequireAuth><Suspense fallback={loading}><MobileApp /></Suspense></RequireAuth>} />
          {Object.entries(MOVED).map(([from, to]) => <Route key={from} path={from} element={<Moved to={to} />} />)}
          <Route path="/console/*" element={<Navigate to="/console" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </UiPreferencesProvider>
    </ThemeProvider>
  )
}
