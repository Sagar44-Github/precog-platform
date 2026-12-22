# Polish report: a calmer live console and a Focus view

Branch `lead-core-polish` (from `lead-core-merge` at `a32e435`, restore tag `backup-before-polish-2026-12-20`).
The audit that drove the changes is [AUDIT.md](AUDIT.md). The before and after captures are in this folder
(`before-*.png`, `after-*.png`), with their raw numbers in `before-metrics.json` and `after-metrics.json`.

## What changed

| Step | Commit | Change |
|---|---|---|
| 0 | `4f0a6c8` | Audit: 32 captures (2 themes, 2 sizes, 8 states) with counts of colours, type sizes, borders, boxes, badges, caps labels and scene labels, and the baseline perf run |
| 1 | `41e347c` | One token set for the live console (`range/tokens.css`): 5 type sizes, 2 weights, 2 radii, a 4 px spacing grid, 16 and 20 px icons, one focus ring, one shadow. Sentence case, no letter-spaced caps, no gradients or blur in the HTML UI. `tokens.test.js` keeps it that way |
| 2 | `3d11624` | A calmer 3D scene: bloom 0.85 → 0.32 with a higher threshold, flashing only on events; vignette, chromatic aberration and heat distortion off by default (Graphics → Effects turns each back on); thinner links, fewer motes, a quieter grid; about six scene labels, and the hosts that matter (selected, hovered, compromised, shadowed, top forecast, crown jewel) are always labelled. `calm.test.js` pins the numbers |
| 3 | `bf071bc` | The toolbar has two zones (scenario, then view) and a status strip; rarely used controls (label mode, guided demo, Replay console link) moved under **More** (⋯); the action dock is narrower and folds to icons; the timeline is one row |
| 4 | `457cf9f` | **Focus view** (button in the view bar, or Shift+F): only the 3D console and its controls, full screen, for a projector. Also fixes the dock button's accessible name that axe flagged after step 3 |
| 5 | this commit | Tests, captures, this report, the Flask bundle rebuilt from a clean `npm ci` |

Nothing was removed: every control, test hook, data attribute, ARIA label, tour target and keyboard shortcut is still
there (the e2e suites below find them). Two visible texts changed and their tests were updated in the same commit:
"YOUR GOAL" is now "Your goal" (ux-e2e matches it case-insensitively), and the dock's fold button is named
**Actions**, its visible text, instead of "Collapse tools" (no test used the old name).

## Before and after (counted in the DOM by `scripts/polish-shots.mjs`)

Ranges over the 32 captures taken in both states (light and dark, 1366×768 and 1920×1080, 8 console states):

| Measure | Before | After |
|---|---|---|
| Distinct text and border colours | 16–25 | 13–21 |
| Hue families | 4–6 | 2–5 |
| Font sizes | 10–13 | 8–10 |
| Font weights | 6 | 5 |
| Bordered elements | 49–121 | 40–106 |
| Boxed panels and cards | 22–49 | 20–29 |
| Caps micro-labels | 10–24 | 6–10 |
| Letter-spaced labels | 10–22 | 4–5 |
| Gradients / backdrop blur | 0 / 0 | 0 / 0 |
| Always-running CSS animations | 1 | 0 |
| Controls | 50–88 | 51–91 (none removed; the dock and Focus view add a few) |
| Scene labels | 0–7 | 0–7 |
| Console errors | 0 | 0 |

The font size, weight and colour counts include the app shell (sidebar, header, data-scope strip), which this pass
did not restyle; inside the console the token set allows 5 sizes and 2 weights, and Focus view, which shows only
the console, counts 4 sizes.

Per state (dark, 1366×768):

