# Graphics techniques in the 3D cyber range

The console (`/app/console`) is a full-screen WebGL2 scene built on Three.js r186. This note lists each
computer-graphics technique, says where it lives in the code, and says how to see it on screen. Every
technique can be checked live in the **Graphics** tab of the inspector (the Graphics Inspector).

Code root: `web/src/areas/console/range/`.

| Area | File |
| --- | --- |
| Renderer, loop, post-processing, debug views | `engine/Engine.js` |
| GLSL shaders and materials | `engine/shaders.js` |
| Curves and arc-length parameterisation | `engine/curves.js` |
| Camera modes and quaternion transitions | `engine/cameraRig.js` |
| Picking and box select | `engine/picking.js` |
| GPU particles | `engine/particles.js` |
| Quality presets and the auto-downgrade rule | `engine/quality.js` |
| Colours read from CSS theme tokens | `engine/palette.js` |
| City layout (pure) | `world/layout.js` |
| Procedural host meshes and LOD | `world/hostMeshes.js` |
| Scene graph, instancing, state sync | `world/World.js` |
| Trails, shockwaves, packets, bursts | `world/effects.js` |
| 3D audit ribbon | `world/auditRibbon.js` |
| Crypto Lab stage (AES rounds in 3D) | `labs/CryptoStage.js` |
| Stego Lab stage (height fields, bit-planes) | `labs/StegoStage.js` |

## 1. Engine core

- **Scene graph.** `World` owns `root → static` (districts, hosts, racks, infrastructure, conduits) and
  `root → dynamic` (persistent state props, forecast cones, labels). The lab stages hang their own groups
  150 units above the city. Hierarchical transforms are used throughout: a district label is a child of the
  district, the decoy twin's hologram is a child of the host, a bit-plane's LSB-flip overlay is a child of
  its plane.
- **Systems and a fixed time step.** `Engine._loop` runs on `requestAnimationFrame`. Systems receive
  `fixedUpdate(1/60)` from an accumulator (at most 5 steps a frame, so a stall cannot spiral) and then
  `update(dt, time, alpha)` once a frame. A system that throws is reported once to the console and
  skipped. It does not take the frame loop down.
- **Resource manager.** `ResourceTracker` records geometries, materials, textures and render targets.
  `World.clearNetwork()` and every stage's `dispose()` release GPU memory, so switching cities, themes or the
  lite view does not leak. Shared host geometries are cached by `type:lod` and flagged `userData.shared`,
  so a rebuild does not free them twice.
- **Context loss.** `webglcontextlost` switches the view to the Lite 2D map and tells the user.

## 2. Geometry

- **Procedural meshes.** `hostMeshes.js` builds 17 host types (workstation, laptop, printer, web/mail/app
  servers, VPN gateway, file server, database, storage, PKI, domain controller, rack server, IP camera,
  sensor, MQTT broker, PLC) from boxes, cylinders and tori. Each type is merged into **one** indexed
  `BufferGeometry` (`BufferGeometryUtils.mergeGeometries`), so a host is one draw call per instanced batch.
- **Level of detail.** Each type has a high and a low version. Every 0.25 s `World._updateLod` measures the
  camera distance per host and moves the instance between the two `InstancedMesh`es: the inactive slot gets
  a zero-scale matrix. The distance threshold is part of the quality preset. The **LOD** debug view colours
  hosts by level.
- **Instancing.** All hosts of one type and LOD are one `InstancedMesh`, and so are the state halos, the
  rack servers, the AES state cubes, key-schedule words, avalanche tiles and audit beads. Per-instance
  colour drives the emissive term through a small `onBeforeCompile` patch. The Graphics Inspector can turn
  instancing off. The city is then rebuilt as individual meshes, and the draw-call counter shows the
  difference.
- **Merged geometry.** All network links are one tube mesh (`_buildConduits`). Each vertex carries the link
  index (`aLink`), position along the link (`aU`) and link length (`aLen`), so one shader animates every link.
- **Extrusion.** District platforms and their edge rings are `ExtrudeGeometry` from rounded rectangles
  (the ring is a shape with a hole).
- **Height fields.** The Stego Lab turns the cover and stego PNGs into displaced plane meshes with one
  vertex per pixel. Height is the pixel's luma, and normals are recomputed from the displaced surface.

## 3. Transformations and the MVP pipeline

The Graphics Inspector shows, for the selected host, a point 0.8 units above its base going through every
stage of the pipeline: object → world (**M**, the instance matrix), world → eye (**V**,
`camera.matrixWorldInverse`), eye → clip (**P**, the projection matrix), the perspective divide to NDC, and the
viewport mapping to pixels. All three 4×4 matrices are printed live and change as you orbit.

Camera moves use **quaternion slerp** for orientation and an eased lerp for position (`CameraRig.flyTo`),
so the camera never flips through a gimbal singularity when it flies from the city up to a lab stage.

## 4. Lighting and shading

