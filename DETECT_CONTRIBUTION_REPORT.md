# PRECOG DETECT Contribution Report

**Project:** PRECOG university project  
**Assigned module:** DETECT  
**Review basis:** Current working-tree diff in `C:\Users\NEHA\Documents\precog-platform`  
**Scope:** 12 modified files across DETECT, GRAPH, and LEAD-CORE. This report records the working-tree contribution under review; it does not infer authorship from Git history.

## 1. Project and module overview

PRECOG is a simulated security operations platform. DETECT processes security events, maps activity to ATT&CK techniques, emits alerts into the shared world state, and writes/verifies an audit chain. This contribution adds channel-event detection coverage and makes exfiltration alerts more useful to read. GRAPH supplies the replay’s simulated channel traffic and decoy payloads; LEAD-CORE connects the detector outputs to HTTP integration and the golden-path rehearsal.

The distinction matters: the current patch changes DETECT production logic in one file and adds DETECT tests in four files. The calibration implementation, core PoV detector, Shannon entropy function, and audit hash-chain implementation described below already exist in unchanged DETECT source; the contribution extends their channel-event explanation behavior and tests their integration.

## 2. Responsibilities represented in this patch

- Add clear, byte-length-aware T1048 alert explanations while retaining the existing entropy classification threshold and source priority.
- Exercise the DETECT channel-event path for steganography and high-entropy exfiltration, including malformed, empty, short, and conflicting input cases.
- Expand tests for audit-chain tampering and the authenticated verification endpoint.
- Validate reproducibility and structure of the offline steganography calibration report.
- Connect the real decoy channel payloads to DETECT in the 11-event Shadow/Cut replay.
- Ensure the golden-path checklist verifies detector alerts linked to channel event IDs produced after that replay starts.

## 3. Complete modified-file inventory

`git status --short` reports exactly these 12 modified files. `git diff --stat` reports **415 insertions and 29 deletions**. The report file being created by this documentation task is separate and untracked until Git includes untracked paths in status.

### A. DETECT module files (5)

#### `detect/detect_events/events.py`

**Before:** `EventProcessor.process_channel_event()` already checked PNG-like inputs for LSB steganography and evaluated exfiltration entropy, but the T1048 explanation reported a numerical entropy value without a payload-size display policy. It already preferred record-provided entropy, then payload bytes, then an available file, then fallback text.

**Changed:** Adds `MIN_ENTROPY_DISPLAY_BYTES = 1024`, documents the PoV heuristic in the channel path, and separates `classification_entropy` from `display_entropy` and `payload_size`. For payloads at least 1024 bytes, the explanation includes measured Shannon entropy, byte count, and the alert threshold. For shorter payloads it reports a high-entropy indicator and byte count, omitting the numerical entropy. If byte length is unavailable, the explanation says so. Explicit empty byte payloads are authoritative and set classification entropy to zero, preventing fallback to metadata, file, or text.

**Why / contribution:** Makes T1048 explanations less likely to imply unsupported measurement precision on small samples, while preserving classification semantics. The 1024-byte value is an explanation-display cutoff, not a minimum detection size. The configured high-entropy threshold remains **7.0 bits/byte**.

**Important logic:** `EventProcessor.process_channel_event()`; `MIN_ENTROPY_DISPLAY_BYTES`; existing helper `_channel_alert()` creates the alert after a detector match. No detector threshold is changed.

#### `detect/tests/test_detect_audit.py`

**Before:** Covered audit record creation, verification, and existing malformed/tamper behavior.

**Changed:** Adds `test_verify_detects_inserted_and_deleted_entries_with_first_broken_index()`. It builds a valid three-entry chain, then checks a self-consistent inserted entry breaks the displaced next link at index 2, deleting a middle entry breaks at index 1, and deleting the first entry breaks at index 0.

**Why / contribution:** Verifies that audit verification detects chain structure changes and reports the first invalid index.

#### `detect/tests/test_detect_register.py`

**Before:** Covered the registered `events` hook, channel processing, and audit verification delegation.