| State | Colours | Font sizes | Weights | Bordered | Boxes | Caps labels | Badges | Controls | Scene labels |
|---|---|---|---|---|---|---|---|---|---|
| simple-idle | 16 → 13 | 10 → 8 | 6 → 5 | 49 → 40 | 22 → 20 | 10 → 6 | 5 → 5 | 50 → 51 | 1 → 1 |
| network-idle | 22 → 16 | 10 → 8 | 6 → 5 | 58 → 43 | 24 → 21 | 17 → 7 | 9 → 9 | 72 → 71 | 1 → 1 |
| mid-attack | 24 → 19 | 10 → 8 | 6 → 5 | 66 → 51 | 29 → 22 | 17 → 7 | 9 → 9 | 76 → 75 | 5 → 5 |
| shadowed | 25 → 21 | 10 → 8 | 6 → 5 | 69 → 54 | 31 → 22 | 17 → 7 | 9 → 9 | 77 → 76 | 7 → 7 |
| crypto-lab | 24 → 18 | 12 → 10 | 6 → 5 | 69 → 60 | 38 → 28 | 15 → 7 | 8 → 8 | 61 → 61 | 5 → 5 |
| stego-lab | 21 → 16 | 12 → 10 | 6 → 5 | 60 → 53 | 30 → 24 | 15 → 7 | 8 → 8 | 58 → 60 | 0 → 0 |
| results | 25 → 21 | 11 → 9 | 6 → 5 | 101 → 90 | 33 → 24 | 18 → 8 | 9 → 9 | 81 → 80 | 7 → 7 |
| graphics | 25 → 21 | 13 → 9 | 6 → 5 | 83 → 70 | 44 → 27 | 18 → 8 | 9 → 9 | 79 → 80 | 7 → 7 |

The badge count did not drop: the console still shows the SIMULATION badge, the threat word and the scores, now as
plain text in one status strip rather than as coloured pills (the counter counts them either way).

The scene (1366×768):

| State | Passes before → after | Bloom | Vignette | Aberration | Draw calls | FPS |
|---|---|---|---|---|---|---|
| network-idle (light) | render+finish+fxaa → same | 0 → 0 | 0.3 → 0 | 0.15 → 0 | 71 → 71 | 60 → 60 |
| mid-attack (light) | render+heat+finish+fxaa → render+finish+fxaa | 0 → 0 | 0.3 → 0 | 0.15 → 0 | 79 → 78 | 60 → 60 |
| network-idle (dark) | render+bloom+finish+fxaa → same | 0.85 → 0.32 | 0.9 → 0 | 0.15 → 0 | 74 → 74 | 60 → 60 |
| mid-attack (dark) | render+bloom+heat+finish+fxaa → render+bloom+finish+fxaa | 0.85 → 0.32 | 0.9 → 0 | 0.15 → 0 | 82 → 81 | 60 → 59.5 |

Focus view (after only):

| Capture | Sidebar | Controls | Bordered | Scene labels | FPS (Medium) |
|---|---|---|---|---|---|
| dark 1366×768 | hidden | 50 | 42 | 7 | 53.3 |
| dark 1920×1080 | hidden | 51 | 43 | 7 | 42.1 |
| light 1366×768 | hidden | 50 | 42 | 7 | 53.3 |
| light 1920×1080 | hidden | 32 | 25 | 7 | 40.0 |

The light 1920×1080 capture caught the control bar fading out (it fades after 3 s without mouse or key activity), so
it counts fewer controls; `polish-shots.mjs` now moves the mouse before that capture. Focus view draws the scene over
the whole window, about twice the pixels of the normal layout at 1920×1080, so its frame rate is lower at the same
quality preset; auto-quality (on by default) steps down a preset if it falls under 30 FPS.

## Performance (`scripts/perf-presets.mjs`, 1440×900, headless Chromium on this laptop's GPU)

Draw calls and triangles are identical before and after on every network and preset. Medium holds 60 FPS on all four
networks before and after (59.9 FPS on each in the last run, made on its own on the final bundle).

High is noisy on this laptop: the same build varies by 5–10 FPS between runs, and later runs are slower (thermal
throttling). Run back to back and interleaved (baseline, polish, baseline, polish), the polish is within that noise:

| Network (High) | Baseline runs | After runs | Draw calls | Triangles |
|---|---|---|---|---|
| office-40 | 38.4, 38.5 | 43.0, 39.5 | 325 = 325 | 226,959 = 226,959 |
| enterprise-120 | 40.9, 36.4 | 40.0, 35.6 | 365 = 365 | 604,223 = 604,223 |
| datacenter-150 | 40.8, 35.8 | 41.9, 32.5 | 355 = 355 | 756,423 = 756,423 |

On the GPU side the scene does less work than before: the heat pass is gone unless switched on, particles are fewer
(High 4,000 → 2,400), ambient motes are fewer, and the label budget is 6 instead of 8.

## Bundle (`vite build`)

