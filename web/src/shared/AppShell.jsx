import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './AuthContext.jsx'
import { SimulationBadge } from './components.jsx'
import { Icon } from './icons.jsx'
import { ThemeToggle, useTheme } from './theme-context.jsx'
import ThemeLogo from './ThemeLogo.jsx'
import { api, apiGet } from './api.js'
import PageHead, { showsName } from './PageHead.jsx'
import { FOOT_PAGES, PAGES, destinations, whereIs } from './pages.js'
import TourLayer from './tour/TourLayer.jsx'
import './app-shell.css'

export function CommandPalette({ open, onClose }) {
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const { role } = useAuth()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef(null)
  const dialogRef = useRef(null)

  const commands = useMemo(() => [
    ...destinations().map(({ to, label, detail, icon, keywords, parent }) => ({ label: parent ? `${parent}: ${label}` : label, detail, icon, keywords, run: () => navigate(to) })),
    ...(role === 'viewer' ? [] : [{ label: 'Start a scenario', detail: 'Open the replay with the scripted attack ready to start', icon: 'play', keywords: 'golden path demo replay simulation run', run: () => navigate('/scenarios/replay') }]),
    { label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`, detail: 'Change the display theme', icon: theme === 'dark' ? 'sun' : 'moon', keywords: 'appearance color', run: toggleTheme },
  ], [navigate, role, theme, toggleTheme])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return commands
    return commands.filter((command) => `${command.label} ${command.detail} ${command.keywords}`.toLowerCase().includes(needle))
  }, [commands, query])

  useEffect(() => {
    if (!open) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
      if (event.key === 'ArrowDown' && filtered.length) { event.preventDefault(); setActive((index) => (index + 1) % filtered.length) }
      if (event.key === 'ArrowUp' && filtered.length) { event.preventDefault(); setActive((index) => (index - 1 + filtered.length) % filtered.length) }
      if (event.key === 'Enter' && filtered[active]) { event.preventDefault(); filtered[active].run(); onClose() }
      if (event.key === 'Tab') {
        const focusable = dialogRef.current?.querySelectorAll('input, button:not(:disabled)')
        if (!focusable?.length) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose, filtered, active])

  useEffect(() => {
    if (!open) return undefined
    setQuery('')
    setActive(0)
    const focus = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(focus)
  }, [open])

  if (!open) return null
  return (
    <div className="command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section ref={dialogRef} className="command-dialog" role="dialog" aria-modal="true" aria-labelledby="command-title">
        <h2 id="command-title" className="sr-only">Command palette</h2>
        <div className="command-search-row">
          <Icon name="search" />
          <input ref={inputRef} value={query} onChange={(event) => { setQuery(event.target.value); setActive(0) }} placeholder="Search pages and actions…" aria-label="Search commands" aria-controls="command-options" aria-activedescendant={filtered[active] ? `command-option-${active}` : undefined} />
          <kbd>Esc</kbd>
        </div>
        
        <div id="command-options" className="command-options" role="listbox" aria-label="Commands">
          {filtered.length ? filtered.map((command, index) => (
            <button
              type="button"
              role="option"
              id={`command-option-${index}`}
              aria-selected={index === active}
              className="command-option"
              key={command.label}
              onMouseEnter={() => setActive(index)}
              onClick={() => { command.run(); onClose() }}
            >
              <span className="command-option-icon"><Icon name={command.icon} size={18} /></span>
              <span className="command-option-copy"><b>{command.label}</b><small>{command.detail}</small></span>
              {index === active && <kbd>↵</kbd>}
            </button>
          )) : <p className="command-empty">No matching commands.</p>}
        </div>
        <footer className="command-hints"><span><kbd>↑</kbd><kbd>↓</kbd> to navigate</span><span><kbd>↵</kbd> to run</span></footer>
      </section>
    </div>
  )
}

/** A sidebar or drawer entry. `counts` holds the numbers shown next to an address. */
function PageLink({ item, className, size, counts, onClick }) {
  const count = counts[item.to]
  return (
    <NavLink to={item.to} end={Boolean(item.subs)} title={item.label} onClick={onClick} className={({ isActive }) => `${className}${isActive ? ' is-active' : ''}`}>
      <Icon name={item.icon} size={size} /><span>{item.label}</span>
      {count ? <b className="app-nav-count" aria-label={`${count.value} ${count.label}`}>{count.value}</b> : null}
    </NavLink>
  )
}

function PageLinks({ pages, className, size = 20, subSize = 16, counts = {} }) {
  return pages.flatMap((page) => [
    <PageLink key={page.to} item={page} className={className} size={size} counts={counts} />,
    ...(page.subs || []).map((sub) => <PageLink key={sub.to} item={sub} className={`${className} is-sub`} size={subSize} counts={counts} />),
  ])
}

export default function AppShell({ children }) {
  const { username, role, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [openIncidents, setOpenIncidents] = useState(0)
  const [incidentNotice, setIncidentNotice] = useState(false)
  const [pendingResponses, setPendingResponses] = useState(0)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [workspaces, setWorkspaces] = useState([])
  const [activeWorkspace, setActiveWorkspace] = useState('')
  const [workspaceMessage, setWorkspaceMessage] = useState('')
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false)
  const where = whereIs(location.pathname)
  const pageTitle = (where.sub || where.page)?.label || 'Precog SOC'
  const counts = {
    ...(openIncidents > 0 ? { '/incidents': { value: openIncidents, label: 'open incidents' } } : {}),
    ...(pendingResponses > 0 ? { '/incidents/responses': { value: pendingResponses, label: 'responses waiting for approval' } } : {}),
  }
  const activeWorkspaceInfo = workspaces.find((item) => item.id === activeWorkspace)
  const closePalette = () => setPaletteOpen(false)

  useEffect(() => { setMobileNavOpen(false) }, [location.pathname])

  useEffect(() => {
    let alive = true
    api.workspaces().then((reply) => {
      if (!alive) return
      setWorkspaces(reply.workspaces || [])
      setActiveWorkspace(reply.active_workspace || '')
    }).catch(() => { if (alive) setWorkspaceMessage('Workspace list unavailable') })
    return () => { alive = false }
  }, [])

  async function changeWorkspace(event) {
    const nextId = event.target.value
    if (!nextId || nextId === activeWorkspace) return
    const next = workspaces.find((item) => item.id === nextId)
    if (role === 'viewer') {
      setWorkspaceMessage('Viewer role can inspect workspace details but cannot switch datasets.')
      event.target.value = activeWorkspace
      return
    }
    if (!next || next.status === 'unavailable') {
      setWorkspaceMessage('This dataset is not installed in this environment.')
      event.target.value = activeWorkspace
      return
    }
    if (!window.confirm(`Switch to ${next.name}? The current replay state will reset; saved workspace history stays isolated.`)) {
      event.target.value = activeWorkspace
      return
    }
    setSwitchingWorkspace(true)
    setWorkspaceMessage('Switching dataset…')
    try {
      await api.activateWorkspace(nextId)
      setActiveWorkspace(nextId)
      window.location.reload()
    } catch (error) {
      setWorkspaceMessage(error.message || 'Dataset switch failed.')
      event.target.value = activeWorkspace
    } finally { setSwitchingWorkspace(false) }
  }

  useEffect(() => {
    if (!username) return undefined
    let alive = true
    const refresh = async () => {
      try {
        const result = await apiGet('/api/x/incidents?status=open&limit=1')
        if (!alive) return
        setOpenIncidents((previous) => {
          if (result.total > previous) setIncidentNotice(true)
          return result.total
        })
      } catch { /* the console still works if incident polling is unavailable */ }
    }
    refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [username])

  useEffect(() => {
    if (!username) return undefined
    let alive = true
    const refresh = async () => {
      try {
        const records = await apiGet('/api/x/containment/governance?limit=100')
        if (!alive) return
        const pending = [...records.approvals, ...records.releases].filter((item) => ['pending_approval', 'pending_confirmation'].includes(item.status)).length
        setPendingResponses(pending)
      } catch { /* governance can be opened directly if polling is unavailable */ }
    }
    refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [username])

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  async function signOut() {
    try { await logout() } finally { navigate('/login', { replace: true }) }
  }

  return (
    <div className="app-shell">
      <aside className="app-sidebar" aria-label="Workspace navigation">
        <Link to="/" className="app-brand" title="Return to landing page">
          <ThemeLogo className="brand-mark" />
          <span className="brand-copy"><b>Precog <strong>SOC</strong></b><small>Simulation lab</small></span>
        </Link>
        <nav className="app-primary-nav" aria-label="Main navigation">
          <PageLinks pages={PAGES} className="app-nav-link" counts={counts} />
        </nav>
        <div className="app-sidebar-spacer" />
        <nav className="app-foot-nav" aria-label="Settings and help"><PageLinks pages={FOOT_PAGES} className="app-nav-link" /></nav>
        <div className="app-account">
          <span className="account-avatar" aria-hidden="true">{(username || 'A').slice(0, 1).toUpperCase()}</span>
          <span className="account-copy"><b>{username || 'Operator'}</b><small>{role || 'operator'}</small></span>
          <button type="button" className="icon-button account-logout" onClick={signOut} aria-label="Sign out" title="Sign out"><Icon name="logout" size={17} /></button>
        </div>
      </aside>
      <div className="app-main">
        <header className="app-topbar">
          <button type="button" className="mobile-menu-trigger" aria-label="Open navigation" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}><span /><span /><span /></button>
          <Link to="/" className="mobile-brand" aria-label="Precog SOC home"><ThemeLogo className="brand-mark" /></Link>
          <div className={`app-breadcrumb${showsName(where) ? ' is-titled' : ''}`}>{where.sub && <><span>{where.page.label}</span><Icon name="chevron" size={15} /></>}<h1>{pageTitle}</h1></div>
          <div className="app-top-actions">
            <label className="workspace-switcher"><span>Dataset</span><select aria-label="Active dataset workspace" value={activeWorkspace} disabled={switchingWorkspace || !workspaces.length || role === 'viewer'} onChange={changeWorkspace} title={`${activeWorkspaceInfo ? `${activeWorkspaceInfo.name}. ` : ''}${role === 'viewer' ? 'Viewer role is read only' : 'Switching resets the current replay state'}`}>
              {workspaces.map((item) => <option key={item.id} value={item.id} disabled={item.status === 'unavailable'}>{item.id}{item.status === 'unavailable' ? ' · unavailable' : ''}</option>)}
            </select></label>
            {incidentNotice && <Link className="incident-notice" to="/incidents" onClick={() => setIncidentNotice(false)}>New incident</Link>}
            <button type="button" className="command-trigger" onClick={() => setPaletteOpen(true)} aria-label="Search, Ctrl K" aria-keyshortcuts="Control+K" aria-haspopup="dialog" aria-expanded={paletteOpen}>
              <Icon name="search" size={17} /><span>Search</span>{' '}<kbd aria-hidden="true">Ctrl K</kbd>
            </button>
            <ThemeToggle className="top-theme-toggle" />
            <SimulationBadge />
          </div>
        </header>
        {workspaceMessage && <p className="workspace-switch-message" role="status">{workspaceMessage}</p>}
        <div className="app-shell-content"><PageHead pathname={location.pathname} />{children}</div>
        <TourLayer />
      </div>
      <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
        <NavLink to="/console" end className={({ isActive }) => `mobile-bottom-link${isActive ? ' is-active' : ''}`}><Icon name="activity" /><span>Console</span></NavLink>
        <NavLink to="/incidents" className={({ isActive }) => `mobile-bottom-link${isActive ? ' is-active' : ''}`}><Icon name="shield" />{openIncidents > 0 && <i className="mobile-nav-dot" aria-label={`${openIncidents} open incidents`} />}<span>Incidents</span></NavLink>
        <NavLink to="/forecasts" className={({ isActive }) => `mobile-bottom-link${isActive ? ' is-active' : ''}`}><Icon name="radar" /><span>Forecast</span></NavLink>
        <button type="button" className={`mobile-bottom-link${mobileNavOpen ? ' is-active' : ''}`} aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}><Icon name="layers" /><span>More</span></button>
      </nav>
      {mobileNavOpen && <div className="mobile-nav-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileNavOpen(false) }}>
        <section className="mobile-nav-drawer" role="dialog" aria-modal="true" aria-label="Workspace navigation">
          <header><Link to="/" className="mobile-drawer-brand"><ThemeLogo className="brand-mark" /><b>Precog <strong>SOC</strong></b></Link><button type="button" className="icon-button" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)}><Icon name="close" /></button></header>
          <div className="mobile-drawer-scroll">
            <label className="mobile-workspace-switcher"><span>Active dataset</span><select aria-label="Active dataset workspace" value={activeWorkspace} disabled={switchingWorkspace || !workspaces.length || role === 'viewer'} onChange={changeWorkspace}>{workspaces.map((item) => <option key={item.id} value={item.id} disabled={item.status === 'unavailable'}>{item.id}{item.status === 'unavailable' ? ' · unavailable' : ''}</option>)}</select>{role === 'viewer' && <small>Viewer role is read only.</small>}</label>
            <PageLinks pages={[...PAGES, ...FOOT_PAGES]} className="mobile-drawer-link" size={19} subSize={18} counts={counts} />
          </div>
          <footer><span className="mobile-user-avatar">{(username || 'A').slice(0, 1).toUpperCase()}</span><span><b>{username}</b><small>{role || 'operator'}</small></span><button type="button" className="icon-button" onClick={signOut} aria-label="Sign out"><Icon name="logout" size={18} /></button></footer>
        </section>
      </div>}
      <CommandPalette open={paletteOpen} onClose={closePalette} />
    </div>
  )
}
