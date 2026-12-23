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
import HostsPage, { HostDetailPage } from '../hosts/index.jsx'
import PathsPage from '../hosts/paths.jsx'
import IncidentsPage, { IncidentPage } from '../incidents/index.jsx'
import { AccuracyPage, ForecastDetailPage, ForecastsPage } from '../precog/index.jsx'
import ContainmentPage from '../containment/index.jsx'
import HelpPage from './help.jsx'
import AboutPage from './about.jsx'

function render(path) {
  return renderToStaticMarkup(<StaticRouter location={path}><AuthProvider><ThemeProvider><UiPreferencesProvider><AppShell><Routes>
    <Route path="/incidents" element={<IncidentsPage />} />
    <Route path="/incidents/alerts" element={<AlertsPage />} />
    <Route path="/incidents/alerts/:alertId" element={<AlertDetailPage />} />
    <Route path="/incidents/responses" element={<ContainmentPage />} />
    <Route path="/incidents/:incidentId" element={<IncidentPage />} />
    <Route path="/reports" element={<ReportsPage />} />
    <Route path="/reports/:sessionId" element={<ReportDetailPage />} />
    <Route path="/forecasts" element={<ForecastsPage />} />
    <Route path="/forecasts/accuracy" element={<AccuracyPage />} />
    <Route path="/forecasts/:id" element={<ForecastDetailPage />} />
    <Route path="/hosts" element={<HostsPage />} />
    <Route path="/hosts/paths" element={<PathsPage />} />
    <Route path="/hosts/:id" element={<HostDetailPage />} />
    <Route path="/audit" element={<AuditPage />} />
    <Route path="/settings" element={<SettingsPage />} />
    <Route path="/settings/system" element={<SystemPage />} />
    <Route path="/help" element={<HelpPage />} />
    <Route path="/help/about" element={<AboutPage />} />
  </Routes></AppShell></UiPreferencesProvider></ThemeProvider></AuthProvider></StaticRouter>)
}

const heading = (html) => html.match(/<h2[^>]*>([^<]*)<\/h2>/)?.[1]

test('every page shows one heading, and its tabs mark where you are', () => {
  for (const [path, title, tab] of [['/incidents', 'Incidents', 'Cases'], ['/incidents/alerts', 'Incidents', 'Alerts'], ['/incidents/responses', 'Incidents', 'Responses'], ['/forecasts', 'Forecast model', 'Forecasts'], ['/forecasts/accuracy', 'Forecast model', 'How good is it\\?'], ['/hosts', 'Hosts', 'All hosts'], ['/hosts/paths', 'Hosts', 'Paths'], ['/reports', 'Reports', 'Sessions'], ['/settings/system', 'Settings', 'System health'], ['/help/about', 'Help', 'About']]) {
    const html = render(path)
    assert.equal(heading(html), title, path)
    assert.match(html, new RegExp(`aria-current="page"[^>]*>${tab}<`), path)
    assert.match(html, /SIMULATION/, path)
  }
})

test('alerts: search, filters and export', () => {
  const html = render('/incidents/alerts')
  assert.match(html, /Every detection of the current replay/)
  assert.match(html, /Export CSV/)
  assert.match(html, /Apply filters/)
})

test('one alert keeps its context and a way back', () => {
  const html = render('/incidents/alerts/evt-demo')
  assert.match(html, /href="\/incidents\/alerts"/)
  assert.match(html, /its host, risk and technique/)
})

test('hosts say that nothing is scanned', () => {
  assert.match(render('/hosts'), /nothing is scanned/)
  assert.match(render('/hosts/host-a'), /aria-busy="true"/)
})

test('audit and system pages say what they check', () => {
  const audit = render('/audit')
  assert.match(audit, /a changed entry breaks the chain/)
  assert.match(audit, /Verify chain/)
  assert.match(audit, /Checking audit log integrity/)
  assert.match(render('/settings/system'), /What the backend loaded/)
})

test('settings offer the saved display choices', () => {
  const html = render('/settings')
  assert.match(html, /Data density/)
  assert.match(html, /Default severity/)
  assert.match(html, /not what is detected or predicted/)
})

test('cases show their totals, and one case loads from its address', () => {
  const list = render('/incidents')
  assert.match(list, /Related alerts become one case/)
  assert.match(list, /High severity/)
  assert.match(render('/incidents/inc-ses-000001'), /Loading investigation/)
})

test('reports can be printed and exported', () => {
  assert.match(render('/reports'), /One report for each replay session/)
  const detail = render('/reports/ses-000001')
  assert.match(detail, /Print report/)
  assert.match(detail, /Export timeline CSV/)
})

test('forecast pages and responses start with a loading skeleton', () => {
  for (const path of ['/forecasts', '/forecasts/accuracy', '/forecasts/fc-000001', '/incidents/responses']) assert.match(render(path), /aria-busy="true"/, path)
})

test('help lists every tour, the steps, the keys and the words', () => {
  const html = render('/help')
  assert.equal((html.match(/aria-label="Start the /g) || []).length, 5)
  assert.match(html, /One attack, from start to report/)
  assert.match(html, /Keys in the live console/)
  assert.match(html, /Right first time/)
})

test('about states the scope, the limits and the credits', () => {
  const html = render('/help/about')
  assert.match(html, /Simulation environment/)
  assert.match(html, /Limitations/)
  assert.match(html, /Credits and licensing/)
  assert.match(html, /no vulnerability scan is run/i)
})
