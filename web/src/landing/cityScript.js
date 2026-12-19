// Pure helpers for the landing page's 3D city (three/LandingCity.jsx): kept free of WebGL so they can be
// unit-tested.
import data from './data.generated.json'
import { demoState } from './demoState.js'

/** Shortest route between two nodes over the network's links (breadth-first). */
export function routeBetween(net, from, to) {
  const next = new Map()
  for (const link of net.links) {
    if (!next.has(link.a)) next.set(link.a, [])
    if (!next.has(link.b)) next.set(link.b, [])
    next.get(link.a).push([link.b, link.id])
    next.get(link.b).push([link.a, link.id])
  }
  const prev = new Map([[from, null]])
  const queue = [from]
  while (queue.length) {
    const node = queue.shift()
    if (node === to) break
    for (const [peer, linkId] of next.get(node) || []) {
      if (prev.has(peer)) continue
      prev.set(peer, [node, linkId])
      queue.push(peer)
    }
  }
  if (!prev.has(to)) return { path: [from, to], links: [] }
  const path = [to]
  const links = []
  let cursor = to
  while (prev.get(cursor)) {
    const [node, linkId] = prev.get(cursor)
    path.unshift(node)
    links.unshift(linkId)
    cursor = node
  }
  return { path, links }
}

/** The range "session view" that matches a Golden Path step. */
export function landingSession(step) {
  const state = demoState(step)
  const sim = data.simulation
  const hosts = {}
  if (state.detected) hosts[sim.entryHost] = { state: 'compromised', detected: true }
  if (state.contained) hosts[sim.attemptedTo] = { state: 'contained' }
  const forecast = state.forecast
    ? {
      forecast_id: 'landing-golden-path',
      status: 'pending',
      from_host: sim.attemptedFrom,
      targets: data.forecast.candidates.map((c, i) => ({ host_id: c.hostId, confidence: c.confidence, rank: i + 1 })),
    }
    : null
  return {
    status: 'active',
    hosts,
    links: {},
    isolated_zones: [],
    defender: { inspect_links: [] },
    attacker: { position: state.detected ? sim.entryHost : null },
    forecast,
  }
}
