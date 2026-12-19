# Evidence log

Each number in `main.tex`, its tables and its figures is listed below with the file it comes from, the key or column,
and the command that produced that file. Paths are relative to the repository root on branch `paper`.

## Code under test

| Item | Value |
| --- | --- |
| Tag | `paper-source-2026-12` (annotated, created for this paper on 2026-12-19; pushed to `origin` on 2026-12-20, tag object `92f5f75`) |
| Commit | `cc5e04570e2bc49a238b398fce0b0735bfd0eefb` (`git rev-parse paper-source-2026-12^{commit}`) |
| Branch with the experiment scripts | `paper`, created from the tag. No file outside `scripts/paper/`, `results/paper/`, `results/tau_sweep.csv` and `docs/paper/` was added or changed |
| Commit check | Each JSON output from E2, E4, E5, E6 and E7 records `environment.commit = cc5e04570e…` |
| Run dates | 2026-12-19 (UTC timestamps in each JSON `environment.generated_at` and at the top of each log) |

## Machine and software (Section V)

| Value in paper | Source | Command |
| --- | --- | --- |
| Intel Core i5-11320H, 4 cores, 8 threads | `Get-CimInstance Win32_Processor`: "11th Gen Intel(R) Core(TM) i5-11320H @ 3.20GHz", NumberOfCores 4, NumberOfLogicalProcessors 8; JSON `environment.processor` = "Intel64 Family 6 Model 140" | PowerShell, 2026-12-20 |
| 8 GiB of memory | `(Get-CimInstance Win32_PhysicalMemory \| Measure-Object Capacity -Sum).Sum` = 8,589,934,592 bytes (7.7 GiB usable) | PowerShell, 2026-12-20 |
| Windows 11 | OS = Windows 11 Home Single Language 10.0.26300; Python reports `Windows-10-10.0.26300-SP0` | `environment.platform` |
| Python 3.11.9, NumPy 1.24.0, NetworkX 3.6.1, cryptography 50.0.2, Pillow 11.0.0, SciPy 1.15.3 | `results/paper/e2_forecast.json` `environment` (the same in e4, e5, e6 and e7) | see E2 |
| LightGBM 4.7.0, XGBoost 3.2.0, CatBoost 1.2.10, scikit-learn 1.9.1, imbalanced-learn 0.14.2 | `results/paper/e1_detect/seed0_full/metrics_summary.json` → `environment` | see E1 |
| Figures: matplotlib 3.11.2 | `detect/offline_model/.venv` | `python -c "import matplotlib; print(matplotlib.__version__)"` |
| Typesetting: Tectonic 0.17.0 (XeTeX) | `tectonic --version` | see `reproduce.md` |

## Tests and integration checks (Section V)

| Value | Source | Command / status |
| --- | --- | --- |
| 931 passed, 1 skipped, 0 failed | `results/paper/pytest_full.txt` (progress dots: 931 `.`, 1 `s`, no `F`/`E`; counted by `verify_numbers.py`) | `.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider > results/paper/pytest_full.txt` on the tagged commit. The run ends in a warning summary with no final count line, so the count comes from the dots |
| 78 contract checks | `docs/PART2_REPORT.md` line 27 | **Not re-run** for the paper (cited as such in the text) |
| 83 browser end-to-end checks | `docs/PART2_REPORT.md` line 29 (`scripts/demo-e2e.mjs`, 83/83) | **Not re-run** (cited as such) |

## E1 Flow detection (Section VI-A, Table I, Fig. 2, abstract)

Dataset: `detect/offline_model/vendor/Intrusion-Detection-System-Using-Machine-Learning/data/CICIDS2017_sample.csv`
(the sample published with the LCCDE code). Split: stratified 80/20. Seeds: 0 (full run with hold-outs), 1–4 (stratified only).

Commands (from `detect/offline_model`):

```
.venv/Scripts/python.exe run_evaluation.py --data vendor/Intrusion-Detection-System-Using-Machine-Learning/data/CICIDS2017_sample.csv --out ../../results/paper/e1_detect/seed0_full --seed 0
.venv/Scripts/python.exe run_evaluation.py --data <same> --out ../../results/paper/e1_detect/seed<N>_stratified --seed <N> --skip-holdout   (N = 1..4)
```

