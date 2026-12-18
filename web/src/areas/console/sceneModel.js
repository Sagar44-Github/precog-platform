// Scene transforms are plain data so large-network layout and LOD stay testable without WebGL.

export const ZONE_X = { user: -120, dmz: 0, internal: 120 }
export const NODE_STYLE = {
  normal: { shape: 'sphere', radius: 4, colorVar: '--state-normal' },
  shadowed: { shape: 'cube', radius: 7, colorVar: '--state-shadowed', wireframe: true, translucent: true, ring: true, label: 'Shadowed' },
  compromised: { shape: 'octahedron', radius: 6, colorVar: '--state-compromised' },
  contained: { shape: 'cube', radius: 8, colorVar: '--state-contained' },
}

export const CLUSTER_THRESHOLD = 100

export function layoutFor(zone, indexInZone, countInZone, zoneIndex = null, zoneCount = 3) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(countInZone)))
  const rows = Math.max(1, Math.ceil(countInZone / columns))
  const column = indexInZone % columns
  const row = Math.floor(indexInZone / columns)
  const spacing = countInZone > 40 ? 22 : 34
  const x = zoneIndex === null
    ? (ZONE_X[zone] ?? 0)
    : (zoneIndex - (zoneCount - 1) / 2) * Math.max(280, columns * spacing + 80)
  return {
    x: x + (column - (columns - 1) / 2) * spacing,
    y: countInZone > 1 ? ((indexInZone * 17) % 3 - 1) * 5 : 0,
    z: (row - (rows - 1) / 2) * spacing,
  }
}

export function pulseScale(elapsedMs) {
  if (elapsedMs <= 0 || elapsedMs >= 600) return 1
  const half = 300
  return elapsedMs < half ? 1 + 0.6 * (elapsedMs / half) : 1.6 - 0.6 * ((elapsedMs - half) / half)
}

export function shouldPulseHost(previousState, nextState, reducedMotion = false) {
  return !reducedMotion && previousState !== undefined && previousState !== nextState && nextState === 'compromised'
}

export const coneWidth = (confidence) => 0.6 + confidence * 2.4
export const coneOpacity = (confidence, dimmed = false) => {
  const base = 0.05 + confidence * 0.18
  return dimmed ? base * 0.35 : base
}

function lowerDetail(nodes, links, zones, { expandedZones = [], showLinks = false, forceClusters = false } = {}) {
  if (!nodes.length) return { nodes, links, zones, lowDetail: false }
  const large = forceClusters || nodes.length >= CLUSTER_THRESHOLD
  const expanded = new Set(expandedZones)
  const perZone = new Map()
  nodes.forEach((node) => {
    if (!perZone.has(node.zone)) perZone.set(node.zone, [])
    perZone.get(node.zone).push(node)
  })
  const preferredOrder = ['user', 'dmz', 'internal']
  const zoneNames = [...perZone.keys()].sort((left, right) => {
    const leftIndex = preferredOrder.indexOf(left)
    const rightIndex = preferredOrder.indexOf(right)
    if (leftIndex >= 0 || rightIndex >= 0) return (leftIndex < 0 ? 99 : leftIndex) - (rightIndex < 0 ? 99 : rightIndex)
    return left.localeCompare(right)
  })
  const zoneByHost = new Map()
  const displayNodes = []
  for (const [zoneIndex, zone] of zoneNames.entries()) {
    const hosts = perZone.get(zone)
    if (large && !expanded.has(zone)) {
      const counts = { normal: 0, shadowed: 0, compromised: 0, contained: 0 }
      hosts.forEach((host) => { counts[host.state] = (counts[host.state] || 0) + 1 })
      const state = counts.compromised ? 'compromised' : counts.shadowed ? 'shadowed' : counts.contained ? 'contained' : 'normal'
      const id = `cluster:${encodeURIComponent(zone)}`
      displayNodes.push({
        ...NODE_STYLE[state], id, name: `${zone.replaceAll('-', ' ')} · ${hosts.length}`,
        zone, state, isCluster: true, nodeCount: hosts.length, stateCounts: counts,
        role: `${hosts.length} hosts · select to expand`, risk: hosts.reduce((sum, host) => sum + (Number(host.risk) || 0), 0) / hosts.length,
        weaknessCount: hosts.reduce((sum, host) => sum + (Number(host.weaknessCount) || 0), 0),
        selected: false, predicted: null, radius: 12 + Math.min(12, Math.log2(hosts.length + 1) * 2),
        ...layoutFor(zone, 0, 1, zoneIndex, zoneNames.length),
      })
      hosts.forEach((host) => zoneByHost.set(host.id, id))
    } else {
      hosts.forEach((host, index) => {
        displayNodes.push({ ...host, ...layoutFor(zone, index, hosts.length, zoneIndex, zoneNames.length) })
        zoneByHost.set(host.id, host.id)
      })
    }
  }
  const bundled = new Map()
  for (const link of links) {
    const sourceId = zoneByHost.get(link.source)
    const targetId = zoneByHost.get(link.target)
    if (!sourceId || !targetId || sourceId === targetId) continue
    if (large && !showLinks) {
      const sourceIsCluster = sourceId.startsWith('cluster:')
      const targetIsCluster = targetId.startsWith('cluster:')
      if (!(sourceIsCluster && targetIsCluster) && !link.onPath) continue
    }
    const key = `${sourceId}>${targetId}`
    const current = bundled.get(key)
    if (current) {
      current.count += Number(link.count) || 1
      current.onPath ||= Boolean(link.onPath)
      current.visible ||= link.visible !== false
    } else bundled.set(key, { ...link, key, source: sourceId, target: targetId, count: Number(link.count) || 1 })
  }
  return {
    nodes: displayNodes,
    links: [...bundled.values()],
    zones: zoneNames.map((zone) => ({ zone, hostIds: perZone.get(zone).map((host) => host.id) })),
    lowDetail: large,
  }
}

