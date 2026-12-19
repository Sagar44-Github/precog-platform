// The landing page's 3D hero: the same engine and city as the cyber range (/app/console), showing the
// demo network. The Golden Path steps drive what the city shows: the compromise of Workstation A, the
// attempted move, Precog's forecast (the real numbers from data.generated.json) and the simulated
// containment. No backend call is made; this is a public page.
import { useEffect, useRef } from 'react'
import data from '../landing/data.generated.json'
import { demoState } from '../landing/demoState.js'
import { landingSession, routeBetween } from '../landing/cityScript.js'
import network from '../areas/console/range/fixtures/demo-6.json'
import { Engine } from '../areas/console/range/engine/Engine.js'
import { CameraRig } from '../areas/console/range/engine/cameraRig.js'
import { Picker } from '../areas/console/range/engine/picking.js'
import { readPalette } from '../areas/console/range/engine/palette.js'
import { KIND } from '../areas/console/range/engine/particles.js'
import { World } from '../areas/console/range/world/World.js'
import '../areas/console/range/range.css'

function createCity(container, { onSelectHost, reducedMotion }) {
  const colors = readPalette()
  const engine = new Engine(container, { quality: window.innerWidth < 720 ? 'low' : 'medium', reducedMotion, colors })
  if (engine.softwareRenderer && engine.quality.level !== 'low') engine.setQuality('low')
  const world = new World(engine, colors, { onLabelClick: (pick) => pickHost(pick) })
  const rig = new CameraRig(engine, { reducedMotion })
  engine.addSystem({ update: (dt) => rig.update(dt) })
  engine.addSystem(world)
  world.build(network)
  rig.setBounds(world.layout.bounds)
  rig.setMode('orbit', { instant: true })
  // Page scroll must keep working over the hero: no wheel zoom, no panning. Drag still orbits.
  rig.controls.enableZoom = false
  rig.controls.enablePan = false
  rig.controls.autoRotate = !reducedMotion
  rig.controls.autoRotateSpeed = 0.22
  // Keep the city in the open area: the intro text covers the left side on wide screens.
  function frame() {
    const box = container.getBoundingClientRect()
    const intro = container.parentElement?.querySelector('.landing-intro')?.getBoundingClientRect()
    const panel = container.parentElement?.querySelector('.landing-forecast-panel')?.getBoundingClientRect()
    const wide = box.width > 980
    engine.setInsets({ left: wide && intro ? Math.max(0, intro.right - box.left) * 0.8 : 0, right: wide && panel ? Math.max(0, box.right - panel.left) * 0.8 : 0 })
  }
  frame()
  // The hero is a showcase: frame the city a little tighter than the console's overview.
  const fitted = rig.overview()
  const view = { target: fitted.target, position: fitted.position.map((v, i) => fitted.target[i] + (v - fitted.target[i]) * 0.84) }
  const { center } = world.layout.bounds
  if (reducedMotion) {
    rig.flyTo(view.position, view.target, { instant: true })
  } else {
    rig.flyTo([center[0] - 50, 90, center[2] + 120], [center[0], 0, center[2]], { instant: true })
    rig.flyTo(view.position, view.target, { duration: 2.8 })
  }

  const sim = data.simulation
  function pickHost(item) {
    if (!item || item.kind !== 'host') return
    world.setSelection(item)
    const host = sim.hosts.find((h) => h.host_id === item.id)
    if (host) onSelectHost(host)
  }
  const picker = new Picker(engine, {
    resolve: (hit) => world.resolveHit(hit),
    near: () => world.screenPoints(),
    onHover: (item) => world.setHover(item),
    onPick: pickHost,
    onBox: () => {},
    onContext: () => {},
    onDouble: (item) => {
      const p = item && world.nodePosition(item.id, 0)
      if (p) rig.focus(p, 18)
    },
    setNavigation: (on) => { rig.controls.enabled = on },
  })
  picker.setTargets(world.pickTargets())

  const entry = routeBetween(network, 'internet', sim.entryHost)
  const attempt = routeBetween(network, sim.attemptedFrom, sim.attemptedTo)
  let step = 0
  let loopTimer = 0
  const fire = {
    breach() {
      world.effects.trail(world.pointsFor(entry), { color: 'happened', speed: 1.1 })
      const at = world.nodePosition(sim.entryHost, 1)
      if (at) setTimeout(() => world.effects.burst(at, { count: 60 }), 700)
    },
    attempt(result = 'success') {
      world.effects.trail(world.pointsFor(attempt), { color: 'happened', speed: 0.9, result })
    },
    blocked() {
      const at = world.nodePosition(sim.attemptedTo, 1)
      if (!at) return
      world.hitShield(sim.attemptedTo)
      world.effects.burst(at, { kind: KIND.shield, count: 40, speed: 3 })
      world.effects.shockwave(at, { color: 'defended', size: 5 })
    },
  }

  // The scene keeps moving while a step is shown: the attempted move repeats, and after containment it
  // breaks on the shield.
  function loop() {
    loopTimer = window.setTimeout(loop, reducedMotion ? 6000 : 3800)
    if (engine.paused || document.hidden) return
    const s = demoState(step)
    if (s.contained) { fire.attempt('blocked'); setTimeout(fire.blocked, 1300) }
    else if (s.reconstructed) fire.attempt()
    else if (s.detected) fire.breach()
  }

  function show(next, { animate = true } = {}) {
    const previous = step
    step = next
    const s = demoState(next)
    world.sync(landingSession(next))
    if (!animate || reducedMotion) return
    if (s.detected && previous < 1) fire.breach()
    if (s.reconstructed && previous < 2) fire.attempt()
    if (s.contained && previous < 4) {
      const at = world.nodePosition(sim.attemptedTo, 1)
      if (at) { world.effects.burst(at, { kind: KIND.shield, count: 70, speed: 3 }); world.effects.rings(at, { color: 'defended' }) }
    }
  }

  const resizeObserver = new ResizeObserver(() => { engine.resize(); frame() })
  resizeObserver.observe(container)
  // Stop drawing when the hero is scrolled out of view.
  const visibility = new IntersectionObserver(([entryItem]) => { engine.paused = !entryItem.isIntersecting }, { threshold: 0.02 })
  visibility.observe(container)
  loopTimer = window.setTimeout(loop, 2600)
  // Renderer memory for the browser audit (scripts/landing-browser-audit.mjs checks it does not grow).
  const statsTimer = window.setInterval(() => {
    const { geometries, textures } = engine.renderer.info.memory
    container.dataset.geometryCount = String(geometries)
    container.dataset.textureCount = String(textures)
    container.dataset.quality = engine.quality.level
  }, 500)

  container.dataset.landingRenderer = 'range-engine'
  return {
    show,
    engine,
    dispose() {
      window.clearTimeout(loopTimer)
      window.clearInterval(statsTimer)
      resizeObserver.disconnect()
      visibility.disconnect()
      picker.dispose()
      rig.dispose()
      world.dispose()
      engine.dispose()
    },
  }
}

export default function LandingCity({ activeStep, onSelectHost, onFailure }) {
  const hostRef = useRef(null)
  const cityRef = useRef(null)
  const selected = useRef(onSelectHost)
  selected.current = onSelectHost
  const failed = useRef(onFailure)
  failed.current = onFailure
  const initialStep = useRef(activeStep)

  useEffect(() => {
    const container = hostRef.current
    if (!container) return undefined
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let city
    try {
      city = createCity(container, { reducedMotion, onSelectHost: (host) => selected.current?.(host) })
      city.show(initialStep.current, { animate: false })
      city.engine.on('contextlost', () => failed.current?.(new Error('the graphics context was lost')))
      cityRef.current = city
    } catch (error) {
      failed.current?.(error)
      return undefined
    }
    return () => {
      city.dispose()
      cityRef.current = null
    }
  }, [])

  useEffect(() => { cityRef.current?.show(activeStep) }, [activeStep])

  return <div ref={hostRef} className="landing-canvas landing-city" aria-hidden="true" data-landing-renderer="three" />
}
