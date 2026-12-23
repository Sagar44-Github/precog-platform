// The one list of pages: the sidebar, the phone menu, the titles, the tabs, the command search and the redirects from
// old addresses are all built from it.

export const PAGES = [
  {
    to: '/console', label: 'Live console', icon: 'activity', full: true,
    detail: 'The 3D console: attack, defend and forecast', keywords: 'workspace range 3d attack defend network map topology twin',
    subs: [
      { to: '/console/crypto', label: 'Crypto Lab', icon: 'lock', full: true, detail: 'One message encrypted step by step, five attacks, file lock, passwords, signatures', keywords: 'encryption aes key exchange cipher ecb gcm hash signature attack' },
      { to: '/console/stego', label: 'Stego Lab', icon: 'image', full: true, detail: 'Hide a message or file in a picture or sound, detect it, and see what destroys it', keywords: 'steganography hide picture photo sound lsb detect jpeg watermark' },
    ],
  },
  {
    to: '/scenarios', label: 'Scenarios', icon: 'play',
    detail: 'Choose, build or edit a scripted attack', keywords: 'scenario builder library script',
    tabs: [
      { to: '/scenarios', label: 'Library' },
      { to: '/scenarios/replay', label: 'Replay', full: true, detail: 'Play a scenario step by step, with the attacker\u2019s channel and the signed confirm step', keywords: 'replay studio console golden path demo channel feed steps breakpoints shadow cut' },
    ],
  },
  {
    to: '/incidents', label: 'Incidents', icon: 'shield',
    detail: 'Related alerts, collected into one case', keywords: 'cases investigation notes',
    tabs: [
      { to: '/incidents', label: 'Cases' },
      { to: '/incidents/alerts', label: 'Alerts', detail: 'Search every detection', keywords: 'events detections explorer' },
      { to: '/incidents/responses', label: 'Responses', detail: 'Preview, approve and confirm playbooks', keywords: 'containment governance approvals releases playbooks' },
    ],
  },
  {
    to: '/hosts', label: 'Hosts', icon: 'server',
    detail: 'Every simulated computer, its services and its risk', keywords: 'assets inventory directory',
    tabs: [
      { to: '/hosts', label: 'All hosts' },
      { to: '/hosts/paths', label: 'Paths', detail: 'How an attacker could reach a host, and what cutting a link would change', keywords: 'routes segmentation reach network twin' },
    ],
  },
  {
    to: '/forecasts', label: 'Forecast model', icon: 'radar',
    detail: 'Each prediction and whether it came true', keywords: 'forecast prediction precog explainability',
    tabs: [
      { to: '/forecasts', label: 'Forecasts' },
      { to: '/forecasts/accuracy', label: 'How good is it?', detail: 'Accuracy, calibration and new test runs', keywords: 'analytics evaluation metrics model calibration' },
      { to: '/forecasts/data', label: 'Data', detail: 'The data packs behind the simulation', keywords: 'datasets workspaces packs training' },
    ],
  },
  {
    to: '/reports', label: 'Reports', icon: 'reports',
    detail: 'Finished sessions, ready to review and export', keywords: 'sessions metrics export',
    tabs: [
      { to: '/reports', label: 'Sessions' },
      { to: '/reports/runs', label: 'Runs', detail: 'Past runs, and two of them side by side', keywords: 'run history compare' },
    ],
  },
  { to: '/audit', label: 'Audit log', icon: 'audit', detail: 'The hash-chained record of every action', keywords: 'hash chain verify log' },
  { to: '/class', label: 'Class game', icon: 'users', full: true, detail: 'The whole class votes on phones: where does the attacker go next?', keywords: 'quiz vote projector qr code students play kahoot score' },
  { to: '/mobile', label: 'Phone app', icon: 'smartphone', detail: 'Status, alerts, forecast, defending and history on a phone', keywords: 'mobile android defend' },
]

export const FOOT_PAGES = [
  {
    to: '/settings', label: 'Settings', icon: 'settings', detail: 'Theme, table density and default filters', keywords: 'preferences appearance',
    tabs: [
      { to: '/settings', label: 'Preferences' },
      { to: '/settings/system', label: 'System health', detail: 'Loaded modules, versions and checks', keywords: 'status backend modules' },
    ],
  },
  {
    to: '/help', label: 'Help', icon: 'help', detail: 'Tours, shortcuts and glossary', keywords: 'guide walkthrough keyboard',
    tabs: [
      { to: '/help', label: 'Guide' },
      { to: '/help/about', label: 'About', detail: 'What this project is, its limits and credits', keywords: 'credits licence disclosures' },
    ],
  },
]

/** Old address -> new one. `:name` parts are carried over; the query and the hash are kept. */
export const MOVED = {
  '/console-classic/*': '/scenarios/replay',
  '/replay/*': '/scenarios/replay',
  '/twin/*': '/hosts/paths',
  '/console/topology': '/hosts/paths',
  '/lab': '/console',
  '/alerts': '/incidents/alerts',
  '/alerts/:alertId': '/incidents/alerts/:alertId',
  '/containment': '/incidents/responses',
  '/analytics': '/forecasts/accuracy',
  '/datasets': '/forecasts/data',
  '/datasets/upload': '/forecasts/data',
  '/datasets/compare': '/forecasts/data',
  '/datasets/:id': '/forecasts/data/:id',
  '/runs': '/reports/runs',
  '/runs/compare': '/reports/runs/compare',
  '/runs/:runId': '/reports/runs/:runId',
  '/system': '/settings/system',
  '/about': '/help/about',
}

const ALL = [...PAGES, ...FOOT_PAGES]
const under = (path, to) => path === to || path.startsWith(`${to}/`)
const longest = (items, path) => items.filter((item) => under(path, item.to)).sort((a, b) => b.to.length - a.to.length)[0] || null

/** The page, sub-page and tab an address belongs to. `detail` is true below a tab, on the record of one item. */
export function whereIs(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/'
  const page = longest(ALL, path)
  if (!page) return { page: null, sub: null, tab: null, detail: false }
  const sub = longest(page.subs || [], path)
  const tab = longest(page.tabs || [], path)
  const own = tab || sub || page
  return { page, sub, tab, detail: path !== own.to }
}

/** Every address with a label, for the command search: pages, sub-pages, and tabs that are not the page itself. */
export function destinations() {
  return ALL.flatMap((page) => [page, ...(page.subs || []), ...(page.tabs || []).filter((t) => t.to !== page.to).map((t) => ({ icon: page.icon, ...t, parent: page.label }))])
}
