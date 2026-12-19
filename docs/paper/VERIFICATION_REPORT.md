# Verification report

Final pass on 2026-12-20, branch `paper`, code under test `paper-source-2026-12` = `cc5e04570e2bc49a238b398fce0b0735bfd0eefb`.
Result: **all automated checks pass (115 of 115); all manual checks pass, with the hand checks listed at the end still open.**

## 1. Build

| Result | Item | Detail |
| --- | --- | --- |
| PASS | Page count ≤ 7 including references | 7 pages (`Output written on main.xdv (7 pages …)`); page 7 has about a fifth of the right column free |
| PASS | Overfull boxes | 0 in `main.log` |
| PASS | Undefined references or citations | 0 (only the XeTeX-only `Font shape TU/ptm/... undefined` notices, which are harmless) |
| PASS | Every figure and table referenced in the text | 6 figures, 5 tables; every `fig:`/`tab:` label has a `\ref` |
| PASS | Figures are vector PDFs with embedded fonts | five matplotlib PDFs (TrueType, `pdf.fonttype 42`) and one TikZ figure; fonts embedded in `main.pdf` |
| PASS | Sources are pure ASCII | `main.tex`, `references.bib`, `tables/*.tex` (safe for pdfLaTeX on Overleaf) |
| OPEN | pdfLaTeX page count on Overleaf | compiled here with Tectonic 0.17.0 (XeTeX, TeX Gyre Termes); check on Overleaf (see `OPEN_ITEMS.md` §4) |

## 2. Numbers (automated: `scripts/paper/verify_numbers.py`)

Each line recomputes a value from the raw file named in `EVIDENCE_LOG.md`, and checks that the exact printed string is
in `main.tex` and agrees after rounding (half-up). Raw output: `results/paper/verify_numbers_output.txt`.

