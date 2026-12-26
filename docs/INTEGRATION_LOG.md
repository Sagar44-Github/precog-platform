# Integration log

Date: 2026-12-19. Branch `integration-final` is the shared base for the new update. Teammates branch from it
(`graph`, `detect`, `viz`) and LEAD-CORE works on `lead-core-work`. `integration-final` is never rewritten.

## Starting point

| Item | Value |
|---|---|
| console-best tip | `1fbc4cbb2239ee5ce32a7ed6b507d95cde6b0762` |
| Backup tag | `backup-console-best-2026-12-19` (same commit, pushed) |
| Teammates' snapshot | `origin/backup/pre-console-best` = `69556e41a7e7e7d1ff704e0bace2ee2ac6089e13` |

Before the tag, console-best got two commits: the app pass (`bdc71b1`) and the remaining untracked project files
(`1fbc4cb`). `nus-companion/` is a separate git repository inside the folder, so it stays local
(listed in `.git/info/exclude`). `docs/audit/app-pass/` was still being written by a running browser audit
and is added later on `lead-core-work`.

## Baseline tests (console-best, `1fbc4cb`)

| Suite | Result |
|---|---|
| pytest | 886 passed, 1 skipped |
| `contracts/check_contracts.py` | 78 contracts OK |
| `npm test` (web) | 1 + 280 passed, 0 failed |
| `npm run build` | built, no errors |

## Merge

`git merge origin/backup/pre-console-best` into `integration-final` answered **Already up to date**.
console-best was built on top of that snapshot (69556e4 is its first parent), so every GRAPH, DETECT and VIZ commit
in the snapshot is already included. `origin/graph`, `origin/detect`, `origin/viz`, `origin/lead-core` and
`origin/main` also have no commits that console-best lacks (checked with `git rev-list --count console-best..<branch>`).

Conflict decisions: none were needed. To apply the rule "teammates' backend modules win where they are newer",
the files console-best changed since the snapshot were checked:
`git diff --stat 69556e4 console-best -- graph detect viz lead-core/precog` lists only new contract schemas
(`lab_crypto_trace`, `lab_stego_embed`, `range_action_result`, `range_session`, `range_session_file`,
`results_table`). No GRAPH, DETECT or VIZ module was edited on console-best, so their code is exactly the
snapshot's code. The 3D console, Crypto Lab, Stego Lab, Graphics Inspector and results export come from
console-best unchanged.

After the merge the hosted bundle `lead-core/backend/web_dist` was rebuilt from this source with
`deploy/build_web_bundle.py`, because the committed bundle predated the app pass (root cause 2: Flask served a
stale bundle).

## Tests after the merge (`integration-final`)

| Suite | Result |
|---|---|
| pytest | 886 passed, 1 skipped |
| `contracts/check_contracts.py` | 78 contracts OK |
| `npm test` (web) | 1 + 280 passed, 0 failed |
| `npm run build` | built, no errors (also used for the rebuilt `web_dist`, 123 files) |

## Known failures waiting for teammates

These are not fixed here because they belong to `packs/demo-6` or `graph/graph_channel/tap.py`:

- **GRAPH**: `packs/demo-6/scenarios/golden-path-shadow.json` has 10 events while GRAPH's source scenario has 11,
  so the shadowed forecast hit never resolves in the workspace replay. Waiting for the pack sync and new manifest
  hashes.
- **GRAPH**: channel events carry no `cipher_suite`, `key_fingerprint`, `nonce_hex`, `aad`, `cipher_preview`,
  `ciphertext_length` yet. The UI and API show "data not available yet" for these until `tap.py` adds them.
- **DETECT**: T1027.003 / T1048 confirmation on the 11-event replay, `results/stego_report.json`, entropy and
  chi-square values in alert text.
- **VIZ**: duplicate-Shadow behaviour (200 with the existing pending action; 409 `already_shadowed`) and Pillow in
  requirements.

None of these makes a suite fail today; the suites above pass.

Other open items found before the merge (LEAD-CORE, handled on `lead-core-work`):
- The all-pages browser audit flags the live console's first paragraph at 13 px (minimum 14 px).
- The range e2e `save-load-reset` step failed once (empty load toast) in a run that overlapped other heavy jobs;
  it passed in phase 5. To be re-run in isolation.

## Restore the old work

```
git switch console-best            # old work is untouched here
git reset --hard backup-console-best-2026-12-19
```

## Checkpoints (`lead-core-work`)

| Step | Commit | Tests |
|---|---|---|
| 1 – crypto/stego audit (`docs/crypto_stego_audit.md`), app-pass results, dialog copy 14px | `cba1cf7` | web 280 passed (docs and one CSS rule; pytest unaffected) |
| 2 – channel trace, tamper and honeytoken endpoints; optional tap fields in the contract | `b675182` | pytest 894 passed, 1 skipped; contracts 78 OK |
| 3 – console channel inspector (handshake, packet, tamper heatmap, honeytoken trace, 3D packet), contain-on-shadowed refused | `2494df1` | pytest 895 passed, 1 skipped; web 1 + 287 passed; build OK |
| 4 – Security checks panel (replay 401, audit tamper on a temporary copy) | `16e42a6` | pytest 899 passed, 1 skipped; web 1 + 290 passed; build OK |
| 5 – results export rows, feed/state test, api helper test, restart message by role, Pillow pin | `69af59e` | pytest 902 passed, 1 skipped; contracts 78 OK; web 1 + 291 passed |
| 6 – LAB_API endpoint list, contracts README, `docs/PART1_REPORT.md`, rebuilt `web_dist` | `46b4373` | pytest 902 passed, 1 skipped; contracts 78 OK; web 1 + 291 passed; build OK |

