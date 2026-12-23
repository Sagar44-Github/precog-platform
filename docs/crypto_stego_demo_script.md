# Crypto, stego and Shadow/Cut demo script (5 minutes)

A guided 5-minute demo for a viva or a review, with the exact clicks and the values you should see. Everything shown
is a labelled **SIMULATION**: the "attacker" is a scripted replay and nothing leaves the machine. Every number on
screen comes from the backend's real code (X25519 + HKDF-SHA256 + AES-256-GCM in `graph/graph_channel/crypto.py`,
LSB-1 in `graph/graph_channel/lsb.py`, the DETECT detector in `detect/detect_events/`, the hash-chained audit log).
The same path runs headless in `web/scripts/demo-e2e.mjs` (83/83 checks, both themes), and the values below are
the ones that run recorded.

## 0. Setup (2 minutes, before the audience arrives)

```powershell
cd web; npm run build; cd ..
$env:DATA_MODE = 'live'; .venv\Scripts\python.exe lead-core\backend\run_app.py
```

Open `http://127.0.0.1:5000/app/scenarios/replay` (**Scenarios → Replay** in the sidebar) and sign in as `admin`. A fresh
server makes the values below exact (session `ses-000001`, 13 audit entries at the end). On a reused server the
session number and the entry count are higher; everything else is the same. If the welcome tour opens, press
**Esc**. Close other tabs that poll the same server.

On a projector, the **Live console** has a **Focus view**: press **Shift+F** (or the ⤢ button at the right of the
view bar) to show only the 3D console, full screen, with a slim control bar that fades when you stop moving the
mouse. **Esc**, **Shift+F** or **Exit focus view** bring the app back. The replay steps below do not use it.

## The 5 minutes

| Time | Step | Click | What you should see |
| --- | --- | --- | --- |
| 0:00 | 1. Start and handshake | Replay control: **Scenario** → `golden-path-shadow`, **Speed** → `2×`, **Start ▶**. In the right panel open **Channel feed**. | Feed head "Live · real host route" with a **REAL** badge. **Channel handshake**: cipher suite `X25519-HKDF-SHA256-AES-256-GCM`, key fingerprint = 16 hex characters (first 8 bytes of SHA-256 of the session key; it changes every run), session `ses-000001`. Feed items: Channel opened, then `whoami` and `ls /srv/app`, each with **REAL**. |
| 0:40 | 2. A real packet | On the `whoami` item: **Inspect encrypted packet**. | **Wire frame** (REAL): Nonce `000000010000000000000001` (direction 1 ‖ sequence 1), AAD, ciphertext preview, GCM tag, length, the same key fingerprint as the handshake. **Tap-decrypted plaintext**: `{"text": "whoami", "type": "command"}`. The word `whoami` does not appear anywhere in the wire frame. Optional: **Tamper one bit** → "Rejected: …" (the GCM tag check fails). |
| 1:20 | 3. Shadow | The replay stops at "Waiting for your decision". **Next likely targets**: Web Server B about 45 %, File Server about 39 %, Workstation B about 16 %. Click **Shadow Web Server B** → dialog → **Confirm shadow** (within the 60 s countdown). | Toast "Shadow redirection active". On the map a see-through **decoy copy** appears next to Web Server B (shadowed). The feed adds "Shadowed to decoy"; its head turns to "Live · redirected to decoy" with **DECOY**. Session id still `ses-000001`, still one "Channel opened": the attacker never reconnects. |
| 2:00 | 4. Three decoy commands | Watch the feed and the **Deception engagement** panel. | `cat db_config.env`, `download payroll.png`, `download org-chart.png`, `download telemetry.bin`, each with **◈ DECOY**. Timer "Attacker engaged for 00:0x", counting up every second, **LIVE**. "Commands after shadow" climbs to **4**, "Honeytokens taken" to **1 (payroll.png)**. |
| 2:40 | 5. Stego exfil and honeytoken | On the `payroll.png` exfil item: **Honeytoken trace**. Then the rail: **Events**. | Honeytoken trace: the HMAC-signed token recovered from the exfiltrated PNG, "✓ valid", **Recovered session `ses-000001`**: the stolen file names the session it was served to. Events: a **T1027.003** alert (LSB steganography in `org-chart.png`, source `nids_detector`) and **T1048** (high-entropy `telemetry.bin`). Back to **Network**. |
| 3:20 | 6. Cut | At the second decision: **Cut channel on Web Server B** → **Confirm cut**. | Toast "Channel cut and contained". Feed ends with "Channel cut". Web Server B stands inside a **closed shield** (contained). The next attempt from Workstation A is reported as **blocked**. **Latest forecast outcome**: **Hit · Decoy** (the predicted move happened and landed on the decoy). Engagement panel: **CHANNEL CUT**, 4 commands, 1 honeytoken. |
| 4:00 | 7. Audit green, then red | Rail: **Metrics** → **Audit integrity** → **Verify**. Then **Security checks** → **Tamper a copy of the audit log**, then **Replay a used confirmation**. | "✓ Audit chain verified · 13 entries intact." Tamper: "✗ Temporary copy, line 6 edited: chain broken at entry 6 of 13." and "✓ Real audit log: intact (13 entries)." Replay: "✓ First use of token …: accepted (HTTP 200)", "✓ Same token again: HTTP 401 bad_signature: This confirmation was already used.", "No containment state changed." **Verify** again: still green, 13 entries. |
| 4:40 | Close | Sidebar **Live console** → **Results** tab → **CSV**. | A CSV of every measured number, each row naming the code that produced it. "Every step was a scripted simulation; every number came from the real code." |

