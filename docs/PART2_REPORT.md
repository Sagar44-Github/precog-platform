# Part 2 report: LEAD-CORE on `lead-core-merge` (2026-12-19)

Branch `lead-core-merge`, created from `lead-core-work` at `7261902` (Part 1 + the 3D console UX pass). Restore tag
`backup-before-teammate-merge-2026-12-19` = `7261902`. `integration-final` untouched at `460c10c`. Nothing was merged
to `main`. Every step, its decisions and its test numbers are in `docs/INTEGRATION_LOG.md` under "Part 2 checkpoints".

## Checkpoint hashes

| Step | What | Commit(s) |
| --- | --- | --- |
| A1 | Merge `origin/graph` (no conflicts); pack test reads the source scenario | `1ed17ff`, `90575f4` |
| A2 | Merge `origin/detect` (DETECT tip `202349f`, no conflicts); rebuild `packs/demo-6` | `91158a6`, `3bcaabe` |
| A3 | Merge `origin/viz` (Pillow==11.0.0) | `ef96790` |
| A log | Merge decisions | `0c668ce` |
| B | Real tap fields everywhere, REAL/DECOY badges, live tap fields in the Labs, no raw key anywhere | `1ed1370` (log `ab9f8a3`) |
| C | Containment: awaited cancel, one `CONTAINMENT_CONFIRM_SECONDS` with absolute `expires_at` + `server_time`, global pending lock, Contain on shadowed refused | `82b852a` (log `cf48448`) |
| D | Release bundle rebuilt (124 files) and release check | `d72cb6a` (log `fc242bc`) |
| E | Headless end-to-end: 7-step demo, every range action, tours, labs, stale banners; 5-run rehearsal | `416c35c` (log `d04d41b`) |
| F | Performance on 4 presets, bundle size, 5-minute demo script, endpoint list, contracts, honest limits | `08bc9d3` (log `5b17f0c`) |
| G | This report | the commit that adds this file |

## What passed (last runs, on `lead-core-merge`)

| Suite | Result |
| --- | --- |
| `pytest` (whole repo) | 931 passed, 1 skipped, 0 failed |
| `contracts/check_contracts.py` | 78 contracts OK |
| `npm test` (web) | 1 + 348 passed, 0 failed |
| `scripts/demo-e2e.mjs` (dark + light, fresh DATA_MODE=live server) | 83/83 |
| `scripts/actions-e2e.mjs` (9 attacker + 8 defender actions, both themes) | 43/43 |
| `scripts/range-e2e.mjs` (3D range incl. Crypto Lab Decrypt/tamper, Stego Lab Extract/wrong key) | 22/22 |
| `scripts/tours-e2e.mjs` (all 5 tours, both themes, Skip and Esc) | 32/32 |
| `scripts/ux-e2e.mjs` (camera pan, arrange, labels, Simple/Advanced) | 48/48 |
| `scripts/containment-e2e.mjs` (step C, `CONTAINMENT_CONFIRM_SECONDS=30`) | 17/17, twice |
| `scripts/release-check.mjs` (hosted bundle, both themes) | 16/16 |
| Console errors in every browser run | 0 (the stale-banner checks cut the connection on purpose; those network errors are filtered) |

Screenshots and videos: `web/e2e-artifacts/` (gitignored): `demo/` (+ `demo/videos/`), `actions/`, `tours/`, `ux/`,
`screenshots/` and `video/` (range-e2e), `perf/`, `rehearsal/`.

## Golden-path rehearsal (5 consecutive runs)

`node web/scripts/golden-rehearsal.mjs` starts a fresh backend with `DATA_MODE=live`, a temporary SQLite database,
a temporary data folder (so the audit log is temporary too), a random admin password and port 55270, then runs
`lead-core/integration/golden_path.py --repeat 5` against it. Log: `web/e2e-artifacts/rehearsal/golden_path-runs.log`.

