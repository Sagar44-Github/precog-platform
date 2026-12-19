# Part 1 report: LEAD-CORE (2026-12-19)

Branch: `lead-core-work` (from `integration-final` at `460c10c`, tag `integration-base-2026-12-19`).
Nothing is merged to `main`, and nothing was pushed to `integration-final` after Step 0.
Everything is a labelled simulation: the only sockets are the demo channel's loopback connection.

## What was built

| Step | What | Commit |
|---|---|---|
| 0 | `console-best` committed and pushed with tag `backup-console-best-2026-12-19` (`1fbc4cb`). `integration-final` created; the merge of `origin/backup/pre-console-best` was a no-op (console-best already contained it). Hosted bundle rebuilt; `docs/INTEGRATION_LOG.md`. Tag `integration-base-2026-12-19`. | `460c10c` |
| 1 | `docs/crypto_stego_audit.md`: what the code really does (X25519, HKDF-SHA256, AES-256-GCM nonce and AAD, tap, Ed25519 confirmations, audit hash chain, LSB, HMAC honeytoken, chi-square direction). Corrected one point: the honeytoken is in `payroll.png`; `org-chart.png` carries the plain hidden note DETECT should flag. | `cba1cf7` |
| 2 | Optional tap fields in the `channel_event` contract (`route` also accepts `REAL`/`DECOY`). Endpoints `GET /channel/trace/<id>`, `POST /channel/tamper`, `POST /channel/honeytoken/trace`. The channel hook keeps the last 512 wire frames and the downloaded files of the current session (`graph_channel/__init__.py`; `tap.py` untouched). Entropy only for at least 1 KB, otherwise length and log2(length). | `b675182` |
| 3 | Console channel feed (`/app/console-classic`): handshake panel with the forensic note, "Inspect encrypted packet" (nonce, AAD, ciphertext, tag, length beside the tap-decrypted plaintext, REAL/DECOY badge), tamper with bit-difference heatmap, Honeytoken trace with KaTeX MSE/PSNR/SSIM/chi-square and the chi-square direction. The inspected packet flies along its 3D link (to the decoy mirror once shadowed). Outcome card shows the re-evaluation summary next to `chain_ended_early`. The API refuses `contain` on a shadowed host (409 `shadowed`); the UI already offered only Cut. | `2494df1` |
| 4 | Security checks panel (console Reports view): replayed confirmation refused with HTTP 401; audit tamper on a temporary copy (red, first broken index) with the real log green and its SHA-256 unchanged. | `16e42a6` |
| 5 | Results export (JSON/CSV/LaTeX) adds replay calibration bins, replay containment outcomes, channel tamper rejections and security-check results. Test that `/channel/feed?since=N` agrees with `/state`. API helper test. Restart permission: code and auth config already agreed (admin only); the 409 `replay_busy` reply told analysts to "use restart" and the master document showed the route as analyst, both fixed. Pillow pinned in `lead-core/backend/requirements.txt`. | `69af59e` |
| 6 | `docs/LAB_API.md` endpoint list and `contracts/README.md` updated; hosted `web_dist` rebuilt from this branch; this report. | see `INTEGRATION_LOG.md` |

Already in place before this part and kept: shadowed host as a translucent wireframe with a dashed ring, an
orbit and a "Shadowed" label; live engagement timer; final `cut` event; SIMULATION badge; `/app/console-classic`.

## Tests (last run on `lead-core-work`)

| Suite | Result |
|---|---|
| pytest | 902 passed, 1 skipped (baseline 886) |
| `contracts/check_contracts.py` | 78 contracts OK |
| `npm test` (web) | 1 + 291 passed (baseline 280) |
| `npm run build` | built, no errors |

New tests: `test_channel_inspect.py` (trace, null tap fields, entropy rule, tamper, honeytoken, shadowed contain
refused, feed vs state), `test_security_checks.py` (replay 401 through the signer and the real confirm route,
audit copy, results rows), a role test for the busy-replay message, `ChannelInspector.test.jsx`,
`SecurityChecks.test.jsx` and an `api.js` helper test.

Not checked in a real browser in this part: the new panels are covered by server-rendered component tests and
API tests, not by a Playwright run.

## Waiting for teammates

| Owner | Item | What the UI does until then |
|---|---|---|
| GRAPH | `tap.py` fields `cipher_suite`, `key_fingerprint`, `nonce_hex`, `aad`, `cipher_preview`, `ciphertext_length` | The handshake panel and the "Tap event fields" list say "data not available yet". The wire frame values beside them come from the captured frame and are labelled as such. |
| GRAPH | `packs/demo-6` golden-path-shadow 11-event sync and manifest hashes | The workspace replay's shadowed forecast hit does not resolve yet. |
| DETECT | T1027.003 / T1048 on the 11-event replay, `results/stego_report.json`, entropy and chi-square in alert text | Results export shows whatever the detection report holds. |
| VIZ | Duplicate-Shadow (200 with the existing action; 409 `already_shadowed`), Pillow in `viz/requirements.txt` | LEAD-CORE pins Pillow itself; contain-on-shadowed is refused in the LEAD-CORE route. |

When the GRAPH branch lands, check that its events validate against the extended `channel_event` contract
(`world.add_channel_event` rejects unknown fields).
