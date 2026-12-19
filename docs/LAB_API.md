# Lab, range and results API

Added on branch `console-best` (Phase 2). Everything here is a **labelled simulation**: no real
scans, attacks or enforcement. Every response carries `"simulation": true`.

All routes are under `/api/x`, need a logged-in session, and follow the usual add-on rules:
writes need the `X-Precog-Request: 1` header and a JSON body of at most 32 KB. The exceptions are
`/range/import` (1 MB JSON) and the two stego upload routes (multipart, PNG up to 512 KB and 256×256 px).
Errors come back as `{"error": {"code", "message", "details?"}}`.

The numbers come from real code paths:

| Lab | Real code it runs |
|---|---|
| Crypto | `graph/graph_channel/crypto.py`: X25519, HKDF-SHA256 (`salt = session id`, `info = "precog-channel-v1"`), AES-256-GCM with nonce = direction id ‖ sequence number. The step-by-step AES/GHASH trace in `addons/lab/aes_trace.py` is checked byte-for-byte against the `cryptography` library on every request. If they differ, the server returns `500 trace_mismatch` and shows nothing. |
| Stego | `graph/graph_channel/lsb.py` (LSB-1, header `PCL1` + 4-byte length) and `detect/detect_events/stego.py` (Pairs-of-Values chi-square, Shannon entropy). Sealed mode adds AES-256-GCM under a key HKDF-derived from the passphrase. |
| Range | `addons/lab/netgen.py` (seeded network generator), `addons/lab/range_engine.py` (turn-based engine), Precog `NodeModel` and `session_metrics` from `precog/`. Real `ChannelCrypto` seals C2 packets, and real `lsb.embed` handles image exfiltration. |

## Crypto lab

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/lab/crypto/encrypt` | `plaintext` (≤ 4096 bytes), `session_id?`, `direction?` (`attacker_to_target`/`target_to_attacker`), `seed?` (1–64 chars, deterministic keys) | `lab_crypto_trace`: stages and timings, key schedule, all 14 rounds × 4 operations with state matrices for up to 4 blocks, GHASH steps, LaTeX equations (symbolic + numeric), entropy and histogram |
| POST | `/lab/crypto/decrypt` | `trace_id` | Library decrypt, traced inverse cipher, and a keystream check against the counter block |
| POST | `/lab/crypto/tamper` | `trace_id`, `bits` (list of 1–64 bit positions), `target` (`ciphertext`/`tag`/`aad`/`nonce`) | Authentication failure (`InvalidTag`), flipped-bit diff, expected-vs-received tag, avalanche statistics |
| POST | `/lab/crypto/rotate` | `trace_id` | New key generation, proof that the old ciphertext fails under the new key, and a re-encryption |
| POST | `/lab/crypto/benchmark` | `sizes?` (list), `runs?` (3–400) | mean/std/min/max/median per size, throughput in MB/s, entropy, handshake cost |

## Stego lab

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/lab/stego/covers` | – | Four deterministic covers (`terrain`, `city`, `gradient`, `noise`) and the allowed sizes |
| POST | `/lab/stego/embed` | `cover`, `size`, `seed?`, `message`, `mode` (`plain`/`sealed`), `passphrase` (sealed, 4–128 chars), `deterministic?` | `lab_stego_embed`: cover/stego/mask PNGs, LSB planes, capacity, MSE/PSNR/SSIM, 8 bit-planes, histograms, chi-square for cover and stego, LaTeX equations. Over capacity → `422 over_capacity` with `details` (bits needed/available, overflow, trace) |
| POST | `/lab/stego/embed-upload` | multipart `cover` (PNG) + `message`, `mode`, `passphrase` | Same as embed |
| POST | `/lab/stego/extract` | `stego_id`, `passphrase?` | Extraction steps (header bits, magic, length, payload, unseal). A wrong passphrase returns `ok: false` at the `authenticate` stage |
| POST | `/lab/stego/extract-upload` | multipart `image` + `mode`, `passphrase` | Same as extract |
| POST | `/lab/stego/sweep` | `cover`, `size`, `seed?`, `steps` (3–24) | One row per payload size: utilisation, MSE, PSNR, SSIM, chi-square p, suspicious flag |

