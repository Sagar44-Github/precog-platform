# Reproducing the paper

All commands run from the repository root on branch `paper` (Windows, Git Bash or PowerShell) unless stated.
The code under test is tag `paper-source-2026-12` = `cc5e04570e2bc49a238b398fce0b0735bfd0eefb`; branch `paper`
adds only `scripts/paper/`, `results/paper/`, `results/tau_sweep.csv` and `docs/paper/`.

## 0. Environments

| Environment | Used for | Notes |
| --- | --- | --- |
| `.venv` (Python 3.11.9) | E2–E8, tests, tables, verification | the project's main environment (`lead-core/backend/requirements.txt`, `graph/requirements.txt`) |
| `detect/offline_model/.venv` | E1 (LightGBM, XGBoost, CatBoost, imbalanced-learn) and the figures (matplotlib) | `detect/offline_model/requirements.txt` |
| `detect/offline_model/vendor/Intrusion-Detection-System-Using-Machine-Learning` | E1 data (`data/CICIDS2017_sample.csv`) | Western OC2 Lab repository (MIT licence), as set up by the project |
| `web/node_modules` | E8 rehearsal runner | `npm install` in `web/` |

In a separate worktree the four folders above can be junctions to the main checkout (they are git-ignored).

## 1. Tests

```
.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider > results\paper\pytest_full.txt
```

## 2. Experiments

Each script is seeded; its seed, the commit and the library versions are written into its JSON output.

```
.venv\Scripts\python.exe scripts\paper\e2_e3_forecast.py        # E2 + E3 (about 3 min): e2_forecast.json, e2_forecast_per_seed.csv, e3_route_containment.csv, ../tau_sweep.csv
.venv\Scripts\python.exe scripts\paper\e4_graph_bench.py        # E4: e4_graph_bench.json/.csv
.venv\Scripts\python.exe scripts\paper\e5_crypto.py             # E5: e5_crypto.json, e5_crypto_timing.csv (seed 20261219)
.venv\Scripts\python.exe scripts\paper\e6_stego.py              # E6: e6_stego.json, e6_stego_rates.csv (seed 7)
.venv\Scripts\python.exe scripts\paper\e7_audit.py              # E7: e7_audit.json (seed 99)
```

Run the timing scripts (E4, E5) with nothing else running.

E6, repository experiment on synthetic gradients (seed 42):

```
PYTHONPATH=lead-core/backend .venv/Scripts/python.exe detect/tools/run_stego_experiment.py --output results/paper/e6_stego_report_synthetic.json
```

E1 (from `detect/offline_model`; seed 0 also runs the six hold-outs; seeds 1–4 stratified only):

```
DATA=vendor/Intrusion-Detection-System-Using-Machine-Learning/data/CICIDS2017_sample.csv
OUT=../../results/paper/e1_detect
.venv/Scripts/python.exe run_evaluation.py --data $DATA --out $OUT/seed0_full --seed 0 > $OUT/seed0_full.log 2>&1
for s in 1 2 3 4; do .venv/Scripts/python.exe run_evaluation.py --data $DATA --out $OUT/seed${s}_stratified --seed $s --skip-holdout > $OUT/seed${s}_stratified.log 2>&1; done
```

E8 (fresh backend with a temporary database, data folder and audit log; five consecutive runs):

```
cd web
node scripts/golden-rehearsal.mjs 5 > ../results/paper/e8_golden_rehearsal_console.log 2>&1
cp e2e-artifacts/rehearsal/golden_path-runs.log ../results/paper/e8_golden_path_runs.log
cd ..
.venv/Scripts/python.exe lead-core/integration/collect_metrics.py --seed 0 --replays 20 --output-dir results/paper/e8_collect > results/paper/e8_collect.log 2>&1
```

## 3. Tables and figures

```
.venv\Scripts\python.exe scripts\paper\make_tables.py                          # docs/paper/tables/*.tex
detect\offline_model\.venv\Scripts\python.exe scripts\paper\make_figures.py     # docs/paper/figures/*.pdf
```

## 4. Paper

Overleaf: upload `precog-paper-overleaf.zip` (main.tex, references.bib, figures/, tables/) and compile with pdfLaTeX
(BibTeX runs automatically). Locally, with a standalone Tectonic 0.17.0 binary (XeTeX; the preamble then uses TeX Gyre
Termes, which has the Times metrics):

```
cd docs/paper
tectonic -X compile main.tex --keep-logs
```

## 5. Verification

```
.venv\Scripts\python.exe scripts\paper\verify_numbers.py
```

It recomputes every number quoted in the prose from the raw files, checks that the printed string is in `main.tex`,
regenerates the tables, and checks figures, labels, `\ph{}` markers, overfull boxes, undefined references and the page
count from `docs/paper/main.log`. Output: one PASS/FAIL line per item (recorded in `VERIFICATION_REPORT.md`; raw copy in `results/paper/verify_numbers_output.txt`).

Timings (E2 latency, E4, E5, E8) will differ on other machines; every other number is deterministic given the seeds,
except that E5 and E8 draw fresh OS keys and nonces, which do not change any counted outcome.
