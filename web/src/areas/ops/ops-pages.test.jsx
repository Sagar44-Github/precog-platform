import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { Route, Routes } from 'react-router-dom'
import { StaticRouter } from 'react-router-dom/server.js'
import AppShell from '../../shared/AppShell.jsx'
import { AuthProvider } from '../../shared/AuthContext.jsx'
import { ThemeProvider } from '../../shared/theme-context.jsx'
import { UiPreferencesProvider } from '../../shared/ui-preferences.jsx'
import AlertsPage from './alerts.jsx'
import AlertDetailPage from './alert-detail.jsx'
import AuditPage from './audit.jsx'
import SettingsPage from './settings.jsx'
import SystemPage from './system.jsx'
import ReportsPage from './reports.jsx'
import ReportDetailPage from './report-detail.jsx'
import { HostDetailPage, HostsPage } from '../twin/index.jsx'
import IncidentsApp from '../incidents/index.jsx'
import { AnalyticsPage, ForecastDetailPage, ForecastsPage } from '../precog/index.jsx'
import ContainmentPage from '../containment/index.jsx'
import ReplayStudioApp from '../replay/index.jsx'
import HelpPage from './help.jsx'
import AboutPage from './about.jsx'

function render(path) {
  return renderToStaticMarkup(<StaticRouter location={path}><AuthProvider><ThemeProvider><UiPreferencesProvider><AppShell><Routes>
    <Route path="/alerts" element={<AlertsPage />} />
    <Route path="/alerts/:alertId" element={<AlertDetailPage />} />
    <Route path="/incidents/*" element={<IncidentsApp />} />
    <Route path="/reports" element={<ReportsPage />} />
    <Route path="/reports/:sessionId" element={<ReportDetailPage />} />
    <Route path="/forecasts" element={<ForecastsPage />} />
    <Route path="/forecasts/:id" element={<ForecastDetailPage />} />
    <Route path="/analytics" element={<AnalyticsPage />} />
    <Route path="/containment" element={<ContainmentPage />} />
    <Route path="/replay/*" element={<ReplayStudioApp />} />
    <Route path="/scenarios/*" element={<ReplayStudioApp />} />
    <Route path="/help" element={<HelpPage />} />
    <Route path="/about" element={<AboutPage />} />
    <Route path="/hosts" element={<HostsPage />} />
    <Route path="/hosts/:id" element={<HostDetailPage />} />
    <Route path="/audit" element={<AuditPage />} />
    <Route path="/system" element={<SystemPage />} />
    <Route path="/settings" element={<SettingsPage />} />
  </Routes></AppShell></UiPreferencesProvider></ThemeProvider></AuthProvider></StaticRouter>)
}

test('alerts route renders search, filters, export, and simulation context', () => {
  const html = render('/alerts')
  assert.match(html, /Search and review detection events/)
  assert.match(html, /Export CSV/)
  assert.match(html, /Apply filters/)
  assert.match(html, /SIMULATION/)
})

test('alert detail route keeps event context and a return path', () => {
  const html = render('/alerts/evt-demo')
  assert.match(html, /Alert detail/)
  assert.match(html, /Back to alerts/)
  assert.match(html, /technique context/)
})

test('asset routes show the live inventory and say the exposure figures are simulated', () => {
  const inventory = render('/hosts')
  const detail = render('/hosts/host-a')
  assert.match(inventory, /Asset directory/)
  assert.match(inventory, /No real vulnerability scan is performed/)
  assert.match(detail, /aria-busy="true"/)
})

test('audit and system pages describe the records and runtime inspection', () => {
  const auditHtml = render('/audit')
  assert.match(auditHtml, /Read-only records written by detection/)
  assert.match(auditHtml, /Verify chain/)
  assert.match(auditHtml, /Checking audit log integrity/)
  assert.match(render('/system'), /Loaded modules, registration hooks/)
})

test('settings provide persisted display preference controls', () => {
  const html = render('/settings')
  assert.match(html, /Data density/)
  assert.match(html, /Default severity/)
  assert.match(html, /presentation only/)
})

test('incident routes expose case metrics and refresh-safe detail loading', () => {
  const list = render('/incidents')
  const detail = render('/incidents/inc-ses-000001')
  assert.match(list, /Related scripted alerts become one case/)
  assert.match(list, /VISIBLE CASES/)
  assert.match(list, /SIMULATION/)
  assert.match(detail, /Loading investigation/)
})

test('report routes offer printable session summaries and explicit metric scope', () => {
  const list = render('/reports')
  const detail = render('/reports/ses-000001')
  assert.match(list, /Printable, exportable summaries/)
  assert.match(list, /not overall model accuracy/)
  assert.match(detail, /PRINTABLE REPORT/)
  assert.match(detail, /Print report/)
  assert.match(detail, /Export timeline CSV/)
})

test('forecast routes show a loading skeleton under their own page title', () => {
  const ledger = render('/forecasts')
  const detail = render('/forecasts/fc-000001')
  assert.match(ledger, /Precog forecasts/)
  assert.match(ledger, /aria-busy="true"/)
  assert.match(detail, /Forecast explanation/)
  assert.match(detail, /aria-busy="true"/)
})

test('analytics route starts with a loading skeleton and shell navigation entries', () => {
  const html = render('/analytics')
  assert.match(html, /Model analytics/)
  assert.match(html, /aria-busy="true"/)
  assert.match(html, /Forecasts/)
  assert.match(html, /Analytics/)
  assert.match(html, /SIMULATION/)
})

test('response governance route loads under its title with the simulation label', () => {
  const html = render('/containment')
  assert.match(html, /Response governance/)
  assert.match(html, /aria-busy="true"/)
  assert.match(html, /SIMULATION/)
})

test('replay studio exposes the control room and the simulation scope', () => {
  const html = render('/replay')
  assert.match(html, /Replay studio/)
  assert.match(html, /Start paused/)
  assert.match(html, /Playback speed/)
  assert.match(html, /Scripted demo data only/)
})

test('scenario library lists shipped rehearsals and links to the builder', () => {
  const html = render('/scenarios')
  assert.match(html, /Four shipped rehearsals/)
  assert.match(html, /Build scenario/)
  assert.match(html, /No real traffic or systems are affected/)
})

test('help page includes the walkthrough, shortcuts, glossary, and simulation quickstart', () => {
  const html = render('/help')
  assert.match(html, /Help &amp; walkthrough/)
  assert.match(html, /Start guided tour/)
  assert.match(html, /Golden Path quickstart/)
  assert.match(html, /Precision@1 \/ @3/)
  assert.match(html, /SIMULATION/)
})

test('about page states the simulation scope, architecture, limitations, and credits', () => {
  const html = render('/about')
  assert.match(html, /About Precog SOC/)
  assert.match(html, /Simulation environment/)
  assert.match(html, /Limitations/)
  assert.match(html, /Credits and licensing/)
  assert.match(html, /no vulnerability scan is run/i)
})

test('guided tour deep links render a keyboard-operated dialog at the requested step', () => {
  const html = render('/twin?tour=golden-path&step=0')
  assert.match(html, /role="dialog" aria-modal="true"/)
  assert.match(html, /Start with the network/)
  assert.match(html, /STEP 1 OF 7/)
  assert.match(html, /Close tour/)
})