| Result | Check |
| --- | --- |
| PASS | E1 rows in 56,661 |
| PASS | E1 missing/inf rows 81 |
| PASS | E1 duplicates 12,537 |
| PASS | E1 rows out 44,043 |
| PASS | E1 class counts |
| PASS | E1 test rows 8,809 all seeds |
| PASS | E1 seeds 0-4, CatBoost 1000, SMOTE 1000 |
| PASS | Abstract LCCDE F1 0.997 |
| PASS | E1 FPR near 0.3% |
| PASS | E1 XGBoost best recall, F1, macro-F1 |
| PASS | E1 mean per-class F1 >= 0.94 except infiltration |
| PASS | E1 infiltration F1 range 0.73-1.00 |
| PASS | E1 unseen max 6.1% (brute force) |
| PASS | E1 unseen 0% bot and infiltration |
| PASS | Abstract demo-6 Top-1 0.623 |
| PASS | Abstract rule 0.612 |
| PASS | Abstract uniform 0.518 |
| PASS | demo-6 Top-3 trivially 1.0 |
| PASS | Abstract packs Top-1 0.15-0.25 |
| PASS | ECE below 0.05; range 0.022-0.046 |
| PASS | demo-6 M-R 0.012 |
| PASS | demo-6 CI 0.009 |
| PASS | demo-6 better in 20 of 30 |
| PASS | demo-6 M-U 0.105 |
| PASS | seed-42 split: Markov below rule and uniform |
| PASS | enterprise M-R 0.052-0.085, 27-29 splits |
| PASS | enterprise Top-3 over uniform 0.066-0.135 |
| PASS | dc-300 gain 0.018 |
| PASS | dc-300 rule wins Top-3, log loss ~ uniform |
| PASS | latency demo-6 7.8 us |
| PASS | latency ent-120 67 us |
| PASS | demo-6 topology 6 hosts 300 routes |
| PASS | pack sizes 30/120/300/300 hosts, 180-360 routes |
| PASS | demo-6 tau<=0.40 identical to tau=0 |
| PASS | tau<=0.4 precision 0.623 |
| PASS | tau<=0.4 routes 88.6% |
| PASS | tau<=0.4 false shadows 0.644 |
| PASS | tau<=0.4 crown 12.3% |
| PASS | tau=0.5 precision 0.715 |
| PASS | tau=0.5 routes 77.2% |
| PASS | tau=0.5 false shadows 0.311 |
| PASS | tau>=0.75 same triggers as tau=1 (p=1 only) |
| PASS | tau=0.75 routes 42.4% |
| PASS | tau=0.75 crown 79.8% |
| PASS | Abstract precision 0.62 |
| PASS | Abstract routes 0.89 |
| PASS | Abstract routes 0.42 |
| PASS | ent-120 tau=0 false shadows 1.66 |
| PASS | ent-120 tau=0 routes 38.1% |
| PASS | ent-120 Top-3 set 44.2% |
| PASS | ent-120 Top-3 set 3 decoys |
| PASS | E4 BFS <= 43 us |
| PASS | E4 reach <= 255 us |
| PASS | E4 weighted max 1.6 ms (datacenter-150) |
| PASS | E4 Yen < 1 ms |
| PASS | E4 agreement everywhere |
| PASS | E4 queries 3-20 |
| PASS | E5 10,000 flips rejected |
| PASS | E5 handshake 539 us |
| PASS | E5 token issue 64 us |
| PASS | E5 token verify 154 us |
| PASS | E5 seal <= 4 KiB 3.6-4.6 us |
| PASS | E5 1 MiB 557 us |
| PASS | E5 1.9 GB/s |
| PASS | E5 reps 60-2000 |
| PASS | E5 1-bit plaintext flip -> 1 body bit |
| PASS | E5 tag 50.0%, key 50.0% |
| PASS | E5 entropy 1 KiB 7.795 vs 7.820 |
| PASS | E5 entropy 1 MiB 7.9998 both |
| PASS | E5 entropy never reported below 1 KiB |
| PASS | E7 6,000 exact indices |
| PASS | E7 three undetectable kinds pass as intact |
| PASS | E6 MSE 0.051/0.125/0.250/0.500 |
| PASS | E6 PSNR 61.09 to 51.14 |
| PASS | E6 mean SSIM >= 0.991 (0.998 terrain) |
| PASS | E6 FPR terrain 70%, photo 90% |
| PASS | E6 AUC 0.74-1.00 on terrain and photo |
| PASS | E6 screenshot FPR 0, 60% (AUC 0.83) to 86% (AUC 0.93) |
| PASS | E6 cover counts 100/100/100/20 |
| PASS | E6 synthetic gradients 200, seed 42, trivial |
| PASS | E6 honeytoken PNG 50/50 |
| PASS | E6 honeytoken JPEG 0/50, BER ~0.5 |
| PASS | E8 5 of 5 consecutive |
| PASS | E8 event-to-visible 27.9-67.3 ms |
| PASS | E8 confirm-to-state-change 46.7-89.8 ms |
| PASS | E8 confirm-to-state-change-cut 80.8-127.2 ms |
| PASS | E8 compromise-to-forecast 0.0 (same poll) |
| PASS | E8 35 checks per run |
| PASS | E8 HTTP 401/400/409 |
| PASS | E8 20 accelerated replays, Shadow->Cut 1.0, 4 commands |
| PASS | Part 2 rehearsal Shadow 47.4-64.3, Cut 72.3-113.1 |
| PASS | High preset 52-58 FPS |
| PASS | tests 931 passed 1 skipped 0 failed (re-run) |
| PASS | tables regenerate without error |
| PASS | figure fig_calibration exists, is PDF and referenced |
| PASS | figure fig_tau exists, is PDF and referenced |
| PASS | figure fig_stego exists, is PDF and referenced |
| PASS | figure fig_detection exists, is PDF and referenced |
| PASS | figure fig_crypto exists, is PDF and referenced |
| PASS | no \ph{} markers in the paper body |
| PASS | no undefined references or citations |
| PASS | no overfull boxes |
| PASS | page count <= 7 |
| PASS | label fig:arch referenced |
| PASS | label tab:detect referenced |
| PASS | label fig:detect referenced |
| PASS | label tab:forecast referenced |
| PASS | label fig:calib referenced |
| PASS | label fig:tau referenced |
| PASS | label tab:graph referenced |
| PASS | label tab:integrity referenced |
| PASS | label fig:crypto referenced |
| PASS | label fig:stego referenced |
| PASS | label tab:e2e referenced |
| PASS | tag hash in evidence log |