| Value | Source file → key |
| --- | --- |
| 56,661 rows in; 81 rows with missing/infinite values; 12,537 duplicates; 44,043 rows out | `e1_detect/seed0_full/dataset_summary.json` → `cleaning.rows_in`, `rows_with_missing_or_infinite_values`, `duplicate_rows_removed`, `rows_out` |
| Class counts 21,687 / 16,429 / 2,143 / 1,987 / 1,437 / 324 / 36 | same file → `class_counts` (BENIGN, DoS, WebAttack, BruteForce, Bot, PortScan, Infiltration) |
| 8,809 test flows | `metrics_summary.json` → `stratified.test_rows` (all five seeds) |
| SMOTE 1,000 per small class; CatBoost 1,000 iterations | `metrics_summary.json` → `stratified.smote.target_per_class`, `catboost_iterations` |
| Table I (precision, recall, F1, FPR %, macro-F1; mean and SD over seeds 0–4) | `seed{0..4}*/metrics_summary.json` → `stratified.models.<Model>.{precision,recall,f1,false_positive_rate,macro_f1}`; table built by `scripts/paper/make_tables.py` (`detection()`), SD = sample SD (n−1) |
| "F1 of about 0.997", abstract "F1 0.997" | LCCDE mean F1 0.99722 (Table I) |
| "FPR near 0.3%" | means 0.27, 0.29, 0.30, 0.30 % |
| "XGBoost has the highest recall, F1 and macro-F1" | Table I means 0.9976 / 0.9974 / 0.9780 |
| "within one standard deviation" | F1 spread 0.9970–0.9974 vs SD 3–5 × 10⁻⁴; macro-F1 spread 0.964–0.978 vs SD 0.016–0.024 |
| Mean per-class F1 ≥ 0.94 except infiltration (Fig. 2 grey bars, error bars = SD) | `metrics_summary.json` → `stratified.lccde_per_class_f1` (seeds 0–4). Lowest other class: PortScan 0.948 ± 0.014 |
| Infiltration F1 between 0.73 and 1.00 | per seed 1.0, 0.7273, 0.9231, 0.8333, 0.8333 |
| "about seven [infiltration rows] in each test set" | 36 × 0.2 = 7.2 (derived) |
| Unseen-type detection 0 % (bot, infiltration) to 6.1 % (brute force) (Fig. 2 blue bars, abstract "at most 6.1%") | `e1_detect/seed0_full/metrics_summary.json` → `holdout.<Type>.models.LCCDE.unseen_detection_rate`: Bot 0.0, BruteForce 0.0612, DoS 0.0327, Infiltration 0.0, PortScan 0.0435, WebAttack 0.0130 (labels printed on Fig. 2 rounded to two decimals) |
| Fig. 2 | `docs/paper/figures/fig_detection.pdf` from `scripts/paper/make_figures.py` (`fig_detection`) |

## E2 Next-host forecasting (Section VI-B, Table II, Fig. 3, abstract)

Command: `.venv\Scripts\python.exe scripts\paper\e2_e3_forecast.py` (174.9 s; writes `results/paper/e2_forecast.json`,
`e2_forecast_per_seed.csv`, `e3_route_containment.csv`, `results/tau_sweep.csv`, log `e2_e3_forecast.log`).
Splits: route-held-out 80/20 (`precog_engine` `split_sequences`), split seeds 0–29. α, w and source-zone weight
chosen per split by validation NLL on the training routes only.

| Workspace | Data |
| --- | --- |
| demo-6 | `graph/graph_replay/training/sequences.json`: 6 hosts, 300 routes, generator seed 0, no zone context (`workspaces.demo-6.{hosts,routes,generator_seed,uses_zone_context}`); 11 edges from `e4_graph_bench.csv` |
| ent-30, ent-120, ent-300, dc-300 | generated packs `synth-enterprise-30/120/300`, `synth-datacenter-300` (`workspaces.<pack>.hosts` = 30/120/300/300; `routes` between 180 and 360) |

