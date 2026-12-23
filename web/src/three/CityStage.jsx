// The 3D network behind the public pages (landing page, sign-in): the live console's own scene showing the demo
// attack. `step` picks a moment of the story (landing/demoState.js); the camera flies to where it happens. No backend
// call is made. On touch screens the scene lets the page scroll.
import { useEffect, useRef } from 'react'
import data from '../landing/data.generated.json'
import { demoState } from '../landing/demoState.js'
import { landingSession, routeBetween } from '../landing/cityScript.js'
import network from '../areas/console/range/fixtures/demo-6.json'
import { Engine } from '../areas/console/range/engine/Engine.js'
import { CameraRig } from '../areas/console/range/engine/cameraRig.js'
import { readPalette } from '../areas/console/range/engine/palette.js'
import { KIND } from '../areas/console/range/engine/particles.js'
import { World } from '../areas/console/range/world/World.js'
import '../areas/console/range/tokens.css'
import '../areas/console/range/range.css'

const sim = data.simulation
// Where the camera goes at each step: which hosts it looks at, and how close (1 = the whole network fits).
const SHOTS = {
  network: { zoom: 0.92 },
  breach: { hosts: [sim.entryHost], zoom: 0.5 },
  forecast: { hosts: [sim.entryHost, ...data.forecast.candidates.map((c) => c.hostId)], zoom: 0.8 },
  response: { hosts: [sim.attemptedFrom, sim.attemptedTo], zoom: 0.72 },
  result: { hosts: [sim.attemptedFrom, sim.attemptedTo], zoom: 0.66 },
}

function createStage(container, { reducedMotion, covered }) {
  const colors = readPalette()
  const engine = new Engine(container, { quality: 'medium', reducedMotion, colors })
  if (engine.softwareRenderer && engine.quality.level !== 'low') engine.setQuality('low')
  engine.renderer.domElement.removeAttribute('tabindex') // a picture here: nothing to do with the keyboard
  const world = new World(engine, colors, {})
  const rig = new CameraRig(engine, { reducedMotion })
  engine.addSystem({ update: (dt) => rig.update(dt) })
  engine.addSystem(world)
  world.build(network)
  rig.setBounds(world.layout.bounds)
  rig.setMode('orbit', { instant: true })
  // The page keeps its scroll wheel; on a mouse, dragging turns the network.
  rig.controls.enableZoom = false
  rig.controls.enablePan = false
  rig.controls.autoRotateSpeed = 0.25

  const later = new Set()
  const after = (ms, run) => { const id = window.setTimeout(() => { later.delete(id); run() }, ms); later.add(id) }
  const entry = routeBetween(network, 'internet', sim.entryHost)
  const attempt = routeBetween(network, sim.attemptedFrom, sim.attemptedTo)
  let step = 0

  function aim({ instant = false, duration = 1.7 } = {}) {
    const width = container.clientWidth
    engine.setInsets({ left: width > 900 ? width * covered : 0, right: 0 })
    const whole = rig.overview()
    const { hosts, zoom } = SHOTS[demoState(step).step.id]
    const spots = (hosts || []).map((id) => world.nodePosition(id, 1)).filter(Boolean)
    const target = spots.length ? [0, 1, 2].map((i) => spots.reduce((sum, p) => sum + p[i], 0) / spots.length) : whole.target
    rig.flyTo(target.map((v, i) => v + (whole.position[i] - whole.target[i]) * zoom), target, { instant, duration })
    rig.controls.autoRotate = !reducedMotion && step === 0
  }

  const act = {
    breach() {
      world.effects.trail(world.pointsFor(entry), { color: 'happened', speed: 1.1 })
      const at = world.nodePosition(sim.entryHost, 1)
      if (at) after(700, () => world.effects.burst(at, { count: 60 }))
    },
    response() {
      const at = world.nodePosition(sim.attemptedTo, 1)
      if (!at) return
      world.effects.burst(at, { kind: KIND.shield, count: 70, speed: 3 })
      world.effects.rings(at, { color: 'defended' })
    },
    result() {
      world.effects.trail(world.pointsFor(attempt), { color: 'happened', speed: 0.9, result: 'blocked' })
      after(1300, () => {
        const at = world.nodePosition(sim.attemptedTo, 1)
        if (!at) return
        world.hitShield(sim.attemptedTo)
        world.effects.burst(at, { kind: KIND.shield, count: 40, speed: 3 })
        world.effects.shockwave(at, { color: 'defended', size: 5 })
      })
    },
  }

  // The moment on show repeats: the break-in, and the move that runs into the shield.
  let loop = 0
  function repeat() {
    loop = window.setTimeout(repeat, 4200)
    const id = demoState(step).step.id
    if (!engine.paused && !document.hidden && !reducedMotion && id !== 'response') act[id]?.()
  }
  loop = window.setTimeout(repeat, 4200)

  function show(next, { first = false } = {}) {
    if (!first && next === step) return
    step = next
    world.sync(landingSession(next))
    aim({ instant: first })
    if (!first && !reducedMotion) after(650, () => { if (step === next) act[demoState(next).step.id]?.() })
  }

  const resized = new ResizeObserver(() => { engine.resize(); aim({ instant: true }) })
  resized.observe(container)
  const seen = new IntersectionObserver(([item]) => { engine.paused = !item.isIntersecting }, { threshold: 0.02 })
  seen.observe(container)
  // Read by scripts/landing-e2e.mjs: the renderer's memory must not grow while the page scrolls.
  const stats = window.setInterval(() => {
    const { geometries, textures } = engine.renderer.info.memory
    Object.assign(container.dataset, { geometries, textures, quality: engine.quality.level, step: demoState(step).step.id })
  }, 500)

  return {
    show,
    engine,
    dispose() {
      window.clearTimeout(loop)
      window.clearInterval(stats)
      later.forEach((id) => window.clearTimeout(id))
      resized.disconnect()
      seen.disconnect()
      rig.dispose()
      world.dispose()
      engine.dispose()
    },
  }
}

/** covered: the share of the width that text covers on the left on wide screens; the network keeps clear of it. */
export default function CityStage({ step = 0, covered = 0, onFailure }) {
  const box = useRef(null)
  const stage = useRef(null)
  const now = useRef({})
  now.current = { step, onFailure }

  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let made
    try {
      made = createStage(box.current, { reducedMotion, covered })
      made.show(now.current.step, { first: true })
      made.engine.on('contextlost', () => now.current.onFailure?.())
      stage.current = made
    } catch {
      made?.dispose()
      now.current.onFailure?.()
      return undefined
    }
    return () => { made.dispose(); stage.current = null }
  }, [covered])

  useEffect(() => { stage.current?.show(step) }, [step])

  return <div ref={box} className="landing-city" aria-hidden="true" />
}
