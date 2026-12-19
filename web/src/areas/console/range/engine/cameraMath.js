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
export function frameBounds(bounds, { fovDeg = 45, aspect = 1.6, elevationDeg = MAP_ELEVATION, azimuthDeg = MAP_AZIMUTH } = {}) {
  const { center } = bounds
  const r = Math.max(bounds.radius || 12, 12)
  const width = Math.max(24, (bounds.maxX ?? center[0] + r) - (bounds.minX ?? center[0] - r))
  const depth = Math.max(24, (bounds.maxZ ?? center[2] + r) - (bounds.minZ ?? center[2] - r))
  const target = [center[0], 0, center[2]]
  if (elevationDeg >= 89.9) {
    const halfV = rad(fovDeg / 2)
    const halfH = Math.atan(Math.tan(halfV) * aspect)
    const h = Math.max((width / 2 + 6) / Math.tan(halfH), (depth / 2 + 6) / Math.tan(halfV), 24)
    // A hair south of straight down, so the view keeps north at the top of the screen.
    return { position: [center[0], h, center[2] + h * 1e-4], target }
  }
  const d = fitDistance({ width, depth }, { fovDeg, aspect, elevationDeg }) * 1.04
  const dir = viewDirection(elevationDeg, azimuthDeg)
  return { position: [target[0] + dir[0] * d, dir[1] * d, target[2] + dir[2] * d], target }
}
