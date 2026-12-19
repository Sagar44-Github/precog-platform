// Pointer picking by ray casting (instanced meshes report instanceId), hover, click, double-click
// and Shift+drag box selection (hosts projected to screen space and tested against the rectangle).
import * as THREE from 'three'

export class Picker {
  constructor(engine, { resolve, onHover, onPick, onBox, onContext, onDouble, setNavigation, near, nearRadius = 14 }) {
    this.engine = engine
    this.dom = engine.renderer.domElement
    this.raycaster = new THREE.Raycaster()
    this.raycaster.params.Line = { threshold: 0.4 }
    this.pointer = new THREE.Vector2()
    this.targets = []
    this.resolve = resolve
    this.onHover = onHover
    this.onPick = onPick
    this.onBox = onBox
    this.onContext = onContext
    this.onDouble = onDouble
    this.setNavigation = setNavigation
    // Screen-space fallback: small, far-away hosts are still picked when the pointer is within nearRadius px.
    this.near = near
    this.nearRadius = nearRadius
    this.down = null
    this.hovered = null
    this.boxEl = document.createElement('div')
    this.boxEl.className = 'rng-box-select'
    this.boxEl.hidden = true
    engine.container.appendChild(this.boxEl)
    this._move = this._move.bind(this)
    this._down = this._down.bind(this)
    this._up = this._up.bind(this)
    this._context = this._context.bind(this)
    this._dbl = this._dbl.bind(this)
    this.dom.addEventListener('pointermove', this._move)
    this.dom.addEventListener('pointerdown', this._down)
    window.addEventListener('pointerup', this._up)
    this.dom.addEventListener('contextmenu', this._context)
    this.dom.addEventListener('dblclick', this._dbl)
    this.lastMove = 0
  }

  setTargets(objects) {
    this.targets = objects.filter(Boolean)
  }

  _ndc(event) {
    const rect = this.dom.getBoundingClientRect()
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  pickAt(event) {
    const at = this._ndc(event)
    this.raycaster.setFromCamera(this.pointer, this.engine.camera)
    const hits = this.raycaster.intersectObjects(this.targets, false)
    // Hosts, infrastructure and audit beads win over the thin link lines and district floors they sit on.
    let fallback = null
    for (const hit of hits) {
      const item = this.resolve(hit)
      if (!item) continue
      const found = { ...item, point: hit.point.toArray(), distance: hit.distance }
      if (item.kind === 'host' || item.kind === 'infra' || item.kind === 'event') return found
      if (!fallback) fallback = found
    }
    const close = this.near ? nearestPoint(this.near(), at, this.nearRadius) : null
    if (close) return { kind: close.kind || 'host', id: close.id, point: close.point || null, distance: close.d }
    return fallback
  }

  _move(event) {
    if (this.down && event.shiftKey) {
      const p = this._ndc(event)
      const x = Math.min(p.x, this.down.x)
      const y = Math.min(p.y, this.down.y)
      Object.assign(this.boxEl.style, { left: `${x}px`, top: `${y}px`, width: `${Math.abs(p.x - this.down.x)}px`, height: `${Math.abs(p.y - this.down.y)}px` })
      this.boxEl.hidden = false
      return
    }
    const now = performance.now()
    if (now - this.lastMove < 30) return
    this.lastMove = now
    const item = this.pickAt(event)
    const key = item ? `${item.kind}:${item.id}` : null
    if (key !== this.hovered) {
      this.hovered = key
      this.dom.style.cursor = item ? 'pointer' : ''
      this.onHover?.(item, event)
    }
  }

  _down(event) {
    if (event.button === 2) { this.rightDown = { x: event.clientX, y: event.clientY }; return }
    if (event.button !== 0) return
    const p = this._ndc(event)
    this.down = { ...p, shift: event.shiftKey, t: performance.now() }
    if (event.shiftKey) this.setNavigation?.(false)
  }

  _up(event) {
    const down = this.down
    this.down = null
    if (!down) return
    if (down.shift) this.setNavigation?.(true)
    const rect = this.dom.getBoundingClientRect()
    const p = { x: event.clientX - rect.left, y: event.clientY - rect.top }
    if (down.shift && !this.boxEl.hidden) {
      this.boxEl.hidden = true
      this.onBox?.({ x0: Math.min(p.x, down.x), y0: Math.min(p.y, down.y), x1: Math.max(p.x, down.x), y1: Math.max(p.y, down.y) })
      return
    }
    this.boxEl.hidden = true
    if (Math.hypot(p.x - down.x, p.y - down.y) > 5 || event.target !== this.dom) return
    this.onPick?.(this.pickAt(event), event)
  }

  _context(event) {
    event.preventDefault()
    // Right-drag rotates the Map camera; only a right-click without movement opens the action ring.
    const r = this.rightDown
    this.rightDown = null
    if (r && Math.hypot(event.clientX - r.x, event.clientY - r.y) > 5) return
    this.onContext?.(this.pickAt(event), event)
  }

  _dbl(event) {
    this.onDouble?.(this.pickAt(event), event)
  }

  dispose() {
    this.dom.removeEventListener('pointermove', this._move)
    this.dom.removeEventListener('pointerdown', this._down)
    window.removeEventListener('pointerup', this._up)
    this.dom.removeEventListener('contextmenu', this._context)
    this.dom.removeEventListener('dblclick', this._dbl)
    this.boxEl.remove()
  }
}

/** Which of the given screen points fall inside a rectangle (box select). Pure; unit tested. */
export function insideBox(points, box) {
  return points.filter((p) => p.visible !== false && p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1).map((p) => p.id)
}

/** The visible screen point nearest to `at`, if it is within `radius` px. Pure; unit tested. */
export function nearestPoint(points, at, radius) {
  let best = null
  for (const p of points || []) {
    if (!p || p.visible === false) continue
    const d = Math.hypot(p.x - at.x, p.y - at.y)
    if (d <= radius && (!best || d < best.d)) best = { ...p, d }
  }
  return best
}