- Hemisphere ambient light, a directional key light with **PCF-filtered shadow maps** (hardware depth comparison; map size per preset),
  a rim light, a selection **spot light**, and four pooled **point lights** that sit on breached hosts.
- **Image-based lighting.** `PMREMGenerator` prefilters a `RoomEnvironment` into an environment map for
  metallic reflections.
- **PBR vs Blinn-Phong.** The Graphics tab swaps every host material between `MeshStandardMaterial`
  (metal/roughness) and `MeshPhongMaterial` (Blinn-Phong) and rebuilds the city.
- **Light-term views.** *ambient-only* turns the direct lights off; *diffuse-only* removes specular and the
  environment map; *specular-only* zeroes the albedo.
- **Planar reflections.** On High and Ultra the ground is a `Reflector` with a custom shader that blurs the
  mirror image and mixes it under the grid.
- **SSAO** (`SSAOPass`) on High and Ultra.

## 5. Custom GLSL (engine/shaders.js)

| Shader | What it shows | Technique |
| --- | --- | --- |
| `conduitMaterial` | link load, cut, encrypted, tampered, inspected | data texture lookup per link, flowing bands, discards the middle of a cut link |
| `shieldMaterial` | contained host | hexagon tiling, fresnel rim, ripple from the hit direction |
| `shockwaveMaterial` | impacts, blocks | expanding ring by `uProgress`, soft edges |
| `forecastConeMaterial` | Precog's next-hop forecast | open cone, fbm noise bands, opacity = model confidence, reveal animation |
| `hologramMaterial` | decoy twin, honeypot | scan lines, fresnel edge, glitch slices (`uGlitch` spikes when the attacker lands in the trap) |
| `applyDissolve` | tampered packet breaking | noise-threshold `discard` with a glowing edge, patched into a standard material |
| `trailMaterial` | attacker path | camera-facing ribbon built on the CPU, head/tail fade by arc length |
| `particleMaterial` | all particles | point sprites drawn with signed-distance shapes: spark, lock glyph, shard, exfil dot, shield hex, mote |
| `skyMaterial` | sky dome | gradient and procedural stars |
| `GROUND_SHADER` | floor | anti-aliased grid from `fwidth`, distance fade, optional reflection |
| `HEAT_SHADER` | burning hosts | screen-space refraction around up to 8 projected sources (off unless switched on) |
| `FINISH_SHADER` | grade | vignette and chromatic aberration (both off unless switched on), film grain |

## 6. Curves

`curves.js` implements cubic **Bezier**, uniform cubic **B-spline** and centripetal **Catmull-Rom** (α = 0.5,
no cusps or self-intersections). `createPath` builds a cumulative arc-length table and inverts it with
binary search, so `path.point(s)` moves at constant speed. Attack trails, packets, the camera tour
(closed Catmull-Rom) and the audit ribbon (B-spline) all use it. Unit tests check end-point interpolation and
equal arc-length steps.

## 7. Particles

`ParticleSystem` is one `Points` object with a ring buffer of up to 6,000 particles (preset dependent). Only
the changed range is uploaded (`BufferAttribute.addUpdateRange`). Emitters: `burst`, `stream` along a path,
and `ambient` motes over the city. Kinds are chosen per particle in the shader, so encrypted traffic flies as
gold lock glyphs, a tampered packet shatters into red shards, and exfiltration streams small dots toward the
internet globe.

## 8. Post-processing

`EffectComposer` chain: `RenderPass` (or `TAARenderPass` on Ultra) → `SSAOPass` → `UnrealBloomPass` →
heat distortion → `BokehPass` depth of field (Ultra) → finish grade → `OutputPass` → `FXAA` (Medium and High).
Post-processing can be switched off in the Graphics tab to compare.

**Calm by default.** Bloom (dark theme only) rests at strength 0.32 with threshold 0.74 and flashes briefly on
events: a compromise, a shadow, a cut, a zone isolation and the outcome (`Engine.pulseAberration`, nothing with
reduced motion). Vignette, chromatic aberration and heat distortion are off in every preset; **Graphics → Effects**
has a switch for each (or `?fx=vignette,chromatic,heat` in the URL for a capture). The constants are `BLOOM` and
`DEFAULT_EFFECTS` in `engine/quality.js`, pinned by `engine/calm.test.js`.

## 9. Quality and performance

| Preset | Pixel ratio | Shadows | SSAO | Bloom | AA | Reflections | Particles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low | 0.75 | off | off | off | none | off | 400 |
| Medium | 1 | 1024² | off | on | FXAA | off | 1,200 |
| High | 1.25 | 2048² | on | on | FXAA | on | 2,400 |
| Ultra | 2 | 4096² | on | on | TAA + DOF | on | 6,000 |

**Auto-downgrade.** When the average frame time stays below 30 FPS for 2 seconds, the engine drops one
preset (3 s cooldown) and tells the user. It never raises the level on its own. The rule is a pure function
(`stepAutoQuality`) with unit tests.