**Changed:** Adds `test_audit_verify_http_route_reports_untouched_edited_inserted_and_deleted()`. It checks unauthenticated access returns 401, then checks the authenticated `/api/x/audit/verify` response for an untouched chain and edited, inserted, and deleted entries.

**Why / contribution:** Exercises the existing verification API boundary as well as the audit implementation. This patch adds tests; it does not add the route implementation.

#### `detect/tests/test_detect_stego.py`

**Before:** Covered detection of embedded LSB content, clean images, high-entropy exfiltration, malformed input, and duplicate-event suppression.

**Changed:** Adds explanation assertions and cases for empty payload precedence; short payloads; exact 1024-byte and larger payload display; bytes, files, and UTF-8 text; record entropy conflicting with measured payload entropy; and the 1023/1024-byte display boundary.

**Why / contribution:** Guards the intended distinction between classification and explanation. Record entropy remains the classification source when valid, even if the actual payload measurement differs; in that case the explanation reflects the measured payload and labels the threshold as an alert threshold.

#### `detect/tests/test_detect_tools.py`

**Before:** Checked that a small offline steganography experiment ran and returned detection-rate keys and a bounded false-positive rate.

**Changed:** Checks experiment metadata, sample totals, per-rate results, detector configuration, documented synthetic-data limitations, and deterministic equality across two seeded runs after omitting the generated timestamp. Adds optional structure checks for `results/stego_report.json` when that artifact exists.

**Why / contribution:** Validates report meaning and reproducibility rather than only the presence of a few fields. The experiment tool itself was not modified in this patch.

### B. Shared GRAPH integration files (3)

#### `graph/graph_channel/decoy.py`

**Before:** The decoy exposed simulated share files including the payroll honeytoken image and an LSB-embedded org-chart image.

**Changed:** Adds `HIGH_ENTROPY_DUMP = bytes(range(256)) * 16` and serves it as `/srv/share/hr/telemetry.bin`.

**Why / contribution:** Supplies a deterministic 4096-byte binary payload containing each byte value equally often (8.0000 bits/byte) so the replay can exercise actual T1048 detection through channel exfiltration.

#### `graph/graph_replay/scenarios/golden-path-shadow.json`

**Before:** The 11-event replay had a scripted T1048 technique event in sequence 8, independent of any payload being inspected by DETECT.

**Changed:** Replaces that scripted event with `channel_command: download telemetry.bin` and updates the description. The replay remains 11 events, with the same two decision points.

**Why / contribution:** Makes the T1048 signal arise from a real simulated channel download and detector processing rather than a pre-authored technique alert.

#### `graph/tests/test_graph_replay_shadow.py`

**Before:** Expected five channel commands, three commands after Shadow, and only payroll/org-chart exfil files.

**Changed:** Expects the telemetry download, six total channel-command feed records, four commands after Shadow, and all three files as exfil. It asserts sequence 8 is the telemetry download and the scenario has no scripted T1048 technique event.

**Why / contribution:** Keeps replay behavior and engagement telemetry assertions aligned with the new real-payload integration.

### C. Shared LEAD-CORE integration files (4)

#### `lead-core/integration/golden_path.py`

**Before:** The golden-path script verified Shadow/Cut state, containment, session engagement, and audit integrity, but its persisted detector checks searched the latest 50 alerts by technique and source only. An alert from an earlier run could satisfy those checks.

**Changed:** Captures `/api/x/channel/feed` `last_id` immediately before starting the replay. After the replay it fetches events after that cursor, validates nonempty, unique `event_id` values in the observed `ch-<digits>` format, and builds the current-run ID set. Each T1027.003 and T1048 check now requires `source == "nids_detector"` and an alert explanation containing the exact `channel event <event_id>` reference for one of those new IDs. Missing cursor or missing/incomplete feed IDs make the checklist checks fail with a clear detail. Existing checklist labels and audit verification remain.