export function buildScene(state, assets = [], options = {}) {
  if (!state || !state.graph) return { nodes: [], links: [], cones: [], zones: [], lowDetail: false }
  const hosts = state.graph.hosts
  const assetList = Array.isArray(assets) ? assets : (assets?.items || [])
  const assetById = Object.fromEntries(assetList.map((asset) => [asset.host_id, asset]))
  const forecast = state.forecast && state.forecast.status === 'pending' ? state.forecast : null
  const predicted = {}
  if (forecast) forecast.targets.forEach((target) => { predicted[target.host_id] = Math.round(target.confidence * 100) })
  const path = state.graph.compromised_path
  const onPath = (source, target) => path.some((host, index) => host === source && path[index + 1] === target)
  const hostById = Object.fromEntries(hosts.map((host) => [host.host_id, host]))
  const nodes = hosts.map((host) => {
    const style = NODE_STYLE[host.state] || NODE_STYLE.normal
    const asset = assetById[host.host_id] || {}
    return { id: host.host_id, name: host.name, zone: host.zone, state: host.state, ...style,
      role: asset.role || '', risk: Number(asset.risk_score) || 0,
      weaknessCount: Array.isArray(asset.weaknesses) ? asset.weaknesses.length : 0,
      predicted: predicted[host.host_id] ?? null, selected: host.host_id === options.selectedHostId,
      overlay: options.overlay || 'risk' }
  })
  const links = state.graph.edges.map((edge) => ({ key: `${edge.from_host}>${edge.to_host}`, source: edge.from_host,
    target: edge.to_host, onPath: onPath(edge.from_host, edge.to_host), visible: options.showLinks || hosts.length < CLUSTER_THRESHOLD }))
  const scaled = lowerDetail(nodes, links, [], options)
  // Keep the real host visible, but give the attacker a separate decoy endpoint.
  // Its normal neighbors remain attached to the real host over encrypted links.
  const channelEvents = Array.isArray(options.channelEvents) ? options.channelEvents : []
  const shadowedHosts = hosts.filter((host) => host.state === 'shadowed')
  if (shadowedHosts.length && !scaled.lowDetail) {
    const byId = new Map(scaled.nodes.map((node) => [node.id, node]))
    const attackerId = [...path].reverse().find((id) => hostById[id]?.state === 'compromised')
    const meshHosts = scaled.nodes.filter((node) => !node.isCluster && !node.decoy).slice(0, 6)
    const linkKeys = new Set(scaled.links.map((link) => `${link.source}>${link.target}`))
    // The demo network is a six-host encrypted mesh so traffic stays visible
    // even when a sample topology omits some of its ordinary edges.
    for (const source of meshHosts) for (const target of meshHosts) {
      if (source.id === target.id) continue
      const key = `${source.id}>${target.id}`
      if (linkKeys.has(key)) continue
      scaled.links.push({ key, source: source.id, target: target.id, onPath: false, visible: true, encrypted: true })
      linkKeys.add(key)
    }
    for (const host of shadowedHosts) {
      const real = byId.get(host.host_id)
      if (!real) continue
      const decoyId = `decoy:${host.host_id}`
      const decoy = { ...real, id: decoyId, name: `${real.name} · DECOY`, decoy: true,
        label: 'DECOY MIRROR', x: real.x + 34, y: real.y + 18, z: real.z + 24,
        fx: real.x + 34, fy: real.y + 18, fz: real.z + 24, predicted: null, selected: false }
      scaled.nodes.push(decoy)
      real.cryptoLabel = 'ENCRYPTED LINK'
      real.cryptoActive = true
      decoy.cryptoLabel = 'DECOY · DECRYPTED REPLY'
      decoy.cryptoActive = true
      for (const link of scaled.links) {
        if (link.source === host.host_id || link.target === host.host_id) {
          const peer = link.source === host.host_id ? link.target : link.source
          if (peer !== attackerId) link.encrypted = true
        }
        if (attackerId && link.source === attackerId && link.target === host.host_id) {
          link.target = decoyId; link.key = `${attackerId}>${decoyId}`; link.decoyRoute = true; link.encrypted = false
        }
      }
      if (attackerId && !scaled.links.some((link) => link.source === attackerId && link.target === decoyId)) {
        scaled.links.push({ key: `${attackerId}>${decoyId}`, source: attackerId, target: decoyId, onPath: true, visible: true, decoyRoute: true })
      }
      for (const link of scaled.links) {
        if (link.source === host.host_id && link.target !== decoyId) link.encrypted = true
      }
    }
  }
  for (const event of channelEvents) {
    if (event.kind !== 'exfil' || !event.host) continue
    const target = scaled.nodes.find((node) => node.id === event.host)
    if (target && !target.isCluster) {
      target.stegoDetected = event.technique_id === 'T1027.003' || /stegano|hidden payload/i.test(event.text || '')
      target.exfilActive = true
      target.cryptoLabel = target.stegoDetected ? 'STEGO DETECTED' : 'EXFIL'
    }
  }
  const cones = forecast ? forecast.targets.map((target) => {
    const dimmed = hostById[target.host_id]?.state === 'shadowed'
    return { from: forecast.from_host, to: target.host_id,
      confidence: target.confidence, width: coneWidth(target.confidence), opacity: coneOpacity(target.confidence, dimmed), dimmed }
  }) : []
  return { ...scaled, cones }
}

