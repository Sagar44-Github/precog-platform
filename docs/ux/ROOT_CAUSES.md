# Live console UX: root causes (measured, 2026-12-19)

Branch `lead-core-ux`, before any change. Measurements come from `web/scripts/ux-audit.mjs` (headless Chromium on
the GPU, `demo-6`, seed 1337, quality Medium) and `web/scripts/ux-diagnose.mjs` (switches one suspect off at a time
through the read-only `__precogRange.internals()` test hook). Raw numbers: `docs/ux/before-metrics.json`,
`docs/ux/diagnosis.json`. Contrast is the WCAG ratio between a host's pixels on the bare canvas (HUD and labels
hidden) and the canvas's most common colour.

## Baseline

| Theme | Min node contrast | Median | Visible labels | Overlapping label pairs | FPS |
|---|---|---|---|---|---|
| Light, 1366×768 | 1.00–1.01 | 1.01 | 13 idle → 18 shadowed | 6 → 18 | 47–60 |
| Light, 1920×1080 | 1.00 | 1.00 | 13 → 18 | 2 → 9 | 37–60 |
| Dark, 1366×768 | 6.9–8.7 | ~9 | 13 → 18 | 8 → 20 | 48–59 |
| Dark, 1920×1080 | 8.6–8.9 | ~9 | 13 → 18 | 2 → 9 | 35–53 |

So the light scene is drawn (draw calls and FPS are normal) but every host has the background's colour, and in both
themes the labels pile up.

## 1. Light mode: the scene is drawn but invisible

No single setting causes it; the experiment shows several stacked causes. At Medium, turning off any one of them
leaves min contrast at 1.01–1.22; turning off all of them together reaches 3.4. The palette alone caps it below 1.4.

| # | Cause | Where | Evidence |
|---|---|---|---|
| 1 | Light palette puts hosts and ground almost at the same lightness: host body 80 % grey on a 94 % ground (contrast ceiling ≈1.4 even with perfect lighting). Districts are the ground colour lerped only 5 % toward the host body. | `web/src/shared/theme.css:565`, `:568`; `world/World.js:217` | "all of the above" still only reaches 3.4–3.5 with these colours |
| 2 | Bloom on Medium/High/Ultra with threshold 0.62: on a light background almost every pixel is above the threshold, so the whole frame blooms to white (background 220 → 252). | `engine/Engine.js:194`, `engine/quality.js:7-9` | Medium: bloom off moves the background from 252 to 220 and min contrast from 1.01 to 1.10 |
| 3 | ACES filmic tone mapping at exposure 1.05 compresses light albedos toward white. | `engine/Engine.js:87-88` | Low: tone mapping off 1.16 → 1.45 |
| 4 | Exponential fog in the sky-horizon colour (98 % white), density up to 0.006: at the overview distance (~100 units) about 30 % of every host colour is replaced by white. | `world/World.js:76`, `:178`; `theme.css:564` | Low: fog off 1.16 → 1.24 (median 1.4 → 1.68) |
| 5 | Host materials add a 0.22 emissive term (scaled by the instance colour), metalness 0.62 and a RoomEnvironment map at 0.35: a light grey host reflects a white room and glows. | `world/World.js:71`, `:259-264` | Small each (≤0.1), but they push the result over the white clip together with 2–4 |
| 6 | Links, beams, shields and shockwaves use additive blending, which adds to a near-white background and disappears. | `engine/shaders.js:71`, `:100`, `:118`, `:144`, `:173`, `:234`, `:350`; `world/effects.js:243` | Low: additive → normal 1.16 → 1.24 (median 1.68) |
| 7 | Strong lights (hemisphere 0.9 + key 2.1) for albedos that are already light. | `world/World.js:77`, `:80` | Halving them changes little on its own |

Dark theme is not affected: the same additive glow and bloom brighten dark geometry against a dark ground, which
is why dark contrast is 7–9.

## 2. Labels overpower the scene (both themes)

- Every district has an always-on DOM label (`world/World.js:232`), every infrastructure item too (`:396`).
- In the default label mode for Medium and up (`'important'`, `engine/quality.js:7-9`), host labels are shown for
  every non-normal host, decoy, forecast target, the crown jewel **and every entry point** (`world/World.js:876-880`).
  On `demo-6` that is most hosts.
- Forecast targets get a second label each (percentage and rank).
- There is no collision handling: labels are CSS2D objects placed at fixed world points, so close points overlap
  (measured up to 20 overlapping pairs at 1366×768).
- The minimap is a fixed 200×150 panel in the bottom-right corner of the stage (`range.css:205`): 8.8 % of the
  stage at 1366×768, and it sits over the lower-right districts.

## 3. Camera feels like rotating a ball

- `engine/cameraRig.js:28-36`: OrbitControls with left-drag = rotate, `screenSpacePanning = false`.
- Right-drag pans in OrbitControls, but releasing the right button fires `contextmenu`, which opens the action ring
  (`engine/picking.js:37`, `:115`). So in practice there is no pan, only rotate and zoom.
- No keyboard pan, no fit-all button, no focus on double-click outside the action handlers.

## 4. Hosts cannot be moved

Positions come only from `world/layout.js` (deterministic per preset and seed); nothing writes them back.

## 5. Overwhelming UI

At first load the console shows at once: 9 attacker and 8 defender actions, 5 camera modes, 6 right-hand tabs, the
Graphics Inspector, a quality selector, the minimap, the full timeline, ATK/DEF/AP counters, and no statement of
the goal. The only guidance is the help dialog and the guided demo button.
