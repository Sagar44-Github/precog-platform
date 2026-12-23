import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { Route, Routes } from 'react-router-dom'
import { StaticRouter } from 'react-router-dom/server.js'
import { AuthProvider } from '../../shared/AuthContext.jsx'
import { ThemeProvider } from '../../shared/theme-context.jsx'
import DatasetsPage, { DatasetDetailPage } from './index.jsx'

function render(path) {
  return renderToStaticMarkup(<StaticRouter location={path}><AuthProvider><ThemeProvider><Routes>
    <Route path="/forecasts/data" element={<DatasetsPage />} />
    <Route path="/forecasts/data/:id" element={<DatasetDetailPage />} />
  </Routes></ThemeProvider></AuthProvider></StaticRouter>)
}

test('the data page and one data pack open from their addresses', () => {
  assert.match(render('/forecasts/data'), /The networks and recorded data this simulation can use/)
  assert.match(render('/forecasts/data/demo-6'), /href="\/forecasts\/data"/)
})
