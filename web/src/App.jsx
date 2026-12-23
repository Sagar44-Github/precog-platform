import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import AppShell from './shared/AppShell.jsx'
import { LoginPage, RequireAuth } from './shared/AuthContext.jsx'
import { LoadingState } from './shared/components.jsx'
import ErrorBoundary from './shared/ErrorBoundary.jsx'
import { ThemeProvider } from './shared/theme-context.jsx'

const ConsoleApp = lazy(() => import('./areas/console/index.jsx'))
const RangeApp = lazy(() => import('./areas/console/range/RangeApp.jsx'))
const LandingPage = lazy(() => import('./landing/LandingPage.jsx'))
const IncidentsApp = lazy(() => import('./areas/incidents/index.jsx'))
const ReplayStudioApp = lazy(() => import('./areas/replay/index.jsx'))
const TwinApp = lazy(() => import('./areas/twin/index.jsx'))
const TwinHostsApp = lazy(() => import('./areas/twin/index.jsx').then((module) => ({ default: module.HostsPage })))
const TwinHostDetailApp = lazy(() => import('./areas/twin/index.jsx').then((module) => ({ default: module.HostDetailPage })))
const ForecastsApp = lazy(() => import('./areas/precog/index.jsx').then((module) => ({ default: module.ForecastsPage })))
const ForecastDetailApp = lazy(() => import('./areas/precog/index.jsx').then((module) => ({ default: module.ForecastDetailPage })))
const AnalyticsApp = lazy(() => import('./areas/precog/index.jsx').then((module) => ({ default: module.AnalyticsPage })))
const ContainmentApp = lazy(() => import('./areas/containment/index.jsx'))
const AlertsPage = lazy(() => import('./areas/ops/alerts.jsx'))
const AlertDetailPage = lazy(() => import('./areas/ops/alert-detail.jsx'))
const ReportsPage = lazy(() => import('./areas/ops/reports.jsx'))
const ReportDetailPage = lazy(() => import('./areas/ops/report-detail.jsx'))
const HelpPage = lazy(() => import('./areas/ops/help.jsx'))
const AboutPage = lazy(() => import('./areas/ops/about.jsx'))
const AuditPage = lazy(() => import('./areas/ops/audit.jsx'))
const SystemPage = lazy(() => import('./areas/ops/system.jsx'))
const SettingsPage = lazy(() => import('./areas/ops/settings.jsx'))
const DatasetsPage = lazy(() => import('./areas/datasets/index.jsx'))
const DatasetDetailPage = lazy(() => import('./areas/datasets/index.jsx').then((module) => ({ default: module.DatasetDetailPage })))
const DatasetComparePage = lazy(() => import('./areas/datasets/index.jsx').then((module) => ({ default: module.DatasetComparePage })))
const DatasetUploadPage = lazy(() => import('./areas/datasets/upload.jsx'))
const CryptoLabPage = lazy(() => import('./areas/labs/crypto/CryptoPage.jsx'))
const StegoLabPage = lazy(() => import('./areas/labs/stego/StegoPage.jsx'))
const MobileApp = lazy(() => import('./areas/mobile/index.jsx'))
import { UiPreferencesProvider } from './shared/ui-preferences.jsx'

function WorkspacePage({ children }) {
  const { pathname } = useLocation()
  return <RequireAuth><AppShell><ErrorBoundary at={pathname}><Suspense fallback={<LoadingState />}>{children}</Suspense></ErrorBoundary></AppShell></RequireAuth>
}

// Owner: LEAD-CORE. Written once. Nobody else edits this file.
// Each area is one folder with one fixed entry file. To change a screen, edit your own area folder only.
export default function App() {
  return (
    <ThemeProvider>
      <UiPreferencesProvider>
      <Routes>
        <Route path="/" element={<Suspense fallback={<LoadingState />}><LandingPage /></Suspense>} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/console/topology" element={<Navigate to="/twin" replace />} />
        <Route path="/alerts" element={<WorkspacePage><AlertsPage /></WorkspacePage>} />
        <Route path="/alerts/:alertId" element={<WorkspacePage><AlertDetailPage /></WorkspacePage>} />
        <Route path="/reports" element={<WorkspacePage><ReportsPage /></WorkspacePage>} />
        <Route path="/reports/:sessionId" element={<WorkspacePage><ReportDetailPage /></WorkspacePage>} />
        <Route path="/help" element={<WorkspacePage><HelpPage /></WorkspacePage>} />
        <Route path="/about" element={<WorkspacePage><AboutPage /></WorkspacePage>} />
        <Route path="/audit" element={<WorkspacePage><AuditPage /></WorkspacePage>} />
        <Route path="/system" element={<WorkspacePage><SystemPage /></WorkspacePage>} />
        <Route path="/settings" element={<WorkspacePage><SettingsPage /></WorkspacePage>} />
        <Route path="/datasets" element={<WorkspacePage><DatasetsPage /></WorkspacePage>} />
        <Route path="/datasets/upload" element={<WorkspacePage><DatasetUploadPage /></WorkspacePage>} />
        <Route path="/datasets/compare" element={<WorkspacePage><DatasetComparePage /></WorkspacePage>} />
        <Route path="/datasets/:id" element={<WorkspacePage><DatasetDetailPage /></WorkspacePage>} />
        <Route path="/incidents/*" element={<WorkspacePage><IncidentsApp /></WorkspacePage>} />
        <Route path="/replay/*" element={<WorkspacePage><ReplayStudioApp /></WorkspacePage>} />
        <Route path="/scenarios/*" element={<WorkspacePage><ReplayStudioApp /></WorkspacePage>} />
        <Route path="/runs/*" element={<WorkspacePage><ReplayStudioApp /></WorkspacePage>} />
        <Route path="/twin/*" element={<WorkspacePage><TwinApp /></WorkspacePage>} />
        <Route path="/hosts" element={<WorkspacePage><TwinHostsApp /></WorkspacePage>} />
        <Route path="/hosts/:id" element={<WorkspacePage><TwinHostDetailApp /></WorkspacePage>} />
        <Route path="/forecasts" element={<WorkspacePage><ForecastsApp /></WorkspacePage>} />
        <Route path="/forecasts/:id" element={<WorkspacePage><ForecastDetailApp /></WorkspacePage>} />
        <Route path="/lab" element={<Navigate to="/console" replace />} />
        <Route path="/analytics" element={<WorkspacePage><AnalyticsApp /></WorkspacePage>} />
        <Route path="/containment" element={<WorkspacePage><ContainmentApp /></WorkspacePage>} />
        {/* The phone app has its own header and tab bar, so it runs full screen rather than inside the desktop shell. */}
        <Route path="/mobile/*" element={<RequireAuth><Suspense fallback={<LoadingState />}><MobileApp /></Suspense></RequireAuth>} />
        <Route path="/console-classic/*" element={<WorkspacePage><ConsoleApp /></WorkspacePage>} />
        <Route path="/console" element={<WorkspacePage><RangeApp /></WorkspacePage>} />
        <Route path="/console/crypto/:section?" element={<WorkspacePage><CryptoLabPage /></WorkspacePage>} />
        <Route path="/console/stego/:section?" element={<WorkspacePage><StegoLabPage /></WorkspacePage>} />
        <Route path="/console/*" element={<Navigate to="/console" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </UiPreferencesProvider>
    </ThemeProvider>
  )
}
