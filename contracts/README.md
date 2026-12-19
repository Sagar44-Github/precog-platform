# contracts/

The agreed shape of every piece of data that passes between roles.
Each role builds and tests against these files, so nobody waits for anybody.

- `schemas/NAME.schema.json` — the rules (JSON Schema)
- `samples/NAME.sample.json` — a valid example that follows the rules

## Rules

1. **Only LEAD-CORE changes this folder.** Need a change? Tell LEAD-CORE what and why.
2. A sample must always follow its schema. Run `pytest` to check (the tests do it for you).
3. No unknown fields: a contract lists every field allowed.
4. Times are ISO 8601 UTC text like `2026-10-03T10:00:03Z`. NIDS's own packet times are plain `YYYY-MM-DD HH:MM:SS` and also mean UTC.
5. Severity words are NIDS's: `HIGH`, `MEDIUM`, `LOW`, `NORMAL`. Risk score is 0 to 100.
6. Threat-actor, ASN and location values from NIDS are **simulated**. Never show them as real intelligence.

## The shared host list

`data/hosts.json` is the one list of demo hosts (id, name, zone, network address). Every role reads it. Only LEAD-CORE changes it.

## The thirteen core contracts

| Contract | What it describes | Who produces it | Who reads it |
|---|---|---|---|
| `packet_record` | A packet row in NIDS's own shape | NIDS, GRAPH's replay writer | DETECT |
| `security_event` | A detection explained in plain English | DETECT | everyone |
| `graph_snapshot` | The live attack graph | GRAPH | web apps, Precog |
| `forecast` | Precog's Top-3 next targets | LEAD-CORE (Precog) | web apps |
| `containment_action` | A proposed or executed containment. `mode` is `shadow`, `cut` or `contain`; a pending action carries an absolute `expires_at` (one `CONTAINMENT_CONFIRM_SECONDS`, default 60, for the token, the timer and the UI) and replies add `server_time` so clients can count down without trusting their own clock | VIZ | web apps |
| `reeval_result` | What happened after containing | VIZ | web apps |
| `audit_entry` | One audit-log line | DETECT, VIZ, LEAD-CORE | log file |
| `replay_status` | Where the replay is | GRAPH | web apps |
| `session_metrics` | Live accuracy numbers | LEAD-CORE | web apps, charts |
| `session_record` | One whole session. `engagement` (`shadow_started_at`, `commands_after_shadow`, `engagement_seconds`, `honeytokens_taken`) is saved when the replay finishes; `GET /api/x/session` also reports the channel's live numbers while a shadowed engagement runs | LEAD-CORE | history screen |
| `detection_report` | Offline CICIDS2017 results | DETECT | web apps |
| `world_state` | What a polling client receives | LEAD-CORE | web apps |
| `channel_event` | One event on a real or decoy encrypted channel. Optional display-safe fields from tap.py: `cipher_suite`, `key_fingerprint` (opened events; first 8 bytes of SHA-256(key), never the key), `nonce_hex`, `aad`, `cipher_preview`, `ciphertext_length`; `route` also accepts `REAL`/`DECOY` | GRAPH | DETECT, web apps |

The contract directory also contains the Phase B/C contracts. The current checker validates each schema/sample pair automatically. Phase D1 adds these dataset-pack contracts:

| Contract | What it describes |
|---|---|
| `pack_manifest` | Versioned pack metadata, provenance, capabilities, counts, input checksums and content hash |
| `workspace`, `workspace_list` | Pack summary and list envelope for the future workspace API |
| `pack_install_job`, `upload_job` | Bounded asynchronous install/upload job shapes; runtime routes arrive in later phases |
| `dataset_card` | Dataset source, redistribution, capabilities and limitations |
| `topology_summary` | Paged topology representation |
| `route` | Ordered route with explicit provenance |
| `decision_policy` | Replay decision point policy |
| `evaluation_result` | Generalized evaluation metrics, baselines and limitations |
| `dataset_pipeline_status` | Bounded progress and counterfactual summary for SQLite pack streaming |

Phase D4 extends `security_event.source` for direct dataset-label playback, graph-novelty estimates, and recorded-data counterfactual blocks. Workspace graph zones are now arbitrary bounded names, while the six-host demo continues to use `user`, `dmz`, and `internal`. `feed_versions.versions.pipeline` is an additive process-local version for stream progress.

Phase 2 of `console-best` adds the lab and cyber-range contracts (endpoint list: `docs/LAB_API.md`):

| Contract | What it describes |
|---|---|
| `lab_crypto_trace` | One real X25519 + HKDF + AES-256-GCM encryption with a full round-by-round trace verified against the library. Key material appears only as 16-hex fingerprints (`round_key_fingerprints`, `round_key_fingerprint`); the schema rejects a `key` field |
| `lab_stego_embed` | One real LSB-1 embed with PNGs, capacity, MSE/PSNR/SSIM, bit-planes, histograms and chi-square detection |
| `range_session` | Cyber-range world state: hosts, links, Precog forecast, scores, hash-chained events, network |
| `range_action_result` | Result of one attacker/defender action, or a confirmation request |
| `range_session_file` | Saved session (`precog-range-session/1`), replayed deterministically on import |
| `results_table` | Every measured number, one row per metric (JSON/CSV/LaTeX). Groups: crypto, stego, detection, precog, game, containment, security |

## Hook rules (how a role plugs its module into the backend)

Each role's Python package has a `register(ctx)` function. Inside it you hand over your finished object:

| Hook | Role | Object must offer |
|---|---|---|
| `replay` | GRAPH | `list_scenarios()`, `status()`, `start(scenario_id, speed)`, `pause()`, `resume()`, `restart()` |
| `events` | DETECT | `process_packets(rows)`, `process_technique(host, technique_id, note, compromise, severity, risk_score)`, `audit_record(entry_type, ref_id, summary)`, `reset()` |
| `graph` | GRAPH | `snapshot()`, `reset()`, `add_connection(src, dst)`, `mark_compromised(host)`, `set_host_state(host, state)`, `host_state(host)`, `attempt(from_host, to_host)`, `feasible_targets(host)`, `topology` |
| `precog` | LEAD-CORE | `reset()`, `on_compromise(host)`, `on_attempt(from_host, to_host, blocked)` |
| `containment` | VIZ | `propose(world, target_host, forecast_id, requested_by)`, `confirm(world, action_id)`, `cancel(world, action_id)` |
| `push` | VIZ | `register(token)` |
| `channel` | GRAPH | `open_session(...)`, `shadow(host)`, `cut(host)`, `status()`, `telemetry()` |

`ctx` gives you `ctx.world` (the shared state), `ctx.hooks`, `ctx.config`, `ctx.contracts` and `ctx.nids`.
Raise `addons.errors.HookError(code, message, status)` to send a clean error to the web app.
Full details: `lead-core/backend/addons/hooks.py`.
\n
