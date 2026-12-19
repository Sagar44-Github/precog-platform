// Pure camera maths for the Map camera (no three.js objects, so it is unit-tested in Node).
// Conventions: y is up, the ground is the x/z plane, "yaw" is the camera's azimuth around the target measured from
// +z (yaw 0 = camera south of the target looking north, toward -z).

export const MAP_ELEVATION = 55 // degrees above the ground plane
export const MAP_AZIMUTH = 18 // degrees; a slight angle keeps rows of hosts from stacking on screen
export const MAP_MIN_POLAR = 8 // degrees from straight down
export const MAP_MAX_POLAR = 72

const rad = (d) => (d * Math.PI) / 180

/** Unit vector from the target toward the camera for an elevation and azimuth in degrees. */
export function viewDirection(elevationDeg = MAP_ELEVATION, azimuthDeg = MAP_AZIMUTH) {
  const e = rad(elevationDeg)
  const a = rad(azimuthDeg)
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]
}

/** Camera distance that fits a width x depth ground rectangle on screen at this elevation. */
export function fitDistance({ width, depth }, { fovDeg = 45, aspect = 1.6, elevationDeg = MAP_ELEVATION, margin = 8 } = {}) {
  const halfV = rad(fovDeg / 2)
  const halfH = Math.atan(Math.tan(halfV) * aspect)
  const e = rad(elevationDeg)
  const fitWidth = (width / 2 + margin) / Math.tan(halfH)
  const fitDepth = ((depth / 2) * Math.sin(e) + margin * 0.75) / Math.tan(halfV)
  return Math.max(fitWidth, fitDepth, 20)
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

/** Framing for the whole city: { position, target } arrays. Top-down when elevation is 90. */
/**
 * insetTop: the fraction of the view height covered by overlays at the top (the Simple-mode goal banner). The city
 * is fitted into the free part below it and its centre moved to the middle of that part.
 */
export function frameBounds(bounds, { fovDeg = 45, aspect = 1.6, elevationDeg = MAP_ELEVATION, azimuthDeg = MAP_AZIMUTH, insetTop = 0 } = {}) {
  const { center } = bounds
  const f = Math.max(0, Math.min(0.45, insetTop || 0))
  const free = 1 - f
  const fitFov = (2 * Math.atan(Math.tan(rad(fovDeg / 2)) * free) * 180) / Math.PI
  const fitAspect = aspect / free
  const r = Math.max(bounds.radius || 12, 12)
  const width = Math.max(24, (bounds.maxX ?? center[0] + r) - (bounds.minX ?? center[0] - r))
  const depth = Math.max(24, (bounds.maxZ ?? center[2] + r) - (bounds.minZ ?? center[2] - r))
  const target = [center[0], 0, center[2]]
  if (elevationDeg >= 89.9) {
    const halfV = rad(fitFov / 2)
    const halfH = Math.atan(Math.tan(halfV) * fitAspect)
    const h = Math.max((width / 2 + 6) / Math.tan(halfH), (depth / 2 + 6) / Math.tan(halfV), 24)
    // North of the centre by the inset, so the city sits in the free part; a hair south of straight down keeps
    // north at the top of the screen.
    target[2] -= f * h * Math.tan(rad(fovDeg / 2))
    return { position: [target[0], h, target[2] + h * 1e-4], target }
  }
  // With an inset, the camera sits higher over the city by the inset's angle and still looks down at elevationDeg, so
  // the view keeps its pitch while the city's centre drops by that angle into the free part of the screen.
  const tiltDeg = f > 0 ? (Math.atan(f * Math.tan(rad(fovDeg / 2))) * 180) / Math.PI : 0
  const seenFrom = Math.min(85, elevationDeg + tiltDeg)
  const d = fitDistance({ width, depth }, { fovDeg: fitFov, aspect: fitAspect, elevationDeg: seenFrom }) * 1.04
  const dir = viewDirection(seenFrom, azimuthDeg)
  const position = [target[0] + dir[0] * d, dir[1] * d, target[2] + dir[2] * d]
  if (f > 0) {
    // The target is where the camera's line of sight, at elevationDeg below the horizon, meets the ground.
    const reach = position[1] / Math.tan(rad(elevationDeg))
    const g = Math.hypot(dir[0], dir[2]) || 1
    return { position, target: [position[0] - (dir[0] / g) * reach, 0, position[2] - (dir[2] / g) * reach] }
  }
  return { position, target }
}