**Why / contribution:** Prevents prior replay alerts from satisfying the current replay’s detector checks. The actual available correlation fields are channel-feed `event_id` and detector alert `explanation`; the alert object does not expose a separate channel-event ID field.

#### `lead-core/integration/tests/test_channel_routes.py`

**Before:** Exercised the decoy org-chart download, T1027.003 detection, and audit verification with one audit entry.

**Changed:** Downloads `telemetry.bin`, verifies the reply contains data, checks a T1048 alert with source `nids_detector` and the 8.0000-bit/byte explanation, and expects two audit entries.

**Why / contribution:** Confirms the real route/channel payload can reach DETECT and create a persisted alert plus audit record.

#### `lead-core/integration/tests/test_e2e_shadow_cut.py`

**Before:** Verified the real HTTP replay’s containment, channel Cut, blocked post-Cut attempt, session engagement, and audit chain.

**Changed:** Also checks that persisted alerts include T1027.003 and T1048 from `nids_detector`, that there is no non-detector T1048 alert, and that the channel feed records `telemetry.bin` exfil.

**Why / contribution:** Validates detector participation in the end-to-end Shadow/Cut flow. This test checks presence and source; the run-specific event-ID freshness correlation is performed by the golden-path script.

#### `lead-core/integration/tests/test_golden_path_e2e.py`

**Before:** Ran the CLI rehearsal using `--no-shadow`, so the new detector and audit checklist checks were not exercised.

**Changed:** Runs the script with Shadow enabled and asserts PASS output for persisted T1027.003, persisted T1048, and audit-chain verification.

**Why / contribution:** Makes the HTTP-level rehearsal test cover the actual Shadow/Cut integration and the detector checklist.

### D. Other modified files

None.

## 4. DETECT implementation details

### T1027.003 steganography detection

`detect/detect_events/stego.py` contains the existing `detect_lsb_chi_square()` implementation. It accepts PNG bytes, raw bytes, or a file path. PNG inputs are identified by PNG magic and decoded through Pillow; invalid, unreadable, empty, or oversized images safely produce a non-suspicious result. Images over `MAX_PIXELS = 16_000_000` are rejected. The RGB carrier bytes are analyzed; alpha bytes are excluded.

The statistical method is Pairs-of-Values (PoV) chi-square. For each adjacent pair of byte values `(2k, 2k+1)`, the implementation accumulates observed counts and computes a chi-square statistic from their difference, with the expected equal split within each active pair. It derives a p-value using `_chi2_sf()`. Prefix windows at 10%, 25%, 50%, and 100% are checked (where windows are at least 64 bytes); the maximum p-value is selected so a sequential embedded prefix is not diluted by the untouched tail. The default p-value threshold is 0.5 and the minimum active pair count is 4. A score at or above the threshold is flagged as suspicious.

This is a heuristic indicator, not proof of steganography. In `EventProcessor.process_channel_event()`, PNG inputs are run through the test; suspicious PNG results create a T1027.003 `Steganography` alert. Clean PNG images do not fall through into the T1048 classification path. A PNG-looking filename containing non-PNG random bytes is treated as raw bytes rather than mislabeled as a PNG stego result.

### Shannon entropy and T1048

The existing `shannon_entropy()` in `stego.py` computes `-sum(p * log2(p))` over byte frequencies and returns bits per byte in the 0–8 range, rounded to four decimals. It accepts bytes-like values or file paths and safely returns 0.0 for empty, missing, unreadable, or unsupported inputs.

For `kind == "exfil"`, `EventProcessor.process_channel_event()` uses a finite, non-boolean numeric `record["entropy"]` first, then supplied bytes, then an available file, then UTF-8 encoded event text as the existing source priority. T1048 is classified when the chosen classification entropy is at least `high_entropy_threshold`, default 7.0. The threshold was not changed.

The added 1024-byte rule controls what the explanation displays, not whether the event is eligible for classification. Below 1024 bytes, a qualifying event still produces a T1048 alert, but the explanation omits a numeric entropy figure and states the payload byte length. At 1024 bytes or above, it displays measured payload entropy and size. If byte length is unavailable, the explanation says that. When record entropy classifies an event but a payload’s measured entropy differs, the displayed measurement is the payload measurement, while the explanation calls the configured value the alert threshold.

