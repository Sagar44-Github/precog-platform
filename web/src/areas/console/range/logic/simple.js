// Simple mode helpers: the goal for each mode, the recommended next action, the short contextual action list,
// the grouped timeline, the glossary and the legend. Pure, so every rule here is unit-tested.
// Tone: plain, calm English; every "attack" is a labelled state change inside a closed simulation.
import { ACTIONS_BY_ID, checkAction, sidesFor } from './actions.js'

export const UI_MODES = [
  { id: 'simple', label: 'Simple', text: 'The essentials: your goal, the map and a few suggested actions.' },
  { id: 'advanced', label: 'Advanced', text: 'Everything: all actions, counters, the full timeline and the graphics inspector.' },
]

const hostName = (network, id) => network?.hosts?.find((h) => h.id === id)?.name || id

/** The goal banner for a mode. */
export function goalFor(session, network) {
  if (!session) return { title: 'Choose a mode and press Start', text: 'Pick who you play and a scenario. Everything here is a simulation; nothing touches a real network.' }
  const jewel = hostName(network, network?.crown_jewel) || 'the crown jewel'
  if (session.status && session.status !== 'active') return { title: 'The session has ended', text: 'Open Results to see how it went, or press Reset to play again. It was a simulation.' }
  switch (session.mode) {
    case 'red': return { title: `Reach ${jewel}`, text: `You play the attacker in a simulation. Get a foothold, move host by host, and take data out of ${jewel}.` }
    case 'blue': return { title: `Keep the attacker away from ${jewel}`, text: 'You play the defender in a simulation. Watch the forecast, then shadow or contain the host it points at.' }
    case 'auto': return { title: `Defend ${jewel} against the automatic attacker`, text: 'The simulated attacker moves on its own each tick. Use the forecast to act before it gets there.' }
    default: return { title: 'Try both sides', text: `Break in as the attacker, then defend ${jewel} with the forecast. Everything here is a simulation.` }
  }
}

function edgesFrom(network, held) {
  return (network?.attack_edges || []).filter((e) => held.has(e.src) && !held.has(e.dst))
    .sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0) || a.dst.localeCompare(b.dst))
}

/**
 * The single next action Simple mode suggests, or null. Deterministic for a given state.
 * Returns { id, side, target, why }.
 */
export function recommendAction(session, network) {
  if (!session || session.status !== 'active') return null
  const sides = sidesFor(session.mode)
  const hosts = session.hosts || {}
  const held = new Set(session.attacker?.foothold || [])
  const forecast = (session.forecast?.targets || []).slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
  const defend = () => {
    const top = forecast.find((t) => (hosts[t.host_id]?.state || 'normal') === 'normal' && !hosts[t.host_id]?.decoy)
    if (top) return { id: 'shadow', side: 'defender', target: top.host_id, why: `Precog predicts ${hostName(network, top.host_id)} is next (${Math.round((top.confidence ?? 0) * 100)}%). Shadow it so the attacker lands on a decoy.` }
    const breached = Object.entries(hosts).find(([, st]) => st.state === 'compromised')
    if (breached) return { id: 'contain', side: 'defender', target: breached[0], why: `${hostName(network, breached[0])} is held by the attacker. Contain it to cut it off.` }
    return null
  }
  const attack = () => {
    if (!held.size) {
      const entry = (network?.entry_points || []).find((id) => hosts[id]?.state !== 'compromised' && hosts[id]?.state !== 'contained')
      return entry ? { id: 'initial_access', side: 'attacker', target: entry, why: `${hostName(network, entry)} faces the internet. Start there to get a foothold.` } : null
    }
    const jewel = network?.crown_jewel
    if (jewel && held.has(jewel)) return { id: 'exfiltrate', side: 'attacker', target: jewel, why: `You hold ${hostName(network, jewel)}. Take the data out.` }
    for (const edge of edgesFrom(network, held)) {
      const st = hosts[edge.dst]
      if (!st || ['contained', 'shadowed'].includes(st.state)) continue
      if (st.scanned) return { id: 'exploit', side: 'attacker', target: edge.dst, why: `${hostName(network, edge.dst)} has a known weakness from your scan. Exploit it.` }
      return { id: 'scan', side: 'attacker', target: null, why: 'Scan from your foothold to find weaknesses on the next hosts.' }
    }
    return null
  }
  if (sides.length === 1) return sides[0] === 'attacker' ? attack() : defend()
  // Sandbox: get a foothold first, then answer the forecast, then keep attacking.
  if (!held.size) return attack()
  return defend() || attack()
}