| Value | Source → key (`results/paper/e2_forecast.json`, `workspaces.<ws>.over_seeds` unless stated) |
| --- | --- |
| demo-6 Top-1 0.623 (SE 0.040), rule 0.612, uniform 0.518 (abstract, Table II) | `model_top1.mean` 0.6227, `model_top1_se.mean`, `rule_top1.mean` 0.6120, `uniform_expected_top1.mean` 0.5177 |
| Top-3 = 1.0 on demo-6, † (no candidate set larger than 3) | `model_top3.mean` = `rule_top3.mean` = `uniform_expected_top3.mean` = 1.0; `share_more_than_3.mean` = 0 |
| M−R 0.012, 95 % interval ±0.009, better in 20 of 30 | `workspaces.demo-6.paired_differences.model_minus_rule_top1.{mean, ci95_half_width_t29, seeds_model_better}` |
| M−U 0.105 | `paired_differences.model_minus_uniform_expected_top1.mean` |
| Earlier single split (seed 42) below both baselines | `lead-core/integration/results/paper_metrics.md` (Markov 0.5827, rule-based 0.6043, uniform 0.5971); pre-existing file at the tag |
| Packs: Top-1 0.15–0.25 (abstract) | `model_top1.mean`: 0.247 (ent-30), 0.180 (ent-120), 0.204 (ent-300), 0.153 (dc-300) |
| Enterprise packs: M−R 0.052 to 0.085, better in 27–29 of 30 | `paired_differences.model_minus_rule_top1.{mean, seeds_model_better}` for ent-30/120/300 |
| Enterprise packs: Top-3 M−U 0.066 to 0.135 | `paired_differences.model_minus_uniform_expected_top3.mean` |
| dc-300: gain 0.018; rule wins Top-3 (0.402 vs 0.395); log loss equal to uniform (2.0770 vs 2.0768) | `paired_differences.model_minus_rule_top1.mean`; `rule_top3.mean`, `model_top3.mean`; `model_logloss.mean`, `uniform_logloss.mean` |
| Ranked ECE 0.022–0.046 (abstract "below 0.05") | `model_ece_ranked.mean` for the five workspaces |
| Forecast latency 7.8 µs (demo-6), 67 µs (ent-120) | `workspaces.<ws>.forecast_latency_us_seed0.median` (split seed 0) |
| Table II, all cells | `scripts/paper/make_tables.py` (`forecast()`) from the keys above; `n` = `n_forecasts.mean` rounded; log loss in nats |
| Fig. 3 reliability curves and legend ECE (0.022 demo-6, 0.030 ent-120) | pooled ranked Top-3 predictions over the 30 splits, recomputed in `make_figures.py` (`fig_calibration`) from `results/paper/e2_forecast.json` → `workspaces.<ws>.pooled_calibration_ranked.{bins, ece}`; bins with ≥ 20 predictions plotted |

## E3 Shadow threshold (Section VI-C, Fig. 4, abstract)

Same command and splits as E2. τ = 0, 0.05, …, 1. Every proposal is assumed confirmed; routes are not adapted.

| Value | Source → column |
| --- | --- |
| demo-6, τ ≤ 0.40 identical to τ = 0 | `results/paper/e3_route_containment.csv` rows `demo-6, τ ∈ {0 … 0.4}` (all columns equal; checked by `verify_numbers.py`) |
| Shadow precision 0.623 at τ ≤ 0.40 (= Top-1) (abstract 0.62) | `results/tau_sweep.csv` `precision_mean`, demo-6, τ = 0.4 |
| 88.6 % routes intercepted (abstract 0.89), 0.644 false shadows/route, 12.3 % reach a crown jewel | `e3_route_containment.csv` `route_containment_mean`, `false_shadows_per_route_mean`, `crown_reached_rate_mean`, τ = 0.4 |
| τ = 0.5: precision 0.715; 77.2 %; 0.311 | `tau_sweep.csv` `precision_mean`; `e3_route_containment.csv`, τ = 0.5 |
| τ ≥ 0.75: only single-candidate forecasts (p = 1) trigger; precision 1.0 (abstract 1.00); 42.4 % (abstract 0.42); 79.8 % crown | `tau_sweep.csv` (coverage at τ = 0.75 equals τ = 1); `e3_route_containment.csv` τ = 0.75 |
| Crown jewels = database server and domain controller | `scripts/paper/e2_e3_forecast.py` line 36 (`CROWN = {"demo-6": {"db-server", "domain-controller"}}`) |
| ent-120 τ = 0: 1.66 false shadows/route, 38.1 % intercepted | `e3_route_containment.csv` `synth-enterprise-120`, τ = 0 |
| ent-120 Top-3 set: 44.2 % of moves at 3 decoys/forecast | `tau_sweep.csv` `set_interception_mean`, `set_decoys_per_forecast_mean`, ent-120, τ = 0 |
| "top probability rarely exceeds 0.5" on ent-120 | `tau_sweep.csv` `coverage_mean` for ent-120 at τ = 0.5 is 0.022 (share of forecasts that trigger); routes intercepted at τ = 0.5: 0.025 |
| Fig. 4 | `make_figures.py` (`fig_tau`) from `tau_sweep.csv` and `e3_route_containment.csv` |

