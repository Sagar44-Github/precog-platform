# Lab, range and results API

Added on branch `console-best` (Phase 2). Everything here is a **labelled simulation**: no real
scans, attacks or enforcement. Every response carries `"simulation": true`.

All routes are under `/api/x`, need a logged-in session, and follow the usual add-on rules:
writes need the `X-Precog-Request: 1` header and a JSON body of at most 32 KB. The exceptions are
`/range/import` (1 MB JSON) and the upload routes (multipart), each with its own limit in `LAB_UPLOAD_LIMITS`
(`addons/routes.py`).
Errors come back as `{"error": {"code", "message", "details?"}}`.

The numbers come from real code paths:

| Lab | Real code it runs |
|---|---|
| Crypto | `graph/graph_channel/crypto.py`: X25519, HKDF-SHA256 (`salt = session id`, `info = "precog-channel-v1"`), AES-256-GCM with nonce = direction id ‖ sequence number. The step-by-step AES/GHASH trace in `addons/lab/aes_trace.py` is checked byte-for-byte against the `cryptography` library on every request. If they differ, the server returns `500 trace_mismatch` and shows nothing. |
| Stego | `graph/graph_channel/lsb.py` (LSB-1, header `PCL1` + 4-byte length) and `detect/detect_events/stego.py` (Pairs-of-Values chi-square, Shannon entropy). Sealed mode adds AES-256-GCM under a key HKDF-derived from the passphrase. The Stego Lab page adds three hiding methods and five detectors of its own (below). |
| Range | `addons/lab/netgen.py` (seeded network generator), `addons/lab/range_engine.py` (turn-based engine), Precog `NodeModel` and `session_metrics` from `precog/`. Real `ChannelCrypto` seals C2 packets, and real `lsb.embed` handles image exfiltration. |

## Crypto lab

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/lab/crypto/encrypt` | `plaintext` (≤ 16384 bytes), `session_id?`, `direction?` (`attacker_to_target`/`target_to_attacker`), `seed?` (1–64 chars, deterministic keys) | `lab_crypto_trace`: stages and timings, key schedule, all 14 rounds × 4 operations with state matrices for up to 4 blocks, GHASH steps, LaTeX equations (symbolic + numeric), entropy and histogram |
| POST | `/lab/crypto/decrypt` | `trace_id` | Library decrypt, traced inverse cipher, and a keystream check against the counter block |
| POST | `/lab/crypto/tamper` | `trace_id`, `bits` (list of 1–64 bit positions), `target` (`ciphertext`/`tag`/`aad`/`nonce`) | Authentication failure (`InvalidTag`), flipped-bit diff, expected-vs-received tag, avalanche statistics |
| POST | `/lab/crypto/rotate` | `trace_id` | New key generation, proof that the old ciphertext fails under the new key, and a re-encryption |
| POST | `/lab/crypto/benchmark` | `sizes?` (list), `runs?` (3–400) | mean/std/min/max/median per size, throughput in MB/s, entropy, handshake cost |

### Crypto Lab page (`/app/console/crypto`)

Code: `addons/lab/crypto_attacks.py` (attacks), `crypto_tools.py` (comparison, file lock, passwords, signatures),
`pictures.py` (sample pictures), `workshop_routes.py` (routes). Nothing is written to disk and nothing outside the
request is attacked: every attack makes its own keys and messages. Keys appear only as fingerprints.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/lab/pictures` | – | Six sample pictures (`tower`, `flower`: photos shipped with scikit-learn, CC BY 2.0, with credits; `badge`, `plan`, `terrain`, `city`: drawn by code) |
| GET | `/lab/pictures/<name>` | `?side=32..1024` | The picture as PNG |
| POST | `/lab/crypto/compare` | `picture` | The picture encrypted with AES-ECB, AES-CBC, AES-GCM and ChaCha20-Poly1305: PNG of each result (bare base64), repeated blocks, neighbour correlation, entropy, same-input test, and what happens to one changed bit |
| POST | `/lab/crypto/compare-upload` | multipart `picture` (≤ 12 MB, ≤ 40 megapixels) | Same |
| POST | `/lab/crypto/attacks/nonce-reuse` | `first`, `second`, `forged` (≤ 64 bytes each) | Recovers the second message and forges a third (GHASH key from two tags); the channel's own counter prevents it |
| POST | `/lab/crypto/attacks/tamper` | `message`, `wanted` (same length, ≤ 64 bytes) | Bit-flipping against AES-CTR, AES-CBC, AES-CBC + HMAC, AES-GCM, ChaCha20-Poly1305 |
| POST | `/lab/crypto/attacks/replay` | `message` | The same bytes delivered three times, with and without the channel's sequence check |
| POST | `/lab/crypto/attacks/mitm` | `message`, `altered` | X25519 with and without signed public keys, safety numbers for both sides |
| POST | `/lab/crypto/attacks/padding-oracle` | `message` (≤ 47 bytes) | Every question asked of the CBC padding oracle, byte by byte; the same attempt against AES-GCM |
| POST | `/lab/crypto/files/lock` | multipart `file` (≤ 256 MB), `password` (≥ 4 characters) | The locked file as a stream; facts as JSON in the `X-Lab-Info` header |
| POST | `/lab/crypto/files/unlock` | multipart `file`, `password` | The original file. `422 wrong_password` or `422 damaged_file` with `details: {block, blocks, reason}` |
| POST | `/lab/crypto/passwords` | `password` | SHA-256, PBKDF2, bcrypt, scrypt and Argon2id measured on this server, with published graphics card speeds (sources in the answer; `null` where none is published) |
| POST | `/lab/crypto/sign` | `message`, `new_key?` | Ed25519 signature, public key and SHA-256 of the text. The private key stays in memory, one per signed-in user |
| POST | `/lab/crypto/verify` | `message`, `signature`, `public_key` | Whether the signature belongs to this text |
| GET | `/lab/crypto/signatures` | – | Ed25519, ECDSA P-256 and RSA-3072: sizes and times |
| GET | `/lab/crypto/speed` | – | MB/s of five ciphers for messages of 64 bytes to 4 MB |

