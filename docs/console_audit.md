# Console audit (Phase 1)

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
