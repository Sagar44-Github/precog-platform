# Crypto and Stego demo script (3D cyber range)

A 6–8 minute walkthrough for a viva or a review. Everything shown is a labelled **SIMULATION**: nothing
leaves the machine. Every number on screen is computed by the backend from real code. Nothing is typed into
the page or replayed from a recording.

- Crypto: `graph/graph_channel/crypto.py` (X25519, HKDF-SHA256, AES-256-GCM), traced by
  `lead-core/backend/addons/lab/aes_trace.py`, checked against the `cryptography` library.
- Stego: `graph/graph_channel/lsb.py` (LSB-1 with a `PCL1` header). Detection uses
  `detect/detect_events/stego.py` (pairs-of-values chi-square).
- API: `docs/LAB_API.md`. Contracts: `contracts/schemas/lab_*.schema.json`.

## 0. Setup (before the audience arrives)

```powershell
cd web; npm run build; cd ..
.venv\Scripts\python.exe lead-core\backend\run_app.py
```

Open `http://127.0.0.1:5000/app/console`, sign in, and pick **Demo network (6 hosts)** in **Sandbox** mode.
Switch the console view bar from **Simple** to **Advanced**: the demo uses the full tool strip and the Crypto and
Stego tabs. (Simple is the default for first-time users: a goal banner, a few suggested actions, fewer controls.)
Use the **High** quality preset on a laptop GPU (Medium on integrated graphics).

- **First visit.** The 30-second Welcome tour starts by itself. Press **Skip tour** or **Esc** before the
  audience arrives. To show it again, or to reset for the next audience: **(?)** → **Reset tour progress**.
- **Hands-free opening (optional).** **(?)** → tick **Presenter mode** → **Start** the **Red team** tour. It plays
  all nine attacker actions in a fixed-seed sandbox and ends in the Crypto Lab and the Stego Lab, every step
  labelled as a simulation, with larger text for a projector. **Esc** stops it at any step; **Back** goes back.
- **Camera.** Drag pans, right-drag (or Alt+drag) rotates, the wheel zooms towards the cursor, WASD/arrows pan.
  **Fit view**, **Top-down** and **Reset camera** sit in the bottom-right corner, with the minimap toggle.
- **Layout.** If the map is cluttered, **Arrange layout** (bottom-right) lets you drag hosts and districts; it
  changes only the picture, never the simulation, and **Reset layout** puts everything back.

## 1. The city (30 s)

> "This is a digital twin of a small office network, generated from a seed. Each district is a network zone.
> Red is what happened, violet is what Precog predicts, teal is what the defender did."

- Right-click **Workstation A** (click without dragging; a right-drag rotates) → the action ring → **Initial access**. A red light trail runs in from the
  internet globe. If the break-in works, a breach crystal and heat haze appear over the host.
- Precog's violet cones fan out from the foothold with % labels. Those labels are the model's
  probabilities, and the Forecast tab lists the same numbers.

## 2. Encrypted command-and-control (1 min)

- With the attacker's host selected, press **8** (Encrypted C2). Gold lock-shaped particles fly to the
  internet. That packet is a real AES-256-GCM ciphertext. The timeline entry carries its size and nonce.
- Press **Shift+I** (Inspect traffic) on the same host, then **8** again. The inspector flips one bit in
  transit: the packet dissolves into red shards and the receiver rejects it, because the GCM tag no longer
  verifies.

> "We did not program 'tampered packets fail'. The receiver runs the real decrypt, and it throws `InvalidTag`."

## 3. Crypto Lab (2–3 min)

Click **Crypto Lab** in the console view bar. The camera flies up to the cipher engine.

1. **Encrypt & trace.** The pipeline shows the timing of each stage: X25519 key pairs, the shared secret,
   HKDF, then AES-GCM. The green badge **verified against library** means the traced ciphertext and tag are
   byte-for-byte the same as the `cryptography` library's.
