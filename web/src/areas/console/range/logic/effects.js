// Maps a range event (from /api/x/range/*) to the 3D effects that show it. Pure, so every mapping is unit tested.
// Visual language: 'happened' = red (attacker did it), 'predicted' = violet (Precog), 'defended' = teal (defender did it).

const COMPROMISE = new Set(['initial_access', 'exploit', 'lateral_move', 'brute_force'])

export function tone(event) {
  if (!event) return 'neutral'
  if (event.actor === 'precog') return 'predicted'
  if (event.actor === 'defender') return 'defended'
  if (event.actor === 'attacker') return event.result === 'blocked' || event.result === 'redirected' ? 'defended' : 'happened'
  return 'neutral'
}

export function effectsFor(event) {
  if (!event || typeof event !== 'object') return []
  const out = []
  const path = Array.isArray(event.path) ? event.path : []
  const links = Array.isArray(event.links) ? event.links : []
  const detail = event.detail || {}
  const { action, result, actor } = event
  if (actor === 'attacker') {
    if (action === 'scan') {
      out.push({ type: 'scan', at: event.target || event.source, result })
      if (path.length > 1) out.push({ type: 'trail', path, links, color: 'happened', speed: 1.6, result, thin: true })
      return out
    }
    if (action === 'persist') return [{ type: 'anchor', at: event.target, color: 'happened' }]
    if (action === 'send_encrypted') {
      const packet = detail.packet || {}
      return [{ type: 'packet', path, links, encrypted: true, tampered: Boolean(packet.tampered), color: packet.tampered ? 'defended' : 'happened', bytes: packet.bytes || 0 }]
    }
    if (action === 'hide_in_image') {
      out.push({ type: 'image', path, links, detected: result === 'detected', blocked: result === 'blocked' })
      if (result === 'detected') out.push({ type: 'alert', at: event.source, color: 'detected' })
      return out
    }
    if (action === 'exfiltrate') {
      if (result === 'blocked') return [{ type: 'shockwave', at: event.source, color: 'defended' }]
      return [{ type: 'exfil', path, links, from: event.source, megabytes: detail.megabytes || 0, detected: Boolean(detail.detected) }]
    }
    if (COMPROMISE.has(action)) {
      if (path.length > 1) out.push({ type: 'trail', path, links, color: 'happened', result, speed: 1 })
      if (result === 'success') {
        out.push({ type: 'impact', at: event.target, color: 'happened' })
        out.push({ type: 'shockwave', at: event.target, color: 'happened' })
        out.push({ type: 'focus', at: event.target })
      } else if (result === 'blocked') {
        out.push({ type: 'shield-hit', at: event.target, color: 'defended' })
        out.push({ type: 'shockwave', at: event.target, color: 'defended' })
      } else if (result === 'redirected') {
        out.push({ type: 'twin-hit', at: event.target, color: 'defended' })
      } else if (result === 'detected') {
        out.push({ type: 'alert', at: event.target, color: 'detected' })
      } else {
        out.push({ type: 'fizzle', at: event.target })
      }
      return out
    }
    return out
  }
  if (actor === 'defender') {
    if (result !== 'success') return []
    switch (action) {
      case 'contain': return [{ type: 'shield', at: event.target }, { type: 'shockwave', at: event.target, color: 'defended' }]
      case 'shadow': return [{ type: 'twin', at: event.target }]
      case 'cut_channel': return [{ type: 'cut', links: links.length ? links : [event.target] }]
      case 'isolate_zone': return [{ type: 'dome', zone: event.target }]
      case 'rotate_keys': return [{ type: 'rotate', links }]
      case 'patch': return [{ type: 'patch', at: event.target }]
      case 'deploy_decoy': return [{ type: 'decoy', at: event.target, host: detail.host || null }]
      case 'inspect': return [{ type: 'inspect', links, at: event.target }]
      default: return []
    }
  }
  if (actor === 'precog') {
    if (action === 'forecast') return [{ type: 'forecast', from: event.source, targets: detail.targets || [], forecastId: detail.forecast_id || null }]
    return [{ type: 'forecast-resolve', hit: result === 'hit', at: event.target }]
  }
  if (actor === 'system' && action === 'game_over') return [{ type: 'outcome', status: event.result, text: event.summary }]
  return out
}

/** New events since the last one shown, in order, without duplicates. */
export function newEvents(events, lastSeq) {
  return (events || []).filter((e) => e && e.seq > lastSeq).sort((a, b) => a.seq - b.seq)
}