## E4 Graph search (Section VI-D, Table III)

Command: `.venv\Scripts\python.exe scripts\paper\e4_graph_bench.py` → `results/paper/e4_graph_bench.{json,csv}`.
Graphs: netgen presets demo-6, office-40, enterprise-120, datacenter-150 (seed 1337); packs ent-300, dc-300.
200 repetitions per query; 3–20 source–target pairs per graph (`queries`).

| Value | Source → column (`e4_graph_bench.csv`) |
| --- | --- |
| Table III, all cells (|V|, |E|, median µs) | `hosts`, `edges`, `median_us_bfs_path`, `median_us_dijkstra_1mp`, `median_us_dijkstra_neglog`, `median_us_nx_descendants`, `median_us_dfs_reach_ref`, `median_us_yen_k10`; table by `make_tables.py` (`graph()`) |
| BFS ≤ 43 µs; reachability ≤ 255 µs; weighted searches up to 1.6 ms (datacenter-150); Yen < 1 ms | column maxima of the same columns |
| BFS and Dijkstra agreed on reachability in every query | `reach_agree`, `bfs_dij_agree` = True on all rows |
| Console polls every 1.5 s | `web/src/shared/usePolling.js` line 5 (`POLL_INTERVAL_MS = 1500`); the E8 HTTP client polls every 50 ms (`lead-core/integration/golden_path.py` line 74, `interval=0.05`) |

## E5 Channel and tokens (Section VI-E, Table IV, Fig. 5)

Command: `.venv\Scripts\python.exe scripts\paper\e5_crypto.py` → `results/paper/e5_crypto.json`, `e5_crypto_timing.csv`. Seed 20261219.

| Value | Source → key (`e5_crypto.json`) |
| --- | --- |
| 10,000 single-bit flips, all rejected (abstract) | `tamper.single_bit_flips`, `tamper.rejected` |
| Wrong seq., direction, session, key: 4 × 1,000 rejected | `tamper.binding_trials_each`, `tamper.binding_rejected` |
| Replayed frame, reused sender seq.: 2 × 1,000 rejected | `replay.{trials, receiver_rejected_replayed_frame, sender_refused_reused_seq}` |
| Token first use 1,000 accepted; replay, altered payload, altered signature, expired: 4 × 1,000 rejected | `ed25519_confirmations.{trials, first_use_accepted, replay_rejected, altered_binding_rejected, altered_signature_rejected, expired_rejected}` |
| Key exchange 539 µs; token issue 64 µs; verify 154 µs (medians) | `handshake_us.median`; `ed25519_confirmations.issue_median_us`, `verify_median_us` |
| Seal ≤ 4 KiB: 3.6–4.6 µs; 1 MiB: 557 µs (556.5), 1.9 GB/s | `timing[].encrypt_median_us`, `timing[bytes=1048576].encrypt_MBps` |
| 60 to 2,000 repetitions per size (Fig. 5 caption) | `timing[].reps` |
| 1-bit plaintext flip → exactly 1 body bit; 50.0 % of tag bits; 1-bit key flip → 50.0 % of body bits | `diffusion.plaintext_1bit_body_bits_changed.{min,max}`, `plaintext_1bit_tag_bits_changed_pct.mean`, `key_1bit_body_bits_changed_pct.mean` |
| Entropy 7.795 at 1 KiB vs expected 7.820; 7.9998 at 1 MiB (both) | `entropy.ciphertexts[bytes=1024 / 1048576].{ciphertext_entropy, expected_uniform_entropy}`. Rule 6: entropy is reported only for n ≥ 1,024 bytes and beside the Miller–Madow expectation 8 − 255/(2n ln 2) |
| Fig. 5 | `make_figures.py` (`fig_crypto`) from `e5_crypto_timing.csv` |
| 60 s token lifetime | `lead-core/backend/addons/signing.py` line 31 (`ttl_seconds=60`) |
| A second proposal for the same host is refused while one is pending | `lead-core/backend/addons/governance.py` line 381 (`overlapping_action`, HTTP 409) |