2. **Play rounds.** The 4×4 cube grid is the AES state (column-major, as in FIPS-197). It starts from the GCM
   counter block. Each of the 14 rounds runs SubBytes → ShiftRows → MixColumns → AddRoundKey. During
   AddRoundKey the four round-key words light up on the key-schedule conveyor. Scrub with the slider, or step
   with the arrows.
3. **Equations.** KaTeX shows each formula twice: symbolic, then with the real numbers of this message.
   **Copy as LaTeX** puts them on the clipboard for the report.
4. **Tamper in transit.** Leave bit 0 of the ciphertext and press **Flip & send**. The packet from A to B
   breaks and B's shield lights up. The panel shows the expected and received tags and how many of their
   128 bits differ.
5. **Avalanche.** The 128-tile wall lights the tag bits that changed.

   > "CTR mode is malleable: one flipped ciphertext bit flips exactly one plaintext bit. That is why GCM needs
   > the tag. The tag changes in about half of its bits, and so does a full AES block when one plaintext or
   > key bit changes."

   The per-round chart shows diffusion for a 1-bit plaintext change. In a recorded run: 1 differing state
   bit after round 0, 13 after round 1, 48 after round 2, and about 64 of 128 (half) from round 3 to round 14.
6. **Rotate keys.** A new X25519 generation changes about half of the 256 key bits. The old ciphertext no
   longer decrypts under the new key.
7. **Benchmark.** 40 runs per size from 16 B to 64 KiB give the mean ± standard deviation and the
   throughput, exportable as CSV or JSON. Ciphertext entropy approaches 8 bits/byte as messages grow.

## 4. Stego Lab (2 min)

Click **Stego Lab**.

1. **Embed** (city cover, 128×128, sealed mode). The cover and stego images rise as height fields (height =
   luma). The changed pixels pulse in red above the stego surface. The capacity column shows how much of
   the 6,136-byte capacity is used.
2. **Bit-planes.** Drag the slider from 7 down to 0. The high planes look like the picture. Plane 0 (the
   LSBs) looks like noise, and its red marks are exactly the bits the embedding flipped.
3. **Quality.** MSE, PSNR and SSIM are computed from the two images. KaTeX shows each formula with the
   numbers filled in. Typical result: PSNR above 60 dB, SSIM ≈ 0.9999, so it is invisible to the eye.
4. **Steganalysis.** The chi-square p-value on the stego image is higher than on the cover, because LSB
   embedding equalises each pair of values (2k, 2k + 1). The **Capacity sweep** chart shows this: as more
   capacity is used, PSNR falls and the chi-square p rises toward "suspicious".
5. **Extract** recovers the message (the extraction stream rises from the surface). **Wrong key** finds the
   header and the bytes, but AES-GCM authentication fails, and the particles shatter.
6. **Over capacity.** The server refuses, and the panel shows the bits needed against the bits available.

## 5. Results (30 s)

Open the **Results** tab. Every measured number from this session is there: crypto timings and avalanche,
stego metrics, DETECT verdicts, Precog precision@1, ECE and the game score. Each row names the code that
produced it. Export as **CSV**, **JSON** or **LaTeX** for the report.

## Questions you may be asked

- **"Is the AES trace real?"** Yes. `aes_trace.py` implements FIPS-197 step by step and asserts that its
  output equals the library's for every traced block. The badge would turn red otherwise, and the contract
  test `test_lab_crypto.py` fails the build.
- **"Why does flipping one ciphertext bit only change one plaintext bit?"** GCM uses CTR mode for
  confidentiality. Integrity comes from the GHASH tag, which is why tampering is caught.
- **"Can LSB stego be detected?"** At high capacity use, yes: the chi-square test flags it, and the sweep
  shows where. At low use it is statistically close to the cover.
- **"Is this attacking anything?"** No. The network, hosts, weaknesses (`DEMO-xxxx` identifiers) and traffic
  are generated. The SIMULATION badge stays on screen the whole time.
