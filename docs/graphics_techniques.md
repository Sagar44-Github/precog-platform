# Graphics techniques in the 3D cyber range

The console (`/app/console`) is a full-screen WebGL2 scene built on Three.js r186. This note lists each
computer-graphics technique, says where it lives in the code, and says how to see it on screen. Every
technique can be checked live in the **Graphics** tab of the inspector (the Graphics Inspector).

Code root: `web/src/areas/console/range/`.

| Area | File |
| --- | --- |
| Renderer, loop, post-processing, debug views | `engine/Engine.js` |
| The shader behind every model and room | `engine/modelMaterial.js` |
| Other GLSL shaders and materials | `engine/shaders.js` |
| Glow (bloom) pass | `engine/glow.js` |
| Curves and arc-length parameterisation | `engine/curves.js` |
| Camera modes and quaternion transitions | `engine/cameraRig.js` |
| Picking and box select | `engine/picking.js` |
| GPU particles | `engine/particles.js` |
| Quality presets and the auto-downgrade rule | `engine/quality.js` |
| Colours read from CSS theme tokens | `engine/palette.js` |
| Floor plan (pure) | `world/layout.js` |
| Model kit: parts with a surface and a motion | `world/kit.js` |
| 17 host models, racks and network devices | `world/hostMeshes.js` |
| Rooms: office, DMZ yard, server room, data centre, domain core, vault | `world/rooms.js` |
| Instanced drawing of the models, LOD | `world/modelLayer.js` |
| Cable routes (pure) and the cables with their packets | `world/cables.js`, `world/cableLayer.js` |
| State signs (warning, padlock, eye, anchor, crown...) | `world/marks.js` |
| Scene graph, state sync, labels | `world/World.js` |
| Trails, shockwaves, packets, bursts | `world/effects.js` |
| Audit chain (linked blocks) | `world/auditRibbon.js` |
| Lab pages: shared scene, tiles with numbers, props | `areas/labs/stage/*` |
| Crypto Lab stages (one message in six steps, AES rounds) | `areas/labs/crypto/JourneyStage.js`, `AesStage.js` |
| Stego Lab stage (a letter going into three pixels) | `areas/labs/stego/BitStage.js` |

## 1. Engine core

- **Scene graph.** `World` owns `root → static` (platform, rooms, models, cables, gates) and `root → dynamic`
  (state signs, shields, decoy twins, forecast arcs, labels). The lab stages hang their own groups 150 units above
  the network. Hierarchical transforms are used throughout: a decoy twin is a child of its host's group and a
  bit-plane's LSB-flip overlay is a child of its plane.
- **Systems and a fixed time step.** `Engine._loop` runs on `requestAnimationFrame`. Systems receive
  `fixedUpdate(1/60)` from an accumulator (at most 5 steps a frame, so a stall cannot spiral) and then
  `update(dt, time, alpha)` once a frame. A system that throws is reported once to the console and
  skipped. It does not take the frame loop down.
- **Resource manager.** `ResourceTracker` records geometries, materials, textures and render targets.
  `World.clearNetwork()` and every stage's `dispose()` release GPU memory, so switching networks, themes or the
  lite view does not leak. Shared host geometries are cached by `type:lod` and flagged `userData.shared`,
  so a rebuild does not free them twice.
- **Context loss.** `webglcontextlost` switches the view to the Lite 2D map and tells the user.

## 2. Geometry

- **Procedural models.** No model files or textures are downloaded. `world/kit.js` has a small set of parts (box,
  rounded box, drum, hoop, plate from an outline, gear, frame) and `world/hostMeshes.js` puts them together into
  17 recognisable host types: a database is a stack of disks, a file server is a cabinet with a drawer, a workstation
  is a desk with a lit screen, a mail server carries an envelope, a domain controller an ID badge, and so on for
  laptop, printer, web and app servers, VPN gateway, storage, PKI, rack server, IP camera, sensor, MQTT broker and
  PLC. Routers, switches, firewalls (a brick gate) and the Internet (a wire globe) are built the same way.