Spare time, or questions about the cryptography: the appendix below shows the Crypto Lab and the Stego Lab
(Encrypt & trace → **verified against library**; **Decrypt** → "Tag verified, then decrypted: `exfil: payroll.csv
— beacon 7`"; **Flip & send** → "Rejected"; Stego **Embed** → **Extract** → "Extracted · matches the original";
**Wrong key** → "Rejected at authenticate (wrong passphrase)").

## Two honest limits (say them; they are also in the paper)

1. **The session key is assumed recovered from the compromised host.** The tap can show the decrypted plaintext only
   because the simulation gives it the channel's session key, as if an analyst had pulled it from the compromised
   workstation's memory. Nothing here breaks AES-256-GCM or X25519; without the key the tap would see only the wire
   frame (nonce, AAD, ciphertext, tag). The key itself is never shown, logged or sent: only its fingerprint.
2. **The honeytoken survives lossless PNG copies, not lossy JPEG recompression.** It is carried in the
   least-significant bits of the image. A byte-exact copy or a lossless re-save keeps it, so the trace still proves
   the theft. JPEG recompression rewrites those bits, and the token is lost.

## If something goes wrong

- A decision dialog expired (countdown at 0): the request is cancelled and the replay carries on without that
  decision. Use **Restart replay ↺** and do the step again.
- "Connection lost: showing old data" banner: the server stopped answering. It clears by itself when the server is
  back; the decisions already confirmed are kept.
- A second decision is refused with "one pending request at a time": confirm or cancel the open dialog first.

## Appendix A: the two lab pages in depth (optional)

Both labs are pages of their own: **Crypto Lab** and **Stego Lab** in the sidebar under Live console, or in the
console's view bar. A running console session waits on the server while you are there. Each page starts with a finished
example, so nothing has to be typed.

### A.1 Crypto Lab in depth

1. **Tour.** One message in six steps, drawn in 3D: agree on a key, make the key, scramble, seal, send, check and open.
   Press **Play** or the arrow keys. The values on the right belong to this very message; the key itself never appears,
   only its fingerprint. Type a message of your own and press **Encrypt this message**.
2. **Flip one bit on the way.** Turn the switch on and go to the last step: the message is refused.

   > "One flipped ciphertext bit flips exactly one plaintext bit in counter mode. That is why GCM needs the tag. The tag
   > changes in about half of its bits."

3. **Ciphers.** The same picture under AES-GCM, ChaCha20, CBC and ECB. Under ECB you can still see the picture.
4. **Attacks.** Five of them, each without and with its protection: changing a message, sending it again, standing in
   the middle, using a nonce twice, and asking a server that says too much.
5. **Files, Passwords, Signatures.** Lock a file of up to 256 MB, see how long a password lasts under five ways to
   store it, sign a text and change one letter.
6. **Inside AES.** All 14 rounds of one block, step by step, with every equation in numbers, and the benchmark.

### A.2 Stego Lab in depth

1. **Hide.** An example is already hidden. Drag the line to compare before and after, press on the picture to look at
   single pixels, and use **Next changed pixel** to see a last bit that changed. Any file and any photo up to 16
   megapixels work.
2. **How it works.** The first letter goes into the last bits of three real pixels, in 3D. Below it: the same message
   hidden in four ways, with every changed pixel in red.
3. **Read it back.** The reader gets only the picture and the password.
4. **Detect.** Six tests look at the picture before and after.

   > "The test our detector uses compares pairs of values. Plain text slips past it, even when it fills the whole
   > picture, because its bits are not evenly mixed. RS analysis and sample pairs still see it."

   **Run the comparison** shows how often each test is right on twelve pictures, false alarms included.
5. **Does it survive?** Seventeen kinds of damage: JPEG, cropping, resizing, blur and more. The last-bit methods are gone
   after almost all of them; the JPEG-safe method survives 15 of 17 with the sample photo.
6. **Sound.** The same with a melody. Play the difference alone: it had to be made 8,192 times louder.

### A.3 Results

Open the **Results** tab. Every measured number from this session is there: crypto timings and avalanche,
stego metrics, DETECT verdicts, Precog precision@1, ECE and the game score. Each row names the code that
produced it. Export as **CSV**, **JSON** or **LaTeX** for the report.

## Questions you may be asked

- **"Is the AES trace real?"** Yes. `aes_trace.py` implements FIPS-197 step by step and asserts that its
  output equals the library's for every traced block. The badge would turn red otherwise, and the contract
  test `test_lab_crypto.py` fails the build.
- **"Why does flipping one ciphertext bit only change one plaintext bit?"** GCM uses CTR mode for
  confidentiality. Integrity comes from the GHASH tag, which is why tampering is caught.
- **"Can LSB stego be detected?"** Yes, from about 10% of the room used: RS analysis and sample pairs then find it in
  most pictures. The project's first test (pairs of values) catches encrypted data but misses plain text. Below 3% it
  is hard to tell from a clean picture, unless the message can simply be read.
- **"Is this attacking anything?"** No. The network, hosts, weaknesses (`DEMO-xxxx` identifiers) and traffic
  are generated. The SIMULATION badge stays on screen the whole time.
- **"Can the tap decrypt any traffic?"** Only this channel's, and only because the simulation hands it the session
  key (limit 1 above). The key is shown only as a 16-hex fingerprint.
- **"Does the honeytoken survive if they convert the image?"** A lossless copy, yes. JPEG recompression, no
  (limit 2 above).
