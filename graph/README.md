# graph/ â€” GRAPH's folder

Only GRAPH edits files in this folder (plus GRAPH's own sub-folder `web/src/areas/mobile/`).

- `graph_replay/` â€” replay controller and writer, scenario files, scenario generator
- `graph_net/` â€” live attack graph and static topology

Build guide: `docs/` (GRAPH build guide).
- `graph_channel/` - deception channel: LSB steganography, X25519/AES-GCM crypto, real/decoy responders, socket router, tap, honeytokens, telemetry, and the `channel` hook (Shadow, then Cut). Demo: `python graph/tools/demo_replay.py --scenario golden-path-shadow`.
