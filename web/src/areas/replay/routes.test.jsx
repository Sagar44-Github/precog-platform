import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { Route, Routes } from 'react-router-dom'
import { RunComparePage, RunDetailPage, RunListPage, ScenarioBuilderPage, ScenarioLibraryPage } from './index.jsx'
import AppShell from '../../shared/AppShell.jsx'
import { AuthProvider } from '../../shared/AuthContext.jsx'
import { ThemeProvider } from '../../shared/theme-context.jsx'

function render(location) {
  return renderToStaticMarkup(
    <StaticRouter location={location}>
      <AuthProvider><ThemeProvider><AppShell><Routes>
        <Route path="/scenarios" element={<ScenarioLibraryPage />} />
        <Route path="/scenarios/new" element={<ScenarioBuilderPage />} />
        <Route path="/scenarios/:scenarioId/edit" element={<ScenarioBuilderPage />} />
        <Route path="/reports/runs" element={<RunListPage />} />
        <Route path="/reports/runs/compare" element={<RunComparePage />} />
        <Route path="/reports/runs/:runId" element={<RunDetailPage />} />
      </Routes></AppShell></ThemeProvider></AuthProvider>
    </StaticRouter>,
  )
}

test('the scenario library renders in the shell with the simulation label', () => {
  const library = render('/scenarios')
  assert.match(library, /Scenarios/)
  assert.match(library, /SIMULATION/)
  assert.match(library, /href="\/scenarios\/new"/)
  assert.match(library, /href="\/scenarios\/replay"/)
})

test('new and edit addresses open the builder', () => {
  assert.match(render('/scenarios/new'), /Build a scenario/)
  assert.match(render('/scenarios/user-demo/edit'), /Edit scenario/)
})

test('run list, run report and comparison addresses resolve', () => {
  assert.match(render('/reports/runs'), /aria-current="page"[^>]*>Runs</)
  assert.match(render('/reports/runs/RUN-000001'), /RUN-000001/)
  assert.match(render('/reports/runs/compare?a=RUN-000001&b=RUN-000002'), /Two runs side by side/)
})