/**
 * Up to `max` actions for the Simple action bar: the recommended one first, then what the selection allows.
 * Each entry is the checkAction result plus meta, so disabled entries carry their reason.
 */
export function contextActions(context, max = 4) {
  const { session, network, selection } = context
  if (!session) return []
  const sides = sidesFor(session.mode)
  const rec = recommendAction(session, network)
  const out = []
  const push = (id, extra = {}) => {
    if (out.some((a) => a.id === id) || out.length >= max) return
    const meta = ACTIONS_BY_ID[id]
    if (!meta || !sides.includes(meta.side)) return
    out.push({ ...meta, ...checkAction(id, context), ...extra })
  }
  if (rec) {
    const sel = rec.target && selection?.id !== rec.target ? { kind: 'host', id: rec.target } : selection
    push(rec.id, { recommended: true, why: rec.why, ...checkAction(rec.id, { ...context, selection: rec.target ? sel : selection }), target: rec.target ?? undefined })
  }
  if (selection?.kind === 'host') {
    const order = ['initial_access', 'scan', 'exploit', 'lateral_move', 'exfiltrate', 'shadow', 'contain', 'patch', 'cut_channel']
    for (const id of order) {
      const r = checkAction(id, context)
      if (r.enabled) push(id)
    }
  }
  return out
}

/** Groups consecutive timeline events with the same actor, action, target and result ("Exfiltrate internet x6"). */
export function groupEvents(events) {
  const groups = []
  for (const e of events || []) {
    if (e.action === 'tick') continue
    const key = `${e.actor}|${e.action}|${e.target ?? ''}|${e.result}`
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.count += 1
      last.last = e
      last.seqs.push(e.seq)
    } else groups.push({ key, first: e, last: e, count: 1, seqs: [e.seq] })
  }
  return groups
}

export const GLOSSARY = {
  simulation: 'Everything in this console is a simulation: actions change labelled states in a closed model, never a real network.',
  foothold: 'A host the simulated attacker controls and can act from.',
  'entry point': 'A host reachable from the internet, where an attack can start.',
  'crown jewel': 'The most valuable host in the scenario: the attacker wants it, the defender protects it.',
  forecast: 'Precog\u2019s model estimate of where the attacker is likely to go next, with a confidence.',
  shadow: 'Swap a host for a decoy twin. The attacker lands in a trap while the real host stays safe.',
  contain: 'Cut a host off the network. Strong, but it also stops the host doing its job.',
  'cut channel': 'Sever one network link, or every link of a host.',
  decoy: 'A fake host made to look tempting, so the attacker reveals itself.',
  honeytoken: 'A hidden, signed marker inside data. If it turns up elsewhere, the data was taken.',
  exfiltrate: 'Copy data out of the network to the internet.',
  'lateral move': 'Move from one held host to a neighbour.',
  persistence: 'A foothold that survives a reboot.',
  c2: 'Command and control: messages between the attacker and the hosts it holds.',
  'audit chain': 'Every event is hashed into a chain, so changing any past event breaks the chain.',
}

/** Legend: what each colour and shape means. Colour is never the only cue. */
export const LEGEND = [
  { id: 'happened', token: '--range-happened', shape: 'diamond', label: 'Happened', text: 'Compromised: the attacker holds it. Red, with a diamond mark.' },
  { id: 'predicted', token: '--range-predicted', shape: 'dashed-ring', label: 'Predicted', text: 'Forecast target: Precog expects the attacker here next. Violet, dashed ring and a percentage.' },
  { id: 'defended', token: '--range-defended', shape: 'square', label: 'Defended', text: 'Contained by the defender. Teal, with a square mark.' },
  { id: 'shadowed', token: '--range-shadow', shape: 'twin', label: 'Shadowed', text: 'Swapped for a decoy twin. Slate, dashed outline.' },
  { id: 'link', token: '--range-conduit', shape: 'line', label: 'Link', text: 'A network link. Moving dashes show traffic; a gap means it is cut.' },
  { id: 'encrypted', token: '--range-encrypted', shape: 'line', label: 'Encrypted', text: 'A link carrying encrypted traffic.' },
]