- **One geometry per model.** Every part writes its *surface* (painted body, dark plastic, metal, glow, LED, screen,
  brick...) and its *motion* (spin, bob, sway, slide, fan...) into vertex attributes, and all parts are merged
  (`BufferGeometryUtils.mergeGeometries`). A detailed, animated model is therefore still **one** draw call per type,
  and an animated model costs the same as a still one, because the movement runs in the vertex shader.
- **Rooms.** `world/rooms.js` builds the building around the network: a carpeted office with glass partitions, a
  fenced DMZ yard, a server room and a data centre with raised floors, a stone domain core and a vault behind the
  crown jewel. All rooms together are three draw calls. Walls between the camera and the room sink into the floor
  as you turn the view, so a room is always open toward you.
- **Level of detail.** Each model has a detailed and a light version with the same outline. Every 0.25 s
  `World._updateLod` measures the camera distance per host and moves the instance to the matching `InstancedMesh`.
  The distance threshold is part of the quality preset. The **LOD** debug view colours hosts by level.
- **Instancing.** All models of one type and LOD are one `InstancedMesh`, and so are the state signs, packets,
  AES state cubes, key-schedule words, avalanche tiles and audit blocks. The per-instance colour is the accent
  (zone colour or state colour) and `aState` carries tint, alarm, power and selection. The Graphics Inspector can
  turn instancing off: every model becomes a mesh of its own, and the draw-call counter shows the difference.
- **Merged cables.** All network cables are one tube mesh. They run along the floor at right angles with rounded
  corners (`world/cables.js`, pure and unit tested). Each vertex carries its link index, and what a link is doing
  (load, encrypted, tampered, cut, blocked, part of the attack) is one texel in a data texture that both the cable
  and the packet shader read, so a state change is a texel update, not a rebuild.
- **Tiles with numbers.** The lab stages draw hundreds of numbered blocks in one call: instanced boxes whose digits come
  from one glyph atlas, picked per instance (`areas/labs/stage/tiles.js`).

## 3. Transformations and the MVP pipeline

The Graphics Inspector shows, for the selected host, a point 0.8 units above its base going through every
stage of the pipeline: object → world (**M**, the instance matrix), world → eye (**V**,
`camera.matrixWorldInverse`), eye → clip (**P**, the projection matrix), the perspective divide to NDC, and the
viewport mapping to pixels. All three 4×4 matrices are printed live and change as you orbit.

Camera moves use **quaternion slerp** for orientation and an eased lerp for position (`CameraRig.flyTo`),
so the camera never flips through a gimbal singularity when it flies from the city up to a lab stage.

## 4. Lighting and shading

- Hemisphere ambient light, a directional key light with **PCF-filtered shadow maps** (hardware depth comparison; map
  size per preset), a rim light and two pooled **point lights** that sit on the newest breached hosts. The shadow map
  is kept between frames: it is redrawn when something moves (a gate, a dragged host, a new network) and every 30th
  frame, not 60 times a second.
- **Image-based lighting.** `PMREMGenerator` prefilters a `RoomEnvironment` into an environment map for
  metallic reflections.
- **PBR vs Blinn-Phong.** The Graphics tab swaps every host material between `MeshStandardMaterial`
  (metal/roughness) and `MeshPhongMaterial` (Blinn-Phong) and rebuilds the city.
- **Light-term views.** *ambient-only* turns the direct lights off; *diffuse-only* removes specular and the
  environment map; *specular-only* zeroes the albedo.
- **Planar reflections.** On High and Ultra the ground is a `Reflector` with a custom shader that blurs the
  mirror image and mixes it under the grid. It is drawn at 512² on every second frame.
- **Ambient occlusion** on High and Ultra. High uses our own half-resolution pass (`engine/occlusion.js`): it rebuilds
  positions and normals from the depth buffer the scene was just drawn with, takes 10 spiral samples per pixel and
  blurs them without crossing outlines. Ultra keeps three.js' `SSAOPass`.

