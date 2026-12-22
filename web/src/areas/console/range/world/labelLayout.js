// Screen-space label layout for the network view. Pure and deterministic (no DOM, no three.js), so it is unit-tested.
//
// Each frame World projects every candidate label's anchor to the screen and calls layoutLabels(). Labels are placed
// in priority order; each tries a fixed list of positions around its anchor and takes the first one that is inside
// the view, clear of HUD panels and clear of labels already placed. A label that had to move gets a leader line back
// to its anchor. Past the budget only forced labels (selected, hovered, compromised, target, shadowed, crown jewel)
// are placed.

/** Priority by reason; higher wins the free space. Forced reasons are always shown. */
export const LABEL_PRIORITY = {
  selected: 100,
  hovered: 90,
  compromised: 80,
  target: 75,
  shadowed: 70,
  decoy: 65,
  forecast: 60,
  crown: 50,
  contained: 45,
  detected: 40,
  infra: 20,
  host: 10,
}
export const FORCED = new Set(['selected', 'hovered', 'compromised', 'target', 'shadowed', 'crown'])
export const LABEL_MODES = [
  { id: 'smart', label: 'Smart', text: 'The most important labels, about six at a time, placed so they never overlap. Selected, compromised, shadowed and target hosts always show.' },
  { id: 'all', label: 'All', text: 'Every label, placed to overlap as little as possible.' },
  { id: 'none', label: 'None', text: 'No labels except the host you select or point at.' },
]
export const DEFAULT_BUDGET = 6

/**
 * Picks the strongest reason to show a host label. `info` is what World knows about the host:
 * { selected, hovered, state, decoy, forecast, crown, detected, near }. Returns null when the label should not be a
 * candidate in this mode (normal hosts only appear when the camera is near them or in "all").
 */
export function hostReason(info, mode = 'smart') {
  if (info.selected) return 'selected'
  if (info.hovered) return 'hovered'
  if (mode === 'none') return null
  if (info.state === 'compromised') return 'compromised'
  if (info.state === 'shadowed') return 'shadowed'
  if (info.decoy) return 'decoy'
  if (info.forecast) return 'forecast'
  if (info.crown) return 'crown'
  if (info.state === 'contained') return 'contained'
  if (info.detected) return 'detected'
  if (mode === 'all' || info.near) return info.infra ? 'infra' : 'host'
  return null
}

function overlaps(a, b, pad) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y
}

/**
 * Candidate offsets (label centre-bottom relative to the anchor), tried in order. `lift` is for captions, which hang
 * under their model: how far up the free spot above the model is.
 */
export function candidates(w, h, lift = 0) {
  const side = w / 2 + 10
  const up = h + 6
  return [
    [0, 0], ...(lift ? [[0, -lift]] : []), [side, 0], [-side, 0],
    [0, -up], [side, -up], [-side, -up],
    [side + 6, h + 4], [-side - 6, h + 4],
    [0, h + 30], [0, -2 * up], [side, -2 * up], [-side, -2 * up],
  ]
}

/**
 * items: [{ key, x, y, w, h, reason, order?, lift?, lead? }] with (x, y) the anchor in px, (w, h) the label size in px
 * and lead [x, y] the point a leader line starts from (default: the anchor).
 * options: { width, height, budget, mode, obstacles: [{x, y, w, h}], pad }
 * Returns a Map key -> { visible, x, y, dx, dy, leader: {x1, y1, x2, y2} | null } where (x, y) is the label's
 * top-left corner and (dx, dy) its offset from the default spot (centred above the anchor).
 */
export function layoutLabels(items, { width, height, budget = DEFAULT_BUDGET, mode = 'smart', obstacles = [], pad = 3 } = {}) {
  const limit = mode === 'all' ? Infinity : budget
  const sorted = [...items].sort((a, b) => (LABEL_PRIORITY[b.reason] || 0) - (LABEL_PRIORITY[a.reason] || 0) || (a.order ?? 0) - (b.order ?? 0) || String(a.key).localeCompare(String(b.key)))
  const placed = []
  const out = new Map()
  let shown = 0
  for (const item of sorted) {
    const forced = FORCED.has(item.reason)
    const hidden = { visible: false, x: 0, y: 0, dx: 0, dy: 0, leader: null }
    const onScreen = item.x >= -20 && item.y >= -20 && item.x <= width + 20 && item.y <= height + 20
    if (!onScreen || (!forced && shown >= limit) || !(item.w > 0 && item.h > 0)) { out.set(item.key, hidden); continue }
    let spot = null
    for (const [dx, dy] of candidates(item.w, item.h, item.lift)) {
      const rect = { x: item.x + dx - item.w / 2, y: item.y + dy - item.h, w: item.w, h: item.h }
      if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > width || rect.y + rect.h > height) continue
      if (obstacles.some((o) => overlaps(rect, o, 0))) continue
      if (placed.some((p) => overlaps(rect, p, pad))) continue
      spot = { rect, dx, dy }
      break
    }
    // Forced labels and "all" mode always show, at the default spot if nothing is free.
    if (!spot && (forced || mode === 'all')) {
      const rect = { x: Math.min(Math.max(0, item.x - item.w / 2), Math.max(0, width - item.w)), y: Math.min(Math.max(0, item.y - item.h), Math.max(0, height - item.h)), w: item.w, h: item.h }
      spot = { rect, dx: rect.x - (item.x - item.w / 2), dy: rect.y - (item.y - item.h) }
    }
    if (!spot) { out.set(item.key, hidden); continue }
    placed.push(spot.rect)
    shown += 1
    const above = item.lift && spot.dx === 0 && spot.dy === -item.lift
    const moved = !above && Math.hypot(spot.dx, spot.dy) > 6
    out.set(item.key, {
      visible: true, x: spot.rect.x, y: spot.rect.y, dx: spot.dx, dy: spot.dy,
      leader: moved ? leaderLine(...(item.lead || [item.x, item.y]), spot.rect) : null,
    })
  }
  return out
}

/** Line from the anchor to the nearest point of the label's box. */
export function leaderLine(x, y, rect) {
  const cx = Math.max(rect.x, Math.min(x, rect.x + rect.w))
  const cy = Math.max(rect.y, Math.min(y, rect.y + rect.h))
  return { x1: x, y1: y, x2: cx, y2: cy }
}

/** Label scale from camera distance: a little smaller far away, never below 0.82. */
export function labelScale(distance) {
  return Math.max(0.82, Math.min(1.06, 62 / Math.max(distance, 1)))
}

/** Counts overlapping pairs among visible rectangles (used by the tests and the e2e audit). */
export function countOverlaps(rects, pad = 0) {
  let n = 0
  for (let i = 0; i < rects.length; i += 1) for (let j = i + 1; j < rects.length; j += 1) if (overlaps(rects[i], rects[j], pad)) n += 1
  return n
}
