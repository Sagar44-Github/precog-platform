// The head of a workspace page: its name and its tabs. Every tab has its own address.
import { NavLink } from 'react-router-dom'
import { whereIs } from './pages.js'
import './page-head.css'

/** True where the page head shows the page's name, so the top bar does not repeat it. */
export const showsName = ({ page, sub, tab, detail }) => Boolean(page && !(sub || page).full && !tab?.full && !detail)

export default function PageHead({ pathname }) {
  const where = whereIs(pathname)
  const { page, sub, tab } = where
  // The console and the labs bring their own head; so does the replay, which keeps only the tabs.
  if (!page || (sub || page).full) return null
  const slim = !showsName(where)
  if (slim && !page.tabs) return null
  return (
    <header className={`page-head${slim ? ' is-slim' : ''}`}>
      {!slim && <h2>{page.label}</h2>}
      {page.tabs && <nav className="page-tabs" aria-label={`${page.label} sections`}>
        {page.tabs.map((t) => <NavLink key={t.to} to={t.to} end className={() => (t === tab ? 'is-on' : '')} aria-current={t === tab ? 'page' : undefined}>{t.label}</NavLink>)}
      </nav>}
    </header>
  )
}

/** The first line of a tab: what it shows, and its main actions. */
export function PageIntro({ children, actions }) {
  return <div className="page-intro"><p>{children}</p>{actions && <div className="page-actions">{actions}</div>}</div>
}

/** The top of one record: a way back, its name and its actions. */
export function RecordHead({ back, backLabel, title, children, actions }) {
  return (
    <div className="record-head">
      {back && <NavLink className="record-back" to={back} end>← {backLabel}</NavLink>}
      <div className="record-row"><div><h2>{title}</h2>{children && <p>{children}</p>}</div>{actions && <div className="page-actions">{actions}</div>}</div>
    </div>
  )
}