**Locked file format** (`PCF1`): 40-byte header (magic, key derivation, its memory and passes, block size, salt, nonce
prefix), a 4-byte length and the encrypted name and size, then blocks of 1 MiB + 16-byte tag, sealed with AES-256-GCM.
The header is authenticated with every block. Each block's nonce holds its number and whether it is the last one, so
changed, missing and swapped blocks are all refused.

## Stego lab

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/lab/stego/covers` | – | Four deterministic covers (`terrain`, `city`, `gradient`, `noise`) and the allowed sizes |
| POST | `/lab/stego/embed` | `cover`, `size`, `seed?`, `message`, `mode` (`plain`/`sealed`), `passphrase` (sealed, 4–128 chars), `deterministic?` | `lab_stego_embed`: cover/stego/mask PNGs, LSB planes, capacity, MSE/PSNR/SSIM, 8 bit-planes, histograms, chi-square for cover and stego, LaTeX equations. Over capacity → `422 over_capacity` with `details` (bits needed/available, overflow, trace) |
| POST | `/lab/stego/embed-upload` | multipart `cover` (PNG) + `message`, `mode`, `passphrase` | Same as embed |
| POST | `/lab/stego/extract` | `stego_id`, `passphrase?` | Extraction steps (header bits, magic, length, payload, unseal). A wrong passphrase returns `ok: false` at the `authenticate` stage |
| POST | `/lab/stego/extract-upload` | multipart `image` + `mode`, `passphrase` | Same as extract |
| POST | `/lab/stego/sweep` | `cover`, `size`, `seed?`, `steps` (3–24) | One row per payload size: utilisation, MSE, PSNR, SSIM, chi-square p, suspicious flag |

The web app no longer calls these; they stay for scripts and tests.

### Stego Lab page (`/app/console/stego`)

Code: `addons/lab/stego_codec.py` (hiding and reading), `stego_robust.py` (the JPEG-safe method), `stego_detect.py`
(detectors), `stego_workshop.py` (results, damage tests, measurements), `workshop_routes.py` (routes). Nothing is
written to disk: results stay in memory, the newest 12 of each user, and only that user can open them.

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/lab/stego/methods` | – | The four methods and the limits (16 megapixels and 60 MB per picture, 30 million sound samples; less where `RENDER` is set) |
| POST | `/lab/stego/hide` | multipart: `sample` (a sample picture or `tune`) or `carrier` (any picture, or a 16-bit WAV); `text` or `secret` (any file); `method`; `password?` | `id`, sizes, room per method, share used, MSE/PSNR/SSIM, how many values changed, example pixels |
| GET | `/lab/stego/results/<id>/view/<name>` | `?side=32..2048` | PNG: `before`, `after`, `changes`, or one bit of every value (`plane-0-before` … `plane-7-after`) |
| GET | `/lab/stego/results/<id>/pixels` | `?x&y&size=4..64` | Exact values of a square, before and after |
| GET | `/lab/stego/results/<id>/file` | `?name=after|before|changes` | The full PNG or WAV as a download |
| POST | `/lab/stego/reveal` | multipart: `result` + `side`, or `carrier`; `password?` | The hidden bytes; facts as JSON in the `X-Lab-Info` header. `422 nothing_found`, `locked` or `wrong_password` |
| POST | `/lab/stego/inspect` | multipart: `result` + `side`, or `carrier` | Six detectors, an overall verdict, the size (exact when the message could be read) and a map of where it sits |
| POST | `/lab/stego/survival` | multipart: `sample` or `carrier`, `text` (≤ 300 bytes) | Hides the text in all four ways; the list of 17 kinds of damage |
| GET | `/lab/stego/survival/<id>/<test>` | – | One kind of damage: a preview, and per method whether the message could still be read |
| GET | `/lab/stego/scoreboard/<part>` | – | How often each detector is right on 12 pictures (`clean`, `text`, `row`, `scatter`, `gentle`, `robust`); computed once |
| POST | `/lab/stego/measure` | multipart: `sample` or `carrier`, `method`, `content` (`text`/`random`) | Quality and detector answers for ten fill levels |