export function nodeVisualKey(node, compact = false) {
  const servicesKey = Array.isArray(node.services) && node.services.length ? JSON.stringify(node.services.slice(0, 4)) : ''
  return [
    node.id, node.name, node.state, node.shape, node.radius, node.colorVar,
    Boolean(node.wireframe), Boolean(node.translucent), Boolean(node.ring), node.label || '',
    String(node.role || ''), Boolean(node.selected), node.predicted ?? '', node.overlay || '',
    Number(node.risk) || 0, Number(node.exposure) || 0, Number(node.weaknessCount) || 0, Boolean(node.decoy),
    servicesKey, Boolean(node.twin),
    Boolean(node.isCluster), node.nodeCount || 0, Boolean(compact),
    node.x, node.y, node.z,
  ].join('|')
}

export function linkVisualKey(link) {
  const sourceId = typeof link.source === 'object' ? link.source.id : link.source
  const targetId = typeof link.target === 'object' ? link.target.id : link.target
  return `${link.key || `${sourceId}>${targetId}`}|${sourceId}|${targetId}|${Boolean(link.onPath)}|${link.visible !== false}|${Number(link.count) || 1}|${Boolean(link.encrypted)}|${Boolean(link.decoyRoute)}`
}

/** Reconcile scene nodes/links across polls so unchanged hosts keep their 3D object references. */
export function reconcileSceneGraph(previousCache, model) {
  const prev = previousCache || { nodesById: new Map(), linksByKey: new Map(), lowDetail: null }
  const lowDetail = Boolean(model?.lowDetail)
  const lowDetailChanged = prev.lowDetail !== null && prev.lowDetail !== lowDetail
  const incomingNodes = model?.nodes || []
  const incomingLinks = model?.links || []

  const nextNodesById = new Map()
  const rebuiltNodeIds = []
  const unchangedNodeIds = []
  let nodesChanged = lowDetailChanged || incomingNodes.length !== prev.nodesById.size

  const nodes = incomingNodes.map((node) => {
    const key = nodeVisualKey(node, lowDetail)
    const prior = prev.nodesById.get(node.id)
    if (!lowDetailChanged && prior && prior.key === key) {
      nextNodesById.set(node.id, prior)
      unchangedNodeIds.push(node.id)
      return prior.graphNode
    }
    nodesChanged = true
    rebuiltNodeIds.push(node.id)
    const graphNode = { ...node, fx: node.x, fy: node.y, fz: node.z }
    nextNodesById.set(node.id, { key, graphNode })
    return graphNode
  })

  const removedNodeIds = []
  for (const id of prev.nodesById.keys()) {
    if (!nextNodesById.has(id)) {
      removedNodeIds.push(id)
      nodesChanged = true
    }
  }

  const rebuiltSet = new Set(rebuiltNodeIds)
  const nextLinksByKey = new Map()
  let linksChanged = lowDetailChanged || incomingLinks.length !== prev.linksByKey.size

  const links = incomingLinks.map((link) => {
    const sourceId = typeof link.source === 'object' ? link.source.id : link.source
    const targetId = typeof link.target === 'object' ? link.target.id : link.target
    const key = linkVisualKey(link)
    const prior = prev.linksByKey.get(key)
    const endpointRebuilt = rebuiltSet.has(sourceId) || rebuiltSet.has(targetId)
    if (!lowDetailChanged && prior && !endpointRebuilt) {
      nextLinksByKey.set(key, prior)
      return prior.graphLink
    }
    linksChanged = true
    const graphLink = { ...link, source: sourceId, target: targetId }
    nextLinksByKey.set(key, { key, graphLink })
    return graphLink
  })

  for (const key of prev.linksByKey.keys()) {
    if (!nextLinksByKey.has(key)) linksChanged = true
  }

  return {
    changed: nodesChanged || linksChanged,
    nodesChanged,
    linksChanged,
    rebuiltNodeIds,
    unchangedNodeIds,
    removedNodeIds,
    nodes,
    links,
    nextCache: { nodesById: nextNodesById, linksByKey: nextLinksByKey, lowDetail },
  }
}

