# Crypto and stego audit: what the code actually does

Scope: every module that does key exchange, key derivation, encryption, signed confirmations, the audit hash chain,
steganography or honeytokens. Read from the source on `integration-final` (2026-12-19). Nothing here is planned
work; where the code differs from the team's summary, the difference is called out under "Correction".

Display rule used everywhere in the UI and API: raw keys are never sent or shown. A key is identified only by its
fingerprint, the first 8 bytes of SHA-256(key), written as 16 hex characters.

Checked again in Part 2 step B (`lead-core-merge`):
- Channel events from `graph/graph_channel/tap.py` carry `cipher_suite`, `nonce_hex`, `aad`, `cipher_preview` (first 24
  bytes), `ciphertext_length` (and the older `ciphertext_len`), `key_fingerprint` on the `opened` event, and `route` as
  lowercase `real` / `decoy`. The UI shows the route as REAL / DECOY badges.
- `test_the_session_key_never_leaves_the_server` runs the whole Shadow/Cut flow and finds neither the session key nor
  the honeytoken signing key (hex, base64 or bytes) in any channel event, API response, audit line or log record.
- Correction: the Crypto Lab used to send its lab key, both X25519 private keys, the shared secret, the HKDF PRK and
  T(1), the AES round keys and the key-schedule words. It now sends only their fingerprints
  (`test_no_raw_key_or_key_material_leaves_the_lab`; the `lab_crypto_trace` contract rejects a `key` field). Honest
  limit: the lab still shows the AES state after every step, and the state after the first AddRoundKey is
  plaintext XOR round key 0, so a lab trace's own throwaway key can be worked out from its known plaintext. That key is
  generated for the one trace and protects nothing else; the channel's session key never goes through the lab.

## 1. Deception channel (GRAPH, `graph/graph_channel/`)

### 1.1 Key exchange and derivation (`crypto.py`)
- **X25519**: `generate_keypair()` returns raw 32-byte private and public keys
  (`cryptography` `X25519PrivateKey`).
- **HKDF-SHA256**: `derive_session_key(private, peer_public, session_id)` runs the X25519 exchange, then
  HKDF-SHA256 with `salt = session_id` (UTF-8), `info = b"precog-channel-v1"`, length 32 bytes. A failed exchange
  (wrong length, low-order point) raises `CryptoError`.

### 1.2 Encryption (`crypto.py`, `ChannelCrypto`)
- **AES-256-GCM** (`AESGCM`, 32-byte key, 16-byte tag appended to the ciphertext).
- **Nonce (96 bits)**: direction id as 4 bytes big-endian (`attacker_to_target` = 1, `target_to_attacker` = 2),
  then `seq` as 8 bytes big-endian. `seq` counts 1, 2, 3 … per direction; `encrypt` refuses a seq that is not
  higher than every earlier one (`NonceReuseError`), so a (key, nonce) pair never repeats. The two directions
  also differ in the prefix.
- **AAD**: the UTF-8 text `session_id|direction|seq`, where `direction` is the full word
  (`attacker_to_target` / `target_to_attacker`), not the numeric id.
- `decrypt` raises `AuthenticationError` for any change to the ciphertext, tag, AAD or key (`InvalidTag`), and
  with `enforce_order` it refuses a replayed or older seq.

Correction: the team summary is right on all of this; the only detail it left out is that the AAD uses the
direction word.

### 1.3 Wire and routing (`router.py`)
- A real TCP socket on `127.0.0.1` (port chosen by the OS). Handshake: the client sends its 32-byte X25519 public
  key, the router answers with its own, both derive the key with `derive_session_key`.
- Frame: 4-byte big-endian length | 8-byte big-endian seq | AES-GCM ciphertext+tag (max 4 MiB).
- Plaintext is JSON. Command: `{"type": "command", "text": "ls"}`. Reply:
  `{"type": "reply", "ok": bool, "text": str, "file": str|null, "data": base64|null}`.
- Routes: `real` (RealTarget) or `decoy`. `shadow()` switches the responder; the socket stays open. `cut()` stops
  the decoy and closes the socket with SO_LINGER 0, so the attacker gets a TCP reset.
- `ChannelRouter.session_key()` gives the derived key to the tap (server-side only).

### 1.4 The tap (`tap.py`)
- Gets the session key from the router (`key_provider`), decrypts every frame with `ChannelCrypto.decrypt(...,
  enforce_order=False)` and writes one event per frame through `world.add_channel_event`.
- Event fields today: `event_id` (`ch-NNNNNN`), `ts`, `session_id`, `host`, `direction`, `route`
  (`real`/`decoy`, lower case), `seq`, `kind` (`command`, `reply`, `exfil`, and system events `opened`,
  `shadowed`, `cut`), `text`, `ciphertext_len`, `entropy`, `file`.
- A frame that fails authentication is counted in `Tap.failures` and not recorded.
- `entropy`: Shannon entropy (bits/byte) of the decrypted **text** for commands and replies, and of the
  **file bytes** for exfil events. It is not the entropy of the ciphertext.
- Since the Part 2 merge also: `cipher_suite` (`X25519-HKDF-SHA256-AES-256-GCM`), `nonce_hex`, `aad`, `cipher_preview`
  (first 24 bytes) and `ciphertext_length` on wire frames, and `key_fingerprint` on the `opened` event (see the
  step B note at the top).
- For exfil events the decoded file bytes are passed to DETECT's `process_channel_event` handler.

### 1.5 Shadow, cut and telemetry (`__init__.py`, `telemetry.py`)
- `ChannelHook.shadow(host)` sets the graph host to `shadowed`, routes to the decoy and starts the engagement
  timer; `cut(host)` closes the socket, stops the decoy, sets the host `contained`, stops the timer and writes a
  final `cut` event with `commands_after_shadow`, `engagement_seconds` and `honeytokens_taken`.
