# UX pass report (`lead-core-ux`)

Everything in the console is a closed simulation: every "attack" is a labelled state change in the backend's model
and nothing touches a real network. The pass changed only the web app, its test scripts, the hosted bundle and docs.
Root causes and the baseline diagnosis are in [ROOT_CAUSES.md](ROOT_CAUSES.md); the per-step commits are in
[`docs/INTEGRATION_LOG.md`](../INTEGRATION_LOG.md) under "UX pass checkpoints".

## The five reported problems

| # | Problem | Fix | Evidence |
|---|---|---|---|
| 1 | Light mode renders a blank 3D scene | `sceneTheme.js` gives each theme its own scene palette; glow passes use normal blending in light mode (additive white on white was invisible). | Minimum host contrast against the background in light mode **1.01 → 3.75** (12 captures; WCAG asks 3 : 1 for graphics). |
| 2 | Labels overlap; the minimap is too big | `world/labelLayout.js` places labels greedily by priority, avoids other labels and host footprints, hides the rest behind a count. Minimap 120 px, collapsible, closed by default in Simple. | Overlapping label pairs **2–20 → 0** in every capture; label text contrast ≥ 6.3. Minimap share of the stage 0.088 → 0.004 collapsed (≈ 0.04 open) at 1366 px. |
| 3 | The camera cannot pan | New Map camera mode (left-drag pans, right-drag turns, wheel zooms to the cursor, WASD/arrow keys), on-screen zoom / fit / top-down / reset / pan buttons, a one-time camera hint. | `ux-e2e` camera section. |
| 4 | Nodes cannot be moved | Arrange mode: drag hosts and districts, live link preview, snap, undo/redo (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y), tidy, lock, reset; saved per layout and inside saved session files. Purely a view: the simulation model does not change. | `ux-e2e` arrange section (16 checks, includes the saved-session round trip). |
| 5 | The UI is overwhelming, no onboarding | Simple / Advanced switch (Simple is the default): one goal banner, one suggested next step, at most four context actions, glossary terms with tooltips, grouped timeline. Five guided tours with a Presenter mode. | `ux-e2e` simple section; `tours-e2e`. |

Step 7 also fixed what the after-screenshots showed: in Simple mode the "fit" view framed the city under the goal
banner. The fit now frames the city in the free part of the stage below the banner, keeping the 55° Map pitch
(`frameBounds(..., { insetTop })`, unit-tested in `engine/cameraMath.test.js`). At 1366 × 768 the nearest district
(DMZ) still sits partly under the one-line summary at the bottom of the stage.

## Before and after

Light mode, 1366 × 768, mid-attack (problem 1 and 2):

| Before | After |
|---|---|
| ![before](before-light-1366x768-mid-attack.png) | ![after](after-light-1366x768-mid-attack.png) |

Dark mode, 1920 × 1080, after a Shadow action:

| Before | After |
|---|---|
| ![before](before-dark-1920x1080-shadowed.png) | ![after](after-dark-1920x1080-shadowed.png) |

All 12 pairs (2 themes × 2 sizes × idle / mid-attack / shadowed) are in this folder as `before-*.png` and
`after-*.png`; the numbers are in `before-metrics.json` and `after-metrics.json` (`web/scripts/ux-audit.mjs`).

| Capture | Host contrast (min) | Overlapping labels | Minimap share | FPS | Draw calls |
|---|---|---|---|---|---|
| light 1366x768 idle | 1.01 → 5.48 | 6 → 0 | 0.088 → 0.004 | 60 → 59.5 | 69 → 71 |
| light 1366x768 mid-attack | 1.01 → 3.75 | 17 → 0 | 0.088 → 0.004 | 47.4 → 54.1 | 230 → 277 |
| light 1366x768 shadowed | 1.01 → 3.78 | 18 → 0 | 0.088 → 0.004 | 49 → 56.7 | 238 → 285 |
| light 1920x1080 idle | 1 → 5.32 | 2 → 0 | 0.03 → 0.001 | 59.5 → 56.3 | 69 → 71 |
| light 1920x1080 mid-attack | 1 → 5.5 | 7 → 0 | 0.03 → 0.001 | 37.3 → 36.4 | 230 → 277 |
| light 1920x1080 shadowed | 1 → 5.51 | 9 → 0 | 0.03 → 0.001 | 37.3 → 38.7 | 238 → 285 |
| dark 1366x768 idle | 6.91 → 7.54 | 8 → 0 | 0.088 → 0.004 | 59 → 59.5 | 69 → 74 |
| dark 1366x768 mid-attack | 8.68 → 8.51 | 17 → 0 | 0.088 → 0.004 | 48.3 → 58.1 | 230 → 250 |
| dark 1366x768 shadowed | 8.27 → 8.7 | 20 → 0 | 0.088 → 0.004 | 48.3 → 55.8 | 238 → 258 |
| dark 1920x1080 idle | 8.61 → 8.98 | 2 → 0 | 0.03 → 0.001 | 53.3 → 49.7 | 69 → 74 |
| dark 1920x1080 mid-attack | 8.78 → 10.01 | 7 → 0 | 0.03 → 0.001 | 41.6 → 36 | 230 → 250 |
| dark 1920x1080 shadowed | 8.91 → 9.41 | 9 → 0 | 0.03 → 0.001 | 34.5 → 46.8 | 238 → 258 |

