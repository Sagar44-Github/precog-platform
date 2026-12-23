import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom/server.js'
import { AuthProvider } from './AuthContext.jsx'
import LoginPage from './LoginPage.jsx'
import { ThemeProvider } from './theme-context.jsx'

test('sign-in has one form with named fields, a place for errors and a way back', () => {
  const html = renderToStaticMarkup(<StaticRouter location="/login"><AuthProvider><ThemeProvider><LoginPage /></ThemeProvider></AuthProvider></StaticRouter>)
  assert.equal((html.match(/<form\b/g) || []).length, 1)
  for (const text of ['<h1>Sign in</h1>', 'for="login-username">Username', 'for="login-password">Password', 'Show password', 'Back to the front page', 'SIMULATION']) assert.ok(html.includes(text), `expected ${text}`)
  assert.match(html, /autoComplete="current-password"/i)
  assert.match(html, /role="alert"/)
})
