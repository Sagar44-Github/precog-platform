# Context notes for the IEEE paper (Step 0)

Written 2026-12-19 on branch `paper` (git worktree `../precog-platform-paper`), created from tag
`paper-source-2026-12` = `cc5e04570e2bc49a238b398fce0b0735bfd0eefb` (tip of `lead-core-merge` at the time).
Experiment scripts and outputs were added on `paper`; no system code was changed.

## 1. What exists

### Project documents read
| File | What it gave the paper |
| --- | --- |
| `README.md`, `docs/MASTER_PROJECT_DOCUMENT.md`, `docs/PRD_*`, `docs/TRD_*`, `docs/UI_UX_Brief.md` | Scope: defensive SOC *simulation*, Detect-Forecast-Act-Re-evaluate loop, replay mode, no live enforcement |
| `docs/PART2_REPORT.md` | Test totals (931 passed, 1 skipped), 78 contracts, 83/83 demo e2e, 5-of-5 golden-path rehearsal latencies |
| `docs/crypto_stego_audit.md` | Exact channel protocol (X25519, HKDF-SHA256 salt=session id, info=`precog-channel-v1`, AES-256-GCM, nonce = dir(4 B) ‖ seq(8 B), AAD = `session_id|direction|seq`), Ed25519 tokens (60 s, single use), audit hash chain, LSB layout, honeytoken tag layout, section 6 limits |
| `docs/crypto_stego_demo_script.md`, `docs/BRANCH_CLEANUP.md`, `docs/INTEGRATION_LOG.md` | Demo flow, branch history, integration decisions |
| `docs/graphics_techniques.md` §9 | Console FPS/draw calls per preset (High: 52.1-57.8 FPS; Medium is held at the 60 Hz cap) |
| `docs/PRECOG_PREDICTION_AUDIT.md` | Honest forecast results for demo-6 and four synthetic packs; definition caveats (Top-3 hit is the legacy `precision_at_3`) |
| `DETECT_CONTRIBUTION_REPORT.md` | DETECT module scope |
| Phase-1 report (`../D5 PHASE 1 REPORT.pdf`, `../Phase 1 Report D5.pdf`) | Project title "PreCog: Predictive Cognition Engine for Cyber Threat Forecasting", team and guide, related-work summaries (Amin 2021, Wu 2022, Liu & Guo, King & Huang) |
| `../Literature_Survey_Excel.xlsx` (sheet 1) | Facts for Amin 2021, Wu 2022, Li 2023, Wang 2024, Zhu 2025 (venue, data, method, limits, gap) |
| `../Literature_Survey_Precog_Enhanced_v4.pdf` | Full reference for Zhu et al. 2025 (TDSC 22(2):1431-1447, DOI 10.1109/TDSC.2024.3444781) and three other 2025 papers |
| `detect/offline_model/vendor/.../LCCDE_IDS_GlobeCom22_paper.pdf` | LCCDE authors/title (Yang, Shami, Stevens, de Rusett, IEEE GLOBECOM 2022) |

### Result files found (before this work)
| File | Content | Note |
| --- | --- | --- |
| `detect/offline_model/results/dataset_summary.json` | 56,661 rows in, 81 NaN/inf, 12,537 duplicates removed, 44,043 rows out; class counts | |
| `detect/offline_model/results/metrics_summary.json` | Full run (CatBoost 1000 it., SMOTE target 1000, seed 0): stratified 80/20 + six leave-one-attack-out hold-outs, per-class F1, leaders | Full run = second block of `experiments.csv` (09:09-09:14 UTC); first block (10.7 s) is the `--quick` run |
| `detect/offline_model/results/detection_report.json` | LCCDE P 0.9978, R 0.9971, F1 0.9974, FPR 0.0023; unseen rates Bot 0.00, BruteForce 0.06, DoS 0.03, Infiltration 0.00, PortScan 0.04, WebAttack 0.01 | matches the full run |
| `packs/*/evaluation.json`, `lead-core/precog/results/precog_evaluation.json` | Forecast evaluation per workspace (seed 0 for demo-6, pack seeds for synthetic packs) | |
| `lead-core/integration/results/paper_metrics.{json,md}` | Collector output with split seed **42**: Markov Top-1 0.5827 < rule 0.6043 and uniform 0.5971 (n=139) | **Contradicts** the seed-0 result (0.6510): the forecast advantage is split-dependent. The paper therefore reports results over 30 split seeds |
| `results/stego_report.json` | 200 synthetic covers (128×128), 10/25/50/100 % capacity: detection 1.0 at every rate, clean FPR 0.0 | Covers are smooth synthetic gradients, easy for the chi-square test |
| `results/paper_repro/*` | Earlier ad-hoc scripts; `p7` used primitive logic, not repository modules | Not used as evidence; superseded by `scripts/paper/` |
| `web/e2e-artifacts/rehearsal/golden_path-runs.log` (gitignored, main checkout) | 5/5 runs; latencies in PART2_REPORT | Re-run on `paper` and saved under `results/paper/` |