### Measured (Part 2 step F, 2026-12-19)

`node web/scripts/perf-presets.mjs` (after `npm run build`): one fresh backend, each preset created through the
range API (Sandbox, seed 1337), `/app/console?quality=…&autoquality=0` at 1440 × 900, device pixel ratio 1, dark theme.
After 4 s to settle it reads the engine's own counters (`window.__precogRange.stats()`: the last 120 frames and
three.js `renderer.info`) four times over 6 s; FPS and the average frame time are the mean of those reads, p95 is the
worst read. Renderer: headless Chromium on Intel(R) Iris(R) Xe Graphics (ANGLE, Direct3D 11), not software rendering.
Raw output: `web/e2e-artifacts/perf/perf.json` and a screenshot per row.

| Preset | Hosts | Links | Quality | FPS (avg) | Frame time avg / p95 (ms) | Draw calls | Triangles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| demo-6 | 6 | 14 | Medium | 60.0 | 16.67 / 16.80 | 74 | 20,124 |
| demo-6 | 6 | 14 | High | 57.8 | 17.29 / 33.30 | 221 | 73,255 |
| office-40 | 40 | 49 | Medium | 60.0 | 16.67 / 16.80 | 105 | 63,110 |
| office-40 | 40 | 49 | High | 57.7 | 17.33 / 33.30 | 325 | 226,959 |
| enterprise-120 | 120 | 129 | Medium | 60.0 | 16.67 / 16.80 | 117 | 168,708 |
| enterprise-120 | 120 | 129 | High | 52.8 | 18.99 / 33.40 | 365 | 604,223 |
| datacenter-150 | 150 | 159 | Medium | 60.0 | 16.67 / 16.80 | 114 | 212,928 |
| datacenter-150 | 150 | 159 | High | 52.1 | 19.24 / 33.40 | 355 | 756,423 |

- Chromium drives `requestAnimationFrame` at the display's 60 Hz, so 60.0 FPS / 16.67 ms means "at least 60 FPS":
  Medium is capped by vsync on all four presets and its real headroom is not measured here.
- Draw calls barely grow with the network (Medium: 74 → 117 from 6 to 120 hosts) because hosts, links and particles
  are instanced; the triangle count grows with the host count instead. High adds shadows, SSAO and reflections
  (about 3 × the draw calls) and falls to about 52 FPS on 120–150 hosts on this integrated GPU, which is why the
  demo script recommends Medium on integrated graphics. A p95 of about 33 ms on High means some frames miss one
  vsync; auto-downgrade was off for the measurement, so nothing was lowered.

Bundle (`web/dist`, Vite production build): 54 JS/CSS files, JS 2,842 KiB (827 KiB gzip), CSS
289 KiB (62 KiB gzip), 4,334 KiB on disk with images and fonts. The first load (the entry
script and stylesheet named in `index.html`) is 293 KiB (87 KiB gzip); three.js and the 3D
scenes are lazy chunks loaded with the console. Largest chunks: `Scene3D` 806 KiB (234 KiB gzip), `three.module` 593 KiB (150 KiB gzip), `console` 268 KiB (81 KiB gzip), `index` 243 KiB (77 KiB gzip).

## 10. Interaction

Ray-cast picking (instanced meshes report `instanceId`). Hosts win over the link lines and district floors
under them. When the network is zoomed out and a host is only a few pixels wide, a screen-space fallback picks
the nearest host within 14 px of the pointer (`nearestPoint` in `engine/picking.js`). District labels hang below
the district's front edge and do not take clicks, so they never hide a host. Other inputs: hover highlight, double-click to focus, right-click for a radial action ring
anchored at the host, Shift+drag box select (hosts projected to screen space), a clickable minimap and a PNG
screenshot (P).

Camera modes: orbit (O), fly-through with WASD/QE (V), follow the attacker (G), top-down tactical (T) and a
cinematic Catmull-Rom tour (K).

Labels (`world/labelLayout.js`): about six at a time in Smart mode, placed so they never overlap; the selected,
hovered, compromised, shadowed and top-forecast hosts and the crown jewel always show and stay inside the view.
The label mode is under **More** (⋯) in the view bar.

**Focus view** (the ⤢ button in the view bar, or **Shift+F**): the 3D console alone, full screen, for a projector.
The app's sidebar, header and strips are hidden; the scene fills the screen with the SIMULATION badge top-left.
A slim floating bar holds the scenario controls (network, mode, Start, step, run/pause, reset, speed) and the view
controls (Network, Crypto Lab, Stego Lab, camera mode, screenshot, inspector and timeline switches, **Always show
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

- compromised hosts get a floating breach crystal and a ◆ label;
- contained hosts get a hex shield and ■;
- shadowed hosts get a hologram twin and ◎;
- forecasts are cones with % labels;
- defender events in the timeline have a double border, Precog events a dotted one.

The Lite 2D map uses shapes for the same states.
