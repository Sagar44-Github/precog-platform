import { createContext, useContext, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { api } from './api.js'

const AuthContext = createContext(null)

const NOBODY = { username: null, role: null, permissions: null }
/** The part of the server's profile the pages use. The server checks every right again. */
const profile = (reply) => ({ username: reply.username, role: reply.role || null, permissions: reply.permissions || null })

export function AuthProvider({ children }) {
  const [user, setUser] = useState(NOBODY)
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    api.me().then((reply) => setUser(profile(reply)), () => setUser(NOBODY)).finally(() => setChecking(false))
  }, [])

  const value = {
    ...user,
    readOnly: user.role === 'viewer',
    checking,
    async login(name, password) { setUser(profile(await api.login(name, password))) },
    async logout() { await api.logout(); setUser(NOBODY) },
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)

export function RequireAuth({ children }) {
  const { username, checking } = useAuth()
  const location = useLocation()
  if (checking) return <div className="center-page muted">Checking login...</div>
  if (!username) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return children
}