## UX pass checkpoints (`lead-core-ux`)

Branch made from `lead-core-work` at `a0ed916`; safety tag `backup-before-ux-pass-2026-12-19`.

| Step | Commit | Tests |
|---|---|---|
| 0 – baseline screenshots, metrics, `docs/ux/ROOT_CAUSES.md` | `406ca37` | pytest 902 passed, 1 skipped; web 1 + 291 passed; build OK |
| 1 – scene theme from CSS tokens; light: normal blending, no bloom, matte dark hosts, outlines (node contrast 1.0 → 4.8–5.4) | `2aeff47` | pytest 902 passed, 1 skipped; web 1 + 296 passed; build OK |
| 2 – smart labels (priority, budget 8, collision avoidance, leaders), ground zone names, Labels control, 120 px collapsible minimap (overlaps 2–20 → 0) | `0ed5fed` | pytest 902 passed, 1 skipped; web 1 + 305 passed; build OK; audit contrast+labels OK |
| 3 – Map camera (drag pans, wheel to cursor, right/Alt-drag rotates, keys, fit/top-down/reset, hint); true top-down Tactical | `f7b5013` | pytest 902 passed, 1 skipped; web 1 + 312 passed; build OK; ux-e2e camera 20/20 |
| 4 – Arrange mode (drag hosts and districts, snap, undo/redo 50, auto-tidy, lock, reset; stored per pack/seed and in saved sessions; drag never acts) | `db6e5b3` | pytest 902 passed, 1 skipped; web 1 + 319 passed; build OK; ux-e2e arrange 16/16 |
| 5 – Simple (default) and Advanced interface: goal banner, short suggested-action bar, glossary terms, legend, grouped timeline, fewer controls; nothing overflows at 1366 px | `c193bca` | pytest 902 passed, 1 skipped; web 1 + 325 passed; build OK; ux-e2e 48/48; range-e2e 22/22, 0 console errors |
| 6 – tour engine (spotlight, popover, Skip/Esc, focus trap, aria-live, reduced motion, do steps with Do it for me, scene focus/pulse/arrow, resume, presenter mode, Tours menu) and tours 0–4 | `b162cde` | pytest 902 passed, 1 skipped; web 1 + 331 passed; build OK; tours-e2e 30/30 (both themes, every tour), 0 console errors |
| 7 – quality gate: axe in tours-e2e (4 fixes), Simple-mode fit below the goal banner, after-audit, UX_REPORT.md, rebuilt Flask bundle tested in DATA_MODE=live | `4485c1e` | pytest 902 passed, 1 skipped; web 1 + 332 passed; build + build_web_bundle OK; tours-e2e on the live bundle 32/32; ux-e2e camera 18/18 (full run 46/48 before the Reset/Fit check fix); range-e2e 22/22; browser-audit 204 checks, 0 failures, 0 axe violations |

## Part 2 checkpoints (`lead-core-merge`)

