// Action catalogue for the cyber range and the rules that decide which actions a selection allows.
// The server validates everything again; these rules only keep the HUD honest about what will work.

export const ATTACKER_ACTIONS = [
  { id: 'initial_access', label: 'Initial access', key: '1', target: 'host', glyph: 'door', text: 'Phish a workstation or exploit an exposed DMZ service from the internet.' },
  { id: 'scan', label: 'Scan', key: '2', target: 'host-optional', glyph: 'radar', text: 'Probe a host for services and weaknesses (no target: sweep from every foothold).' },
  { id: 'brute_force', label: 'Brute-force', key: '3', target: 'host', glyph: 'key', text: 'Guess credentials on a reachable login service.' },
  { id: 'exploit', label: 'Exploit', key: '4', target: 'host', glyph: 'bolt', text: 'Use a weakness found by a scan.' },
  { id: 'lateral_move', label: 'Lateral move', key: '5', target: 'host', glyph: 'arrow', text: 'Move from a held host to a neighbour over an allowed service.' },
  { id: 'exfiltrate', label: 'Exfiltrate', key: '6', target: 'held', glyph: 'upload', text: 'Stream data from a held host to the internet.' },
  { id: 'persist', label: 'Plant persistence', key: '7', target: 'held', glyph: 'anchor', text: 'Survive reboots on a held host.' },
  { id: 'send_encrypted', label: 'Encrypted C2', key: '8', target: 'held-source', glyph: 'lock', text: 'Send a real AES-256-GCM sealed command packet from a held host.' },
  { id: 'hide_in_image', label: 'Hide in image', key: '9', target: 'held', glyph: 'image', text: 'Smuggle data out inside a PNG using LSB steganography.' },
]

export const DEFENDER_ACTIONS = [
  { id: 'contain', label: 'Contain', key: 'C', target: 'host', glyph: 'shield', confirm: true, text: 'Cut a host off the network (asks for confirmation).' },
  { id: 'shadow', label: 'Shadow', key: 'S', target: 'host', glyph: 'twin', text: 'Swap in a holographic decoy twin: the attacker lands in a trap, the real host is safe.' },
  { id: 'cut_channel', label: 'Cut channel', key: 'X', target: 'link-or-host', glyph: 'scissors', confirm: true, text: 'Sever a link (or every link of a host).' },
  { id: 'isolate_zone', label: 'Isolate zone', key: 'Z', target: 'zone', glyph: 'dome', confirm: true, text: 'Drop a barrier around a whole district: big impact, asks for confirmation.' },
  { id: 'rotate_keys', label: 'Rotate keys', key: 'R', target: 'none', glyph: 'cycle', text: 'New X25519 keys on every inter-zone link; stolen keys stop working.' },
  { id: 'patch', label: 'Patch', key: 'P', target: 'host', glyph: 'patch', text: 'Close the open weaknesses on a host.' },
  { id: 'deploy_decoy', label: 'Deploy decoy', key: 'D', target: 'zone', glyph: 'hologram', text: 'Add a honeypot host with a tempting weakness to a district.' },
  { id: 'inspect', label: 'Inspect traffic', key: 'I', target: 'link-or-host', glyph: 'eye', text: 'Inline inspection: packets crossing it are modified and must re-authenticate.' },
]

export const ACTIONS_BY_ID = Object.fromEntries([...ATTACKER_ACTIONS.map((a) => [a.id, { ...a, side: 'attacker' }]), ...DEFENDER_ACTIONS.map((a) => [a.id, { ...a, side: 'defender' }])])

export function sidesFor(mode) {
  if (mode === 'red') return ['attacker']
  if (mode === 'blue' || mode === 'auto') return ['defender']
  return ['attacker', 'defender']
}

function hostOf(selection) {
  return selection && selection.kind === 'host' ? selection.id : null
}

/**
 * Decides whether one action can run for the current selection.
 * Returns { enabled, reason, target, source }: target/source are what the request should send.
 */
