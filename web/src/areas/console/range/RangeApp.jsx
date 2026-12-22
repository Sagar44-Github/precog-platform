// The console: a full-screen 3D cyber range with a thin HUD. The user drives both the attacker and the
// defender (or one side against the automated adversary). All state lives on the server
// (/api/x/range/*); this view plays the returned events as 3D effects. Everything is a labelled SIMULATION.
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { api, ApiError, NetworkError } from '../../../shared/api.js'
import { useAuth } from '../../../shared/AuthContext.jsx'
import { useTheme } from '../../../shared/theme-context.jsx'
import { Engine, webglSupport } from './engine/Engine.js'
import { CameraRig, CONTROL_MODES } from './engine/cameraRig.js'
import { insideBox, Picker } from './engine/picking.js'
import { readPalette } from './engine/palette.js'
import { initialQuality, QUALITY_ORDER } from './engine/quality.js'
import { World } from './world/World.js'
import { AuditRibbon } from './world/auditRibbon.js'
import { Arranger } from './world/arranger.js'
import { autoTidy, createHistory, emptyArrangement, isEmptyArrangement, layoutKey, moveNode, moveZone, normalizeArrangement } from './world/arrange.js'
import { CRYPTO_ORIGIN, CryptoStage } from './labs/CryptoStage.js'
import { STEGO_ORIGIN, StegoStage } from './labs/StegoStage.js'
import CryptoPanel from './labs/CryptoPanel.jsx'
import StegoPanel from './labs/StegoPanel.jsx'
import { ACTIONS_BY_ID, ATTACKER_ACTIONS, checkAction, DEFENDER_ACTIONS } from './logic/actions.js'
import { GUIDE_STEPS, guideProgress } from './logic/guide.js'
import { ConfirmDialog, EventDetail, HelpDialog, Minimap, RadialMenu, SessionDialog, Timeline, Toasts, ToolPalette, TopBar, ViewRail, CameraControls, CameraHint, ArrangeBar } from './hud/chrome.jsx'
import { ForecastPanel, GraphicsPanel, HostPanel, ResultsPanel } from './hud/panels.jsx'
import LiteMap from './hud/LiteMap.jsx'
import { ActionBar, GoalBanner, Legend } from './hud/simple.jsx'
import { contextActions, recommendAction } from './logic/simple.js'
import { Glyph } from './hud/bits.jsx'
import ToursMenu from '../../../shared/tour/ToursMenu.jsx'
import { tourRegistry } from '../../../shared/tour/engine.js'
import '../console.css'
import './tokens.css'
import './range.css'
import { FOCUS_IDLE_MS, focusReducer, initialFocus, readFocusPrefs, writeFocusPrefs } from './logic/focus.js'

const TABS = [
  { id: 'host', label: 'Host', glyph: 'target' },
  { id: 'forecast', label: 'Forecast', glyph: 'radar' },
  { id: 'crypto', label: 'Crypto', glyph: 'lock' },
  { id: 'stego', label: 'Stego', glyph: 'image' },
  { id: 'results', label: 'Results', glyph: 'layers' },
  { id: 'graphics', label: 'Graphics', glyph: 'chip' },
]
const SIMPLE_TABS = ['host', 'forecast', 'results']
const UI_IDS = ['simple', 'advanced']
const MAX_EVENTS = 800
const CLOCK_MS = 1500
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function readStored(key) {
  try { return window.localStorage.getItem(`precog.range.${key}`) } catch { return null }
}
function writeStored(key, value) {
  try { window.localStorage.setItem(`precog.range.${key}`, value) } catch { /* optional */ }
}
/** True when the element has keyboard focus (a mouse click leaves focus on a button without :focus-visible). */
function keyboardFocus(el) {
  try { return el.matches(':focus-visible') } catch { return true }
}
function focusStorage() {
  try { return window.localStorage } catch { return null }
}
function isTyping(event) {
  const t = event.target
  return Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable))
}

/** One-line plain-language summary of the network state, shown under the map like the replay console's. */
function sceneSummary(session, network) {
  const hosts = Object.entries(session.hosts || {})
  const name = (id) => network.hosts.find((h) => h.id === id)?.name || id
  const byState = (state) => hosts.filter(([, h]) => h.state === state).map(([id]) => name(id))
  const parts = [`${network.hosts.length} hosts`]
  const compromised = byState('compromised')
  parts.push(compromised.length ? `${compromised.length} compromised: ${compromised.slice(0, 3).join(', ')}${compromised.length > 3 ? '…' : ''}` : 'none compromised')
  const contained = byState('contained')
  if (contained.length) parts.push(`${contained.length} contained`)
  const top = session.forecast?.status === 'pending' ? session.forecast.targets?.[0] : null
  if (top) parts.push(`forecast: ${name(top.host_id)} ${Math.round(top.confidence * 100)} %`)
  return `${parts.join('. ')}.`
}