## E7 Audit chain (Section VI-E, Table IV)

Command: `.venv\Scripts\python.exe scripts\paper\e7_audit.py` → `results/paper/e7_audit.json`. 200-entry log, 1,000 trials per tamper type, seed 99.

| Value | Source → key (`e7_audit.json`, `results.<kind>`) |
| --- | --- |
| 6 × 1,000 (edit, edit+rehash, delete, insert copy, insert forged, swap): exact first index | `correct` = 1000 for each; total 6,000 |
| 3 × 1,000 (truncate tail, forged append, rehashed suffix): undetected, as expected | `expected = "intact"`, `correct` = 1000 |

## E6 Steganography and honeytoken (Section VI-F, Fig. 6)

Commands: `PYTHONPATH=lead-core/backend .venv\Scripts\python.exe detect\tools\run_stego_experiment.py --output results/paper/e6_stego_report_synthetic.json`
(the repository experiment, 200 synthetic gradients, seed 42) and `.venv\Scripts\python.exe scripts\paper\e6_stego.py`
(new cover classes, seed 7) → `results/paper/e6_stego.json`, `e6_stego_rates.csv`. Covers 128 × 128.

| Value | Source → key (`e6_stego.json`, `part_a_detection_quality.<class>`) |
| --- | --- |
| Covers: 100 terrain, 100 city, 100 screenshot crops, 20 photo tiles; 200 synthetic gradients | `<class>.covers`; `e6_stego_report_synthetic.json` `clean_images` |
| Screenshot MSE 0.051, 0.125, 0.250, 0.500 at 10/25/50/100 %; PSNR 61.09–51.14 dB | `screenshot.rates.<r>.mse[0]`, `psnr_db[0]` (mean) |
| Mean SSIM ≥ 0.991 (screenshots, 100 %); 0.998 (terrain) | `<class>.rates.<r>.ssim[0]` (minimum over rates) |
| PSNR(ρ = 1) ≈ 51.1 dB; MSE ≈ ρ/2 | derived: 10 log₁₀(255² / 0.5) = 51.14 |
| Synthetic gradients trivial (FPR 0, all flagged) | `e6_stego_report_synthetic.json` `false_positive_rate` 0.0, `detection_rates` all 1.0; also equals the pre-existing `results/stego_report.json` |
| Terrain and photo flagged before embedding: 70 %, 90 % | `lab-terrain.clean_false_positive_rate` 0.70, `photo.clean_false_positive_rate` 0.90 |
| AUC 0.74–1.00 on terrain and photo | `<class>.rates.<r>.auc` |
| Screenshots: no false positives; 60 % at 10 % (AUC 0.83); 86 % at 100 % (AUC 0.93) | `screenshot.clean_false_positive_rate`, `rates.10%.{detection_rate,auc}`, `rates.100%.{…}` |
| Honeytoken traced in 50/50 after byte copy and PNG re-save (plain, optimised); 0/50 after JPEG q = 100…50; tag bit error ≈ 0.5 | `part_b_honeytoken.<transform>.{sessions, trace_success_rate, tag_bit_error_rate_mean}` |
| Fig. 6 | `make_figures.py` (`fig_stego`) from `e6_stego_rates.csv` and `e6_stego_report_synthetic.json` |

## E8 End-to-end scenario (Section VI-G, Table V)

Commands (worktree root): `cd web; node scripts/golden-rehearsal.mjs 5 > ../results/paper/e8_golden_rehearsal_console.log`
(fresh backend, `DATA_MODE=live`, temporary DB, data folder and audit log, port 55270; runs
`lead-core/integration/golden_path.py --repeat 5`), with the per-run log copied to `results/paper/e8_golden_path_runs.log`;
and `.venv\Scripts\python.exe lead-core/integration/collect_metrics.py --seed 0 --replays 20 --output-dir results/paper/e8_collect`.

