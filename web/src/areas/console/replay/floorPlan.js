// Puts the active dataset on the live console's floor plan, so the replay and the live console look the same.
// Pure functions (no three.js), tested in floorPlan.test.js.
import demo from '../range/fixtures/demo-6.json'
import { RACK_SLOTS } from '../range/world/scale.js'

/** Dataset zone names that mean one of the floor plan's rooms. Any other zone gets a plain server room of its own. */
const ROOM = { user: 'campus', dmz: 'dmz', edge: 'dmz', server: 'servers', internal: 'servers', application: 'servers', data: 'datacenter', core: 'core', control: 'core', iot: 'iot' }
const GUARDED = ['datacenter', 'core']

/** The model for a host, from the words in its role; the first match wins. */
const LOOKS = [
  [/firewall|proxy|balancer/, 'rack_server'], [/vpn|jump/, 'vpn_gateway'], [/router/, 'rack_server'], [/laptop/, 'laptop'],
  [/workstation|domain-user/, 'workstation'], [/domain.controller/, 'domain_controller'], [/database/, 'database'],
  [/backup|object|storage/, 'storage'], [/file|source-control/, 'file_server'], [/mail/, 'mail_server'], [/web/, 'web_server'],
  [/broker/, 'mqtt_broker'], [/camera/, 'iot_camera'], [/sensor/, 'iot_sensor'], [/printer/, 'printer'], [/plc/, 'plc'],
]
export const typeOf = (role = '') => LOOKS.find(([words]) => words.test(role.toLowerCase()))?.[1] || 'app_server'

const FREE = new Set(['workstation', 'laptop', 'iot_camera', 'iot_sensor', 'printer', 'plc'])
const words = (text) => text.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** The floor plan for a /api/x/network/topology reply (or any `{hosts: [{host_id, name, zone, role, criticality}]}`). */
export function floorPlan(topology) {
  const listed = topology?.hosts || []
  if (!listed.length) return null
  const drawn = new Set(demo.hosts.map((h) => h.id))
  if (listed.length === demo.hosts.length && listed.every((h) => drawn.has(h.host_id))) return demo

  const names = new Map()
  const hosts = listed.map((h) => {
    const zone = ROOM[h.zone] || h.zone
    if (!names.has(zone)) names.set(zone, words(h.zone))
    else if (!names.get(zone).toLowerCase().split(' and ').includes(words(h.zone).toLowerCase())) names.set(zone, `${names.get(zone)} and ${words(h.zone).toLowerCase()}`)
    return { id: h.host_id, name: h.name, zone, type: typeOf(h.role), role: h.role, criticality: h.criticality ?? 0, rack: null, slot: null, services: [], vulns: [] }
  })
  const zones = [...names].map(([id, name]) => ({ id, name, host_count: hosts.filter((h) => h.zone === id).length }))
  // The most critical guarded host stands in the vault.
  const crown = hosts.filter((h) => GUARDED.includes(h.zone)).sort((a, b) => b.criticality - a.criticality || a.id.localeCompare(b.id))[0]
  if (crown) crown.crown_jewel = true
  // Big server rooms use racks; a handful of servers stand on the floor.
  for (const zone of zones) {
    const servers = hosts.filter((h) => h.zone === zone.id && !h.crown_jewel && !FREE.has(h.type))
    if (servers.length > RACK_SLOTS) servers.forEach((h, i) => { h.rack = `${zone.id}-r${String(Math.floor(i / RACK_SLOTS) + 1).padStart(2, '0')}`; h.slot = i % RACK_SLOTS })
  }

  const infra = [
    { id: 'internet', name: 'Internet', type: 'internet', zone: 'edge' }, { id: 'edge-fw', name: 'Edge firewall', type: 'firewall', zone: 'edge' },
    { id: 'core-rtr', name: 'Core router', type: 'router', zone: 'edge' },
    ...(zones.some((z) => GUARDED.includes(z.id)) ? [{ id: 'dc-fw', name: 'Inner firewall', type: 'firewall', zone: 'edge' }] : []),
    ...zones.map((z) => ({ id: `sw-${z.id}`, name: `${z.name} switch`, type: 'switch', zone: z.id })),
  ]
  const link = (a, b, kind) => ({ id: `${a}~${b}`, a, b, kind, base_load: 0.3 })
  const links = [
    link('internet', 'edge-fw', 'wan'), link('edge-fw', 'core-rtr', 'trunk'),
    ...(infra.some((i) => i.id === 'dc-fw') ? [link('core-rtr', 'dc-fw', 'trunk')] : []),
    ...zones.map((z) => link(GUARDED.includes(z.id) ? 'dc-fw' : z.id === 'dmz' ? 'edge-fw' : 'core-rtr', `sw-${z.id}`, GUARDED.includes(z.id) || z.id === 'dmz' ? 'trunk' : 'uplink')),
    ...hosts.map((h) => link(`sw-${h.zone}`, h.id, 'access')),
  ]
  return { preset: 'workspace', name: 'Active dataset', hosts, zones, infra, links, firewall_rules: [], crown_jewel: crown?.id || null }
}

/** The host the attacker works from: the last one on the path that is still compromised. */
export function attackerHost(state) {
  const states = new Map((state?.graph?.hosts || []).map((h) => [h.host_id, h.state]))
  return [...(state?.graph?.compromised_path || [])].reverse().find((id) => states.get(id) === 'compromised') || null
}

/** The replay's world state in the shape the 3D scene and the 2D map read. */
export function sceneState(state) {
  const hosts = {}
  for (const h of state?.graph?.hosts || []) if (h.state && h.state !== 'normal') hosts[h.host_id] = { state: h.state, detected: h.state === 'compromised' }
  const forecast = state?.forecast?.status === 'pending' ? state.forecast : null
  return {
    status: Object.keys(hosts).length ? 'active' : 'ready',
    hosts, links: {}, isolated_zones: [], defender: { inspect_links: [] },
    attacker: { position: attackerHost(state) },
    forecast: forecast && { forecast_id: forecast.forecast_id, status: 'pending', from_host: forecast.from_host, targets: forecast.targets.map((t, i) => ({ host_id: t.host_id, confidence: t.confidence, rank: i + 1 })) },
  }
}

/** What to animate between two states: the attacker's moves, and hosts that were shadowed or contained. */
export function moments(before, after) {
  if (!before || !after) return []
  const was = new Map((before.graph?.hosts || []).map((h) => [h.host_id, h.state]))
  const path = after.graph?.compromised_path || []
  const out = []
  for (const { host_id: id, state } of after.graph?.hosts || []) {
    if (state === was.get(id)) continue
    if (state === 'compromised' && was.get(id) === 'normal') out.push({ type: 'breach', from: path[path.indexOf(id) - 1] || 'internet', to: id })
    else if (state === 'shadowed' || state === 'contained') out.push({ type: state, to: id })
  }
  return out
}