## 3. Manual checks (IEEE self-review)

| Result | Item | Detail |
| --- | --- | --- |
| PASS | Abstract 150–200 words, no citations, no undefined symbols | 200 words; no `\cite`, no math |
| PASS | Index Terms present | 9 terms |
| PASS | Author block | guide first, then Neha Kulal, Pallavi Bammanni, Preeti S Pujari, Sagar R; 3 + 2 layout via `\linebreakand`; full word "Department"; affiliation "Dayananda Sagar Academy of Technology and Management, Bangalore, India"; e-mails as given. No earlier `main.tex` existed in the repository to reuse |
| PASS | Contributions match results | (1) formulation → Sections III–IV; (2) 30-split forecasting and threshold replay → Table II, Figs. 3–4; (3) supporting mechanisms → Tables I, III–V, Figs. 2, 5, 6; (4) replication package → Section V, `reproduce.md` |
| PASS | Notation defined before use | G, V, E, p_uv, σ_t, S_t, C_t, Top-k, j*, p_(1), τ, c_ij, α, P_h, P_z, w, h, n, B_b, N, ECE, sid, IKM, a, B, K, d, s, m, c, A, n_v, F_{Q−1}, Q, M, ρ, ℓ, K_h, h_i, canon. One letter per meaning: K is only the channel key (the χ² pair count is Q; the unused compromised-set symbol was removed); t is the step and k the Top-k size |
| PASS | Units | µs, ms, s, dB, bits per byte, KiB/MiB, GB/s, FPS, % throughout; log loss in nats |
| PASS | Abbreviations defined at first use | SOC, LSB, LSTM, CVSS, ECE, LCCDE, SMOTE, HMAC, HKDF (named), GCM, IKM, MSE, PSNR, SSIM, BFS, DFS, FPR, ROC, AUC, SD, DoS |
| PASS | No contractions | 0 occurrences of n't, it's, 're, 'll, 've |
| PASS | Greyscale legibility | line series differ by marker and line style; the two bar series in Fig. 2 differ in lightness and carry value labels; checked on the rendered pages |
| PASS | Honesty items of the brief | CICIDS2017 is lab data (VI-H); unseen types 0–6.1 % (abstract, VI-A); routes generated and topology synthetic (VI-H); session key assumed recovered (III, Fig. 1, VI-H); honeytoken survives PNG, not JPEG (abstract, VI-F); no production claim (VI-H, VII); components not claimed new (I) |
| PASS | Entropy rule | entropy is reported only for ≥ 1 KiB and next to the uniform expectation (IV-F, VI-E); no short-message entropy anywhere |
| PASS | FPS | High preset 52–58 FPS reported; the Medium 60 FPS is described as the 60 Hz cap |
| PASS | Single-laptop latencies | stated in Table V caption, Fig. 5 caption and VI-H |
| PASS | No mixing of runs | the earlier Part 2 rehearsal is reported separately and not pooled; the seed-42 split is labelled as an earlier single split |
| PASS | No `\ph{}` left | none in the body |
| PASS | References | 28 cited, IEEEtran style, numbered in order of first citation; unconfirmed details are left out and listed in `OPEN_ITEMS.md` §1 |
| PASS | Original prose | written for this paper; no sentence copied from a source |

## 4. Corrections made during this pass

- The console polls every 1.5 s (`web/src/shared/usePolling.js`); the 50 ms interval belongs only to the HTTP test client. The graph-cost sentence and the E8 sentence were corrected.
- "5 % sample" (a project label with no upstream source) was replaced by "the small sample published with the LCCDE code".
- "only one proposal may be pending" was narrowed to what the code enforces (a second proposal for the same host is refused, `governance.py` line 381).
- Memory is given as 8 GiB (installed, from `Win32_PhysicalMemory`).
- A sentence on DFS path counting (not reported anywhere) was replaced by DFS as a reference reachability check, which is what Table III shows.

## 5. Still to check by hand

See `OPEN_ITEMS.md`: reference details (§1), numbers cited from earlier reports (§2), the Overleaf page count and the
unpushed tag (§4), and the author block, title and the conference's own page rules (§5).