## 5. Custom GLSL (engine/shaders.js)

| Shader | What it shows | Technique |
| --- | --- | --- |
| `modelMaterial` | every host, device, room and sign | three.js' lit material extended with `onBeforeCompile`: surface types, blinking LEDs, drawn screens, brick and hazard patterns, part motion, wall sinking, state tint |
| cable and packet materials (`world/cableLayer.js`) | link load, cut, encrypted, tampered, blocked, attack path | data texture lookup per link, moving bands, discards the middle of a cut link |
| `shieldMaterial` | contained host | hexagon tiling, fresnel rim, closes from the ground up, ripple from the hit direction |
| `shockwaveMaterial` | impacts, blocks | expanding ring by `uProgress`, soft edges |
| `forecastArcMaterial` | Precog's next-hop forecast | dashes flow along an arc from the attacker's host to the target, width and opacity = model confidence |
| `hologramMaterial` | decoy twin, honeypot | scan lines, fresnel edge, glitch slices (`uGlitch` spikes when the attacker lands in the trap) |
| `applyDissolve` | tampered packet breaking | noise-threshold `discard` with a glowing edge, patched into a standard material |
| `trailMaterial` | attacker path | camera-facing ribbon built on the CPU, head/tail fade by arc length |
| `particleMaterial` | all particles | point sprites drawn with signed-distance shapes: spark, lock glyph, shard, exfil dot, shield hex, mote |
| `skyMaterial` | sky dome | gradient and procedural stars |
| `GROUND_SHADER` | floor | anti-aliased grid from `fwidth`, distance fade, optional reflection |
| `HEAT_SHADER` | burning hosts | screen-space refraction around up to 8 projected sources (off unless switched on) |
| `FINISH_SHADER` | last pass | adds the glow, tone mapping and sRGB output; vignette and chromatic aberration (both off unless switched on), film grain |

## 6. Curves

`curves.js` implements cubic **Bezier**, uniform cubic **B-spline** and centripetal **Catmull-Rom** (α = 0.5,
no cusps or self-intersections). `createPath` builds a cumulative arc-length table and inverts it with
binary search, so `path.point(s)` moves at constant speed. The camera tour is a closed Catmull-Rom curve, forecast
arcs are quadratic Beziers, and attack trails and packets follow the cable routes, whose corners are rounded the same
way. Unit tests check end-point interpolation and equal arc-length steps.

## 7. Particles

`ParticleSystem` is one `Points` object with a ring buffer of up to 6,000 particles (preset dependent). Only
the changed range is uploaded (`BufferAttribute.addUpdateRange`). Emitters: `burst`, `stream` along a path,
and `ambient` motes over the network. Kinds are chosen per particle in the shader, so encrypted traffic flies as
gold lock glyphs, a tampered packet shatters into red shards, and exfiltration streams small dots toward the
internet globe.

## 8. Post-processing

`EffectComposer` chain on Medium and High: `RenderPass` with 4× multisampling → `OcclusionPass` (High) → `GlowPass` → heat
distortion (only when switched on) → finish pass. Ultra renders with `TAARenderPass`, uses `SSAOPass`, adds `BokehPass` depth of field
and ends with `OutputPass` and `FXAA`. Post-processing can be switched off in the Graphics tab to compare.

**Why our own glow and occlusion passes.** On an integrated GPU at full HD, three.js' `UnrealBloomPass` took about 12 ms of a 16 ms
frame. `engine/glow.js` starts at a quarter of the resolution, halves it five times and adds the levels back up, and the
result is mixed in by the finish pass, which also does tone mapping and colour encoding. The scene is drawn into a
32-bit `R11F_G11F_B10F` buffer where the GPU supports it, which makes multisampling cheaper than with half floats.
`SSAOPass` took another 13 ms, because it draws the whole scene again (and the mirror floor with it) to get its normals;
`engine/occlusion.js` reads the depth buffer instead and takes about 1.5 ms.

