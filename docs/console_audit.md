# Console audit (Phase 1, with results of Phases 3–5 in §8–11)

Audit date: 2026-12-18. Baseline commit: `69556e41a7e7e7d1ff704e0bace2ee2ac6089e13` (tag `backup-pre-console-best-2026-12-18`).
Scope: the live console, shared 3D code, backend add-ons, crypto, steganography, shadow/decoy, channel feed, governance,
workspaces/datasets, audit and metrics. Everything below reports what the code does; nothing is inferred.

## 1. Cryptography that is actually implemented

| Item | What the code does | Where |
|---|---|---|
| Key agreement | X25519 (`cryptography` X25519PrivateKey / X25519PublicKey), raw 32-byte keys | `graph/graph_channel/crypto.py` `generate_keypair()` |
| Key derivation | HKDF-SHA256, salt = session id (UTF-8), info = `b"precog-channel-v1"`, 32-byte output | `derive_session_key(private, peer_public, session_id)` |
| Cipher | AES-256-GCM (`cryptography` AESGCM), 128-bit tag | `ChannelCrypto.encrypt / decrypt` |
| Nonce | 96 bits = direction id (4 bytes, 1 = attacker_to_target, 2 = target_to_attacker) ‖ seq (8 bytes, big-endian) | `_nonce(direction, seq)` |
| Associated data | `"session_id|direction|seq"` (UTF-8) | `associated_data()` |
| Replay protection | per-direction monotonically increasing `seq`; decrypt refuses seq ≤ last accepted (`NonceReuseError`) | `ChannelCrypto` |
| Errors | `CryptoError`, `AuthenticationError` (InvalidTag), `NonceReuseError` | same file |
| Action signing | Ed25519 confirm tokens for containment actions (`SIGNING_KEY` or generated at start) | `lead-core/backend/addons/signing.py` `ActionSigner.issue / verify` |
| Audit integrity | SHA-256 hash chain over audit entries (`prev_hash`, `hash`), verified by `/api/x/audit/verify` | `addons/loader.py` `_AuditContractCompat`, `detect/detect_events/audit.py` |

Exposing routes before this work: none for the channel cipher itself. Channel activity was visible only as
events in `/api/x/channel/feed` and `/api/x/channel/status` (ciphertext sizes, routes, kinds), never the cipher stages.

Intermediate values: **available** inside the library call only (key, nonce, AAD, ciphertext‖tag). **Missing**: round
states, key schedule, H, J0, GHASH accumulator, per-stage timing, avalanche data, benchmark statistics. The library
(`cryptography` / OpenSSL) does not expose AES rounds, so Phase 2 adds `addons/lab/aes_trace.py`, a pure-Python
FIPS-197 / SP 800-38D re-computation whose output is checked byte-for-byte against the library before any trace is
returned (`verified_against_library: true`; a mismatch is a 500, never a fake trace).

## 2. Steganography that is actually implemented

| Item | What the code does | Where |
|---|---|---|
| Embedding | LSB-1 substitution in R, G, B (alpha untouched), sequential row-major, PNG only | `graph/graph_channel/lsb.py` `embed(image, payload)` |
| Layout | `MAGIC "PCL1"` (4 B) ‖ payload length (4 B big-endian) ‖ payload | same, `HEADER_LEN = 8` |
| Capacity | `width × height × 3 / 8 − 8` bytes | `capacity(image)` |
| Extraction | reads header, checks magic and length bound | `extract(image)`, `has_payload(image)` |
| Errors | `InvalidImageError`, `CapacityError`, `PayloadNotFoundError` | same |
| Limits | 16 M pixel cap (decompression-bomb guard), lossy formats refused | `_open()` |
| Key | **none**: the method is unkeyed | — |
| Detection | Pairs-of-Values chi-square on prefix windows (10/25/50/100 %), threshold p ≥ 0.5, min 4 pairs; Shannon entropy | `detect/detect_events/stego.py` `detect_lsb_chi_square`, `shannon_entropy` |
| Honeytokens | tagged decoy files, PNG tags via LSB | `graph/graph_channel/honeytoken.py` |