## Performance

* Measured headless on this laptop's GPU (Chromium, ANGLE Direct3D 11 on Intel Iris Xe), quality "low", 3 s
  samples.
* At 1366 × 768 the frame rate is 54–60 FPS, at or above the baseline in 5 of 6 captures (light idle 60 → 59.5).
* At 1920 × 1080 the headless numbers are too noisy to claim a change either way: the same build gave 51.4, 42.1,
  35.5, 31.6 and 36 FPS for "dark 1920 mid-attack" in five after-runs during Step 7.
* Draw calls rose by 2–47 per frame (the meshes added in this pass: zone outlines, preview links, theme-aware glow).
* Bundle (sum of `assets/*.js` in the hosted bundle, gzip level 9; baseline is the committed bundle before the pass,
  `46b4373`):

| | Before | After | Change |
|---|---|---|---|
| All JS, raw | 2,827,020 B | 2,901,174 B | +74,154 B (+2.6 %) |
| All JS, gzip | 817,972 B | 843,127 B | +25,155 B (+3.1 %) |
| Main entry `index-*.js` (now holds the tour engine) | 222,394 B | 247,177 B | +24,783 B |
| Console `RangeApp-*.js` | 121,242 B | 147,098 B | +25,856 B |

## Tours

Open them from the (?) button in the console view bar ("Help and tours"). Progress is stored in the browser
(`precog.range.tours`); "Reset tour progress" in the same menu clears it.

| Tour | Steps | What it covers |
|---|---|---|
| Welcome | 6 | Starts by itself on the first visit (Esc skips it): what the console is, the map, the goal, the suggested step, the timeline, the help menu. |
| Red team | 13 | All nine attacker actions, then the Crypto Lab and the Stego Lab. |
| Blue team | 14 | Alerts, forecast, Contain, Shadow, Cut, decoys, the channel feed, packets, honeytokens, audit, checks, governance, outcomes. |
| Both teams | 6 | Attack, watch the forecast, shadow the target, see the attacker land on the decoy. |
| Other pages | 18 | A short stop on every other page of the workspace. |

"Do" steps wait for the user to perform the action (or perform it in Presenter mode); every step spotlights its target,
Esc skips, Tab stays inside the popover, and `prefers-reduced-motion` turns the animations off.

## Accessibility

* axe-core, WCAG 2.1 A and AA, in both themes: the console in Simple mode, in Advanced mode, with a tour popover open
  and with the Tours menu open: **0 violations** (`tours-e2e`). The checks found four real issues, all fixed in Step 7:
  * the minimap toggle's accessible name did not contain its visible text ("Map" / "Hide");
  * in light mode the Defender score and the events count were below 4.5 : 1;
  * in dark mode the small text of failed or missed timeline cards was below 4.5 : 1 (they were dimmed with opacity;
    now they use a dashed border and the muted text colour);
  * the goal banner's text was 13 px, under the app's 14 px reading minimum (`browser-audit` rule).
* Every page of the workspace (`browser-audit.mjs`, 3 sizes, sample and live data): 204 page checks, **0 axe
  violations, 0 failures, 0 errors**, and the live Propose/Confirm containment flow completed. This run used the build
  just before the final camera-framing change, which does not touch markup or styles; its output was kept out of the
  committed `docs/audit` folder.
* Keyboard: everything in the tours, the Tours menu and Arrange works from the keyboard; tooltips for glossary terms
  open on focus.

## Test results (Step 7, final code)

| Suite | Result |
|---|---|
| `npm test` (web unit tests) | 1 + 332 passed |
| `npm run build` and `deploy/build_web_bundle.py` (npm ci, build, copy to `lead-core/backend/web_dist`) | OK |
| Python tests (`pytest`) | 902 passed, 1 skipped (Python code is unchanged by this pass) |
| `tours-e2e` against a `DATA_MODE=live` backend serving the rebuilt Flask bundle | **32/32**, both themes: every tour to the end, Skip/Esc, resume after reload, replay, leaving mid-tour, Presenter mode, Tab trap, resize, reduced motion, axe, no console errors |
| `ux-e2e` (camera, hint, labels, minimap, arrange, Simple mode; both themes) | 46/48 on the final build; the 2 failures were the Reset/Fit check still expecting the camera to aim at the city centre. The check now compares with the rig's overview framing, and the camera section passes 18/18 |
| `range-e2e` (GPU) | 22/22, no console, page or HTTP errors |
| `ux-audit` after-run (`UX_ASSERT=1`) | 12/12 captures pass, 0 console errors |
| `browser-audit` | 204 page checks, 0 failures, 0 axe violations |

Screenshots of every tour step are written to `web/e2e-artifacts/tours/` (not committed; `.gitignore`).

## What could not be verified

* The classic-console panels (channel feed, packet inspector, honeytokens) need deception-channel replay data from
  `tap.py`; without it the tours show the honest "not available yet" note on those steps instead of a fake value.
* A real projector or second screen for Presenter mode; only the headless browser at 1366 × 768 and 1920 × 1080.
* A real screen reader (axe checks the markup, not how NVDA or VoiceOver reads it).
* Lite 2D in light mode was only checked by the automated tests, not by a screenshot review.
* FPS on other hardware: all numbers are from one laptop's integrated GPU.
