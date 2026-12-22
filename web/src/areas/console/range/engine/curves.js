// Parametric curves with arc-length parameterisation. Pure math on [x, y, z] arrays so it runs in node tests.
// Used for light trails, packet paths, conduits and the cinematic camera tour.

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const length = (a) => Math.sqrt(dot(a, a))
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
export const normalize = (a) => {
  const l = length(a)
  return l > 1e-12 ? scale(a, 1 / l) : [0, 0, 0]
}

/** Cubic Bezier point: B(t) = (1-t)^3 P0 + 3(1-t)^2 t P1 + 3(1-t) t^2 P2 + t^3 P3. */
export function bezier3(p0, p1, p2, p3, t) {
  const u = 1 - t
  const b0 = u * u * u
  const b1 = 3 * u * u * t
  const b2 = 3 * u * t * t
  const b3 = t * t * t
  return [0, 1, 2].map((i) => b0 * p0[i] + b1 * p1[i] + b2 * p2[i] + b3 * p3[i])
}

/** Uniform cubic B-spline segment (C2 continuous, does not pass through the control points). */
export function bspline3(p0, p1, p2, p3, t) {
  const t2 = t * t
  const t3 = t2 * t
  const b0 = (1 - 3 * t + 3 * t2 - t3) / 6
  const b1 = (4 - 6 * t2 + 3 * t3) / 6
  const b2 = (1 + 3 * t + 3 * t2 - 3 * t3) / 6
  const b3 = t3 / 6
  return [0, 1, 2].map((i) => b0 * p0[i] + b1 * p1[i] + b2 * p2[i] + b3 * p3[i])
}

/** Centripetal Catmull-Rom (alpha = 0.5) segment between p1 and p2: passes through every control point, no cusps. */
export function catmullRom(p0, p1, p2, p3, t, alpha = 0.5) {
  const knot = (ti, a, b) => ti + Math.max(Math.pow(length(sub(b, a)), alpha), 1e-6)
  const t0 = 0
  const t1 = knot(t0, p0, p1)
  const t2 = knot(t1, p1, p2)
  const t3 = knot(t2, p2, p3)
  const tt = t1 + (t2 - t1) * t
  const A1 = add(scale(p0, (t1 - tt) / (t1 - t0)), scale(p1, (tt - t0) / (t1 - t0)))
  const A2 = add(scale(p1, (t2 - tt) / (t2 - t1)), scale(p2, (tt - t1) / (t2 - t1)))
  const A3 = add(scale(p2, (t3 - tt) / (t3 - t2)), scale(p3, (tt - t2) / (t3 - t2)))
  const B1 = add(scale(A1, (t2 - tt) / (t2 - t0)), scale(A2, (tt - t0) / (t2 - t0)))
  const B2 = add(scale(A2, (t3 - tt) / (t3 - t1)), scale(A3, (tt - t1) / (t3 - t1)))
  return add(scale(B1, (t2 - tt) / (t2 - t1)), scale(B2, (tt - t1) / (t2 - t1)))
}

/**
 * A piecewise curve through (catmull) or guided by (bspline) the given points, straight lines between them (linear), or
 * a single cubic Bezier.
 * point(s) takes s in [0, 1] by ARC LENGTH, so a trail head moves at constant speed whatever the spacing.
 */
export function createPath(points, { kind = 'catmull', samples = 24, closed = false } = {}) {
  if (!Array.isArray(points) || points.length < 2) throw new Error('A path needs at least two points.')
  const pts = points.map((p) => [Number(p[0]), Number(p[1]), Number(p[2])])
  let raw
  if (kind === 'bezier') {
    if (pts.length !== 4) throw new Error('A cubic Bezier path takes exactly four control points.')
    raw = (t) => bezier3(pts[0], pts[1], pts[2], pts[3], t)
  } else {
    const n = pts.length
    const at = (i) => {
      if (closed) return pts[((i % n) + n) % n]
      if (i < 0) return add(pts[0], sub(pts[0], pts[1]))
      if (i >= n) return add(pts[n - 1], sub(pts[n - 1], pts[n - 2]))
      return pts[i]
    }
    const segments = closed ? n : n - 1
    const fn = kind === 'bspline' ? bspline3 : catmullRom
    raw = (t) => {
      const x = Math.min(Math.max(t, 0), 1) * segments
      const i = Math.min(Math.floor(x), segments - 1)
      if (kind === 'linear') return lerp(at(i), at(i + 1), x - i)
      return fn(at(i - 1), at(i), at(i + 1), at(i + 2), x - i)
    }
  }
  const segmentsCount = kind === 'bezier' ? 1 : (closed ? pts.length : pts.length - 1)
  const steps = Math.max(8, segmentsCount * samples)
  const table = [0]
  let prev = raw(0)
  for (let i = 1; i <= steps; i += 1) {
    const p = raw(i / steps)
    table.push(table[i - 1] + length(sub(p, prev)))
    prev = p
  }
  const total = table[steps]
  const paramAt = (s) => {
    const target = Math.min(Math.max(s, 0), 1) * total
    let lo = 0
    let hi = steps
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (table[mid] < target) lo = mid + 1
      else hi = mid
    }
    if (lo === 0) return 0
    const span = table[lo] - table[lo - 1]
    const f = span > 0 ? (target - table[lo - 1]) / span : 0
    return (lo - 1 + f) / steps
  }
  const point = (s) => raw(paramAt(s))
  const tangent = (s) => {
    const e = 1 / (steps * 4)
    const a = raw(Math.max(paramAt(s) - e, 0))
    const b = raw(Math.min(paramAt(s) + e, 1))
    return normalize(sub(b, a))
  }
  const sample = (count) => Array.from({ length: count }, (_, i) => point(count === 1 ? 0 : i / (count - 1)))
  return { kind, length: total, point, tangent, sample, raw, paramAt }
}

/** A lifted arc between two ground points: the control polygon used for conduits and attack trails. */
export function arcPoints(a, b, lift = 0.25, segments = 3) {
  const d = length(sub(b, a))
  const h = Math.max(0.6, d * lift)
  const out = [a]
  for (let i = 1; i < segments; i += 1) {
    const t = i / segments
    const p = lerp(a, b, t)
    p[1] += Math.sin(Math.PI * t) * h
    out.push(p)
  }
  out.push(b)
  return out
}

/** Smoothstep-based easing used for camera and effect timing. */
export const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3)