Missing before this work: MSE, PSNR, SSIM, changed-pixel mask, bit-plane statistics, histograms, sweep data, wrong-key
behaviour (the method has no key). Phase 2 adds them in `addons/lab/stego_lab.py`. Because `lsb.py` has no key, the
lab's "sealed" mode is encrypt-then-embed (AES-256-GCM with an HKDF-SHA256 passphrase key, then `lsb.embed`); a wrong
passphrase extracts the bytes and then fails authentication. This is documented as a lab mode, not a change to `lsb.py`.

## 3. Console inventory (old live console, now `/app/console-classic`)

Files: `web/src/areas/console/index.jsx`, `panels.jsx`, `logic.js`, `sceneModel.js`, `objects3d.js`,
`sceneDecorations.js`, `theme3d.js`, `web/src/shared/network3d/Scene3D.jsx` (3d-force-graph).

| Control | What it does |
|---|---|
| Threat level chip | derived from host states (calm / watching / attack / shadowed / contained) |
| Scenario select, Start ▶, Pause Ⅱ, Resume ▶, Restart ↺ (admin), Speed 1/2/4× | `/api/x/replay/*` |
| Response governance ↗ | link to `/containment` |
| Left rail: Network / Events / Metrics | switches the right panel |
| 3D scene | force-directed nodes (6 hosts on demo-6), click selects a host, pulse on compromise, forecast cones |
| Shadow / Contain / Cut channel | propose → Ed25519-signed confirm dialog (60 s expiry) → `/api/x/containment/*` |
| Node detail ‹ Back to forecast | host facts and actions |
| Deception channel feed, engagement timer | `/api/x/channel/feed`, `/api/x/session` |
| Audit Verify | `/api/x/audit/verify` |
| Timeline strip | alerts, actions and channel events on one line |

The user could not drive anything except choosing a scenario and pressing Shadow / Contain / Cut when the scripted
replay paused. Crypto and stego were invisible in the UI.

## 4. Backend routes (before this work)

114 routes under `/api/x` (`lead-core/backend/addons/routes.py`): health/login/logout/me/role/feed; workspaces
(list/active/card/install/upload preview/jobs/build/cancel/activate/delete); pipeline start/pause/resume/stop;
state/alerts/graph/forecasts (current, explain, what-if, detail)/analytics (model, evaluate, experiments); containment
(propose/confirm/cancel/actions/reevaluations/playbooks/preview/governance ×6/release); channel feed/status;
session/sessions/metrics (precog, detection); replay (scenarios/status/start/pause/resume/restart/studio/step/
step-back/seek/speed/breakpoints); push register; incidents (list/timeline/export/detail/notes/status); scenarios
(list/options/detail/export/validate/dry-run/create/delete); runs (list/compare/snapshots/detail); snapshots;
topology (summary/paths/segmentation-preview); hosts (detail/history); alerts search; assets; audit (+verify);
reports; system; sessions compare; time-travel; analytics.

## 5. Replay and workspace behaviour

- Replay (`graph/graph_replay/controller.py`): plays a scenario JSON, pauses at `pause_for_decision` events
  (`waiting_for_decision`) and waits for the operator; Precog forecasts on each compromise and resolves on each attempt.
- Workspaces (`addons/workspaces.py`): activating a pack resets replay state and re-trains/loads the pack model.
- **synth-datacenter-300 timeout**: profiled with the Flask test client. Activation 1.34 s (≈0.53 s JSON-schema
  validation), `/state` 40 ms (25 KB), `/topology` 0.40 s (276 KB), pipeline start 40 ms, polls ≈20 ms. The backend
  does not time out. The reported timeout is client-side: the old console renders all 300 nodes and 2 400 edges with
  3d-force-graph. Fix: the new console caps the range presets at 150 hosts and uses instanced meshes; the backend is
  guarded by `test_large_workspace_regression.py`.