export function riskScale(risk) {
  const value = Number.isFinite(Number(risk)) ? Number(risk) : 0
  return 4 + Math.max(0, Math.min(10, value)) * 0.45
}

export function exposureScale(exposure) {
  const value = Number.isFinite(Number(exposure)) ? Number(exposure) : 0
  return 4 + Math.max(0, Math.min(10, value)) * 0.45
}

export function forecastScale(probability) {
  const value = Number.isFinite(Number(probability)) ? Number(probability) : 0
  return 4 + Math.max(0, Math.min(1, value)) * 5
}

/** Build the twin from static topology plus either live state or a recorded snapshot. */
export function buildTwinScene(topology, state, { overlay = 'state', highlightedPath = [], ...options } = {}) {
  if (!topology || !Array.isArray(topology.hosts)) return { nodes: [], links: [], cones: [], zones: [], lowDetail: false }
  const snapshotHosts = new Map((state?.graph?.hosts || []).map((host) => [host.host_id, host]))
  const forecasts = state?.forecast?.targets || state?.forecasts?.at?.(-1)?.targets || []
  const predicted = new Map(forecasts.map((item) => [item.host_id, Number(item.confidence) || 0]))
  const hostIdsByZone = new Map()
  for (const host of topology.hosts) {
    if (!hostIdsByZone.has(host.zone)) hostIdsByZone.set(host.zone, [])
    hostIdsByZone.get(host.zone).push(host.host_id)
  }
  const zones = topology.zones || []
  const nodes = topology.hosts.map((asset) => {
    const liveHost = snapshotHosts.get(asset.host_id)
    const hostState = liveHost?.state || asset.state || 'normal'
    const probability = predicted.get(asset.host_id) ?? null
    const base = NODE_STYLE[hostState] || NODE_STYLE.normal
    const radius = overlay === 'risk' ? riskScale(asset.risk)
      : overlay === 'exposure' ? exposureScale(asset.exposure)
        : overlay === 'forecast' && probability !== null ? forecastScale(probability) : base.radius * 1.6
    return { id: asset.host_id, name: asset.name, zone: asset.zone, state: hostState, ...base,
      radius, risk: asset.risk, exposure: asset.exposure, criticality: asset.criticality,
      services: asset.services || [], weaknesses: asset.weaknesses || [], twin: true,
      predicted: probability === null ? null : Math.round(probability * 100), overlay,
      role: asset.role || '', weaknessCount: (asset.weaknesses || []).length }
  })
  const path = highlightedPath.length ? highlightedPath : topology.compromised_path || []
  const onPath = (source, target) => path.some((host, index) => host === source && path[index + 1] === target)
  const links = (topology.feasible_edges || []).map((edge) => ({
    key: `${edge.from_host}>${edge.to_host}`, source: edge.from_host, target: edge.to_host,
    onPath: onPath(edge.from_host, edge.to_host), likelihood: edge.likelihood,
  }))
  const scaled = lowerDetail(nodes, links, zones, options)
  const zoneModels = scaled.zones.map((zone, index) => ({
    zone: zone.zone, label: zone.zone.replaceAll('-', ' ').toUpperCase(), hostIds: hostIdsByZone.get(zone.zone) || [],
    x: (index - (scaled.zones.length - 1) / 2) * Math.max(280, (hostIdsByZone.get(zone.zone)?.length || 1) * 2.8),
  }))
  return { ...scaled, zones: zoneModels, cones: [] }
}