**Calm by default.** Bloom (dark theme only) rests at strength 0.32 with threshold 0.74 and flashes briefly on
events: a compromise, a shadow, a cut, a zone isolation and the outcome (`Engine.pulseAberration`, nothing with
reduced motion). Vignette, chromatic aberration and heat distortion are off in every preset; **Graphics → Effects**
has a switch for each (or `?fx=vignette,chromatic,heat` in the URL for a capture). The constants are `BLOOM` and
`DEFAULT_EFFECTS` in `engine/quality.js`, pinned by `engine/calm.test.js`.

## 9. Quality and performance

| Preset | Pixel ratio | Shadows | SSAO | Bloom | AA | Reflections | Particles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low | 0.75 | off | off | off | none | off | 400 |
| Medium | 1 | 1024² | off | on | MSAA ×4 | off | 1,200 |
| High | 1.25 | 2048² | on | on | MSAA ×4 | on | 2,400 |
| Ultra | 2 | 4096² | on | on | TAA + DOF | on | 6,000 |

**Auto-downgrade.** When the average frame time stays below 30 FPS for 2 seconds, the engine drops one
preset (3 s cooldown) and tells the user. It never raises the level on its own. The rule is a pure function
(`stepAutoQuality`) with unit tests.

### Measured (new 3D scene, 2026-12-23)

`node web/scripts/perf-presets.mjs` (after `npm run build`): one fresh backend, each preset created through the
range API (Sandbox, seed 1337), `/app/console?quality=…&autoquality=0` at 1440 × 900, device pixel ratio 1, dark theme.
After 4 s to settle it reads the engine's own counters (`window.__precogRange.stats()`: the last 120 frames and
three.js `renderer.info`) four times over 6 s; FPS and the average frame time are the mean of those reads, p95 is the
worst read. Renderer: headless Chrome 159 on Intel(R) Iris(R) Xe Graphics (ANGLE, Direct3D 11), not software rendering.
Raw output: `web/e2e-artifacts/perf/perf.json` and a screenshot per row.

| Preset | Hosts | Quality | FPS (avg) | p95 (ms) | Draw calls | Triangles | Before: FPS / calls / triangles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| demo-6 | 6 | Medium | 59.9 | 16.8 | 36 | 43,374 | 60.0 / 74 / 20,124 |
| demo-6 | 6 | High | 59.9 | 16.8 | 38 | 43,376 | 57.5 / 221 / 73,255 |
| office-40 | 40 | Medium | 59.9 | 16.8 | 47 | 64,012 | 60.0 / 105 / 63,110 |
| office-40 | 40 | High | 59.9 | 16.8 | 103 | 270,012 | 57.7 / 325 / 226,959 |
| enterprise-120 | 120 | Medium | 59.9 | 16.9 | 50 | 129,700 | 60.0 / 117 / 168,708 |
| enterprise-120 | 120 | High | 59.9 | 16.8 | 54 | 182,648 | 52.8 / 365 / 604,223 |
| datacenter-150 | 150 | Medium | 59.7 | 16.8 | 49 | 140,356 | 60.0 / 114 / 212,928 |
| datacenter-150 | 150 | High | 59.9 | 16.8 | 53 | 195,934 | 52.3 / 355 / 756,423 |

- Chrome drives `requestAnimationFrame` at the display's 60 Hz, so 59.9 FPS / 16.7 ms means "at least 60 FPS": the
  real headroom is not measured here.
- On High the counters depend on which frame is read: the floor's mirror image and the shadows are not redrawn every
  frame. A frame that draws the mirror has about twice the calls and triangles (office-40 above).
- "Before" is the console before this scene (commit `21ed60f` for demo-6 and datacenter-150 High, measured the same way
  on the same day; the other rows are the 2026-12-19 numbers).
- Draw calls barely grow with the network because hosts, cables, packets and signs are instanced or merged.