| | Before | After | Change |
|---|---|---|---|
| JS | 2,843.8 KiB (824.8 gzip) | 2,853.1 KiB (827.6 gzip) | +9.3 KiB (+2.8 gzip) |
| CSS | 289.0 KiB (62.1 gzip) | 302.4 KiB (63.7 gzip) | +13.4 KiB (+1.6 gzip) |
| First load (entry script and stylesheet) | 87.7 KiB gzip | 87.7 KiB gzip | none |

The growth is in the console chunk, which loads only with the console: Focus view, the More menu and the token sheet.

## Accessibility and theme checks

- axe (WCAG 2.1 A and AA) is clean in both themes on the Tours menu, Simple mode and Advanced mode (tours-e2e).
- Host contrast in Focus view: lowest 5.23:1 (dark) and 4.83:1 (light); scene labels 8.06:1 and 6.33:1 (focus-e2e;
  the requirement is 3:1 for nodes and 4.5:1 for text).
- Colour meanings are unchanged (red what happened, violet what Precog predicts, teal what the defender did) and each
  still has a shape or text: the compromised ◆, the dashed forecast labels with %, the shield, the double and dotted
  timeline borders. The SIMULATION badge stays visible in every view, Focus view included.
- Keyboard: every control is reachable; Shift+F toggles Focus view and is listed in the help overlay (?); the Focus
  view bar stays visible while the keyboard focus is in it. Reduced motion turns off the fade and the event flashes.

## Tests

| Suite | Result |
|---|---|
| `npm test` (web unit tests) | 1 + 368 passed (13 new: 4 scene, 9 Focus view) |
| `npm run build` | OK |
| focus-e2e (new) | 25/25: both themes, 1366 and 1024 px, sidebar and header hidden, non-blank canvas, Start / Run / Pause / step / Reset / camera modes, Exit, Shift+F, Esc, fade and return, Always show, inspector and timeline, Crypto Lab and Stego Lab, a full tour inside Focus view, persistence, Simple mode, no console errors |
| demo-e2e (the 7-step demo) | 83/83 |
| actions-e2e | 43/43 |
| containment-e2e | 17/17 on the final bundle. One earlier run, alongside two other suites, failed one check ("leaving the panel with the dialog open cancels the request on the backend"); its cause was not pinned down, and the next full run passed |
| range-e2e | 22/22 |
| tours-e2e | 34/34 |
| ux-e2e | 48/48 |
| golden-rehearsal (live backend, `golden_path.py --repeat 5`) | PASS, 5 runs |
| release:check (the rebuilt Flask bundle, `DATA_MODE=live`) | 18/18 |
| Focus view on the Flask bundle, `DATA_MODE=live` | 25/25 |
| Python (pytest, contracts) | not run again: this pass changed no Python and no contract (baseline 931 passed, 78 contracts) |

The check scripts now start through `scripts/browser.mjs`: Playwright's own Chromium when it is installed, otherwise
the Chrome or Edge already on the machine, so they run without a browser download. The containment, live Focus view
and Medium performance rows above ran in Chrome 159 that way. A script that cannot start a browser now also stops the
backend it started (a leftover one kept its port and made the next run fail at sign-in).

## Reviewed by eye, and fixed

- The floor names of the districts were too faint after the move to sentence case: enlarged (step 2).
- The SIMULATION badge kept the old teal from `console.css`: now neutral, like the other badges (step 1).
- In Focus view the inspector was 360 px and cut the last tab ("Graphics"): it now has the normal inspector's 380 px.
- The map heading could run under the floating inspector in Focus view: it now stops at the inspector's edge.
- axe found the dock's fold button labelled "Collapse tools" while it shows "Actions": renamed (step 4).

## Known, and left as is

- A tour step whose target is taller than its scroll area (the Forecast step targets the whole forecast panel)
  draws its spotlight past the panel's visible edge. This predates the polish, and tours-e2e asserts the spotlight
  matches the target's box, so changing it is a separate change.
- The app shell outside the console (sidebar, header, data-scope strip) keeps its own styles; this pass was about the
  live console.
- `npm ci` reports 10 known advisories (3 moderate, 5 high, 2 critical) in the web dependencies. The polish did not
  change `package.json` or the lockfile; they are as they were on `lead-core-merge`.

## Not verified

- A real projector, and fullscreen in a headed browser: headless Chromium granted `requestFullscreen`, and the
  refused-fullscreen path is covered by unit tests, not by a browser that refuses it.
- Firefox and Safari, and touch screens (Focus view is for a desktop and a projector).
- The phone app was not touched and was not re-tested.
