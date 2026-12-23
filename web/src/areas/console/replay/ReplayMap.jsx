// The replay's network view: the live console's 3D floor plan, driven by the replayed world state. Without WebGL (or by
// choice) the same plan is drawn in 2D.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../shared/api.js'
import { useTheme } from '../../../shared/theme-context.jsx'
import LiteMap from '../range/hud/LiteMap.jsx'
import { Engine } from '../range/engine/Engine.js'
import { CameraRig } from '../range/engine/cameraRig.js'
import { readPalette } from '../range/engine/palette.js'
import { KIND } from '../range/engine/particles.js'
import { Picker } from '../range/engine/picking.js'
import { World } from '../range/world/World.js'
import { prefersReducedMotion } from '../theme3d.js'
import { attackerHost, floorPlan, moments, sceneState } from './floorPlan.js'
import '../range/tokens.css'
import '../range/range.css'

const LOOK = { normal: 'model', compromised: 'model with a warning sign', shadowed: 'model with a hologram twin', contained: 'model under a shield' }

function build(box, network, { reducedMotion, onPick }) {
  const colors = readPalette()
  const engine = new Engine(box, { quality: box.clientWidth < 720 ? 'low' : 'medium', reducedMotion, colors })
  if (engine.softwareRenderer && engine.quality.level !== 'low') engine.setQuality('low')
  const world = new World(engine, colors, { onLabelClick: onPick })
  const rig = new CameraRig(engine, { reducedMotion })
  engine.addSystem({ update: (dt) => rig.update(dt) })
  engine.addSystem(world)
  world.build(network)
  rig.setBounds(world.layout.bounds)
  rig.reset({ instant: true })
  // The page scrolls over the view, so the wheel does not zoom; the buttons and the keyboard do.
  rig.controls.enableZoom = false
  const picker = new Picker(engine, {
    resolve: (hit) => world.resolveHit(hit), near: () => world.screenPoints(), onHover: (item) => world.setHover(item), onPick,
    onBox: () => {}, onContext: () => {}, onDouble: (item) => { const p = item && world.nodePosition(item.id, 0); if (p) rig.focus(p, 14) },
    setNavigation: (on) => { rig.controls.enabled = on },
  })
  picker.setTargets(world.pickTargets())
  engine.on('rebuilt', () => picker.setTargets(world.pickTargets()))
  engine.on('resize', () => rig.reframe())

  const travel = (from, to) => { const { nodes, links } = world.routeBetween(from, to); return nodes.length > 1 ? world.pointsFor({ path: nodes, links }) : null }
  return {
    engine, world, rig,
    play(moment) {
      const at = world.nodePosition(moment.to, 1)
      if (!at) return
      if (moment.type === 'breach') {
        const points = travel(moment.from, moment.to)
        if (points) world.effects.trail(points, { color: 'happened' })
        world.effects.burst(at, { count: 60 })
        if (!reducedMotion) rig.visit(at)
      } else {
        world.effects.burst(at, { kind: KIND.shield, count: 60, speed: 3 })
        world.effects.rings(at, { color: moment.type === 'shadowed' ? 'shadow' : 'defended' })
      }
    },
    packet(from, to, encrypted) {
      const points = from !== to && travel(from, to)
      if (points) world.effects.packet(points, { encrypted })
    },
    dispose() { picker.dispose(); rig.dispose(); world.dispose(); engine.dispose() },
  }
}

export default function ReplayMap({ state, selected, onSelect }) {
  const { theme } = useTheme()
  const box = useRef(null)
  const scene = useRef(null)
  const shown = useRef(null)
  const live = useRef({})
  const [topology, setTopology] = useState(null)
  const [flat, setFlat] = useState(false)
  const [note, setNote] = useState('')
  const reducedMotion = prefersReducedMotion()
  live.current = { state, onSelect }

  // The host ids change only when another dataset is active, so the topology is read once per dataset.
  const ids = state?.graph.hosts.map((h) => h.host_id).join() || ''
  useEffect(() => {
    if (!ids) return undefined
    let alive = true
    api.topology().then((reply) => { if (alive) setTopology(reply) }, () => { if (alive) setTopology({ hosts: live.current.state.graph.hosts }) })
    return () => { alive = false }
  }, [ids])
  const network = useMemo(() => floorPlan(topology), [topology])
  const session = useMemo(() => sceneState(state), [state])

  useEffect(() => {
    if (!network || flat) return undefined
    let made
    try {
      made = build(box.current, network, { reducedMotion, onPick: (item) => { if (!item || item.kind === 'host') live.current.onSelect(item?.id || null) } })
      made.engine.on('contextlost', () => { setNote('The 3D view stopped, so the 2D map is shown.'); setFlat(true) })
    } catch {
      made?.dispose()
      setNote('3D is not available here, so the 2D map is shown.')
      setFlat(true)
      return undefined
    }
    scene.current = made
    shown.current = null
    made.world.sync(sceneState(live.current.state))
    // Read by the browser tests (scripts/demo-e2e.mjs).
    const probe = { hosts: () => live.current.state.graph.hosts.map((h) => ({ id: h.host_id, name: h.name, state: h.state, look: LOOK[h.state], marks: [...made.world.persistent.keys()].filter((key) => key.endsWith(`:${h.host_id}`)) })) }
    window.__precogConsoleScene = probe
    const onPacket = ({ detail }) => {
      const host = String(detail?.to || '').replace(/^decoy:/, '')
      made.packet(attackerHost(live.current.state) || 'internet', host, true)
    }
    window.addEventListener('precog:packet', onPacket)
    return () => {
      window.removeEventListener('precog:packet', onPacket)
      if (window.__precogConsoleScene === probe) delete window.__precogConsoleScene
      scene.current = null
      made.dispose()
    }
  }, [network, flat, theme, reducedMotion])

  useEffect(() => {
    const made = scene.current
    if (!made || !state) return
    made.world.sync(session)
    if (!reducedMotion) moments(shown.current, state).forEach((moment) => made.play(moment))
    shown.current = state
  }, [state, session, network, flat, theme, reducedMotion])

  useEffect(() => { scene.current?.world.setSelection(selected ? { kind: 'host', id: selected } : null) }, [selected, network, flat, theme])

  return (
    <div className="c-scene replay-map" data-theme={theme} data-reduced-motion={reducedMotion}>
      {flat && network ? <LiteMap network={network} session={session} selection={selected ? { kind: 'host', id: selected } : null} onSelect={(item) => { if (!item || item.kind === 'host') onSelect(item?.id || null) }} /> : <div className="replay-stage" ref={box} />}
      <div className="replay-map-tools" role="group" aria-label="Network view">
        {!flat && <>
          <button type="button" className="c-btn" aria-label="Zoom in" onClick={() => scene.current?.rig.zoom(0.8)}>+</button>
          <button type="button" className="c-btn" aria-label="Zoom out" onClick={() => scene.current?.rig.zoom(1.25)}>−</button>
          <button type="button" className="c-btn" onClick={() => scene.current?.rig.reset()}>Fit view</button>
        </>}
        <button type="button" className="c-btn" aria-pressed={flat} onClick={() => { setNote(''); setFlat(!flat) }}>2D map</button>
      </div>
      {note && <p className="replay-map-note" role="status">{note}</p>}
    </div>
  )
}
