# Precog paper metrics

Generated from held-out routes and repeatable in-process checks.

## Forecast evaluation

Held-out split: 240 training routes / 60 held-out routes; n = 139 forecasts; engine alpha = 0.01.

| Ranker | Precision@1 | SE@1 | Precision@3 | ECE | >3 candidates |
|---|---:|---:|---:|---:|---:|
| Markov model | 0.5827 | 0.0418 | 1.0 | 0.0479 | 0.0 |
| Rule-based | 0.6043 | 0.0415 | 1.0 | 0.0384 | 0.0 |
| Uniform | 0.5971 | 0.0416 | 1.0 | 0.0 | 0.0 |

### Markov calibration bins

| Bin | Mean confidence | Observed rate | Candidate predictions |
|---|---:|---:|---:|
| 0.0–0.1 | None | None | 0 |
| 0.1–0.2 | 0.1543 | 0.1667 | 60 |
| 0.2–0.3 | 0.2819 | 0.2857 | 21 |
| 0.3–0.4 | 0.3701 | 0.3833 | 60 |
| 0.4–0.5 | 0.4553 | 0.5333 | 75 |
| 0.5–0.6 | 0.5386 | 0.3878 | 49 |
| 0.6–0.7 | None | None | 0 |
| 0.7–0.8 | 0.7181 | 0.7143 | 21 |
| 0.8–0.9 | None | None | 0 |
| 0.9–1.0 | 1.0 | 1.0 | 26 |

## Shadow threshold study

| τ | Coverage | Precision | False-shadow rate | Triggered |
|---:|---:|---:|---:|---:|
| 0.00 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.05 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.10 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.15 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.20 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.25 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.30 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.35 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.40 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.45 | 1.0 | 0.5827 | 0.4173 | 139 |
| 0.50 | 0.6906 | 0.625 | 0.375 | 96 |
| 0.55 | 0.5683 | 0.6835 | 0.3165 | 79 |
| 0.60 | 0.3381 | 0.8723 | 0.1277 | 47 |
| 0.65 | 0.3381 | 0.8723 | 0.1277 | 47 |
| 0.70 | 0.3381 | 0.8723 | 0.1277 | 47 |
| 0.75 | 0.1871 | 1.0 | 0.0 | 26 |
| 0.80 | 0.1871 | 1.0 | 0.0 | 26 |
| 0.85 | 0.1871 | 1.0 | 0.0 | 26 |
| 0.90 | 0.1871 | 1.0 | 0.0 | 26 |

## Graph search

BFS and Dijkstra reachability agree: **True**. Dijkstra cost is the sum of max(1 − edge probability, 1e−9).

| From | To | BFS hops | BFS route | Dijkstra route | Dijkstra cost | Simple paths ≤6 hops |
|---|---|---:|---|---|---:|---:|
| host-a | db-server | 2 | host-a → file-server → db-server | host-a → server-b → db-server | 0.11 | 6 |
| host-a | domain-controller | 2 | host-a → file-server → domain-controller | host-a → server-b → db-server → domain-controller | 0.36 | 10 |
| host-b | db-server | 2 | host-b → file-server → db-server | host-b → server-b → db-server | 0.11 | 6 |
| host-b | domain-controller | 2 | host-b → file-server → domain-controller | host-b → server-b → db-server → domain-controller | 0.36 | 10 |
| server-b | db-server | 1 | server-b → db-server | server-b → db-server | 0.09 | 2 |
| server-b | domain-controller | 2 | server-b → db-server → domain-controller | server-b → db-server → domain-controller | 0.34 | 3 |
| file-server | db-server | 1 | file-server → db-server | file-server → db-server | 0.09 | 1 |
| file-server | domain-controller | 1 | file-server → domain-controller | file-server → domain-controller | 0.25 | 2 |
| db-server | db-server | 0 | db-server | db-server | 0.0 | 1 |
| db-server | domain-controller | 1 | db-server → domain-controller | db-server → domain-controller | 0.25 | 1 |
| domain-controller | db-server | None |  |  | None | 0 |
| domain-controller | domain-controller | 0 | domain-controller | domain-controller | 0.0 | 1 |

## Shadow telemetry

| Runs | Mean engagement seconds | SD | Mean commands after Shadow | SD | Shadow-to-Cut success | Deterministic normalized events |
|---:|---:|---:|---:|---:|---:|---|
| 20 | 0.2391 | 0.0222 | 3 | 0.0 | 1.0 | False |

## Crypto sanity

| Round trips | Tamper attempts rejected | All tampering rejected | Mean encrypt + decrypt (µs) |
|---:|---:|---|---:|
| 1000 | 1000/1000 | True | 3.44 |

## Notes

- Forecast metrics use only the held-out 20% route sequences; the golden path is excluded from training and scoring.
- A route sequence is the split unit because sequences.json has no separate route ID field.
- Precision@3 is trivially 100% when candidate sets contain at most three hosts; the reported fraction shows how often larger sets occur.
- The existing golden-path-shadow scenario has no attack attempt before Cut; its only attempt is after Cut, so it cannot yield shadowed=true for the same forecast that must later be blocked.
- VIZ currently marks the host contained during a Shadow confirmation before GRAPH can apply the channel Shadow; the HTTP golden path reports this mismatch and the E2E test skips at that point.
- No in-process socketpair fallback is present in GRAPH's channel router; hosted demos require loopback TCP sockets to work.
- Replay and GRAPH channel hooks ran in-process; analyst actions called channel.shadow/cut directly at pause points.
- This isolates channel telemetry from the VIZ confirm flow; it does not validate signed HTTP confirmation.
- Timestamps, session IDs and the time-derived duration in the final cut summary are omitted from the determinism comparison; key material and nonces are never exported.
- Event determinism did not hold: the session-tagged decoy payroll image's byte count, ciphertext length and entropy varied between runs; this is produced by graph/graph_channel/honeytoken.py. See determinism_differences.
- ReplayController has no seed parameter; per-run seed labels are recorded, but OS-backed crypto and session-tagged honeytokens are not seeded.