export function checkAction(action, { session, network, selection, readOnly = false } = {}) {
  const meta = ACTIONS_BY_ID[action]
  if (!meta) return { enabled: false, reason: 'Unknown action.' }
  if (!session) return { enabled: false, reason: 'Start a session first.' }
  if (readOnly) return { enabled: false, reason: 'Viewers can watch but not act.' }
  if (session.status !== 'active') return { enabled: false, reason: 'The session has ended. Reset to play again.' }
  if (!sidesFor(session.mode).includes(meta.side)) return { enabled: false, reason: `In ${session.mode} mode you play the ${sidesFor(session.mode)[0]}.` }
  const hostId = hostOf(selection)
  const state = hostId ? session.hosts?.[hostId] : null
  const held = new Set(session.attacker?.foothold || [])
  const entry = new Set(network?.entry_points || [])
  if (meta.side === 'defender' && ['blue', 'auto'].includes(session.mode) && (session.defender?.ap ?? 0) <= 0) {
    return { enabled: false, reason: 'No action points left this tick. Advance the clock.' }
  }
  switch (meta.target) {
    case 'none':
      return { enabled: true, target: null }
    case 'host-optional':
      if (!hostId) return held.size ? { enabled: true, target: null } : { enabled: true, target: null }
      return state?.state === 'compromised' ? { enabled: false, reason: 'Already held.' } : { enabled: true, target: hostId }
    case 'zone': {
      const zone = selection?.kind === 'zone' ? selection.id : (hostId ? network?.hosts?.find((h) => h.id === hostId)?.zone : null)
      if (!zone) return { enabled: false, reason: 'Select a district or a host inside it.' }
      if (action === 'isolate_zone' && (session.isolated_zones || []).includes(zone)) return { enabled: false, reason: 'That district is already isolated.' }
      return { enabled: true, target: zone }
    }
    case 'link-or-host': {
      if (selection?.kind === 'link') {
        if (action === 'cut_channel' && session.links?.[selection.id]?.state === 'cut') return { enabled: false, reason: 'That link is already cut.' }
        return { enabled: true, target: selection.id }
      }
      if (!hostId) return { enabled: false, reason: 'Select a host or a link.' }
      return { enabled: true, target: hostId }
    }
    case 'held':
      if (!hostId) return { enabled: false, reason: 'Select a host the attacker holds.' }
      if (!held.has(hostId)) return { enabled: false, reason: 'The attacker does not hold this host.' }
      if (action === 'persist' && state?.persistence) return { enabled: false, reason: 'Persistence is already planted here.' }
      return { enabled: true, target: hostId }
    case 'held-source': {
      const source = hostId && held.has(hostId) ? hostId : session.attacker?.position
      if (!source || !held.has(source)) return { enabled: false, reason: 'The attacker needs a foothold to send from.' }
      return { enabled: true, target: 'internet', source }
    }
    case 'host':
    default: {
      if (!hostId) return { enabled: false, reason: 'Select a host.' }
      if (!state) return { enabled: false, reason: 'Unknown host.' }
      if (meta.side === 'attacker') {
        if (state.state === 'compromised') return { enabled: false, reason: 'Already compromised.' }
        if (action === 'initial_access' && !entry.has(hostId)) return { enabled: false, reason: 'Not reachable from the internet. Pick an entry point.' }
        if (action !== 'initial_access' && held.size === 0) return { enabled: false, reason: 'Gain initial access first.' }
        if (action === 'exploit' && !state.scanned) return { enabled: false, reason: 'Scan it first to learn its weaknesses.' }
        return { enabled: true, target: hostId }
      }
      if (action === 'contain' && state.state === 'contained') return { enabled: false, reason: 'Already contained.' }
      if (action === 'contain' && state.state === 'shadowed') return { enabled: false, reason: 'Shadowed: cut its channel instead.' }
      if (action === 'shadow' && ['shadowed', 'contained'].includes(state.state)) return { enabled: false, reason: `Already ${state.state}.` }
      if (action === 'shadow' && state.decoy) return { enabled: false, reason: 'It is already a decoy.' }
      if (action === 'patch') {
        const host = network?.hosts?.find((h) => h.id === hostId)
        const open = (host?.vulns || []).filter((v) => !(state.patched || []).includes(v.id))
        if (!open.length) return { enabled: false, reason: 'No open weaknesses.' }
      }
      return { enabled: true, target: hostId }
    }
  }
}

export function actionsFor(side, context) {
  const list = side === 'attacker' ? ATTACKER_ACTIONS : DEFENDER_ACTIONS
  return list.map((meta) => ({ ...meta, side, ...checkAction(meta.id, context) }))
}
