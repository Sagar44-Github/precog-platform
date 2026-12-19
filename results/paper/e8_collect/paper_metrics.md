# Precog paper metrics

Generated from held-out routes and repeatable in-process checks.

## Forecast evaluation

Held-out split: 240 training routes / 60 held-out routes; n = 149 forecasts; engine alpha = 0.01.

| Ranker | Precision@1 | SE@1 | Precision@3 | ECE | >3 candidates |
|---|---:|---:|---:|---:|---:|
| Markov model | 0.651 | 0.039 | 1.0 | 0.0572 | 0.0 |
| Rule-based | 0.6376 | 0.0394 | 1.0 | 0.0417 | 0.0 |
| Uniform | 0.5503 | 0.0408 | 1.0 | 0.0 | 0.0 |

### Markov calibration bins

| Bin | Mean confidence | Observed rate | Candidate predictions |
|---|---:|---:|---:|
| 0.0–0.1 | None | None | 0 |
| 0.1–0.2 | 0.147 | 0.2 | 60 |
| 0.2–0.3 | 0.2981 | 0.2222 | 27 |
| 0.3–0.4 | 0.394 | 0.2833 | 60 |
| 0.4–0.5 | 0.4607 | 0.5053 | 95 |
| 0.5–0.6 | 0.5364 | 0.5143 | 35 |
| 0.6–0.7 | None | None | 0 |
| 0.7–0.8 | 0.7019 | 0.7778 | 27 |
| 0.8–0.9 | None | None | 0 |
| 0.9–1.0 | 1.0 | 1.0 | 27 |

## Shadow threshold study

| τ | Coverage | Precision | False-shadow rate | Triggered |
|---:|---:|---:|---:|---:|
| 0.00 | 1.0 | 0.651 | 0.349 | 149 |
| 0.05 | 1.0 | 0.651 | 0.349 | 149 |
| 0.10 | 1.0 | 0.651 | 0.349 | 149 |
| 0.15 | 1.0 | 0.651 | 0.349 | 149 |
| 0.20 | 1.0 | 0.651 | 0.349 | 149 |
| 0.25 | 1.0 | 0.651 | 0.349 | 149 |
| 0.30 | 1.0 | 0.651 | 0.349 | 149 |
| 0.35 | 1.0 | 0.651 | 0.349 | 149 |
| 0.40 | 1.0 | 0.651 | 0.349 | 149 |
| 0.45 | 0.7248 | 0.6944 | 0.3056 | 108 |
| 0.50 | 0.5973 | 0.7416 | 0.2584 | 89 |
| 0.55 | 0.3624 | 0.8889 | 0.1111 | 54 |
| 0.60 | 0.3624 | 0.8889 | 0.1111 | 54 |
| 0.65 | 0.3624 | 0.8889 | 0.1111 | 54 |
| 0.70 | 0.3624 | 0.8889 | 0.1111 | 54 |
| 0.75 | 0.1812 | 1.0 | 0.0 | 27 |
| 0.80 | 0.1812 | 1.0 | 0.0 | 27 |
| 0.85 | 0.1812 | 1.0 | 0.0 | 27 |
| 0.90 | 0.1812 | 1.0 | 0.0 | 27 |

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
| 20 | 0.243 | 0.0182 | 4 | 0.0 | 1.0 | True |

## Crypto sanity

| Round trips | Tamper attempts rejected | All tampering rejected | Mean encrypt + decrypt (µs) |
|---:|---:|---|---:|
| 1000 | 1000/1000 | True | 4.56 |

## Notes

- Forecast metrics use only the held-out 20% route sequences; the golden path is excluded from training and scoring.
- A route sequence is the split unit because sequences.json has no separate route ID field.
- Precision@3 is trivially 100% when candidate sets contain at most three hosts; the reported fraction shows how often larger sets occur.
- The existing golden-path-shadow scenario has no attack attempt before Cut; its only attempt is after Cut, so it cannot yield shadowed=true for the same forecast that must later be blocked.
- VIZ's mode-aware containment service is integrated and LEAD-CORE passes the requested mode. The HTTP E2E reaches Cut, but the GRAPH scenario has no pre-Cut attempt to resolve a forecast with shadowed=true.
- No in-process socketpair fallback is present in GRAPH's channel router; hosted demos require loopback TCP sockets to work.
- Replay and GRAPH channel hooks ran in-process; analyst actions called channel.shadow/cut directly at pause points.
- Analyst actions call the real channel hook directly; signed HTTP confirmation is checked by test_e2e_shadow_cut.py.
- Timestamps, session IDs and the time-derived duration in the final cut summary are omitted from the determinism comparison; key material and nonces are never exported.
- ReplayController has no seed argument; this comparison repeats one fixed scenario seed and resets its session counter, while OS-generated channel keys and nonces stay random.