## Cyber range

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/range/presets` | – | Presets `demo-6`, `office-40`, `enterprise-120`, `datacenter-150` with counts, plus the four modes |
| GET | `/range/generate` | `preset`, `seed` | The generated network with no training routes. It is deterministic: the same seed always gives the same digest |
| POST | `/range/session` | `preset`, `mode` (`sandbox`/`red`/`blue`/`auto`), `seed?` | New `range_session`, including `network`. Needs the analyst role |
| GET | `/range/session` | `since?` (event seq), `network=1?` | `range_session` |
| POST | `/range/action` | `side` (`attacker`/`defender`), `action`, `target`, `source?`, `params?` | `range_action_result`. `contain`, `cut_channel` and `isolate_zone` first return `needs_confirmation` with a `confirm_token` that expires after 45 s |
| POST | `/range/confirm` | `confirm_token` | `range_action_result` |
| POST | `/range/cancel` | `confirm_token` | `{cancelled, action, target}` |
| POST | `/range/tick` | `steps` (1–10) | New events and state. The adversary or defender AI moves, depending on mode |
| POST | `/range/reset` | – | Same preset, seed and mode, started over |
| GET | `/range/export` | – | `range_session_file` (`precog-range-session/1`: action log + `state_digest`) |
| POST | `/range/import` | a `range_session_file` | Replays the log deterministically. A digest mismatch returns `409 replay_failed` |
| GET | `/range/forecasts` | – | Every Precog forecast in the session, with its outcome |
| GET | `/range/audit/verify` | – | Checks the session's SHA-256 event hash chain: `{ok, entries, head}` |

Attacker actions: `initial_access`, `scan`, `brute_force`, `exploit`, `lateral_move`, `exfiltrate`,
`persist`, `send_encrypted`, `hide_in_image`. Defender actions: `contain`, `shadow`, `cut_channel`,
`isolate_zone`, `rotate_keys`, `patch`, `deploy_decoy`, `inspect`. In blue and auto mode the defender
has 3 action points per tick.

## Results

| Method | Path | Query | Returns |
|---|---|---|---|
| GET | `/results` | `format=json` (default), `csv` or `latex` | `results_table`: crypto benchmarks, avalanche, entropy, stego embeds and sweeps, DETECT report, range Precog metrics (precision@1/@3, ECE, calibration bins, containment success), game summary, replay metrics and calibration bins, replay containment outcomes (executed shadow/cut/contain, chain ended early), channel tamper rejections and security-check results |

## Deception channel inspection (`lead-core-work`, Step 2)

These read the real channel (`graph/graph_channel`) of the current session. Keys are never sent: a key appears
only as its fingerprint, the first 8 bytes of SHA-256(key) in hex. The channel hook keeps the last 512 wire
frames and the files the attacker downloaded, for the current session only.

| Method | Path | Role | Body | Returns |
|---|---|---|---|---|
| GET | `/channel/trace/<event_id>` | login | | `tap` (the tap.py fields `cipher_suite`, `key_fingerprint`, `nonce_hex`, `aad`, `cipher_preview`, `ciphertext_length`; `null` until tap.py provides them, listed in `tap_missing`), `wire` (from the captured frame: nonce, AAD, ciphertext preview, tag, length, key fingerprint, decrypted plaintext with file data replaced by its size, entropy view) and `steps`. System events (`opened`, `shadowed`, `cut`) and older sessions have `wire: null` and a `wire_note`. |
| POST | `/channel/tamper` | analyst | `{"event_id", "bit"?}` | Flips one bit of the captured frame. `original_accepted`, `tampered_rejected`, `error` (`AuthenticationError: …`), `flipped_bit`, `byte_index`, `in_tag`, `bits_changed`, `diff_map` (changed bits per byte). `409 no_frame` when the frame is not held. |
| POST | `/channel/honeytoken/trace` | analyst | `{"event_id"}` (an exfil event) or `{"file"}` | Pulls the `PCHT1` tag out of the PNG's pixel LSBs: `found`, `session_id`, `hmac_valid`, `mac_prefix_hex`, `reason`, and `metrics` against the decoy's cover image (`mse`, `psnr_db`, `ssim`, `chi_square_cover`, `chi_square_stego`, `chi_square_direction`). `409 no_file` when the file was not downloaded on this session. |

Entropy rule: Shannon entropy is reported only for at least 1024 bytes. Shorter data returns `length`,
`bits_per_byte: null`, `max_bits_per_byte = log2(length)` and a note, because a short ciphertext cannot reach
7.8 bits/byte.

## Security checks (`lead-core-work`, Step 4)

| Method | Path | Role | Returns |
|---|---|---|---|
| POST | `/security/replay-check` | analyst | The real `ActionSigner` accepts a token once; the second use returns `second_use: {"accepted": false, "status": 401, "code": "bad_signature", "message": "This confirmation was already used."}`. No state changes. |
| POST | `/security/audit-tamper-check` | analyst | Copies the audit log to a temporary file (adding filler entries to the copy if it has fewer than 4), edits one line of the copy, and returns `copy.before`, `copy.after` (`ok: false`, `broken_index` = the edited line), `live` (the real log's verify result) and `live_log_unchanged` (SHA-256 compared before and after). The real log is only read. |

Related changes: `POST /containment/propose` with `mode: "contain"` on a shadowed host answers
`409 shadowed` (use Cut). `POST /replay/start` while a replay runs answers `409 replay_busy`; for users without
restart permission (only admins may restart) the message says to wait or ask an administrator.

## Contracts

`lab_crypto_trace`, `lab_stego_embed`, `range_session`, `range_action_result`, `range_session_file`,
`results_table`. They live in `contracts/schemas` and `contracts/samples`, and
`lead-core/integration/tests/test_lab_contracts.py` validates live responses against them across all
four presets and modes.