| Run | Result | event → visible (ms) | compromise → forecast (ms) | Shadow confirm → state (ms) | Cut confirm → state (ms) |
| --- | --- | --- | --- | --- | --- |
| 1 | PASS (35/35 checks) | 25.5 | 0.0 | 47.4 | 91.8 |
| 2 | PASS (35/35) | 34.4 | 0.0 | 63.2 | 80.6 |
| 3 | PASS (35/35) | 48.1 | 0.0 | 63.4 | 87.4 |
| 4 | PASS (35/35) | 33.8 | 0.0 | 63.8 | 72.3 |
| 5 | PASS (35/35) | 49.0 | 0.0 | 64.3 | 113.1 |

"consecutive successes: 5 of 5". This was the second clean 5-run set; the first (same result) ran before the runner
was saved in the repo. Budget per latency: 3,000 ms. Before the step E fix, runs 2–5 failed the two "persisted
detector alert" checks because the script used the previous run's channel cursor (decision 3 under step E).

## Commands to run everything

From the repository root, in PowerShell, with the virtual environment already created (`.venv`) and `web/` installed
(`npm ci`):

```powershell
.venv\Scripts\python.exe -m pytest -q
```

```powershell
.venv\Scripts\python.exe contracts\check_contracts.py
```

```powershell
cd web; npm test; npm run build; cd ..
```

```powershell
.venv\Scripts\python.exe deploy\build_web_bundle.py
```

Headless end-to-end runs (each starts its own throwaway backend on its own port; run `npm run build` first):

```powershell
cd web; npm run e2e:demo; npm run e2e:actions; npm run e2e:containment; npm run e2e:rehearsal; cd ..
```

```powershell
cd web; node scripts/range-e2e.mjs; node scripts/tours-e2e.mjs; node scripts/ux-e2e.mjs; npm run release:check; npm run perf:presets; cd ..
```

Run the app for a live demo, then the 5-minute script in `docs/crypto_stego_demo_script.md`:

```powershell
$env:DATA_MODE = 'live'; .venv\Scripts\python.exe lead-core\backend\run_app.py
```

Rehearse against an already running server (set `ADMIN_PASSWORD` in that shell first):

```powershell
.venv\Scripts\python.exe lead-core\integration\golden_path.py --base http://127.0.0.1:5000 --repeat 5
```

## Not verified, or verified only in part

- **Your own backend on port 5000 still runs the code it started with.** It was not restarted or touched. Restart it
  to get the Part 2 backend changes (live engagement numbers, `expires_at`/`server_time`, the DETECT audit path).
- **Real phone.** The phone app's countdown, cancel and lock are covered by unit tests and the web runs, not on a
  physical device. Push notifications were off (`PUSH_WATCHER=0`) in every run.
- **Other browsers and GPUs.** Every browser run used Playwright's headless Chromium. Frame rates were measured on
  this laptop's integrated Intel Iris Xe only. Medium is held at the 60 Hz `requestAnimationFrame` cap, so its
  headroom above 60 FPS is unknown.
- **Videos.** They were recorded; I reviewed the runs through the screenshots and the checks, not by watching the
  videos.
- **range-e2e under load.** Run next to two other suites, it once missed the 20 s "load session" toast. Run on its
  own it passes 22/22. This looks like load, not a bug, but I did not prove that.
- **Tour steps on the Replay console (fixed after G).** These steps used to show their popover centred with no
  highlight unless a channel replay was running: the feed sat in a folded section below the window. The tour now
  ignores folded content, scrolls a real target into view, and otherwise highlights the replay's Start control
  (or the whole replay bar while another replay is busy) with a note saying to start golden-path-shadow. It does
  not start a replay by itself, because that would reset the shared world. tours-e2e checks it in both themes.
- **Honeytoken limit.** "Survives lossless PNG, not JPEG" was checked at JPEG quality 95 and 75 with the real code,
  not at every quality or with other lossy formats.
- **Teammates' code.** GRAPH, DETECT and VIZ are covered as far as the suites above go. I changed DETECT in two
  places (step B entropy guard, step E audit path) and VIZ in step C; nothing in `lead-core/backend/nids/`.

## Not done here

- Step H (branch clean-up) comes after this report, as asked.
- `main` was not touched; `lead-core-merge` is pushed with `git push -u origin lead-core-merge`.