## 6. Known defects (status at audit time, then action)

| Defect | Status found | Action |
|---|---|---|
| Duplicate PENDING Shadow returns 200 with the existing action | already fixed by the viz merge (`de027c5`); test `test_duplicate_pending_shadow_proposal_returns_existing_proposal` | kept; covered |
| New Shadow on SHADOWED host → 409 `already_shadowed` | implemented in `containment._check_transition`; tests in `viz/tests` | kept; covered |
| Pillow missing from requirements | present (`graph/requirements.txt` Pillow 11.0.0); numpy via NIDS; **scipy missing** | scipy added (SSIM) |
| api.js helpers (mode, confirm token, channel feed, audit) | mode + confirm token present in WIP; feed/audit helpers missing | added |
| Restart permission mismatch | `auth.ROLE_PERMISSIONS`, `info_for()` and route all say admin-only; consistent at audit | covered by `test_only_admin_can_restart_replay` |
| Shadowed host selectable for direct containment | UI `availableHostActions` returns only `cut` for shadowed hosts; backend keeps legacy contain=cut | kept; tested |
| `reeval_result` route / `chain_ended_early` | route `/containment/reevaluations` exists; console never fetched it | wired into classic console |
| demo-6 pack scenarios differ from replay fixtures | **failing test** (`test_checked_in_demo_pack_matches_legacy_sources`) after the graph merge | pack rebuilt with `tools/datasets/build_pack.py --source demo-6 --force` |
| Flask-served `web_dist` stale | rebuilt at the end of every UI phase | done per phase |

## 7. Baseline measurements (commit 69556e4)

| Suite | Result | Time |
|---|---|---|
| pytest (repo root, `pytest.ini` paths) | 769 passed, 1 failed (`test_checked_in_demo_pack_matches_legacy_sources`), 1 skipped | 202 s |
| web `npm test` | 257 passed, 0 failed | 8 s (2.3 s test time) |
| `lead-core/backend/web_dist/assets` | 2 471 374 bytes total; largest `Scene3D-*.js` 820 997 B, `three.module-*.js` 586 410 B | — |

## 8. What replaced it (Phases 3–4)

`/app/console` is now the 3D cyber range (`web/src/areas/console/range/`). It sits inside the app shell and keeps the
replay console's layout, type and tokens: a top bar with THREAT LEVEL and SESSION CONTROL, the CONSOLE VIEW rail,
the map heading with ASSETS / ZONES / EVENTS totals, a right panel, and the EVENT TIMELINE. The replay console is
still there (now `/app/scenarios/replay`, **Scenarios → Replay**; see section 13). The What-if lab page and route were removed.