| Method | How it hides | Reads back after |
|---|---|---|
| `row` | the last bit of every value, from the top left (`graph_channel.lsb`, the simulated attacker's own code) | lossless copies |
| `scatter` | the same bits in a secret order made from the password; AES-256-GCM first | lossless copies |
| `gentle` | the same order, but a wrong value goes up or down by 1 at random (LSB matching) | lossless copies |
| `robust` | brightness waves of 8×8 blocks (DCT), repeated tiles, a convolutional repair code | JPEG down to quality 30–40, cropping, resizing, brightness changes (15 of 17 tests on the sample photo) |

Passwords become keys with Argon2id. Detectors: pairs of values (`detect_events.stego`), RS analysis, sample pairs,
traces of an earlier JPEG, reading the last bits, and the repeating pattern of `robust`. RS and sample pairs are
calibrated against a copy of the same picture saved once more as JPEG.

#### Photos from the phone app (`/app/console/stego/phone`, code `addons/phone/secret_photo.py`)

| Method | Path | Body | Returns |
|---|---|---|---|
| POST | `/phone/photos` | multipart: `photo`; `way` (`none`, `easy`, `disguised`, `tough`); `text` (1 to 200 bytes) | The photo's id. The newest four of each user are kept, in memory |
| GET | `/phone/photos` | - | For the phone: each photo and whether it was `caught`, `fooled` the tests, ... |
| GET | `/phone/photos/arrived` | - | For the laptop: the same photos, without a word about what is inside |
| POST | `/phone/photos/<id>/check` | - | The six detectors' report, as in `/lab/stego/inspect` |
| POST | `/phone/photos/<id>/truth` | - | Only after the check: what was hidden, read out of the picture itself |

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