Edge cases covered by the new tests include explicit empty bytes suppressing all fallback sources, exact 1024-byte boundary behavior, 1023-byte payload behavior, memoryview/bytearray inputs, file and UTF-8 text sources, malformed/missing event fields, deduplication, and conflicting metadata/payload entropy.

### Alert construction and persistence

`EventProcessor._channel_alert()` constructs security-event dictionaries with the detector-generated event ID, timestamp, host, severity HIGH, risk score, explanation, technique ID/name, and `source: "nids_detector"`. T1027.003 and T1048 use the same detector source. Channel events are deduplicated by `(channel event_id, technique_id)`.

`EventProcessor._finish()` validates the security-event contract, passes the alert to `world.add_alert()`, and writes a `detection` audit entry through `AuditLog.record()`. Persisted alert objects therefore carry their own detector `event_id`; their explanation includes the source channel event ID used by the golden-path correlation.

### Audit hash chain and verification

`detect/detect_events/audit.py` is unchanged by this patch. Each entry hashes the canonical JSON representation of `ts`, `type`, `ref_id`, `summary`, and `prev_hash`, serialized with sorted keys and compact separators. `compute_entry_hash()` calculates SHA-256 over the previous hash followed by that canonical representation. The first entry links to `GENESIS`; later entries link to the preceding entry’s hash. `scrub()` removes recognizable credentials, bearer tokens, long hex strings, private-key blocks, and email addresses from summaries.

`AuditLog.verify()` walks the complete JSONL chain, checking structure, required types/fields, contracts when configured, the previous-hash link, and each computed hash. It returns `{ok, broken_index, entries}` and identifies the first invalid entry. The patch expands tests for inserted/deleted entries and the existing authenticated `/api/x/audit/verify` route; it does not change hash generation or verification implementation.

### Calibration and report validation

`detect/tools/run_stego_experiment.py` is unchanged. Its `run_experiment()` creates seeded synthetic RGB/RGBA PNG covers, embeds pseudo-random payloads using GRAPH’s `graph_channel.lsb.embed()` at 10%, 25%, 50%, and 100% rates, and measures clean-image false positives and per-rate detections using DETECT’s PoV detector. Its report records sample totals, means/medians, detector threshold/min-pairs/prefix windows, seed, and explicit notes that results use synthetic data and are heuristic rather than proof. The CLI writes JSON when run.

The modified test checks the small deterministic experiment’s structure and repeated seeded output, ignoring only the timestamp; it optionally validates the shipped 200-clean-image report (1000 total samples). It does not claim calibration on live traffic or photographic datasets.

## 5. GRAPH and LEAD-CORE execution flow

1. GRAPH’s `Decoy` serves the invented `org-chart.png` image with hidden LSB content and `telemetry.bin`, a deterministic 4096-byte high-entropy file.
2. During channel exchange, `graph/graph_channel/tap.py` decrypts protocol frames, decodes the base64 file data into payload bytes, labels the event `exfil`, and records channel metadata including `event_id`, `session_id`, file name, and entropy. The `Tap` calls its `event_handler(event, payload)` with the actual payload bytes.
3. `graph/graph_channel/__init__.py` wires that handler to `ctx.hooks.get("events").process_channel_event`, which is DETECT’s registered `EventProcessor` hook.
4. The `org-chart.png` bytes go through `detect_lsb_chi_square()` and generate a T1027.003 alert. The `telemetry.bin` bytes have entropy 8.0000 bits/byte and generate a T1048 alert.
5. `_finish()` adds each alert to shared world state and writes its detection audit entry.
6. The revised `golden-path-shadow` scenario remains 11 replay events: compromise, channel open, real-route listing/read, Shadow decision, decoy listing, payroll download, stego image download, telemetry download, a move attempt while shadowed, Cut decision, and a move attempt after Cut. The first move is redirected during Shadow; after Cut, the host is contained and the next move is blocked.
7. `lead-core/integration/golden_path.py` snapshots the channel-feed cursor before replay and validates event IDs in feed records returned after that cursor. It correlates those channel IDs with the `channel event <id>` reference in the alert explanation, and also requires the alert source to be `nids_detector`. Older alerts cannot satisfy the check unless their explanation references an ID produced after the captured cursor.
8. The same rehearsal continues to query `/api/x/audit/verify` and report `audit chain verifies` through the existing checklist mechanism.