| Value | Source |
| --- | --- |
| 5 of 5 consecutive runs, 35 checks each | `e8_golden_rehearsal_console.log` ("consecutive successes: 5 of 5"; 175 `PASS \|` lines, no `FAIL \|`) |
| Table V latencies (event→visible 27.9–67.3 ms; Shadow 46.7–89.8 ms; Cut 80.8–127.2 ms; medians 48.6 / 80.2 / 88.7) | `e8_golden_path_runs.log` lines `Run N: PASS; latencies={...}` → `event-to-visible`, `confirm-to-state-change`, `confirm-to-state-change-cut`; table by `make_tables.py` (`e2e()`) |
| Forecast within the same 50 ms poll | `compromise-to-forecast` = 0.0 in all runs |
| Replayed token 401, missing token 400, shadow on contained host 409; next attempt blocked; hit resolved; audit verified | `e8_golden_rehearsal_console.log` check lines |
| 20 accelerated replays, Shadow→Cut success 1.0, 4 commands after Shadow (SD 0) | `e8_collect/paper_metrics.json` → `shadow_telemetry.{runs_completed, shadow_to_cut_success, mean_commands_after_shadow, std_commands_after_shadow}` (replay speed 80×, scenario seed 202600) |
| Earlier separate rehearsal: Shadow 47.4–64.3 ms, Cut 72.3–113.1 ms | `docs/PART2_REPORT.md` lines 47–53 (separate run before the tag; **not pooled**) |
| High preset 52–58 FPS; Medium at the 60 Hz cap | `docs/graphics_techniques.md` lines 154–163 (52.1, 52.8, 57.7, 57.8 FPS; headless Chromium; **not re-run** for the paper) |
| Latencies are loop-back HTTP client timings on one laptop | `lead-core/integration/golden_path.py` lines 108–163 (`time.perf_counter` around HTTP polls); no browser is involved in E8 |

## Constants in Sections III–IV taken from code

| Value | Source |
| --- | --- |
| HKDF salt = sid, info `precog-channel-v1`, L = 32; nonce = 4-byte direction ‖ 8-byte sequence; AAD `sid\|d\|s`; 16-byte tag | `graph/graph_channel/crypto.py` (line 26 `HKDF_INFO`) |
| `PCL1` header + 4-byte length; capacity 3WH/8 − 8 bytes | `graph/graph_channel/lsb.py` line 10 |
| χ² prefix windows 10/25/50/100 %, flag at p ≥ 0.5, ≥ 4 pairs | `detect/detect_events/stego.py` lines 21–23 |
| Honeytoken `PCHT1 ‖ len ‖ sid ‖ HMAC-SHA256` over `PCHT1|` ‖ sid | `graph/graph_channel/honeytoken.py` lines 8–9 |
| Token fields {action id, target host, mode, nonce, expiry} | `lead-core/backend/addons/signing.py` lines 52–60 |
| Audit chain h_i = SHA-256(h_{i−1} ‖ canon(e_i)); canonical JSON of timestamp, type, reference, summary | `detect/detect_events/audit.py` (`AuditLog`, `compute_entry_hash`, `GENESIS_HASH`; the module E7 imports) |
| α grid {0.01 … 20}, w grid {0, 0.25 … 1}, stage min(t, 2); route-held-out split | `lead-core/precog/precog_engine/evaluation.py`, `model.py` line 31 (`split_sequences(…, test_fraction=0.2)`), called by `scripts/paper/e2_e3_forecast.py` |
| Rule baseline max(p_ij, 0.01); p = best CVSS / 10 when no attack-graph step exists | `lead-core/precog/precog_engine/evaluation.py` line 147; `graph/graph_net/topology.py` line 87 |

## Open items

No `\ph{}` placeholder remains in the paper body (`verify_numbers.py` checks this). Items that a reader should know
are listed in `OPEN_ITEMS.md`: references to confirm by hand, numbers cited from earlier reports and not re-run
(78 contracts, 83 browser checks, FPS, the earlier rehearsal).
