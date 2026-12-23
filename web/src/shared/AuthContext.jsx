import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { NetworkError, api } from './api.js'
import { forget, keepUser, savedUser } from '../areas/pwa/saved.js'
import { signIn } from '../areas/pwa/fingerprint.js'

const AuthContext = createContext(null)

const NOBODY = { username: null, role: null, permissions: null }
/** The part of the server's profile the pages use. The server checks every right again. */
const profile = (reply) => ({ username: reply.username, role: reply.role || null, permissions: reply.permissions || null })

export function AuthProvider({ children }) {
  const [user, setUser] = useState(NOBODY)
  const [checking, setChecking] = useState(true)
  // Who was signed in on this phone, while the server cannot be reached. The phone app then shows its last data, read-only.
  const [offlineUser, setOfflineUser] = useState(null)

  const enter = useCallback((reply) => {
    const next = profile(reply)
    setUser(next)
    setOfflineUser(null)
    if (next.username) keepUser(next)
    else forget()
  }, [])
  const check = useCallback(() => api.me().then(enter, (error) => {
    setUser(NOBODY)
    if (error instanceof NetworkError) setOfflineUser(savedUser())
  }).finally(() => setChecking(false)), [enter])
  useEffect(() => { check() }, [check])

  const value = {
    ...user,
    offlineUser,
    check,
    readOnly: user.role === 'viewer',
    checking,
    async login(name, password) { enter(await api.login(name, password)) },
    async loginWithFingerprint() { enter(await signIn()) },
    async logout() { await api.logout(); forget(); setUser(NOBODY) },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)

export function RequireAuth({ children }) {
  const { username, checking, offlineUser } = useAuth()
  const location = useLocation()
  if (checking) return <div className="center-page muted">Checking login...</div>
  if (!username && offlineUser && location.pathname.startsWith('/mobile')) return children
  if (!username) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}