Start: `lead-core-work` at `7261902` (Part 1 + UX pass), restore tag `backup-before-teammate-merge-2026-12-19` at
`7261902`. `integration-final` untouched at `460c10c`. Teammate tips: graph `3766c4a`, detect `202349f` (contains
graph's `3766c4a`), viz `78f674b`.

| Step | Commit | Tests |
|---|---|---|
| A1 – merge origin/graph (no conflicts) | `1ed17ff` | contracts 78 OK; web 1 + 332; pytest: only `test_pack_preserves_all_shipped_scenarios_and_label_records` failed (hard-coded old first command) |
| A1 – pack test derives channel kinds and commands from `graph/graph_replay/scenarios/golden-path-shadow.json` | `90575f4` | pack + graph tests 224 passed |
| A2 – merge origin/detect (no conflicts) | `202349f` merged | pytest: 3 pack-staleness failures (see decision 2) |
| A2 – rebuild demo-6 from the merged sources | `3bcaabe` | pytest 914 passed, 1 skipped; contracts 78 OK; web 1 + 332 |
| A3 – merge origin/viz (Pillow==11.0.0 in viz/requirements.txt; already installed) | `ef96790` | pytest 914 passed, 1 skipped; contracts 78 OK; web 1 + 332 |
| B – real tap fields (per event kind, fingerprint from the opened event), REAL/DECOY badges, live tap fields in Crypto Lab and Stego Lab, Crypto Lab sends key material only as fingerprints, DETECT impossible-entropy guard, session-key leak test | `1ed1370` | pytest 918 passed, 1 skipped; contracts 78 OK; web 1 + 335; build OK |
| C – containment: awaited cancel and backend cancel on automatic resets, one CONTAINMENT_CONFIRM_SECONDS for token/timer/UI with absolute `expires_at` + `server_time`, restored actions keep their remaining time, global pending lock with tooltip, Contain on a shadowed host refused (409 `shadowed`) | `82b852a` | pytest 926 passed, 1 skipped; contracts 78 OK; web 1 + 348; `scripts/containment-e2e.mjs` 17/17 twice |
| D – release bundle: npm ci, npm test, npm run build, `deploy/build_web_bundle.py` (124 files; first attempt failed transiently in the script's own build, rerun passed); `scripts/release-check.mjs` on a DATA_MODE=live backend serving the bundle | `d72cb6a` | web 1 + 348; /app/ and /api/x/health 200; served entry = bundle entry; light and dark 3D + classic consoles, canvas non-blank, 0 console errors: 16/16 |
| E – headless e2e: `scripts/demo-e2e.mjs` (7-step Shadow/Cut demo on a fresh DATA_MODE=live server, replay rejection, results export, stale banners), `scripts/actions-e2e.mjs` (all 17 range actions), Decrypt and Extract added to range-e2e, tour texts updated; live engagement numbers in `/api/x/session`; DETECT audit under `config.data_dir`; golden_path.py run matching by channel session; `scripts/golden-rehearsal.mjs` | `416c35c` | pytest 928 passed, 1 skipped; contracts 78 OK; web 1 + 348; demo 83/83, actions 43/43, range 22/22, tours 32/32, ux 48/48 (dark and light, 0 console errors); golden_path.py on a fresh live server with temporary db/data/audit: 5 of 5 consecutive runs PASS, twice |
| F – performance on demo-6 / office-40 / enterprise-120 / datacenter-150 (`scripts/perf-presets.mjs`) and bundle size in `docs/graphics_techniques.md` §9; 5-minute demo script with exact clicks and values; endpoint list (MASTER_PROJECT_DOCUMENT §11.1) and contracts README; the two honest limits | `08bc9d3` | pytest 931 passed, 1 skipped (adds `test_honeytoken_limits.py`); contracts 78 OK; web 1 + 348; Medium 60 FPS (vsync cap) on all presets, High 57.8 → 52.1 FPS from 6 to 150 hosts, draw calls 74–117 (Medium) |
| G – final report `docs/PART2_REPORT.md` (commands, checkpoint hashes, results, 5-run rehearsal, what was not verified); `git push -u origin lead-core-merge`; nothing merged to main | `e437405` | pytest 931 passed, 1 skipped; contracts 78 OK; web 1 + 348 (unchanged since F) |
| H – branch clean-up (`docs/BRANCH_CLEANUP.md`): inventory first, then 30 local and 27 remote branches deleted, all already in `lead-core-merge`; 17 protected refs and 13 tags unchanged; `main-backup` (local + remote) and `origin/Sagar44-Github-patch-1` kept for your decision (one unique commit each) | this commit | pytest 931 passed, 1 skipped |
| Tour fix – Replay console tour steps never show an empty spotlight: targets folded in a closed section are ignored and real targets are scrolled into view; the Channel feed, Packet inspector and Honeytoken steps fall back to the Start control (or the replay bar while another replay is busy, or for a viewer) with a note to start golden-path-shadow, and move to the feed by themselves once it runs; Security checks falls back to the Metrics button. New `pickSpot` in the tour engine; tours-e2e checks it in light and dark on fresh live backends | `c061ece` | pytest 931 passed, 1 skipped; contracts 78 OK; web 1 + 351; tours-e2e 34/34; ux-e2e 48/48 |

Step A decisions:

1. No textual conflicts in any of the three merges, so no conflict rule had to pick a side. web/ (console, UX, tours,
   Crypto Lab, Stego Lab) is unchanged by the teammates; detect/ is DETECT's version.
2. DETECT's scenario (`whoami`, `ls /srv/app`, `cat db_config.env`, payroll.png, org-chart.png, telemetry.bin; 11
   events) is the source. It keeps GRAPH's `db_config.env` decoy file and adds DETECT's deterministic high-entropy
   `telemetry.bin` in `decoy.py`. DETECT did not rebuild `packs/demo-6`, so the pack still had GRAPH's scripted T1048
   technique at seq 8 and GRAPH's own regression test (`test_demo6_pack_scenarios_match_their_graph_sources`) failed.
   The pack was rebuilt with `tools/datasets/build_pack.py --source demo-6 --force` (all equivalence checks true).
   `labelled_events` 17 → 16: T1048 is now raised only by the detector from the telemetry.bin payload, and T1027.003
   from the org-chart.png LSB payload (`test_e2e_shadow_cut`, `test_graph_replay_shadow`, `test_golden_path_e2e`).
3. Kept DETECT's `lead-core/integration/golden_path.py` change (alerts must come from the current replay) and the
   related tests; they pass.
4. `results/stego_report.json` is committed (DETECT `67cae85`): detection rate 1.0 at 10, 25, 50 and 100 % capacity
   (614–6,136 payload bytes, 200 stego images each), clean-image false-positive rate 0.0 over 200 images. These are
   synthetic 128 × 128 images (`data_origin: synthetic_offline_experiment`).

Step B decisions:

1. Each event kind lists only the tap fields it carries (wire frames: cipher suite, nonce, AAD, 24-byte preview,
   length; `opened`: cipher suite and key fingerprint). A wire frame shows its session's fingerprint from the
   `opened` event. A field genuinely absent from an event reads "not recorded on this event" (null in the API).
2. The Crypto Lab used to send raw key material (both X25519 private keys, the shared secret, PRK, T(1) = the key,
   the key, AES round keys and schedule words). It now sends fingerprints only; the `lab_crypto_trace` contract
   rejects a `key` field. Honest limit (in `docs/crypto_stego_audit.md`): the AES states shown with a known plaintext
   still determine that one trace's throwaway key; the channel's session key never goes through the lab.
3. DETECT: a claimed entropy above log2(min(n, 256)) for an n-byte measured payload is replaced by the measured value,
   so a short payload can never raise T1048 on an impossible entropy.

Step C decisions:

1. A cancel that fails because the request is already gone (404, 409 `not_pending`) closes the dialog with the
   server's message; any other failure keeps the dialog open so the analyst can retry Cancel or still Confirm.
2. The countdown uses the NTP midpoint of the propose request (`shared/confirm-clock.js`). Without an `expires_at`
   the dialog says "Expiry not reported by the server" instead of inventing 60 s.
3. A restored checkpoint keeps the remaining time recorded in the checkpoint; an older checkpoint without that record
   falls back to the action's own `expires_at`, never to a fresh window.
4. A cancelled request ends GRAPH's decision point (the replay carries on), so the e2e script restarts the scenario
   for each step that needs an open forecast. This is existing GRAPH behaviour, not changed here.
5. The Contain-on-shadowed refusal moved into the containment service, so the playbook and governance paths (which
   call it without a mode) are covered too. Two VIZ tests that expected the old behaviour were updated.

Step E decisions:

1. The engagement timer showed "Attacker engaged for 00:00" with no command count during the engagement: GRAPH copies
   the channel telemetry into the session only when the replay finishes. `GET /api/x/session` now adds the channel's
   own live numbers (`shadow_started_at`, `commands_after_shadow`, `engagement_seconds`, `honeytokens_taken`) while a
   shadowed engagement is still running and the session has none; nothing is invented when there is no channel.
2. DETECT wrote its audit log to the fixed path `lead-core/backend/data/audit/audit.jsonl`, ignoring `PRECOG_DATA_DIR`.
   The test suite (whose conftest points that variable at a temporary folder) therefore wrote to, and one test
   deleted, the real audit file. It now uses `config.data_dir`, whose default is the same ignored folder, so a normal
   server is unchanged and test servers keep their audit log in their own folder.
3. Every replay start resets the world (channel feed and alerts cleared, channel event IDs restart at `ch-000001`).
   `golden_path.py` took a cursor from the previous run's feed, so runs 2–5 of `--repeat 5` failed the two persisted
   detector alert checks (run 1 passed). It now takes the current run's events by channel session; the alert must
   still come from `nids_detector` and name one of those events.
4. The 2D plan is used to pick targets for the action run because labels and forecast percentages can cover a
   neighbouring host in the 3D view; the click goes to the element itself and the selection is checked first.
5. `range-e2e.mjs` deleted all of `web/e2e-artifacts/` at start; it now clears only its own screenshots, video and
   report. Artifacts (gitignored): `web/e2e-artifacts/{demo,actions,tours,ux,screenshots,video,rehearsal}/`.
6. Reviewed: demo steps 1–7 in both themes, the action run (2D and 3D), the updated tour steps (Crypto Lab, packet
   inspector, Security checks now opening the Metrics view). A full range-e2e run alongside two other suites once
   missed the 20 s load toast; run on its own it passes 22/22.

Step F decisions:

1. Measured on this laptop's integrated GPU (Intel Iris Xe, ANGLE Direct3D 11) in headless Chromium, 1440 × 900 at
   device pixel ratio 1, auto-downgrade off. `requestAnimationFrame` runs at 60 Hz, so Medium's 60.0 FPS is the cap,
   not its limit; the headroom above 60 FPS is not measured.
2. The two limits for the paper, stated in `docs/crypto_stego_demo_script.md` and `docs/crypto_stego_audit.md` §6:
   (1) the tap's session key is assumed recovered from the compromised host; nothing breaks X25519 or AES-GCM;
   (2) the honeytoken survives a lossless PNG re-save but not JPEG recompression (checked with the real
   `honeytoken.py` at JPEG quality 95 and 75 in `test_honeytoken_limits.py`).
3. The session key fingerprint changes every run (a fresh X25519 exchange), so the demo script gives its form
   (16 hex characters, the same in the handshake and the wire frame), not a value.

## Polish checkpoints (`lead-core-polish`)

Started from `lead-core-merge` at `a32e435`, tagged `backup-before-polish-2026-12-20` (pushed). To go back:
`git switch lead-core-merge`. Behaviour, selectors, ARIA labels, tour targets, shortcuts and API calls stay the same
unless a row says otherwise.

| Step | Commit | Tests |
|---|---|---|
| 0 – audit (`docs/polish/AUDIT.md`): `web/scripts/polish-shots.mjs` captures light and dark at 1366x768 and 1920x1080 in 8 states (32 `docs/polish/before-*.png`) and measures colours, fonts, borders, boxes, caps labels, badges, controls, scene labels, FPS, draw calls and post passes (`before-metrics.json`); ranked list of what makes it busy | `4f0a6c8` | web 1 + 351; build OK; 0 console errors in the captures |
| 1 – design tokens (`web/src/areas/console/range/tokens.css`, scoped to `.rng-app` and the landing city): 3 surfaces, 3 text levels, 1 border + 1 strong, one accent, red/violet/teal only for their meanings, 5 type sizes, 2 weights, Geist + Geist Mono, 4 px spacing, radius 4/8, one shadow, 16/20 px icons. `range.css` rewritten on the tokens and restyles the shared `c-*` classes only inside `.rng-app` (Replay console unchanged): no gradients, blur, glows, pop or pulse animations; sentence case instead of caps micro-labels; ▶/Ⅱ/↺ text buttons are now stroke icons (same ARIA labels). `tokens.test.js` keeps it so. Selector/text change: `ux-e2e.mjs` reads the goal eyebrow case-insensitively (`/your goal/i`). No class, id, ARIA label, tour target or shortcut changed | `41e347c` | web 1 + 355; build OK; ux-e2e 48/48; range-e2e 19/19; tours-e2e 34/34; demo-e2e 83/83; actions-e2e 43/43 |
| 2 – calmer 3D scene: bloom rests at 0.32 (threshold 0.74, was 0.85/0.62) and flashes only on events (compromise, shadow, cut, zone isolation, outcome; none with reduced motion); vignette, chromatic aberration and heat distortion are off in every quality preset and are now switches under Graphics › Effects (or `?fx=vignette,chromatic,heat`); dark glow down (host emissive 0.14, edge/halo/wire gains, conduits 0.62, reflections 0.22); links thinner; ambient motes ÷24 and particle budgets 400/1200/2400/6000; fainter grid; dimmer crown-jewel beacon; district names in sentence case. Labels: about six (was eight); selected, hovered, compromised, shadowed, top forecast target and crown jewel always show and stay inside the view. `engine/calm.test.js` pins it. Light theme unchanged (no bloom, matte). `ux-audit.mjs`: `UX_WEB_DIST` may name a build folder | `3d11624` | web 1 + 359; build OK; ux-e2e 48/48; range-e2e 22/22; polish shots 16/16 with 0 console errors (dark capture FPS 55–57, was 32–49); perf-presets Medium: 60 FPS on all four networks with the same draw calls and triangles as before; High is noisy on this laptop and is compared run by run in `docs/polish/POLISH_REPORT.md` |
| 3 – toolbar and panels: the top bar has two zones, the scenario (network, mode, one primary Start, step, run/pause, reset, speed) and one status strip (threat, clock, scores, connection); the view bar has the view zone (Network, Crypto Lab, Stego Lab, camera mode) and the tools zone (quality + FPS, Lite 2D, session, screenshot, help), with Labels, Guided demo and Replay console under a **More** popover (Esc or a click outside closes it). The left dock is narrower (176 px), its disabled actions keep their reason in the tooltip, and it folds to icons (the **Actions** button at its top, `aria-expanded`, remembered as `precog.range.dock`; the names stay in the accessibility tree). The timeline is one 32 px row (grouped repeats, the latest highlighted, a click opens the detail). Minimap 104 px, folded by default in Simple mode. Panels beside the dock follow `--rng-dock-w`. No test or tour selector changed: the Labels select and Guided demo button keep their ARIA labels inside More | `bf071bc` | web 1 + 359; build OK; on that build: ux-e2e 48/48; range-e2e 22/22; tours-e2e 32/34: axe found one serious label-in-name issue on the new dock fold button (fixed in step 4, where tours-e2e passes again); demo-e2e and actions-e2e were run on the step 4 build, which includes this step |
| 4 – **Focus view** (button **Focus view** in the view bar, or **Shift+F**; listed in the help overlay): the console alone for a projector. The app shell's sidebar, header, breadcrumb, data-scope strip and banners are hidden (`html[data-precog-focus]`, set only while it is on); the canvas fills the screen; the SIMULATION badge stays top-left. A slim floating bar holds the scenario controls (network, mode, Start, step, run/pause, reset, speed) and the view controls (Network, Crypto Lab, Stego Lab, camera mode, screenshot, inspector/timeline switches, **Always show controls**, help, More, **Exit focus view**); it fades after 3 s idle and returns on mouse or key activity, and stays while a tour runs, a menu or dialog is open, or the keyboard focus is in it. The action dock, the inspector (folded by default; a tab, a lab or a tour step opens it), the timeline (foldable) and the status strip float translucent over the scene. `document.documentElement.requestFullscreen()` is asked for; if it is refused Focus view still fills the window. Esc, Shift+F or Exit leave it, and `fullscreenchange` (Esc or F11 in the browser) keeps it in sync. Preferences (`precog.range.focus`: always show, timeline) are kept in try/catch storage; the inspector starts folded on every entry; Focus view itself never turns on at load. Logic in `logic/focus.js` (+ `focus.test.js`), checked end to end by the new `scripts/focus-e2e.mjs`. Also fixes a Step 3 accessibility slip that axe found in tours-e2e: the dock's fold button was labelled "Collapse tools" while it shows "Actions" (WCAG 2.5.3 label in name); it is now named **Actions** and its state is `aria-expanded` (no test used the old name). The Focus view inspector has the normal inspector's width (380 px) so all six tabs fit | `457cf9f` | web 1 + 368 (9 new Focus view tests); build OK; focus-e2e 25/25 (dark and light, 1366 and 1024 px, no console errors); tours-e2e 34/34 (axe clean again); demo-e2e 83/83; actions-e2e 43/43; range-e2e 22/22; ux-e2e 48/48. Bundle against the pre-polish build: JS +9.3 KiB (+2.8 KiB gzip) and CSS +13.4 KiB (+1.6 KiB gzip), all in the lazy console chunk (Focus view, the More menu, the token sheet); the first load is unchanged (87.7 KiB gzip) |
| 5 + 6 – report, captures, docs and bundle: `docs/polish/POLISH_REPORT.md` (before and after counts from 36 captures, performance, bundle size, accessibility, what was not verified), `after-*.png`, `after-metrics.json`, `web/scripts/polish-compare.mjs`; `docs/graphics_techniques.md` and `docs/crypto_stego_demo_script.md` follow the calmer scene and Focus view; three stego cover images for the demo in `docs/stego-samples/`; the Flask bundle rebuilt from a clean `npm ci`. Check scripts start through `web/scripts/browser.mjs` (installed Chrome or Edge when Playwright's Chromium is missing) and always stop their backend | `21ed60f` | web 1 + 368; build OK; release:check 18/18, golden rehearsal PASS (5 runs), containment-e2e 17/17 and focus-e2e 25/25, all on the rebuilt bundle in live mode; perf Medium 59.9 FPS on all four networks |

## Rebuild checkpoints (`lead-core-polish`, from 2026-12-21)

The second round on the same branch, in the order the user set: 3D console, both labs, page cleanup, landing page,
Android app, prediction model. Here the look and some behaviour change on purpose; every changed selector is named in
its row, and the browser tests and tours change in the same commit.

| Step | Commit | Tests |
|---|---|---|
| 1 – **new 3D console**: every host type is its own animated 3D model (database = disk stack, workstation = desk with a lit screen, file server = cabinet with a drawer...), standing in real rooms (office, fenced DMZ, server room, data centre with a vault for the crown jewel, domain core); firewalls are brick gates with a shutter; cables run along the floor with moving packets; an attack lights up its cables; contained hosts get a closing shield; the audit trail is a chain of blocks on the platform's edge. The camera is lower and closer (tilt 40° instead of 55°), flies to a breached host and back (**More → Fly to breached hosts**, `?fly=0`), and walls in the way sink. Space: the data-scope strip and the second SIMULATION badge are gone, both bars are slimmer, and the side panel is folded until something is selected. New Lite 2D map with the same floor plan and icons. Rendering: own glow and occlusion passes, cached shadows, one final pass. Changed for tests and tours: `.rng-app[data-inspector]`, `.rng-tabbar`, `.rng-fold`, `.workspace-context` removed, `.rng-sim` only in Focus view, mesh names `models-*` | `9296abe` | web 1 + 370; build OK; range 22/22, ux 54/54 (6 new checks: side panel, breach flight), tours 34/34, demo 81/81 (83 with the two optional videos), actions 43/43, focus 25/25, containment 17/17; perf 59.9 FPS on all four networks on Medium **and** High (High was 52–58), draw calls about halved; bundle +65 KiB JS (+26 KiB gzip) |
| 2 – **Crypto Lab page** at `/app/console/crypto` (sidebar, under Live console), seven sections: a guided 3D tour of one message in six steps (key exchange, key derivation, encryption, tag, sending, opening) with that message's real values, your own message and a switch that changes one bit; the same picture under AES-ECB, CBC, GCM and ChaCha20-Poly1305, and their speed; five attacks that really run, each with and without the protection (changed message, replay, man in the middle, reused nonce, padding oracle); locking a file of up to 256 MB with a password and four ways to damage it; what storing a password costs an attacker; signatures; one block through the 14 rounds of AES in 3D, the equations and the benchmark. Back end: `addons/lab/{crypto_attacks,crypto_tools,pictures,workshop_routes}.py`, `docs/LAB_API.md`. Limits: messages 16 KB (was 4 KB), upload limits per route (`LAB_UPLOAD_LIMITS`). The console's own Crypto Lab view is still there; it goes with the Stego Lab page. New: `web/src/areas/labs/` (page frame, charts, 3D stage), `scripts/labs-e2e.mjs`, series colours in `theme.css`. `LiveChannel.jsx` moved to `areas/labs/crypto/` | `362eca9` | web 1 + 387; build OK; labs-e2e 32/32 (both themes, phone width, reduced motion, no WebGL, axe on every section); tours-e2e 34/34; pytest 972 passed, 1 skipped; 78 contracts OK |
| 3 – **Stego Lab page** at `/app/console/stego` (sidebar, under Live console), seven sections: an example that is ready at once with a before/after slider and a pixel magnifier; any file up to the picture's room, in your own picture (up to 16 megapixels, was 256×256), with an optional password that encrypts it and scatters its bits; how one pixel carries bits, in 3D; reading a message back; three detectors (pairs of values, sample pairs, RS) with a picture of where they react; a survival test of 17 kinds of damage (crop, resize, JPEG, blur...) for each hiding method, including a JPEG-safe one; hiding in sound; and the measurements. Back end: `addons/lab/stego_{codec,detect,robust,workshop}.py`. The console's lab tabs now open these two pages; the old in-console panels (`range/labs/*`) are deleted, so **tests and tours changed**: rail links `Crypto Lab`/`Stego Lab` instead of tabs, red-team tour steps route to `/console/crypto` and `/console/stego`. Fixed: leaving a lab with a running 3D stage blanked the page (the stage and the engine disposed each other endlessly; also in 362eca9), and a page that fails now shows a message instead of nothing (`shared/ErrorBoundary.jsx`). | `4fcd451` | `npm test` 393; Python 1,022 passed, 1 skipped; 78 contracts; labs-e2e dark 23, light 23, phone/reduced motion/no 3D 7, walk 3; ux 54/54, tours 34/34, focus 27/27, range all pass, actions 43/43. Measured: the JPEG-safe method survives 15 of 17 kinds of damage, the others 1 of 17 |
| 4 – **page cleanup**: 18 sidebar entries became eight pages plus Settings and Help. One file, `web/src/shared/pages.js`, holds every page, tab and moved address. Replay console and Replay studio are now **Scenarios → Replay** (with a Steps view); Alerts and Response governance are tabs of Incidents; Forecasts, Analytics and Datasets are Forecast model; Run history is Reports → Runs; System health and About sit in Settings and Help. Removed: Network twin (its route tracing is now Hosts → Paths), Dataset upload (the API stays) and Dataset compare. The replay shows the live console's 3D scene, so the old scene code, `3d-force-graph` and `three-spritetext` are gone. All old addresses redirect and keep their query. Plain sentence-case labels, no text under 12 px, one page frame, phone layouts fixed. Fixed on the way: the app never read the signed-in user's rights, so an administrator had no Restart button; a scenario card could not start while another replay waited (`POST /replay/studio/start` takes `replace: true`, administrators only). **Selectors changed**: `/app/console-classic` → `/app/scenarios/replay`, `/app/alerts` → `/app/incidents/alerts`, the search button is now named `Search, Ctrl K`, shadowed and contained hosts are checked by the scene's `twin:`/`shield:` marks instead of cube shapes. `scripts/pages-e2e.mjs` replaces `browser-audit.mjs` and the `d6`, `d7`, `d8` audits. | `ba55b51` | npm 357 (three of them belong to step 5); pages-e2e 121/121 (27 addresses × 4 screens, 18 old addresses, 11 tasks); tours 34/34; containment 17/17; range 21/21; focus 27/27 (it caught that the clean-up had removed the layout of the console's title block; restored in `range.css`); ux 54/54; demo 81/81; labs walk 3/3; Python 1,022 passed, 1 skipped; 78 contracts. release-check opens the committed bundle, which step 7 rebuilds: it cannot find the new addresses until then |
| 5 – **Landing and sign-in**: the front page tells one attack while it scrolls, on the console's own 3D network (network, break-in, forecast, response, result), then two demos that really run in the browser (AES-256-GCM lock with a one-bit change; a message hidden in a picture and lost in a JPEG), the phone app in real screenshots, the results with their errors, and the team. One main button instead of four. The sign-in page uses the same network. Flat plan without WebGL. The claim that Precog beats simple rules is worked out from the numbers and says "not better" while the lead is inside the error. Selectors changed: the old numbered replay controls are gone; `scripts/landing-e2e.mjs` replaces `landing-browser-audit.mjs` (`npm run e2e:landing`), `scripts/landing-pictures.mjs` takes the pictures from the running app. Removed: `three/LandingCity.jsx`, `shared/SignInScene.jsx`, 11 KB of unused sign-in styles. | `489da6b` | npm 360; landing-e2e 20/20 (both themes at 1440, 820, 390 px, axe, story, both demos, flat plan, less motion, no WebGL; a picture saved there opens in the real Stego Lab); 92 KB of scripts before the 3D; ux 54/54; labs 21/21; range 21/21 and actions 43/43 on `ba55b51` |
| 6a – **Android app and the phone as defender**: `android/` is a Kotlin app (only Google's AndroidX libraries) that opens the phone pages full screen, keeps watch in the background, raises real notifications that open the right page, and asks for a **fingerprint** (or the phone's own lock) before a containment goes out. GitHub Actions builds, unit-tests and lints it and keeps the APK as `precog-soc-apk`. On the phone the tab "Cases" became **Defend**: whoever holds the phone is the blue team in the laptop's running attack and answers the forecast (watch the likely next hosts, or cut one off); the console now looks for new events every 3 s, so the laptop shows the phone's moves. New `GET /api/x/mobile/news` (what is worth a notification, from the replay and the console) and `run_app.py --phone`, which also listens on the Wi-Fi and prints the address to type into the app. Changed on purpose: phone tab `Cases` → `Defend` (`/app/mobile/defend`); incident cases are linked from History | `5b6f2d9` (Android project), `cebf556` (CI checkout), `7a9d183` (server, Defend tab) | web 365; Android CI green (unit tests, lint, APK 3.0 MB); news route 4; `phone-e2e` 22/22; range-e2e 21; containment-e2e 17/17; tours-e2e 34/34; landing look 9/9; Python 1,032 passed / 1 skipped and 78 contracts (the forecast work of the next row was already in the folder). Not checked: the APK on a real phone, and a phone connecting over Wi-Fi (no device here) |
| 6b – **Prediction model and anomaly detection**: a fair, much larger test (`lead-core/precog/tools/evaluate_fresh.py`: eight networks with 6 to 300 hosts, 2,500 new simulated attacks each, next to simple rules, guessing and the best score anyone could reach). Precog's first guess beats simple rules on all eight, by 2.4 to 6.2 points, each time more than three standard errors; on the demo network 60.5% against 56.8% with a ceiling of 60.8%. The live console has a stronger model, `precog_engine/choice.py` (a conditional logit on ease, value and earlier moves): 38.0% on the 40-host network, counting alone 34.8%, rules 32.8%, ceiling 38.1%; a new decoy counts at once. The replay demo's model did not change (45/39/16). **Behaviour changed on purpose**: the automatic attacker no longer reads Precog's forecast, which had made the forecast look better than it was; the game is about as hard as before (30 + 30 + 15 + 15 automatic games compared). `detect/offline_model/run_anomaly.py`: a detector that learns normal traffic only; five splits, 5% false alarms: port scan 97%, infiltration 93%, web attack 89%, DoS 86%, brute force 41%, bot 3% (the trained detector finds 0 to 6% of a type left out of its training). Not used by the live detector. Both results are charts on **Forecast model → How good is it?** and on the front page; new optional fields `fresh_attacks` and `anomaly_report` in `model_card.schema.json` | `e85ac51` | web 368; Python 1,035 passed / 1 skipped; 78 contracts; offline detector suite 55 passed / 1 skipped; landing-e2e 20/20; range-e2e 21; pages-e2e 121/121 (first 117: since row 5 the Replay map had 11 px labels, because the style files load in another order; fixed here); phone Defend 6/6; ux-e2e 54/54 |
| 6c – **Packages and cleanup**: Vite 5 → 8, `@vitejs/plugin-react` 4 → 6, React Router 6 → 7, Firebase 13.2 → 13.5, esbuild 0.21 → 0.28. `npm audit`: 10 known vulnerabilities (2 critical, 5 high, 3 moderate) → 0. Building needs Node.js 22.12 or newer. Tests import `StaticRouter` from `react-router-dom` (its old address is gone). Deleted `dhoom_reverse_horn.mp3` and `.wav` (nothing used them). New `docs/DEMO_SCRIPT.md` (the whole project in ten minutes), changelog entry | `7820cbc` | web 368; build and `npm run dev` OK; ux-e2e 54/54; demo-e2e 81/81; pages-e2e 121/121 (first 120: the new router marked the sidebar only after the page had loaded; fixed with `useTransitions={false}`); labs-e2e 53/53; landing-e2e 20/20; phone-e2e 22/22; focus-e2e 27/27; actions-e2e 43/43; tours-e2e 34/34; range-e2e 21; containment-e2e 17/17 (first 16: the test read the answer before it could arrive; its four waits now really wait) |
| 7 – **Final pass and Flask bundle**: `lead-core/backend/web_dist` rebuilt from `7820cbc` with `deploy/build_web_bundle.py` (175 files, 4.3 MB), so the server on port 5000 and the hosted version show the rebuild | `30fa952` | on the bundle: release-check 22/22, demo-e2e 81/81, landing look 9/9; Python 1,035 passed / 1 skipped, 78 contracts; golden-path rehearsal 5 of 5; perf 59.7–59.9 FPS on 6 to 150 hosts at medium and high quality. Not checked: the APK on a real phone, a phone over Wi-Fi, the hosted (Render) version, screen readers by ear |
| 8 – **Phone app as a PWA**: the web app is now the project's mobile app; `android/` stays as an extra. It installs (button on Android, steps for iPhone, code to scan on the laptop), opens on the phone pages, and opens without a connection with the last saved data and its age. Fingerprint: passkeys (WebAuthn), one challenge per action, checked by the server (`addons/phone/passkeys.py`). Notifications: standard web push (RFC 8291, RFC 8292) with a key made from `SECRET_KEY` (`addons/phone/web_push.py`). **Firebase is gone from the web app**; VIZ's server-side sender (`viz/viz_containment/push.py`) is unchanged, but the web app no longer registers with it. New package: `qrcode-generator` | `770c835` | `pwa-e2e` (new) 15/15 with real push messages, a virtual fingerprint reader and the server switched off; phone-e2e 22/22 |
| 9 – **"Why this computer?"**: every live forecast names its three reasons (ease, value, earlier attacks) on the console and the phone. They are the model's own factors against the average computer in reach; multiplied and scaled to 100% they are the forecast. `range_session.schema.json`: optional `reasons` per target | `eef9dea` | range-e2e 21; precog and range tests 52; contracts 78 |
| 10 – **Secret photo**: the phone takes a photo, hides a message in it (or not) and sends it; the Stego Lab's new section **From a phone** judges it, and only then the truth is shown. Newest four photos per user, in memory. Changed on purpose: the Stego Lab has eight sections (was seven) | `adecf28` | new Python tests 6; phone-e2e 26/26; labs-e2e 53/53 |
| 11 – **Class game** at `/app/class`, players at `/app/join/<code>` without an account: each round the class votes which of four computers the attacker tries next, the first choice is really cut off in the simulation, and Precog answers the same question. The move is drawn before the vote opens; nothing about it leaves the server before the vote closes. 20 rooms, 60 players each, three hours, in memory. In 240 simulated rounds: guessing 26% right, Precog 43%, always taking the best mix of ease and value 43%. Changed on purpose: one more entry in the sidebar | `44cb340` | new Python tests 11; `classgame-e2e` (new) 10/10; 60 players against a local server for 12 s: 440 requests, none refused, half answered within 2 ms, slowest 69 ms |
| 12 – **Documents and Flask bundle**: README, demo script (now with phones), guide answers, API notes, changelog; the install window shows three real pictures; the front page names the phone app instead of the Android app. `lead-core/backend/web_dist` rebuilt with `deploy/build_web_bundle.py` (185 files) | `c9cda98` (documents), `0f2c5a5` (bundle) | web 386; Python 1,077 passed / 1 skipped, 78 contracts; pages-e2e 121/121, focus-e2e 27/27, containment-e2e 17/17, ux-e2e 54/54, actions-e2e 43/43, landing-e2e 20/20, labs-e2e 53/53; on the bundle: release-check 22/22, classgame-e2e 10/10, pwa-e2e 15/15, phone-e2e 26/26, demo-e2e 81/81, tours-e2e 34/34, range-e2e 21 steps, golden-path rehearsal 5 of 5, perf 59.9 FPS on 40 to 150 hosts at medium and high quality. Not checked: a real phone, the class game with a real class, the new version on the hosted site |
| 13 – **Hosts page after a Shadow**: one shadowed computer made `/api/x/topology/summary` answer 500, because the zone counts had no place for that state. It is now in `host_count` and shown as "Shadowed" in the list; the contract is unchanged. `test_phone_app.py` no longer stops `pytest` from loading all folders together | `ba5beda` | web 387; Python: all folders pass (1,081 collected), 78 contracts; pages-e2e 121/121; demo-e2e 81/81 |
| 14 – **APK as a GitHub Release**: `.github/workflows/android-release.yml` builds the Android app when a tag like `v1.0-apk` is pushed and attaches `precog-soc.apk`, so the form has a download link that needs no sign-in. The PWA stays the official phone app | tag `v1.0-apk` | the workflow runs the Android unit tests and lint before it publishes |
