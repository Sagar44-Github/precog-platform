// Pure camera maths for the Map camera (no three.js objects, so it is unit-tested in Node).
// Conventions: y is up, the ground is the x/z plane, "yaw" is the camera's azimuth around the target measured from
// +z (yaw 0 = camera south of the target looking north, toward -z).

export const MAP_ELEVATION = 40 // degrees above the ground plane: low enough to see the fronts of the models
export const MAP_AZIMUTH = 18 // degrees; a slight angle keeps rows of hosts from stacking on screen
export const MAP_FOV = 36 // a long lens: less distortion, models at the edge look like those in the middle
export const MAP_MIN_POLAR = 8 // degrees from straight down
export const MAP_MAX_POLAR = 78

const rad = (d) => (d * Math.PI) / 180

/** Unit vector from the target toward the camera for an elevation and azimuth in degrees. */
export function viewDirection(elevationDeg = MAP_ELEVATION, azimuthDeg = MAP_AZIMUTH) {
  const e = rad(elevationDeg)
  const a = rad(azimuthDeg)
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
}

/** Azimuth (radians) of an offset camera - target. */
export function yawOf([x, , z]) {
  return Math.atan2(x, z)
}

/** Angle (degrees) of an offset from straight down (0 = top-down, 90 = level with the ground). */
export function polarOf([x, y, z]) {
  const len = Math.hypot(x, y, z) || 1
  return (Math.acos(Math.max(-1, Math.min(1, y / len))) * 180) / Math.PI
}

/** Ground-plane motion for keyboard input relative to the view: right and forward in [-1, 1]. Returns [dx, dz]. */
export function groundPan(yaw, right, forward, amount) {
  const fx = -Math.sin(yaw)
  const fz = -Math.cos(yaw)
  const rx = Math.cos(yaw)
  const rz = -Math.sin(yaw)
  return [(rx * right + fx * forward) * amount, (rz * right + fz * forward) * amount]
}

/** Rotates an offset around the vertical axis by `angle` radians. */
export function rotateOffset([x, y, z], angle) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return [x * c + z * s, y, -x * s + z * c]
}

/** Scales an offset by `factor`, keeping its length within [min, max]. */
export function dollyOffset(offset, factor, min, max) {
  const len = Math.hypot(...offset) || 1
  const next = Math.max(min, Math.min(max, len * factor))
  return offset.map((v) => (v / len) * next)
}

/** Keeps the look-at point over the city: bounds plus a margin. Returns [x, z]. */
export function clampTarget([x, z], bounds, margin = 10) {
  const minX = (bounds.minX ?? bounds.center[0] - bounds.radius) - margin
  const maxX = (bounds.maxX ?? bounds.center[0] + bounds.radius) + margin
  const minZ = (bounds.minZ ?? bounds.center[2] - bounds.radius) - margin
  const maxZ = (bounds.maxZ ?? bounds.center[2] + bounds.radius) + margin
  return [Math.max(minX, Math.min(maxX, x)), Math.max(minZ, Math.min(maxZ, z))]
}

/**
 * Framing for the whole network: { position, target }. The box around it (bounds, with the models' height) is projected
 * from the wanted angle, and the camera is moved and pulled back until the box is centred in the free part of the view
 * and just fits. Straight down when elevationDeg is 90.
 * insetTop: fraction of the view height covered at the top (the Simple-mode goal banner). margin: free border.
 */
export function frameBounds(bounds, { fovDeg = MAP_FOV, aspect = 1.6, elevationDeg = MAP_ELEVATION, azimuthDeg = MAP_AZIMUTH, insetTop = 0, margin = 0.035, minDistance = 20 } = {}) {
  const f = Math.max(0, Math.min(0.45, insetTop || 0))
  const elevation = Math.min(89.99, elevationDeg)
  const dir = viewDirection(elevation, azimuthDeg)
  const a = rad(azimuthDeg)
  const sinE = Math.sin(rad(elevation))
  const right = [Math.cos(a), 0, -Math.sin(a)]
  const up = [-sinE * Math.sin(a), Math.cos(rad(elevation)), -sinE * Math.cos(a)]
  const tanV = Math.tan(rad(fovDeg / 2))
  const tanH = tanV * aspect
  const r = bounds.radius || 12
  const xs = [bounds.minX ?? bounds.center[0] - r, bounds.maxX ?? bounds.center[0] + r]
  const zs = [bounds.minZ ?? bounds.center[2] - r, bounds.maxZ ?? bounds.center[2] + r]
  const ys = [0, bounds.height ?? 3]
  const corners = xs.flatMap((x) => ys.flatMap((y) => zs.map((z) => [x, y, z])))
  // The free area in normalised screen units: all of x, and y from the bottom up to the banner.
  const halfX = 1 - margin
  const halfY = 1 - f - margin
  const target = [bounds.center[0], 0, bounds.center[2]]
  let distance = minDistance
  for (let step = 0; step < 24; step += 1) {
    const seen = corners.map((p) => {
      const q = [p[0] - target[0], p[1] - target[1], p[2] - target[2]]
      return [dot3(q, right), dot3(q, up), dot3(q, dir)]
    })
    // The distance at which every corner is inside, with the box centred at y = -f.
    distance = minDistance
    for (const [x, y, z] of seen) {
      distance = Math.max(distance, z + Math.abs(x) / (tanH * halfX))
      distance = Math.max(distance, y > 0 ? (y / tanV + z * (halfY - f)) / Math.max(0.05, halfY - f) : (-y / tanV + z * (halfY + f)) / (halfY + f))
    }
    const px = seen.map(([x, , z]) => x / ((distance - z) * tanH))
    const py = seen.map(([, y, z]) => y / ((distance - z) * tanV))
    const offX = (Math.min(...px) + Math.max(...px)) / 2
    const offY = (Math.min(...py) + Math.max(...py)) / 2 + f
    if (Math.abs(offX) < 1e-4 && Math.abs(offY) < 1e-4) break
    // Slide the look-at point over the ground by what the box is off centre.
    const mx = offX * distance * tanH * 0.8
    const mz = (offY * distance * tanV * 0.8) / sinE
    target[0] += right[0] * mx - Math.sin(a) * mz
    target[2] += right[2] * mx - Math.cos(a) * mz
  }
  return { position: [target[0] + dir[0] * distance, dir[1] * distance, target[2] + dir[2] * distance], target }
}

function dot3(p, q) {
  return p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
}