export default function RangeApp() {
  const { readOnly } = useAuth()
  const { theme } = useTheme()
  const query = useMemo(() => new URLSearchParams(window.location.search), [])
  const support = useMemo(() => webglSupport(), [])
  const reducedMotion = useMemo(() => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches), [])
  const [lite, setLite] = useState(() => !support.webgl2 || query.get('lite') === '1' || (query.get('lite') !== '0' && readStored('lite') === '1'))
  const [settings, setSettings] = useState(() => ({
    quality: QUALITY_ORDER.includes(query.get('quality')) ? query.get('quality') : initialQuality({
      ...support, cores: navigator.hardwareConcurrency || 4, mobile: Boolean(window.matchMedia?.('(pointer: coarse)').matches), reducedMotion,
    }),
    autoQuality: query.get('autoquality') !== '0',
    material: 'pbr', debugView: 'lit', post: true, instancing: true, bounds: false, ribbon: true,
    // Cinematic effects (Graphics tab): off by default; ?fx=vignette,chromatic,heat turns them on for a capture.
    ...Object.fromEntries(['vignette', 'chromatic', 'heat'].map((k) => [k, (query.get('fx') || '').split(',').includes(k)])),
    labels: ['smart', 'all', 'none'].includes(query.get('labels')) ? query.get('labels') : (['smart', 'all', 'none'].includes(readStored('labels')) ? readStored('labels') : 'smart'),
  }))
  // Simple (default) shows the goal, the map and a few suggested actions; Advanced shows everything.
  const [ui, setUi] = useState(() => (UI_IDS.includes(query.get('ui')) ? query.get('ui') : (UI_IDS.includes(readStored('ui')) ? readStored('ui') : 'simple')))
  // The minimap starts folded in Simple mode unless the user opened it before.
  const [mapOpen, setMapOpen] = useState(() => { const s = readStored('minimap'); return s ? s !== 'closed' : ui === 'advanced' })
  // The action dock folds to a strip of icons; the choice is kept.
  const [dockCollapsed, setDockCollapsed] = useState(() => readStored('dock') === 'collapsed')
  const toggleDock = useCallback(() => setDockCollapsed((v) => { writeStored('dock', v ? 'open' : 'collapsed'); return !v }), [])
  // Focus view (logic/focus.js): the console alone, full screen. It never turns itself on at load.
  const [focusView, dispatchFocus] = useReducer(focusReducer, undefined, () => initialFocus(readFocusPrefs(focusStorage())))
  const [presets, setPresets] = useState(null)
  const [session, setSession] = useState(null)
  const [network, setNetwork] = useState(null)
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [selection, setSelection] = useState(null)
  const [tab, setTab] = useState('host')
  // The side panel is folded to a slim rail of tabs until something is selected or a tab is opened.
  const [inspector, setInspector] = useState(false)
  const [stage, setStage] = useState('world')
  const [camera, setCamera] = useState('map')
  const [hintOpen, setHintOpen] = useState(() => readStored('hint-camera') !== 'done')
  // Arrange mode: the arrangement lives in a ref (read by the build effect); arrVersion triggers a rebuild,
  // arrUi carries what the toolbar shows. Stored per pack and seed (world/arrange.js layoutKey).
  const [arrange, setArrange] = useState({ on: false, snap: false })
  const [toursAt, setToursAt] = useState(null) // the help and tours menu, placed under its button
  const tourFns = useRef({})
  const tourFx = useRef({ timers: [] })
  const arrRef = useRef({ key: null, value: emptyArrangement() })
  const historyRef = useRef(createHistory())
  const [arrVersion, setArrVersion] = useState(0)
  const [arrUi, setArrUi] = useState({ locked: false, canUndo: false, canRedo: false, custom: false })
  const [hud, setHud] = useState({ fps: 0, cam: null })
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [busy, setBusy] = useState(false)
  const [verify, setVerify] = useState(null)
  const [pending, setPending] = useState(null)
  const [menu, setMenu] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [guideOpen, setGuideOpen] = useState(false)
  const [demoRunning, setDemoRunning] = useState(false)
  const [toasts, setToasts] = useState([])
  const [picked, setPicked] = useState(null)
  const [scrubbed, setScrubbed] = useState(null)
  const [stale, setStale] = useState(null)
  const [trace, setTrace] = useState(null)
  const [embed, setEmbed] = useState(null)
  const [command, setCommand] = useState(null)
  const [announce, setAnnounce] = useState('')
  // The camera flies to a host that is breached and back; the More menu turns it off. ?fly=0 is for the test scripts.
  const [flights, setFlights] = useState(() => query.get('fly') !== '0' && readStored('flights') !== 'off')
  const toggleFlights = useCallback((on) => { writeStored('flights', on ? 'on' : 'off'); setFlights(on) }, [])
  const [three, setThree] = useState(null)
  const hostRef = useRef(null)
  const appRef = useRef(null)
  const gfx = useRef(null)
  // A theme switch rebuilds the engine (new palette, materials, passes); this keeps the camera where it was.
  const viewMemo = useRef(null)
  const lastSeq = useRef(0)
  const queue = useRef([])
  const live = useRef({})
  const demoCancel = useRef(false)
  live.current = { ...live.current, session, network, selection, menu, pending, dialog, stage, tab, events, trace, embed, arrange, lite, loading, focusOn: focusView.on, toursAt, flights }

  const toast = useCallback((text, kind = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    setToasts((list) => [...list.slice(-3), { id, text, kind }])
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), kind === 'error' ? 9000 : 5200)
  }, [])

  const fail = useCallback((err) => {
    if (err instanceof NetworkError) {
      setStale('Cannot reach the server. Showing the last known state and retrying every 5 seconds.')
      setRunning(false)
      return
    }
    if (err instanceof ApiError && err.code === 'no_session') {
      setSession(null)
      setDialog('session')
      return
    }
    toast(err?.message || String(err), 'error')
  }, [toast])

  /** Merges a server state (and any events it carries) into the view; new events are queued for 3D playback. */
  const ingest = useCallback((state, incoming = [], { play = true } = {}) => {
    setStale(null)
    if (!state) return
    const { events: carried, network: net, ...rest } = state
    const fresh = []
    const seen = new Set()
    for (const e of [...(incoming || []), ...(carried || [])]) {
      if (e && e.seq > lastSeq.current && !seen.has(e.seq)) { seen.add(e.seq); fresh.push(e) }
    }
    fresh.sort((a, b) => a.seq - b.seq)
    if (fresh.length) {
      lastSeq.current = fresh[fresh.length - 1].seq
      setEvents((old) => [...old, ...fresh].slice(-MAX_EVENTS))
      if (play) queue.current.push(...fresh)
      const last = [...fresh].reverse().find((e) => e.action !== 'tick')
      if (last) setAnnounce(last.summary)
    }
    if (net) setNetwork(net)
    live.current.session = rest
    setSession(rest)
  }, [])

  const resetLocal = useCallback(() => {
    lastSeq.current = 0
    queue.current = []
    setEvents([])
    setSelection(null)
    setScrubbed(null)
    setVerify(null)
    setPicked(null)
    setRunning(false)
    if (gfx.current) gfx.current.framedKey = null
  }, [])

  // ---------- boot ----------
  useEffect(() => {
    let cancelled = false
    api.rangePresets().then((p) => { if (!cancelled) setPresets(p) }).catch(() => {})
    const preset = query.get('preset')
    const boot = preset
      ? api.rangeCreate(preset, query.get('mode') || 'sandbox', Number(query.get('seed') ?? 1337))
      : api.rangeSessionIfAny()
    boot.then((state) => {
      if (cancelled) return
      if (state && state.active === false) { setDialog('session'); return }
      resetLocal()
      ingest(state, [], { play: false })
      if (query.get('guide') === '1') setGuideOpen(true)
    }).catch((err) => {
      if (cancelled) return
      if (err instanceof ApiError && err.code === 'no_session') setDialog('session')
      else fail(err)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [query, ingest, fail, resetLocal])

  // ---------- 3D engine lifecycle ----------
  const handlers = useRef({})
  useEffect(() => {
    if (lite || !hostRef.current) return undefined
    let engine
    let colors
    try {
      colors = readPalette()
      engine = new Engine(hostRef.current, { quality: live.current.quality || settings.quality, reducedMotion, colors, effects: { vignette: settings.vignette, chromatic: settings.chromatic, heat: settings.heat } })
    } catch (err) {
      toast(`3D could not start (${err.message}). Showing the lite 2D map.`, 'error')
      setLite(true)
      return undefined
    }
    const world = new World(engine, colors, { onLabelClick: (pick) => handlers.current.pick?.(pick) })
    const rig = new CameraRig(engine, { reducedMotion })
    const crypto = new CryptoStage(world)
    const stego = new StegoStage(world)
    const ribbon = new AuditRibbon(world)
    const g = { engine, world, rig, crypto, stego, ribbon, colors, framedKey: null, stageShown: 'world' }
    engine.addSystem({ update: (dt) => rig.update(dt) })
    // Fit view frames the city below the Simple-mode goal banner, not under it.
    rig.insetProvider = () => {
      const banner = document.querySelector('.rng-goal > div')
      const stage = hostRef.current?.getBoundingClientRect()
      if (!banner || !stage?.height) return 0
      return Math.max(0, (banner.getBoundingClientRect().bottom + 12 - stage.top) / stage.height)
    }
    engine.addSystem(world)
    engine.addSystem(crypto)
    engine.addSystem(stego)
    engine.addSystem(ribbon)
    g.picker = new Picker(engine, {
      resolve: (hit) => (hit.object === ribbon.beads ? ribbon.resolve(hit) : world.resolveHit(hit)),
      onHover: (item) => world.setHover(item && item.kind !== 'event' ? item : null),
      onPick: (item) => handlers.current.pick?.(item),
      onBox: (box) => handlers.current.box?.(box),
      onContext: (item, event) => handlers.current.context?.(item, event),
      onDouble: (item) => handlers.current.double?.(item),
      setNavigation: (on) => { rig.controls.enabled = on && CONTROL_MODES.has(rig.mode) },
      near: () => (live.current.stage === 'world' ? world.screenPoints() : []),
    })
    g.refreshTargets = () => g.picker.setTargets([...world.pickTargets(), ribbon.beads])
    g.arranger = new Arranger({ engine, world, rig, picker: g.picker, controlModes: CONTROL_MODES, onCommit: (move) => handlers.current.arrangeCommit?.(move) })
    // The tool strip covers the left edge of the network view: centre the projection in the rest of it.
    g.applyInsets = () => {
      const stageBox = hostRef.current?.getBoundingClientRect()
      const tools = document.querySelector('.rng-tools')?.getBoundingClientRect()
      const left = stageBox && tools && stageBox.width > 700 ? Math.max(0, tools.right - stageBox.left) : 0
      const side = document.querySelector('.rng-app[data-focus-view="on"] .rng-inspector')?.getBoundingClientRect()
      const right = stageBox && side && side.width > 0 && stageBox.width > 700 ? Math.max(0, stageBox.right - side.left) : 0
      engine.setInsets({ left, right })
    }
    const offs = [
      engine.on('autoquality', (level) => {
        setSettings((s) => ({ ...s, quality: level }))
        toast(`Frame rate under 30 FPS: quality lowered to ${level}.`, 'warn')
      }),
      engine.on('needs-network', () => handlers.current.refetchNetwork?.()),
      engine.on('contextlost', () => { toast('The graphics context was lost. Switched to the lite 2D map.', 'error'); setLite(true) }),
      engine.on('cameramode', (mode) => setCamera(mode)),
      engine.on('focus', (id) => handlers.current.breach?.(id)),
      // A panel opened or the window changed: fit the overview to the new free area.
      engine.on('resize', () => { clearTimeout(g.refit); g.refit = setTimeout(() => { if (gfx.current === g && g.stageShown === 'world') { g.applyInsets(); rig.reframe() } }, 80) }),
      engine.on('rebuilt', () => { g.refreshTargets(); if (world.layout) ribbon.layout(world.layout.bounds) }),
    ]
    const timer = setInterval(() => {
      const cam = engine.camera
      const dir = cam.getWorldDirection(cam.position.clone())
      const flat = Math.hypot(dir.x, dir.z) || 1
      setHud({ fps: engine.stats?.fps || 0, cam: { x: cam.position.x, z: cam.position.z, dx: dir.x / flat, dz: dir.z / flat } })
    }, 500)
    // Read-only hook for the headless end-to-end tests (frame stats and host screen positions).
    window.__precogRange = {
      stats: () => ({ ...engine.stats, quality: engine.quality.level, camera: rig.mode, debugView: engine.debugView, renderer: engine.rendererName || '', software: !!engine.softwareRenderer }),
      // Page coordinates (the canvas is no longer at the page origin inside the app shell).
      screenPoint: (id) => {
        const p = world.nodePosition(id, 0.5)
        if (!p) return null
        const q = engine.project(p)
        const r = engine.renderer.domElement.getBoundingClientRect()
        return { ...q, x: q.x + r.left, y: q.y + r.top }
      },
      hosts: () => Object.keys(world.layout?.nodes || {}),
      stage: () => ({ crypto: crypto.group.visible, stego: stego.group.visible, cryptoStep: crypto.index }),
      // Headless diagnostics only (docs/ux/ROOT_CAUSES.md experiments): the live engine and world objects.
      internals: () => ({ engine, world, rig, picker: g.picker, arranger: g.arranger }),
    }
    gfx.current = g
    setThree(g)
    return () => {
      if (g.framedKey) viewMemo.current = { key: g.framedKey, framed: rig.framed, position: rig.camera.position.toArray(), target: rig.controls.target.toArray() }
      clearInterval(timer)
      clearTimeout(g.refit)
      offs.forEach((off) => off())
      g.picker.dispose()
      g.arranger.dispose()
      rig.dispose()
      crypto.dispose()
      stego.dispose()
      ribbon.dispose()
      world.dispose()
      engine.dispose()
      if (window.__precogRange) delete window.__precogRange
      gfx.current = null
      setThree(null)
    }
    // settings.quality is applied by the settings effect; the engine is rebuilt only for lite/theme changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lite, theme])

  // Build the city whenever the network (or the engine) changes.
  useEffect(() => {
    const g = three
    if (!g || !network) return
    const key = layoutKey(network)
    if (arrRef.current.key !== key) {
      let stored = null
      try { stored = JSON.parse(window.localStorage.getItem(key) || 'null') } catch { stored = null }
      arrRef.current = { key, value: normalizeArrangement(stored) }
      historyRef.current.reset(arrRef.current.value)
      syncArrUi()
    }
    g.world.setArrangement(arrRef.current.value)
    g.world.build(network)
    g.applyInsets()
    g.ribbon.layout(g.world.layout.bounds)
    g.rig.setBounds(g.world.layout.bounds)
    const frameKey = `${network.preset || ''}:${network.seed ?? ''}:${network.hosts.length}`
    if (g.framedKey !== frameKey.split(':').slice(0, 2).join(':')) {
      const first = g.framedKey === null && !g.introDone
      g.framedKey = frameKey.split(':').slice(0, 2).join(':')
      const memo = viewMemo.current
      if (first && memo && memo.key === g.framedKey) {
        g.rig.flyTo(memo.position, memo.target, { instant: true })
        g.rig.framed = memo.framed
        g.introDone = true
      } else if (first && !reducedMotion) {
        const { center: c, radius: r } = g.world.layout.bounds
        g.rig.flyTo([c[0] - r, r * 2.4, c[2] + r * 4.2], [c[0], 0, c[2]], { instant: true })
        g.rig.fit({ reset: true, duration: 2.2 })
        g.introDone = true
      } else if (g.stageShown === 'world') {
        g.rig.fit({ reset: true, instant: first })
      }
    }
    if (g.world.instancing !== settings.instancing) g.world.setInstancing(settings.instancing)
    if (settings.bounds) g.world.setShowBounds(true)
    g.refreshTargets()
    // A rebuild (new arrangement) starts the scene from scratch: put the current state back on it.
    if (live.current.session) g.world.sync(live.current.session)
    g.world.setSelection(live.current.selection || null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [three, network, arrVersion])

  // Push session state into the scene, then play queued events with a small stagger.
  useEffect(() => {
    const g = three
    if (!g || !session || !g.world.layout) return undefined
    g.world.setForecastOverride(scrubbed ? (session.forecasts || []).find((f) => f.forecast_id === scrubbed) || null : null)
    g.world.sync(session)
    g.world.setSelection(live.current.selection)
    g.rig.followTarget = g.world.attackerTarget || null
    g.refreshTargets()
    const batch = queue.current.splice(0)
    const timers = batch.map((event, i) => setTimeout(() => { if (gfx.current === g) g.world.playEvent(event) }, i * 220))
    return () => { /* timers finish on their own; the world guards against disposal */ void timers }
  }, [three, session, network, scrubbed])

  useEffect(() => { three?.ribbon.setEvents(events) }, [three, events, network])

  // Keep the camera's centre in the part of the network view that the tool strip does not cover.
  useEffect(() => {
    const g = three
    if (!g) return undefined
    const apply = () => g.applyInsets()
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [three, inspector, stage, session?.mode, focusView.on, focusView.inspector, dockCollapsed])
  useEffect(() => { three?.world.setSelection(selection) }, [three, selection, network])
  useEffect(() => {
    live.current.arrange = arrange
    if (!three?.arranger) return
    three.arranger.enabled = arrange.on && stage === 'world'
    three.arranger.snap = arrange.snap
    three.arranger.locked = arrUi.locked
  }, [three, arrange, arrUi.locked, stage])
  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo and redo layout moves while Arrange is on.
  useEffect(() => {
    const onKey = (e) => {
      if (!live.current.arrange?.on || isTyping(e) || !(e.ctrlKey || e.metaKey) || arrRef.current.value.locked) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); if (historyRef.current.canUndo) arrangeActions.undo() }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); if (historyRef.current.canRedo) arrangeActions.redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Graphics settings.
  useEffect(() => {
    const g = three
    if (!g) return
    const e = g.engine
    if (e.quality.level !== settings.quality) e.setQuality(settings.quality)
    e.autoQualityEnabled = settings.autoQuality
    e.postEnabled = settings.post
    if (['vignette', 'chromatic', 'heat'].some((k) => e.effects[k] !== settings[k])) e.setEffects({ vignette: settings.vignette, chromatic: settings.chromatic, heat: settings.heat })
    if (e.debugView !== settings.debugView) e.setDebugView(settings.debugView)
    if (g.world.network) {
      if (g.world.instancing !== settings.instancing) g.world.setInstancing(settings.instancing)
      if (g.world.materialModel !== settings.material) g.world.setMaterialModel(settings.material)
      if (g.world.showBounds !== settings.bounds) g.world.setShowBounds(settings.bounds)
    }
    g.ribbon.group.visible = settings.ribbon
    if (g.world.labelMode !== settings.labels) g.world.setLabelMode(settings.labels)
  }, [three, settings])

  // Lab stages float above the city; the camera flies up to them.
  useEffect(() => {
    const g = three
    if (!g) return
    g.crypto.show(stage === 'crypto')
    g.stego.show(stage === 'stego')
    if (g.stageShown === stage) return
    g.stageShown = stage
    g.engine.staticShadows = stage === 'world' // the lab stages move their blocks all the time
    g.engine.touchShadows()
    // The network opens in the Map camera; the labs orbit their bench.
    g.rig.setMode(stage === 'world' ? 'map' : 'orbit', { keepView: true })
    if (stage === 'crypto') {
      const o = CRYPTO_ORIGIN
      g.rig.flyTo([o[0] + 1.4, o[1] + 21.8, o[2] + 57], [o[0], o[1] + 2.5, o[2]], { duration: 1.8 })
    } else if (stage === 'stego') {
      const o = STEGO_ORIGIN
      g.rig.flyTo([o[0] + 1.4, o[1] + 26.3, o[2] + 53], [o[0], o[1] + 2, o[2]], { duration: 1.8 })
    } else if (g.world.layout) {
      g.rig.fit({ reset: true, duration: 1.6 })
    }
  }, [three, stage])

  // ---------- clock ----------
  useEffect(() => {
    if (session && session.status !== 'active') setRunning(false)
  }, [session])

  const tickOnce = useCallback(async () => {
    if (live.current.ticking) return
    live.current.ticking = true
    try {
      const r = await api.rangeTick(1)
      ingest(r.state, r.events)
    } catch (err) {
      fail(err)
      setRunning(false)
    } finally {
      live.current.ticking = false
    }
  }, [ingest, fail])

  useEffect(() => {
    if (!running) return undefined
    const id = setInterval(tickOnce, CLOCK_MS / speed)
    return () => clearInterval(id)
  }, [running, tickOnce, speed])

  // The console fills the space under the app shell's header, so the 3D view and the panels fit the window.
  useLayoutEffect(() => {
    const el = appRef.current
    if (!el) return undefined
    const fit = () => { el.style.setProperty('--rng-top-offset', `${Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY))}px`) }
    fit()
    // Banners above the console can appear after the first paint and change the offset.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    const shell = el.closest('.app-shell-content') || el.parentElement
    if (ro) { ro.observe(document.body); if (shell) for (const child of shell.children) if (child !== el && !child.contains(el)) ro.observe(child) }
    const late = setTimeout(fit, 1500)
    window.addEventListener('resize', fit)
    return () => { window.removeEventListener('resize', fit); ro?.disconnect(); clearTimeout(late) }
  }, [])

  useEffect(() => {
    if (!stale) return undefined
    const id = setInterval(() => { api.rangeSession(lastSeq.current).then((s) => ingest(s)).catch(() => {}) }, 5000)
    return () => clearInterval(id)
  }, [stale, ingest])

  // ---------- actions ----------
  const runAction = useCallback(async (actionId, selectionOverride) => {
    const meta = ACTIONS_BY_ID[actionId]
    if (!meta) return null
    const sel = selectionOverride === undefined ? live.current.selection : selectionOverride
    const bulk = sel?.ids?.length > 1 && meta.target === 'host' && !meta.confirm ? sel.ids.map((id) => ({ kind: 'host', id })) : [sel]
    setBusy(true)
    let lastEvent = null
    try {
      for (const one of bulk) {
        const check = checkAction(actionId, { session: live.current.session, network: live.current.network, selection: one, readOnly })
        if (!check.enabled) {
          if (bulk.length === 1) toast(`${meta.label}: ${check.reason}`, 'warn')
          continue
        }
        const res = await api.rangeAction(meta.side, actionId, check.target, check.source ? { source: check.source } : {})
        if (res.needs_confirmation) {
          const p = { ...res, receivedAt: Date.now() }
          live.current.pending = p
          setPending(p)
          break
        }
        ingest(res.state, res.events)
        lastEvent = res.event
      }
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
    return lastEvent
  }, [readOnly, ingest, fail, toast])

  const confirmPending = useCallback(async () => {
    const p = live.current.pending
    setPending(null)
    if (!p) return
    try {
      const r = await api.rangeConfirm(p.confirm_token)
      ingest(r.state, r.events)
    } catch (err) {
      fail(err)
    }
  }, [ingest, fail])

  const cancelPending = useCallback(() => {
    const p = live.current.pending
    setPending(null)
    if (p) api.rangeCancel(p.confirm_token).catch(() => {})
  }, [])

  const verifyChain = useCallback(() => {
    api.rangeAuditVerify().then((v) => {
      setVerify(v)
      toast(v.ok ? `Audit chain verified: ${v.entries} events, head ${String(v.head).slice(0, 12)}…` : `Audit chain broken at event ${v.broken_index}.`, v.ok ? 'ok' : 'error')
    }).catch(fail)
  }, [toast, fail])

  // ---------- sessions ----------
  const startSession = useCallback(async (preset, mode, seed) => {
    setBusy(true)
    try {
      const s = await api.rangeCreate(preset, mode, seed)
      resetLocal()
      ingest(s, [], { play: true })
      setDialog(null)
      setStage('world')
      toast(`New ${preset} city (seed ${seed}) in ${mode} mode.`, 'ok')
      return s
    } catch (err) {
      fail(err)
      return null
    } finally {
      setBusy(false)
    }
  }, [resetLocal, ingest, fail, toast])

  const saveSession = useCallback(async () => {
    try {
      const exported = await api.rangeExport()
      // The layout is the user's view only; it rides along in the saved file and never reaches the backend.
      const data = isEmptyArrangement(arrRef.current.value) ? exported : { ...exported, ui_layout: arrRef.current.value }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `precog-range-${data.preset}-seed${data.seed}-tick${data.summary?.tick ?? 0}.json`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
      toast(`Saved ${data.log.length} inputs (state digest ${data.state_digest.slice(0, 10)}…).`, 'ok')
    } catch (err) {
      fail(err)
    }
  }, [toast, fail])

  const loadSession = useCallback(async (file) => {
    try {
      const { ui_layout: uiLayout, ...data } = JSON.parse(await file.text())
      if (uiLayout) {
        const key = layoutKey({ preset: data.preset, seed: data.seed })
        try { window.localStorage.setItem(key, JSON.stringify(normalizeArrangement(uiLayout))) } catch { /* optional */ }
        arrRef.current = { key: null, value: emptyArrangement() }
      }
      const s = await api.rangeImport(data)
      resetLocal()
      ingest(s, [], { play: false })
      setDialog(null)
      toast(`Replayed ${s.import.entries} inputs: state digest ${s.import.state_digest_matches ? 'matches the saved one' : 'DIFFERS from the saved one'}.`, s.import.state_digest_matches ? 'ok' : 'warn')
    } catch (err) {
      if (err instanceof SyntaxError) toast('That file is not valid JSON.', 'error')
      else fail(err)
    }
  }, [resetLocal, ingest, fail, toast])

  const resetSession = useCallback(async () => {
    try {
      const s = await api.rangeReset()
      resetLocal()
      ingest(s, [], { play: false })
      setDialog(null)
      toast('Session reset to tick 0 with the same city and seed.', 'ok')
    } catch (err) {
      fail(err)
    }
  }, [resetLocal, ingest, fail, toast])

  const screenshot = useCallback(async () => {
    const g = gfx.current
    if (!g) return
    const blob = await g.engine.screenshot()
    if (!blob) { toast('Screenshot failed.', 'error'); return }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `precog-range-${Date.now()}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    toast('Screenshot saved as PNG.', 'ok')
  }, [toast])

  const toggleLite = useCallback(() => {
    if (!support.webgl2) { toast('This browser has no WebGL2, so only the lite 2D map is available.', 'warn'); return }
    setLite((v) => { writeStored('lite', v ? '0' : '1'); return !v })
  }, [support, toast])

  // ---------- selection & picking ----------
  const select = useCallback((item) => {
    setMenu(null)
    if (!item) { setSelection(null); return }
    if (item.kind === 'event') { setPicked(item.id); return }
    setSelection({ kind: item.kind, id: item.id })
    setTab((t) => (t === 'host' || t === 'forecast' || t === 'graphics' ? t : 'host'))
    setInspector(true)
  }, [])

  // Nothing selected: the Host tab has nothing to show, so the panel makes room. A tab the user opened stays open.
  useEffect(() => { if (!selection && live.current.tab === 'host') setInspector(false) }, [selection])

  const focusOn = useCallback((id) => {
    const g = gfx.current
    const p = g?.world.nodePosition(id, 0.5)
    if (p) g.rig.focus(p, 15)
  }, [])

  handlers.current = {
    pick: (item) => select(item),
    box: (box) => {
      const g = gfx.current
      if (!g) return
      const ids = insideBox(g.world.screenPoints(), box)
      if (!ids.length) return
      setSelection({ kind: 'host', id: ids[0], ids })
      setTab('host')
      toast(`${ids.length} host${ids.length === 1 ? '' : 's'} selected. Host actions apply to every one.`, 'info')
    },
    context: (item, event) => {
      if (!item || item.kind !== 'host' || !live.current.session) { setMenu(null); return }
      setSelection({ kind: 'host', id: item.id })
      setMenu({ x: event.clientX, y: event.clientY, selection: { kind: 'host', id: item.id } })
    },
    double: (item) => { if (item && (item.kind === 'host' || item.kind === 'infra')) focusOn(item.id) },
    arrangeCommit: (move) => {
      const base = gfx.current?.world.baseLayout
      if (!base) return
      const grid = live.current.arrange?.snap ? 1 : 0
      const next = move.kind === 'zone' ? moveZone(arrRef.current.value, base, move.id, move.to, { grid }) : moveNode(arrRef.current.value, base, move.id, move.to, { grid })
      commitArrangement(next)
    },
    // A host fell: fly to it, hold, and come back. Not while the user drags, arranges, follows a tour or turned it off,
    // and at most once in eight seconds, so a fast session does not become a roller coaster.
    breach: (id) => {
      const g = gfx.current
      const L = live.current
      const now = performance.now()
      if (!g || !L.flights || L.stage !== 'world' || L.arrange?.on || document.documentElement.getAttribute('data-tour') === 'on') return
      if (now - (g.lastFlight || -1e9) < 8000) return
      const p = g.world.nodePosition(id, 0.5)
      if (p && g.rig.visit(p, { distance: 17 })) g.lastFlight = now
    },
    refetchNetwork: () => {
      api.rangeSession(lastSeq.current, true).then((s) => ingest(s)).catch(fail)
    },
  }

  function syncArrUi() {
    const a = arrRef.current.value
    setArrUi({ locked: Boolean(a.locked), canUndo: historyRef.current.canUndo, canRedo: historyRef.current.canRedo, custom: !isEmptyArrangement(a) })
  }
  /** Stores a new arrangement (localStorage, per pack and seed), records it for undo and rebuilds the city. */
  function commitArrangement(next, { record = true } = {}) {
    const value = normalizeArrangement(next)
    arrRef.current = { ...arrRef.current, value }
    if (record) historyRef.current.push(value)
    try { window.localStorage.setItem(arrRef.current.key, JSON.stringify(value)) } catch { /* storage is optional */ }
    setArrVersion((v) => v + 1)
    syncArrUi()
  }
  const arrangeActions = {
    undo: () => commitArrangement({ ...historyRef.current.undo(), locked: arrRef.current.value.locked }, { record: false }),
    redo: () => commitArrangement({ ...historyRef.current.redo(), locked: arrRef.current.value.locked }, { record: false }),
    tidy: () => { const base = gfx.current?.world.baseLayout; if (base) commitArrangement(autoTidy(base, arrRef.current.value)) },
    lock: () => commitArrangement({ ...arrRef.current.value, locked: !arrRef.current.value.locked }, { record: false }),
    reset: () => commitArrangement(emptyArrangement()),
  }

  const chooseTab = useCallback((id) => {
    setTab(id)
    setInspector(true)
    dispatchFocus({ type: 'inspector', value: true })
    if (id === 'crypto' || id === 'stego') setStage(id)
    else if (id === 'host' || id === 'forecast') setStage('world')
  }, [])

  const chooseStage = useCallback((id) => {
    setStage(id)
    if (id === 'crypto' || id === 'stego') { setTab(id); setInspector(true); dispatchFocus({ type: 'inspector', value: true }) } else if (live.current.tab === 'crypto' || live.current.tab === 'stego') { setTab('host'); setInspector(Boolean(live.current.selection)) }
  }, [])

  const chooseUi = useCallback((value) => {
    writeStored('ui', value)
    setUi(value)
    const t = live.current.tab
    if (value === 'simple' && !SIMPLE_TABS.includes(t) && t !== live.current.stage) setTab('host')
  }, [])
  const recommendation = useMemo(() => recommendAction(session, network), [session, network])
  const simpleActions = useMemo(() => (ui === 'simple' ? contextActions({ session, network, selection, readOnly }) : []), [ui, session, network, selection, readOnly])
  /** Runs a Simple-mode action; the suggested one brings its own target, which is selected first so the map shows it. */
  const runSuggested = useCallback((a) => {
    if (a.recommended && a.target && a.target !== 'internet') {
      const item = { kind: 'host', id: a.target }
      select(item)
      runAction(a.id, item)
    } else runAction(a.id)
  }, [select, runAction])

  const setCameraMode = useCallback((mode) => {
    const g = gfx.current
    if (!g) return
    if (mode !== 'orbit' && live.current.stage !== 'world') setStage('world')
    g.rig.setMode(mode)
  }, [])

  const onMenu = useCallback((what) => {
    if (what === 'session') setDialog('session')
    else if (what === 'help') setDialog('help')
    else if (what === 'tours') setToursAt((v) => { if (v) return null; const r = document.querySelector('[aria-label="Help and tours"]')?.getBoundingClientRect(); return r ? { position: 'fixed', top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) } : { position: 'fixed', top: 80, right: 12 } })
    else if (what === 'guide') setGuideOpen((v) => !v)
    else if (what === 'screenshot') screenshot()
  }, [screenshot])

  // ---------- Focus view ----------
  const enterFocus = useCallback(() => {
    dispatchFocus({ type: 'enter' })
    const root = document.documentElement
    if (!root.requestFullscreen || document.fullscreenElement) return
    // Fullscreen needs a user gesture and may be refused (embedded page, policy): Focus view then fills the window.
    try {
      root.requestFullscreen({ navigationUI: 'hide' }).then(
        () => dispatchFocus({ type: 'fullscreen', active: Boolean(document.fullscreenElement) }),
        () => dispatchFocus({ type: 'fullscreen', active: false }),
      )
    } catch { dispatchFocus({ type: 'fullscreen', active: false }) }
  }, [])
  const exitFocus = useCallback(() => {
    dispatchFocus({ type: 'exit' })
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
  }, [])
  const toggleFocus = useCallback(() => { if (live.current.focusOn) exitFocus(); else enterFocus() }, [enterFocus, exitFocus])
  // Esc or F11 leave browser fullscreen without a key event reaching the page: follow fullscreenchange.
  useEffect(() => {
    const sync = () => dispatchFocus({ type: 'fullscreen', active: Boolean(document.fullscreenElement) })
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  // While Focus view is on, the app shell's sidebar, header and strips are hidden (range.css).
  useEffect(() => {
    if (!focusView.on) return undefined
    const root = document.documentElement
    root.setAttribute('data-precog-focus', 'on')
    return () => root.removeAttribute('data-precog-focus')
  }, [focusView.on])
  // Leaving the page in Focus view also leaves browser fullscreen.
  useEffect(() => () => { if (live.current.focusOn && document.fullscreenElement) document.exitFullscreen?.().catch(() => {}) }, [])
  useEffect(() => { writeFocusPrefs(focusStorage(), focusView) }, [focusView.alwaysShow, focusView.timeline]) // eslint-disable-line react-hooks/exhaustive-deps
  // The control bar fades after a few idle seconds and returns on any pointer or key activity. It stays while a tour
  // runs, a menu or dialog is open, or the keyboard focus is in it; "Always show controls" turns the fading off.
  useEffect(() => {
    if (!focusView.on || focusView.alwaysShow) return undefined
    let timer = 0
    const busyNow = () => {
      const el = document.activeElement
      const L = live.current
      return document.documentElement.getAttribute('data-tour') === 'on' || Boolean(L.dialog || L.menu || L.pending || L.toursAt)
        || Boolean(el?.closest?.('.rng-session-control, .rng-rail, .rng-more-pop') && keyboardFocus(el)) || Boolean(document.querySelector('.rng-more-pop'))
    }
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => { if (busyNow()) arm(); else dispatchFocus({ type: 'idle' }) }, FOCUS_IDLE_MS)
    }
    const wake = () => { dispatchFocus({ type: 'activity' }); arm() }
    const kinds = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']
    kinds.forEach((k) => window.addEventListener(k, wake, { passive: true }))
    arm()
    return () => { clearTimeout(timer); kinds.forEach((k) => window.removeEventListener(k, wake)) }
  }, [focusView.on, focusView.alwaysShow])

  // ---------- tours: the hooks the tour overlay drives the console with ----------
  tourFns.current = { runAction, startSession, chooseUi, chooseTab, chooseStage, focusOn, confirmPending, setCommand }
  useEffect(() => {
    const fx = tourFx.current
    const world = () => gfx.current?.world
    const repeat = (fn, ms) => { fn(); if (!reducedMotion) fx.timers.push(setInterval(fn, ms)) }
    const hooks = {
      // Loaded: no session yet (the tour starts its own sandbox), or a session whose map is built.
      ready: () => !live.current.loading && (!live.current.session || Boolean(live.current.lite || world()?.layout)),
      session: () => live.current.session,
      network: () => live.current.network,
      events: () => live.current.events || [],
      lastSeq: () => { const ev = live.current.events || []; return ev.length ? ev[ev.length - 1].seq : 0 },
      // The deterministic sandbox every tour starts from: the six-host pack, both sides, a fixed seed.
      sandbox: () => tourFns.current.startSession('demo-6', 'sandbox', 1337),
      act: async (id, target, { confirm = false } = {}) => {
        const sel = target == null ? null : typeof target === 'string' ? { kind: 'host', id: target } : target
        if (sel) setSelection(sel)
        live.current.pending = null
        const ev = await tourFns.current.runAction(id, sel)
        if (confirm && live.current.pending) await tourFns.current.confirmPending()
        await sleep(250)
        return ev
      },
      ui: (mode) => tourFns.current.chooseUi(mode),
      tab: (id) => tourFns.current.chooseTab(id),
      stage: (id) => tourFns.current.chooseStage(id),
      select: (id) => setSelection(id ? { kind: 'host', id } : null),
      command: (id) => tourFns.current.setCommand({ id, n: Date.now() }),
      focus: (id) => tourFns.current.focusOn(id),
      pulse: (id) => repeat(() => { const w = world(); const p = w?.nodePosition(id, 0.3); if (p) w.effects.rings(p, { color: 'predicted', count: 2 }) }, 1600),
      arrow: (a, b) => repeat(() => {
        const w = world()
        if (!w?.layout?.nodes[a] || !w.layout.nodes[b]) return
        w.effects.trail(w.pointsFor({ path: [a, b], links: (live.current.network?.links || []).map((l) => l.id) }), { color: 'predicted', speed: 0.7 })
      }, 2000),
      clearScene: () => { fx.timers.forEach(clearInterval); fx.timers = [] },
      screenPoint: (id) => window.__precogRange?.screenPoint(id) || null,
    }
    tourRegistry.setHooks(hooks)
    return () => { hooks.clearScene(); tourRegistry.clearHooks(hooks) }
  }, [reducedMotion])

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return
      const L = live.current
      if (L.menu || L.pending) return
      if (L.dialog) { if (e.key === 'Escape') setDialog(null); return }
      if (e.key === '?') { setDialog('help'); return }
      if (e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFocus(); return }
      const g = gfx.current
      if (/^[1-9]$/.test(e.key)) {
        const a = ATTACKER_ACTIONS.find((x) => x.key === e.key)
        if (a) { e.preventDefault(); runAction(a.id) }
        return
      }
      if (e.shiftKey) {
        if (g?.rig.mode === 'fly') return
        const d = DEFENDER_ACTIONS.find((x) => x.key === e.key.toUpperCase())
        if (d) { e.preventDefault(); runAction(d.id) }
        return
      }
      switch (e.key.toLowerCase()) {
        case 'm': setCameraMode('map'); break
        case 'o': setCameraMode('orbit'); break
        case 'home': gfx.current?.rig.fit(); break
        case 'v': setCameraMode('fly'); break
        case 'g': setCameraMode('follow'); break
        case 't': setCameraMode('tactical'); break
        case 'k': setCameraMode('tour'); break
        case 'f': if (L.selection?.id && (L.selection.kind === 'host' || L.selection.kind === 'infra')) focusOn(L.selection.id); else gfx.current?.rig.fit(); break
        case 'p': screenshot(); break
        case 'l': toggleLite(); break
        case ' ':
          if (e.target?.tagName === 'BUTTON') return
          e.preventDefault()
          if (L.session?.status === 'active') tickOnce()
          break
        case 'escape':
          setSelection(null)
          setPicked(null)
          if (L.focusOn && !L.toursAt && document.documentElement.getAttribute('data-tour') !== 'on') exitFocus()
          break
        default: break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [runAction, setCameraMode, focusOn, screenshot, toggleLite, tickOnce, toggleFocus, exitFocus])

  // ---------- guided demo ----------
  const progress = guideProgress({ session, events, tab, stage, trace, embed })
  const guideDo = useCallback(async (id) => {
    const L = live.current
    const s = L.session
    const hosts = L.network?.hosts || []
    switch (id) {
      case 'start': await startSession('demo-6', 'sandbox', 1337); break
      case 'access': {
        const entry = L.network?.entry_points || []
        const pick = hosts.find((h) => entry.includes(h.id) && h.type === 'workstation') || hosts.find((h) => entry.includes(h.id))
        if (!pick) { toast('No entry point in this network.', 'warn'); break }
        setSelection({ kind: 'host', id: pick.id })
        const ev = await runAction('initial_access', { kind: 'host', id: pick.id })
        if (ev && ev.result !== 'success') toast('The break-in failed this time (the chance is real). Press Do it again.', 'warn')
        break
      }
      case 'forecast': chooseTab('forecast'); break
      case 'shadow': {
        const target = s?.forecast?.targets?.[0]?.host_id
        if (!target) { toast('No open forecast: compromise a host first.', 'warn'); break }
        setSelection({ kind: 'host', id: target })
        await runAction('shadow', { kind: 'host', id: target })
        break
      }
      case 'trap': {
        const shadowed = Object.entries(s?.hosts || {}).find(([, h]) => h.state === 'shadowed')?.[0]
        if (!shadowed) { toast('Shadow a host first.', 'warn'); break }
        setSelection({ kind: 'host', id: shadowed })
        await runAction('lateral_move', { kind: 'host', id: shadowed })
        break
      }
      case 'c2': {
        const from = s?.attacker?.position
        await runAction('send_encrypted', from ? { kind: 'host', id: from } : null)
        break
      }
      case 'tamper': {
        const from = s?.attacker?.position
        if (!from) { toast('The attacker needs a foothold.', 'warn'); break }
        await runAction('inspect', { kind: 'host', id: from })
        await sleep(400)
        await runAction('send_encrypted', { kind: 'host', id: from })
        break
      }
      case 'crypto': chooseStage('crypto'); setCommand({ id: 'encrypt', n: Date.now() }); break
      case 'stego': chooseStage('stego'); setCommand({ id: 'embed', n: Date.now() }); break
      case 'results': chooseTab('results'); break
      default: break
    }
  }, [startSession, runAction, chooseTab, chooseStage, toast])

  const playDemo = useCallback(async () => {
    demoCancel.current = false
    setDemoRunning(true)
    try {
      for (const step of GUIDE_STEPS) {
        if (demoCancel.current) break
        const L = live.current
        if (step.done({ session: L.session, events: L.events, tab: L.tab, stage: L.stage, trace: L.trace, embed: L.embed })) continue
        await guideDo(step.id)
        await sleep(reducedMotion ? 600 : 2600)
      }
    } finally {
      setDemoRunning(false)
    }
  }, [guideDo, reducedMotion])

  const pickedEvent = picked ? events.find((e) => e.seq === picked) : null
  const over = session && session.status !== 'active'
  const g = three
  const folded = !inspector && !focusView.on // Focus view shows and hides the whole panel with its own button
  const topTarget = session?.forecast?.status === 'pending' ? session.forecast.targets?.[0] : null

  return (
    <div ref={appRef} className={`c-app rng-app ${lite ? 'is-lite' : ''}`} data-stage={stage} data-ui={ui} data-inspector={folded ? 'folded' : 'open'} data-arrange={arrange.on ? 'on' : 'off'} data-dock={dockCollapsed && ui === 'advanced' ? 'collapsed' : 'open'} data-focus-view={focusView.on ? 'on' : 'off'} data-focus-controls={focusView.on && !focusView.controls ? 'hidden' : 'shown'} data-focus-inspector={focusView.inspector ? 'open' : 'closed'} data-focus-timeline={focusView.timeline ? 'open' : 'closed'} data-theme-mode={theme} data-waiting={session?.status === 'active' && !running ? 'true' : 'false'}>
      <TopBar session={session} network={network} presets={presets} busy={busy} running={running} onRun={() => setRunning((v) => !v)} onStep={tickOnce}
        onStart={startSession} onReset={resetSession} speed={speed} onSpeed={setSpeed} stale={stale} readOnly={readOnly} ui={ui} />
      {stale || readOnly ? (
        <div className="rng-banners">
          {stale ? <div className="rng-stale" role="status"><Glyph name="cycle" /> {stale}</div> : null}
          {readOnly ? <div className="rng-stale is-info" role="status">Viewer account: you can watch and inspect, but not act.</div> : null}
        </div>
      ) : null}
      <ViewRail stage={stage} onStage={chooseStage} camera={camera} onCamera={setCameraMode} quality={settings.quality} onQuality={(q) => setSettings((s) => ({ ...s, quality: q }))} labels={settings.labels} onLabels={(m) => { writeStored('labels', m); setSettings((s) => ({ ...s, labels: m })) }}
        fps={hud.fps} lite={lite} onLite={toggleLite} onMenu={onMenu} ui={ui} onUi={chooseUi} flights={flights} onFlights={toggleFlights}
        focus={(
          <>
            {focusView.on ? (
              <>
                <button type="button" className="c-btn c-btn-icon rng-focus-only" aria-pressed={focusView.inspector} aria-label="Inspector panel" title="Show or hide the inspector" onClick={() => dispatchFocus({ type: 'inspector' })}><Glyph name="panelRight" /></button>
                <button type="button" className="c-btn c-btn-icon rng-focus-only" aria-pressed={focusView.timeline} aria-label="Timeline panel" title="Show or hide the timeline" onClick={() => dispatchFocus({ type: 'timeline' })}><Glyph name="panelBottom" /></button>
                <button type="button" className="c-btn c-btn-icon rng-focus-only" aria-pressed={focusView.alwaysShow} aria-label="Always show controls" title="Keep this bar visible (no fading); useful with the keyboard" onClick={() => dispatchFocus({ type: 'alwaysShow', value: !focusView.alwaysShow })}><Glyph name="pin" /></button>
              </>
            ) : null}
            <button type="button" className={`c-btn c-btn-icon rng-focus-btn ${focusView.on ? 'is-on' : ''}`} onClick={toggleFocus} aria-label={focusView.on ? 'Exit focus view' : 'Focus view'} aria-keyshortcuts="Shift+F"
              title={focusView.on ? 'Exit focus view (Shift+F or Esc)' : 'Focus view: only the 3D console, full screen, for a projector (Shift+F)'}><Glyph name={focusView.on ? 'shrink' : 'expand'} /></button>
          </>
        )} />
      <main className="c-centre rng-centre">
        {!lite ? <div className="rng-stage" ref={hostRef} /> : <LiteMap network={network} session={session} selection={selection} onSelect={select} arrangement={arrRef.current.value} />}
        {ui === 'simple' && stage === 'world' ? <GoalBanner session={session} network={network} recommendation={recommendation} /> : (
        <div className="c-map-heading rng-map-heading">
          <div>
            <span className="c-eyebrow">{stage === 'crypto' ? 'Crypto Lab · AES-256-GCM' : stage === 'stego' ? 'Stego Lab · LSB-1' : `Network view · ${lite ? '2D' : '3D'}`}</span>
            <h1>{stage === 'crypto' ? 'Cipher engine' : stage === 'stego' ? 'Image volume' : 'Attack surface'}</h1>
          </div>
          {network && session ? (
            <div className="c-map-totals">
              <span><b>{network.hosts.length}</b> hosts</span>
              <span><b>{network.zones.length}</b> zones</span>
              <span><b>{events.filter((e) => e.action !== 'tick').length}</b> events</span>
            </div>
          ) : null}
        </div>
        )}
        {stage === 'world' && ui === 'simple' && session ? (
          <ActionBar actions={simpleActions} busy={busy} onRun={runSuggested} onAdvanced={() => chooseUi('advanced')}><Legend /></ActionBar>
        ) : null}
        {stage === 'world' && ui === 'advanced' ? <ToolPalette session={session} network={network} selection={selection} readOnly={readOnly} onAction={(id) => runAction(id)} recommended={recommendation?.id} collapsed={dockCollapsed} onCollapse={toggleDock}><Legend /></ToolPalette> : null}
        {session && network && stage === 'world' ? <p className="c-summary rng-summary">{sceneSummary(session, network)}</p> : null}
        {!lite && g?.world?.layout && stage === 'world' ? (
          <div className="rng-corner">
            <CameraControls onZoom={(f) => g.rig.zoom(f)} onFit={() => g.rig.fit()} onTop={() => setCameraMode(camera === 'tactical' ? 'map' : 'tactical')} onReset={() => g.rig.reset()} top={camera === 'tactical'} arrange={arrange.on} locked={arrUi.locked} onArrange={() => setArrange((a) => ({ ...a, on: !a.on }))} />
            <Minimap layout={g.world.layout} session={session} camera={hud.cam} tickKey={hud.fps} onJump={(p) => g.rig.focus(p, 26)} open={mapOpen} onToggle={() => setMapOpen((v) => { writeStored('minimap', v ? 'closed' : 'open'); return !v })} />
          </div>
        ) : null}
        {!lite && stage === 'world' && arrange.on ? (
          <ArrangeBar snap={arrange.snap} locked={arrUi.locked} canUndo={arrUi.canUndo} canRedo={arrUi.canRedo} custom={arrUi.custom}
            onSnap={(v) => setArrange((a) => ({ ...a, snap: v }))} onUndo={arrangeActions.undo} onRedo={arrangeActions.redo} onTidy={arrangeActions.tidy}
            onLock={arrangeActions.lock} onReset={arrangeActions.reset} onDone={() => setArrange((a) => ({ ...a, on: false }))} />
        ) : null}
        {!lite && stage === 'world' && camera === 'map' && hintOpen && !arrange.on ? <CameraHint onClose={() => { writeStored('hint-camera', 'done'); setHintOpen(false) }} /> : null}
        <EventDetail event={pickedEvent} network={network} onClose={() => setPicked(null)} />
        {guideOpen ? (
          <section className="rng-guide" aria-label="Guided demo">
            <header>
              <h2><Glyph name="guide" /> Guided demo <small>{Math.min(progress.current, GUIDE_STEPS.length)}/{GUIDE_STEPS.length}</small></h2>
              <button type="button" className="c-btn c-btn-icon" onClick={() => { demoCancel.current = true; setGuideOpen(false) }} aria-label="Close guided demo"><Glyph name="close" /></button>
            </header>
            <ol>
              {progress.states.map((s, i) => (
                <li key={s.id} className={`${s.complete ? 'is-done' : ''} ${i === progress.current ? 'is-current' : ''}`}>
                  <span className="mark" aria-hidden="true">{s.complete ? <Glyph name="check" size={16} /> : i + 1}</span>
                  <div>
                    <b>{s.title}</b>
                    {i === progress.current ? <p>{s.text}</p> : null}
                    {i === progress.current ? <button type="button" className="rng-btn primary" disabled={busy || demoRunning || readOnly} onClick={() => guideDo(s.id)}>Do it</button> : null}
                  </div>
                </li>
              ))}
            </ol>
            <div className="rng-buttons">
              <button type="button" className="rng-btn" onClick={demoRunning ? () => { demoCancel.current = true } : playDemo} disabled={readOnly}>
                <Glyph name={demoRunning ? 'pause' : 'play'} /> {demoRunning ? 'Stop demo scenario' : 'Play demo scenario'}
              </button>
            </div>
            <p className="rng-muted">The demo sends the same requests the buttons do. The dice are real, so a step can fail; press Do it again.</p>
          </section>
        ) : null}
        {over ? (
          <div className={`rng-gameover status-${session.status}`} role="status">
            <span className="c-eyebrow">Session over · tick {session.tick}</span>
            <h2>{session.status === 'defender_won' ? 'Defender wins' : session.status === 'attacker_won' ? 'Attacker wins' : 'Session over'}</h2>
            <p>{session.outcome}</p>
            <p className="rng-muted">Score: attacker {session.score.attacker} · defender {session.score.defender} · precision@1 {session.metrics?.precision_at_1 === null || session.metrics?.precision_at_1 === undefined ? '—' : `${Math.round(session.metrics.precision_at_1 * 100)}%`}</p>
            <div className="rng-buttons">
              <button type="button" className="rng-btn primary" onClick={resetSession}>Play again</button>
              <button type="button" className="rng-btn" onClick={() => setDialog('session')}>New city</button>
              <button type="button" className="rng-btn" onClick={() => chooseTab('results')}>Results</button>
            </div>
          </div>
        ) : null}
        <Toasts toasts={toasts} onDismiss={(id) => setToasts((list) => list.filter((t) => t.id !== id))} />
        {loading ? <div className="rng-loading" role="status"><span className="rng-spinner" aria-hidden="true" /> Building the network…</div> : null}
      </main>
      <aside className={`c-right rng-inspector ${folded ? 'is-folded' : ''}`} aria-label="Inspector" data-focus={tab === 'forecast' && session?.forecast?.status === 'pending' ? 'true' : 'false'}>
        <div className="rng-tabbar">
          <div className="rng-tabs" role="tablist" aria-label="Inspector tabs" aria-orientation={folded ? 'vertical' : 'horizontal'}>
            {TABS.filter((t) => ui === 'advanced' || SIMPLE_TABS.includes(t.id) || t.id === stage).map((t) => (
              <button key={t.id} type="button" role="tab" id={`rng-tab-${t.id}`} aria-selected={!folded && tab === t.id} aria-controls={`rng-tabpanel-${t.id}`} className={!folded && tab === t.id ? 'is-on' : ''} onClick={() => chooseTab(t.id)}>
                <Glyph name={t.glyph} size={folded ? 20 : 16} /><span>{t.label}</span>
                {folded && t.id === 'forecast' && topTarget ? <em className="rng-tab-note" title={`Precog predicts ${network?.hosts.find((h) => h.id === topTarget.host_id)?.name || topTarget.host_id} next`}>{Math.round(topTarget.confidence * 100)}%</em> : null}
              </button>
            ))}
          </div>
          {!focusView.on ? <button type="button" className="rng-fold" onClick={() => setInspector((v) => !v)} aria-expanded={!folded} aria-label={folded ? 'Open the side panel' : 'Fold the side panel'} title={folded ? 'Open the side panel' : 'Fold the side panel to make room for the network'}><Glyph name="panelRight" /></button> : null}
        </div>
        <div className="rng-tabpanels" hidden={folded}>
          <div role="tabpanel" id="rng-tabpanel-host" aria-labelledby="rng-tab-host" hidden={tab !== 'host'}>
            <HostPanel active={tab === 'host'} selection={selection} session={session} network={network} readOnly={readOnly} onAction={(id) => runAction(id)} />
          </div>
          <div role="tabpanel" id="rng-tabpanel-forecast" aria-labelledby="rng-tab-forecast" hidden={tab !== 'forecast'}>
            <ForecastPanel active={tab === 'forecast'} session={session} network={network} scrubbed={scrubbed} onScrub={setScrubbed} />
          </div>
          <div role="tabpanel" id="rng-tabpanel-crypto" aria-labelledby="rng-tab-crypto" hidden={tab !== 'crypto'}>
            <CryptoPanel active={tab === 'crypto'} stage={g?.crypto || null} onToast={toast} onTrace={setTrace} command={command} />
          </div>
          <div role="tabpanel" id="rng-tabpanel-stego" aria-labelledby="rng-tab-stego" hidden={tab !== 'stego'}>
            <StegoPanel active={tab === 'stego'} stage={g?.stego || null} onToast={toast} onEmbed={setEmbed} command={command} />
          </div>
          <div role="tabpanel" id="rng-tabpanel-results" aria-labelledby="rng-tab-results" hidden={tab !== 'results'}>
            <ResultsPanel active={tab === 'results'} session={session} />
          </div>
          <div role="tabpanel" id="rng-tabpanel-graphics" aria-labelledby="rng-tab-graphics" hidden={tab !== 'graphics'}>
            {lite ? <p className="rng-empty">The Graphics Inspector needs the 3D view. Press 3D view in the console view bar to switch back.</p>
              : <GraphicsPanel active={tab === 'graphics'} engine={g?.engine} world={g?.world} selection={selection} settings={settings} setSettings={setSettings} />}
          </div>
        </div>
      </aside>
      <Timeline session={session} events={events} onVerify={verifyChain} verify={verify}
        onPickEvent={(seq) => setPicked((p) => (p === seq ? null : seq))} picked={picked} network={network} ui={ui} />
      <RadialMenu menu={menu} session={session} network={network} readOnly={readOnly} onAction={(id) => runAction(id, menu?.selection)} onClose={() => setMenu(null)} />
      <ConfirmDialog pending={pending} onConfirm={confirmPending} onCancel={cancelPending} />
      <SessionDialog open={dialog === 'session'} presets={presets} current={session} onStart={startSession} onClose={() => setDialog(null)}
        onSave={saveSession} onLoad={loadSession} onReset={resetSession} canClose={Boolean(session)} />
      <HelpDialog open={dialog === 'help'} onClose={() => setDialog(null)} />
      <ToursMenu open={Boolean(toursAt)} style={toursAt || undefined} onClose={() => setToursAt(null)} onHelp={() => setDialog('help')} />
      <div className="sr-only" aria-live="polite">{announce}</div>
    </div>
  )
}