## 6. Tests and recorded results

Results below are from the current conversation’s test runs. The DETECT suite and two integration tests were run during the prior validation; the golden-path test was run both before and after the freshness fix. They were not rerun as part of this documentation task.

| Command | Result | Coverage |
|---|---:|---|
| `python -m pytest -p no:cacheprovider detect/tests` | **103 passed in 8.22s** (previously reported) | Full DETECT test suite, including channel processing, entropy display/classification, audit tampering/API, and experiment report checks. |
| `python -m pytest -p no:cacheprovider lead-core/integration/tests/test_channel_routes.py::test_decoy_stego_exfil_reaches_detect_and_audit` | **1 passed in 9.53s** (previously reported) | Channel route sends stego and telemetry files through the decoy; verifies T1027.003/T1048 detector behavior and two audit entries. |
| `python -m pytest -p no:cacheprovider lead-core/integration/tests/test_e2e_shadow_cut.py::test_shadow_then_cut_through_real_http_routes` | **1 passed in 9.58s** (previously reported) | Real HTTP Shadow/Cut replay, detector alerts, telemetry exfil, containment, engagement, and audit verification. |
| `python -m pytest -p no:cacheprovider lead-core/integration/tests/test_golden_path_e2e.py::test_golden_path_script_runs_over_http_and_reports_checklist` | **1 passed in 14.27s** after the freshness fix (also previously passed in 14.22s before it) | Script runs over HTTP with Shadow; verifies T1027.003, T1048, and audit checklist output. |
| `git diff --check` | **Passed; no whitespace errors** (previously reported after the freshness fix) | Patch whitespace validation. Git emitted existing CRLF-to-LF warnings for four Detect files. |

The three integration test runs emitted two Scapy/cryptography TripleDES deprecation warnings each. No test failures were reported. No tests were run specifically for this report creation.

## 7. Final status and handoff

- Current source/test working-tree patch: 12 modified files, split into 5 DETECT, 3 GRAPH, and 4 LEAD-CORE files; no other modified paths were present at inventory time.
- Documentation task adds only `DETECT_CONTRIBUTION_REPORT.md`.
- DETECT’s production threshold remains 7.0 bits/byte; the 1024-byte setting affects numeric explanation display only.
- The detector methods and audit chain are heuristic detection and integrity mechanisms respectively; the calibration data is synthetic and should be presented with that limitation.
- Shared GRAPH and LEAD-CORE changes should receive their module owners’ review. The focused tests passed, including the golden-path freshness fix test. No code changes outside this report and the already-modified golden-path script were made during report generation.

## 8. Concise team-lead message

> I completed the DETECT channel-integration work for PRECOG. DETECT now reports T1048 entropy with payload-size-aware explanations while retaining the 7.0 bits/byte classification threshold, and its tests cover short/empty payloads, source precedence, stego detection, audit-chain tampering, and calibration-report reproducibility. The shared GRAPH replay now downloads a deterministic high-entropy `telemetry.bin` file, so the 11-event Shadow/Cut flow produces T1027.003 and T1048 through actual channel payload inspection. The golden-path checklist correlates both detector alerts to channel event IDs created during the current replay and still verifies the audit chain. Recorded validation: DETECT 103 passed; channel integration 1 passed; real HTTP Shadow/Cut 1 passed; golden-path integration 1 passed after the freshness fix; `git diff --check` clean. Shared GRAPH and LEAD-CORE changes are ready for their owners’ review.