- `telemetry()` returns `shadow_started_at`, `commands_after_shadow`, `engagement_seconds`, `honeytokens_taken`.

### 1.6 Decoy and honeytokens (`decoy.py`, `honeytoken.py`)
- The decoy answers `ls`, `cat`, `download` from invented files. Honeytoken files: `payroll.png`,
  `passwords.txt`, `id_rsa.bak` (all fake content).
- `payroll.png` is `honeytoken.cover_image(name)` (a deterministic 96×64 gradient with name-derived noise) with a
  signed tag hidden by `lsb.embed`.
- Tag layout: `b"PCHT1"` | session-id length (1 byte) | session id (UTF-8) | HMAC-SHA256 (32 bytes) over
  `b"PCHT1|" + session_id`.
- HMAC key: `HONEYTOKEN_KEY` (hex, at least 16 bytes) or, if unset, random per process. A tag only verifies in the
  process that made it unless the variable is set.
- `trace(image)` returns the session id for a valid, unmodified tag and `None` otherwise (never raises).
- `org-chart.png` is not a honeytoken: it hides an invented note (`STEGO_NOTE`) with `lsb.embed`. That is the
  image DETECT's LSB check is meant to find (T1027.003).

Correction: the summary says "a Pillow LSB stego image with an HMAC honeytoken". There are two different images:
`payroll.png` carries the HMAC honeytoken, and `org-chart.png` carries plain hidden data for the stego detection.

### 1.7 LSB steganography (`lsb.py`)
- PNG only (lossy formats are refused). One bit in the lowest bit of R, G and B of each pixel, row by row, most
  significant bit of each byte first; alpha is never touched.
- Payload layout: `b"PCL1"` | 4-byte big-endian length | payload. Capacity = W × H × 3 / 8 − 8 bytes.

## 2. Signed confirmations (LEAD-CORE, `lead-core/backend/addons/signing.py`)
- **Ed25519** (`cryptography`). Key from `SIGNING_KEY` (32 bytes hex) or generated per process.
- Token = base64url(payload JSON) `.` base64url(signature). Payload: `action_id`, `target_host`, `mode`, `nonce`
  (16 random bytes, hex), `exp` (now + 60 s).
- `verify` checks the signature, the exact key set, that the token is bound to this action, target and mode, the
  expiry, and single use (each nonce is stored until it expires). Every failure is HTTP 401 `bad_signature`; a
  second use says "This confirmation was already used."
- `/api/x/containment/confirm` verifies the token before it changes anything, so a replayed token changes no
  state.

## 3. Audit hash chain (DETECT, `detect/detect_events/audit.py`)
- JSON Lines. Each entry: `ts`, `type`, `ref_id`, `summary`, `prev_hash`, `hash`. Secrets, tokens, keys and email
  addresses are scrubbed from the text before saving.
- `hash = SHA-256(prev_hash + canonical JSON of the hashed fields)`; the first entry links to the genesis hash.
- `AuditLog(path).verify()` re-walks the chain and returns `{"ok", "broken_index", "entries"}` with the index of
  the first bad line. `/api/x/audit/verify` returns that for the live log.

## 4. Stego detection (DETECT, `detect/detect_events/stego.py`)
- Pairs-of-values chi-square on the R, G, B bytes of a PNG:
  χ² = Σₖ (n₂ₖ − n₂ₖ₊₁)² / (2 (n₂ₖ + n₂ₖ₊₁)), df = active pairs − 1, p from the chi-square survival function.
- Prefix windows of 10 %, 25 %, 50 % and 100 % of the samples; the window with the highest p is reported.
- Direction: LSB embedding makes each pair of values (2k, 2k+1) almost equally common, which makes χ² small and
  p close to 1. `suspicious` = p ≥ 0.5. A natural image usually has uneven pairs, a large χ² and p near 0.
- `shannon_entropy(data)` in bits per byte.

## 5. LEAD-CORE labs reuse the same code
- `lead-core/backend/addons/lab/crypto_lab.py` and the range engine use `graph_channel.crypto` (X25519, HKDF,
  AES-256-GCM) for their channels; the AES round trace in `aes_trace.py` is checked against the `cryptography`
  library.
- `lab/stego_lab.py` uses `graph_channel.lsb` and `detect_events.stego`; MSE, PSNR and SSIM are computed there.

## 6. Limits for the paper (Part 2 step F)

1. **The session key is assumed recovered from the compromised host.** The tap decrypts the channel because the
   router hands it the session key (`key_provider`), standing in for an analyst who pulled the key from the
   compromised workstation's memory. The demo does not break X25519 or AES-256-GCM: without that key the tap would
   see only the wire frame (nonce, AAD, ciphertext, tag, length). The key is never shown, logged or sent; only its
   fingerprint is (`test_the_session_key_never_leaves_the_server`).
2. **The honeytoken survives lossless PNG, not lossy JPEG recompression.** The tag sits in the least-significant
   bits of `payroll.png` (`lsb.embed`). A byte-exact copy or a lossless PNG re-save keeps every bit, so
   `honeytoken.trace` still returns the session id. JPEG recompression quantises the pixel values and rewrites those
   bits, so the tag (and its HMAC) no longer verifies and `trace` returns `None`.

## 7. What is not in the code
- No RSA, no TLS, no certificate handling, no password hashing in the channel.
- No key ever leaves the server: the channel key lives in the router and tap, the confirmation key in the signer,
  the honeytoken key in the signer object.