Bundle (`web/dist`, Vite production build): 55 JS/CSS files, JS 2,918 KiB (856 KiB gzip), CSS 305 KiB (64 KiB gzip).
The first load (the entry script and stylesheet named in `index.html`) is 294 KiB (88 KiB gzip); three.js and the 3D
scenes are lazy chunks loaded with the console. The new models, rooms and passes add 65 KiB (26 KiB gzip) to the
console's own chunk; there are no model or texture files to download.

## 10. Interaction

Ray-cast picking (instanced meshes report `instanceId`). Hosts win over the link lines and district floors
under them. When the network is zoomed out and a host is only a few pixels wide, a screen-space fallback picks
the nearest host within 14 px of the pointer (`nearestPoint` in `engine/picking.js`). Room names are written on the
floor, so they never hide a host. Other inputs: hover highlight, double-click to focus, right-click for a radial action ring
anchored at the host, Shift+drag box select (hosts projected to screen space), a clickable minimap and a PNG
screenshot (P).

**Breach flight.** When a host is compromised the camera flies to it, stays for about two seconds and flies back
(`CameraRig.visit`). It runs at most once every 8 seconds, only in Map mode, and stops as soon as you drag, scroll or
press a camera key. **More → Fly to breached hosts** turns it off; it never runs with reduced motion.

Camera modes: map (M, the default), orbit (O), fly-through with WASD/QE (V), follow the attacker (G), top-down tactical (T) and a
cinematic Catmull-Rom tour (K).

Labels (`world/labelLayout.js`): about six at a time in Smart mode, placed so they never overlap; the selected,
hovered, compromised, shadowed and top-forecast hosts and the crown jewel always show and stay inside the view.
The label mode is under **More** (⋯) in the view bar.

**Focus view** (the ⤢ button in the view bar, or **Shift+F**): the 3D console alone, full screen, for a projector.
The app's sidebar, header and strips are hidden; the scene fills the screen with the SIMULATION badge top-left.
A slim floating bar holds the scenario controls (network, mode, Start, step, run/pause, reset, speed) and the view
controls (links to the two labs, camera mode, screenshot, inspector and timeline switches, **Always show
controls**, help, More, **Exit focus view**). The bar fades after 3 s without mouse or key activity and comes back
on any; it stays while a tour runs, a menu is open or the keyboard focus is in it. The action dock, the inspector
(folded until a tab, a lab or a tour step needs it), the timeline and the status strip float over the scene.
Esc, Shift+F or **Exit focus view** leave it; leaving browser fullscreen (Esc, F11) leaves it too. If the browser
refuses fullscreen, Focus view still fills the window. It never turns itself on when the page loads.

`prefers-reduced-motion` turns camera flights into cuts, stops the tour and shortens effects.

## 11. Debug views (Graphics tab → View)

lit · wireframe · normals · depth · shadow-map (the light's depth texture drawn in a corner) · ambient-only ·
diffuse-only · specular-only · LOD colouring. Also: bounding volumes, instancing on/off, post on/off,
PBR/Blinn-Phong, and live counters for FPS, frame time (average and p95), draw calls, triangles, geometries,
textures, shader programs, LOD split and active effects, with a 120-frame frame-time graph.

## 12. Colour and accessibility

No colour is written in the code. `palette.js` reads the `--range-*` CSS tokens (dark and light themes in
`shared/theme.css`) through a probe element, so the scene follows the theme. State is never carried by
colour alone:

- compromised hosts get a red tint, a warning triangle that faces the camera and a ◆ label;
- contained hosts are powered down inside a hexagon shield with a padlock, and ■ in the label;
- shadowed hosts get a hologram twin and ◎;
- detected, persistent and patched hosts get an eye, an anchor or a cross;
- forecasts are dashed arcs with target rings and % labels;
- defender events in the timeline have a double border, Precog events a dotted one.

The Lite 2D map draws the same floor plan and cable routes flat, with a line icon per host type (`hud/hostIcons.jsx`)
and a shape per state.