| Area | What the user can do | Backed by |
|---|---|---|
| Session control | pick a network (demo-6, office-40, enterprise-120, datacenter-150) and mode (sandbox, red, blue, auto), start, step one tick, run/pause at 1×/2×/4×, reset | `/api/x/range/session`, `/tick`, `/reset` |
| Network view | 3D districts per zone, instanced hosts, conduits; click, Shift+drag box select, right-click action ring (keys 1–9) | `/range/action`, `/range/confirm`, `/range/cancel` |
| Attack / defend tools | 9 attacker and 8 defender actions; contain, cut channel and isolate zone ask for confirmation with an expiring token | range engine rules (`addons/lab/range_engine.py`) |
| Forecast | violet fields and % labels for Precog's ranked next hosts, outcome when the next move lands | Precog's target choice model (`precog_engine/choice.py`) via `/range/forecasts` |
| Crypto Lab (own page, `/console/crypto`) | one message in six 3D steps, four ciphers compared, five attacks, file lock, passwords, signatures, inside AES | `/lab/crypto/*` (trace checked against the `cryptography` library on every request) |
| Stego Lab (own page, `/console/stego`) | hide a message or file in a picture or sound, before/after slider, magnifier, six detectors, seventeen kinds of damage | `/lab/stego/*` (row by row is the real `lsb.py`; "pairs" is DETECT's chi-square) |
| Results tab | crypto, stego, range Precog metrics, CSV / LaTeX export | `/results` |
| Audit | 3D audit ribbon, timeline chips, Verify chain | `/range/audit/verify` |
| Graphics inspector | quality presets, shading model, debug views (depth, normals, wireframe, LOD), live FPS / draw calls / triangles | engine stats |
| Fallbacks | Lite 2D map; software-renderer detection picks the low preset; auto-downgrade when frame time stays high | `engine/quality.js` |
| Guided demo, help, save/load | step-by-step guide, shortcut sheet, session file export and deterministic replay | `/range/export`, `/range/import` |

The landing page (`web/src/three/CityStage.jsx`, see `LANDING_DESIGN.md`) renders the same 3D city with the demo-6 network, driven by the
Golden Path steps and the real forecast numbers.

## 9. Verification (Phase 5)

| Check | Command | Result |
|---|---|---|
| Backend | `.venv\Scripts\python -m pytest` | 886 passed, 1 skipped (186 s, after the final bundle rebuild) |
| Contracts | `.venv\Scripts\python contracts\check_contracts.py` | 78 contracts OK |
| Web unit tests | `cd web; node scripts/run-tests.mjs` | 281 passed, 0 failed |
| Console e2e (headless, SwiftShader, with video) | `cd web; $env:RANGE_E2E_VIDEO='1'; node scripts/range-e2e.mjs` | 21/21 steps passed; 0 console errors, 0 page errors, 0 unexpected HTTP errors |
| Console perf (headless GPU) | `cd web; $env:RANGE_E2E_GPU='1'; $env:RANGE_E2E_PERF='1'; node scripts/range-e2e.mjs` | see §10 |
| Landing audit | `cd web; node scripts/landing-browser-audit.mjs` | 0 errors; no horizontal overflow or layout shift at 390, 820 and 1440 px; 76.8 KB gzip before the 3D chunk (budget 120 KB) |

The console e2e never moves the real mouse or takes over the screen: it runs Playwright Chromium headless against a
throwaway backend with its own SQLite file and data directory and a random admin password that is never printed. It
does not read `.env`. Its 21 steps are: login, boot, select-host, attack-initial-access, forecast-tab,
shadow-top-target, radial-menu, encrypted-c2-and-tamper, contain-confirm, camera-modes, graphics-inspector,
crypto-lab, stego-lab, results-export, audit-verify-and-timeline, save-load-reset, guided-demo, auto-adversary,
lite-2d, light-theme-and-help and high-quality. Each step saves a screenshot to `web/e2e-artifacts/screenshots/`.
The run fails on any console error, page error or unexpected HTTP error. Four steps also check the layout: nothing
in the top bar, rail, tool strip, right panel or timeline spills past its box, and the console ends inside the
window.

## 10. Performance (Phase 5)

Sandbox mode, seed 1337, auto-quality off, 1440×900, frame times sampled for 5 s after a 3 s settle. The raw numbers
are in `docs/audit/console-best/perf.json`.

**GPU** (headless Chromium, ANGLE D3D11, Intel Iris Xe integrated graphics; 60 FPS is the vsync cap):

| Network | Hosts | Low | Medium | High | Ultra | Draw calls (low → ultra) | Triangles (low → ultra) |
|---|---|---|---|---|---|---|---|
| office-40 | 40 | 60 FPS | 60 FPS | 60 FPS | 13 FPS | 62 → 874 | 50 k → 680 k |
| enterprise-120 | 120 | 60 FPS | 60 FPS | 53 FPS | 15 FPS | 70 → 994 | 133 k → 1.81 M |
| datacenter-150 | 150 | 60 FPS | 60 FPS | 60 FPS | 14 FPS | 68 → 964 | 165 k → 2.27 M |

**Software WebGL** (SwiftShader, no GPU; the worst case, used by the e2e):

| Network | Low FPS (p95 ms) | Medium FPS (p95 ms) |
|---|---|---|
| office-40 | 16.0 (117) | 8.1 (250) |
| enterprise-120 | 15.2 (150) | 8.2 (250) |
| datacenter-150 | 15.7 (167) | 7.6 (250) |

Draw calls and geometries barely grow with the host count (63 → 71 geometries from 40 to 150 hosts), because hosts
are instanced and merged per zone. Ultra adds SSAO, depth of field, TAA and reflections and is meant for discrete
GPUs: with auto-quality on (the default) the engine steps down from ultra when the frame time stays above budget.
On a software renderer the console starts on the low preset.

## 11. Final run, bundle and what is not verified

The final console e2e ran with video (`web/e2e-artifacts/video/range-e2e.webm`; `web/e2e-artifacts/` is ignored by git).
Its report and nine key screenshots are copied to `docs/audit/console-best/`. Commit hashes for each phase are in
`docs/BACKUP_COMMIT.md`.

Bugs the final runs found and fixed in Phase 5:
- Zoomed out, a click on a small host selected the district under it: the district label covered the host, and the
  ray could miss a host only a few pixels wide. Fixed with the screen-space pick fallback and read-only district
  labels below the district (see `docs/graphics_techniques.md` §10). The e2e now checks that the clicked host
  is the one selected.
- `engine.project()` reported points beside the canvas as visible. It now requires the point to be inside the
  canvas, and the e2e only clicks a host when the 3D canvas is the element under the pointer.

Hosted bundle (`lead-core/backend/web_dist/assets`, rebuilt with `deploy/build_web_bundle.py`): 4 195 037 bytes
(baseline 2 471 374). The largest files are `Scene3D-*.js` 815 294 B (replay console and network twin),
`three.module-*.js` 607 658 B, the live console `RangeApp-*.js` 388 670 B and the main `index-*.js` 221 835 B. The live
console and the landing city load three.js only when they open.

Not verified here:
- Discrete-GPU numbers. The GPU table above is an integrated Intel GPU.
- Touch input on a real phone or tablet. The layout was checked at 390 and 820 px in the landing audit, and the
  console has a stacked layout below 980 px, but the 3D gestures were only driven with a mouse in Playwright.
- Screen-reader output beyond the ARIA roles and the live region the e2e checks.
- Browsers other than Chromium.

## 12. App pass: every other page

After the console phases, every route of the app was opened in headless Chromium by
`web/scripts/browser-audit.mjs`. That is 34 pages, at 390×844, 820×1180 and 1440×900, in both the sample and the live
data mode. Each page gets axe, a horizontal-overflow check, 44 px touch targets on phones, the SIMULATION label, the
shared navigation and a minimum reading size. Results and every screenshot are in `docs/audit/app-pass/`.

Removed:
- **Ten unrouted copies in `web/src/areas/ops/`**: analytics, containment, forecast-detail, forecasts, host-detail,
  hosts, incident-detail, incidents, replay-studio and scenario-builder, plus the helper files only they used
  (`forecast-evidence.jsx`, `forecast-analytics.css`, `replay-studio.css`). No route imported them. The live pages
  are in `areas/precog`, `areas/twin`, `areas/incidents`, `areas/containment` and `areas/replay`, and
  `ops-pages.test.jsx` now tests those.
- **The topology explorer (`/console/topology`)**: it duplicated the network digital twin, which also has overlays,
  camera presets, time travel and route tracing. The old address now redirects to `/twin`, and the guided tour and
  Help link point there. The What-if lab was removed earlier (`/lab` redirects to the live console).

Kept and joined up: the phone app (`/mobile`) now runs full screen with its own tab bar and a "Desktop" link back,
instead of a phone frame inside the desktop shell. It is listed in the sidebar and the command palette.

Fixed, by page:
| Page | Problem found | Fix |
|---|---|---|
| Shell top bar, 768–1023 px | "Workspace" breadcrumb and "DATASET" label drawn over each other | breadcrumb prefix, button words and dataset label hidden on tablets (accessible names kept) |
| Host detail | "View in network twin" was an empty blue button (accent text on accent background); history card had no padding; 8–9 px labels | link colour rule no longer applies to the filled link; card padding; labels 10–13 px |
| Forecast detail | formula printed twice, the second a hard-coded Markov form that is wrong for the blended model | only the backend's formula is shown (generic form only as a fallback) |
| Forecasts | 9–10 px rows | 11–13 px |
| Run report, run comparison | session metrics shown as raw JSON | metric cards, calibration table and a two-run metric table that marks changed values |
| Replay console | scenario name cut to "GOLDEN-PAT" | wider select |
| Alerts | "All severities" and the technique placeholder truncated | filter fields at least 160 px |
| System health | the crypto, stego and range engines were missing (they register outside the add-on loader) | `/api/x/system` reports `labs` from a real import check of each engine and the role code it calls (contract updated); new "Lab engines" panel |
| Live console | every first visit logged a 404 (no session yet) | `GET /api/x/range/session?optional=1` answers `{"active": false}`; the 404 stays for plain reads |
| Live console, ≤ 1240 px | control rail scrolled sideways with a hidden scrollbar, so controls sat off screen | rail wraps; on phones the camera modes keep natural width; map heading no longer offset for the desktop tool strip; new `responsive` e2e step checks 820 and 390 px |
| Live console | session dialog copy 13 px; presets in a 3-column grid that left orphans | 14 px; 2×2 grid (4 across from 1180 px, 1 column on phones) |
| Dataset comparison, phone | table needed a sideways scroll that a keyboard could not reach | three columns fit at 390 px; table is focusable |
| Phone app | alert buttons' accessible name did not contain their visible text (axe `label-content-name-mismatch`); header title wrapped | name is the visible text; theme button icon-only below 480 px |
| Help, About | described the old console | live console keys, range/crypto/stego glossary, About covers the range and labs |
| Landing | "Start Golden Path in SOC" opened the 3D range, where the scripted replay does not play | opens the replay console |

## 13. Page cleanup (December 2026)

The sidebar went from 18 entries to **eight pages, plus Settings and Help**. One file, `web/src/shared/pages.js`, now
holds every page, its tabs and its address; the sidebar, tabs, phone menu, Ctrl K search and headings all read it.

| Page | Tabs | What moved in |
|---|---|---|
| Live console | Crypto Lab and Stego Lab below it | |
| Scenarios | Library, Replay | Replay console, Replay studio |
| Incidents | Cases, Alerts, Responses | Alerts, Response governance |
| Hosts | All hosts, Paths | route tracing and "cut a link" from the network twin |
| Forecast model | Forecasts, How good is it?, Data | Forecasts, Analytics, Datasets |
| Reports | Sessions, Runs | Run history and run comparison |
| Audit log, Phone app | | |
| Settings | Preferences, System | System health |
| Help | Guide, About | About |

Removed: **Network twin** (an older version of the 3D console), **Dataset upload** (the API stays, see
`DATASET_UPLOADS.md`) and **Dataset compare**. Every old address still opens the page that replaced it and keeps its
query. The replay now shows the same 3D scene as the live console, so the old scene files and the packages
`3d-force-graph` and `three-spritetext` are gone.

`web/scripts/pages-e2e.mjs` replaces `browser-audit.mjs`, `d6-scale-audit.mjs`, `d7-datasets-browser-audit.mjs` and
`d8-upload-browser-audit.mjs`. It checks 27 addresses in four sizes and both themes (name, SIMULATION label, sideways
scrolling, 12 px text, axe), all old addresses, and eleven tasks a user does on these pages.