### Code read (the method section describes exactly this)
| Area | File(s) | Facts used |
| --- | --- | --- |
| Forecast model | `lead-core/precog/precog_engine/model.py` | First-order Markov over host IDs, additive smoothing α over the *feasible* candidate set, α grid 0.01-20 chosen by validation NLL on a split of the training routes; optional route-stage/zone context mixture (used only by packs with zone metadata) |
| Forecast evaluation | `precog_engine/evaluation.py`, `metrics.py` | Route-held-out split (`split_sequences`, seed), Top-1 with SE, Top-3, MRR, log loss, calibration bins of width 0.1 over **every ranked target** (Top-3), ECE; uniform baseline ranks candidates alphabetically (deterministic tie-break); rule baseline ranks by edge exploit probability |
| Live engine | `precog_engine/engine.py` | Forecast on compromise, resolve on attempt, `response_applied`, containment success |
| Topology | `graph/graph_net/topology.py`, `live_graph.py` | networkx DiGraph; reachability `nx.descendants` (BFS); `distance` = BFS shortest path length; `paths` = Yen k-shortest simple paths; host states normal/compromised/shadowed/contained; refused transition contained→shadowed |
| Graph search in metrics | `lead-core/integration/collect_metrics.py` | Explicit BFS (deque), Dijkstra (heap, cost max(1−p,1e−9)), DFS-based bounded simple-path count |
| Range generator | `lead-core/backend/addons/lab/netgen.py` | Presets demo-6, office-40, enterprise-120, datacenter-150 (seeded); Dijkstra on −log p (`most_likely_path`); BFS physical path |
| Sequences | `graph/graph_replay/generator.py`, `training/sequences.json` | 300 routes, seed 0, four attacker profiles, demo-6 topology, entry host-a 0.7 / host-b 0.3, stop chance 0.15 |
| Channel crypto | `graph/graph_channel/crypto.py`, `router.py`, `tap.py` | As in the audit doc; tap decrypts with the router-provided key (assumed recovered from the compromised host) |
| Honeytoken / LSB | `graph/graph_channel/honeytoken.py`, `lsb.py` | Tag `PCHT1|len|sid|HMAC-SHA256(k, "PCHT1|"‖sid)`, sequential LSB in R,G,B, PNG only, capacity W·H·3/8 − 8 B |
| Stego detection | `detect/detect_events/stego.py` | Pairs-of-values χ² over prefix windows 10/25/50/100 %, suspicious if p ≥ 0.5, min 4 pairs; entropy threshold 7.0 bits/byte for payloads ≥ 1024 B (`events.py`) |
| Stego metrics | `lead-core/backend/addons/lab/stego_lab.py` | `mse`, `psnr`, `ssim` (on luma), `generate_cover(kind,size,seed)` |
| Signed confirmation | `lead-core/backend/addons/signing.py` | Ed25519 token over {action_id, target_host, mode, nonce, exp}, TTL 60 s, single-use nonce store |
| Audit chain | `detect/detect_events/audit.py` | `hash_i = SHA-256(hash_{i−1} ‖ canonical JSON)`, genesis "GENESIS", `verify()` returns first broken index |
| Containment | `viz/viz_containment/containment.py` | propose → pending_confirmation (absolute `expires_at`, default 60 s) → confirm/cancel/expire; one pending action at a time |
| End-to-end | `lead-core/integration/golden_path.py`, `web/scripts/golden-rehearsal.mjs` | 35 checks/run; latencies from `perf_counter`, state polled every 50 ms |

## 2. What is missing (and what was done about it)

| Missing | Action |
| --- | --- |
| Tag `paper-source-2026-12` | Created at `cc5e045` (annotated tag) |
| Earlier paper draft (`main.tex`) | None exists anywhere in the repository or the parent folder; author block written from the brief |
| Multi-seed forecast results | New script `scripts/paper/e2_e3_forecast.py` (30 split seeds) |
| τ sweep with containment success and decoy cost | Same script → `results/tau_sweep.csv` |
| Graph runtime benchmarks on 6/40/120/150 hosts | New `scripts/paper/e4_graph_bench.py` |
| Crypto timings vs message size, tamper/replay against repository modules, avalanche, entropy for ≥1 KiB | New `scripts/paper/e5_crypto.py` |
| MSE/PSNR/SSIM vs payload; χ² on non-gradient covers; JPEG survival at several qualities | New `scripts/paper/e6_stego.py` (also re-runs `detect/tools/run_stego_experiment.py`) |
| Audit edit/insert/delete tests | New `scripts/paper/e7_audit.py` |
| Fresh golden-path run on the tagged code | Re-run `web/scripts/golden-rehearsal.mjs`; output copied to `results/paper/` |
| ROC for the flow detector | Not produced: the LCCDE pipeline stores hard labels only; reported precision/recall/F1/FPR instead |
| Literature: titles for Li 2023 and Wang 2024; Babalau & Nadeem 2024, Fang et al. 2022 not in any local file | Found by web search (see `OPEN_ITEMS.md`); must be confirmed by hand |
| Literature survey sheet error | `Literature_Survey_Excel.xlsx` gives Wang et al. as C&S 136, art. 103533; one index lists 103533 as a different paper (IoTSecSim). Flagged in `OPEN_ITEMS.md` |
| LaTeX toolchain | No TeX installation on this machine; the paper is compiled with a standalone Tectonic 0.17.0 (XeTeX) binary kept outside the repository (see `reproduce.md`) |
