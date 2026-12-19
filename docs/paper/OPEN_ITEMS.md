# Open items

No `\ph{}` placeholder is left in `main.tex`. Every number in the paper has a source in `EVIDENCE_LOG.md`; the items
below either need a check by hand or are cited from earlier project reports rather than re-run.

## 1. References to confirm by hand (publisher page or DOI)

The entries were taken from the project's literature survey, the Phase-1 report and web searches. Where a detail could
not be confirmed it was left out rather than guessed; authors not confirmed in full are given as initials or "et al.".

| Key | What to check |
| --- | --- |
| `babalau2024forecasting` | Author names and diacritics (Ion Băbălău, Azqa Nadeem); arXiv 2408.09888 version, and whether a peer-reviewed version now exists that should be cited instead |
| `li2023deepag` | Full author list (only "Teng Li et al." given); TDSC 20(1):740–757; DOI 10.1109/TDSC.2022.3143551 |
| `wu2022joint` | Full author list (only "Songyun Wu et al." given); C&S 117, art. 102696 |
| `wang2024transformer` | Authors' full names and that C&S 136, art. **103533** is this paper. One index lists 103533 as a different paper (IoTSecSim); the project survey sheet gives 103533 for this one |
| `fang2022lmtracker` | That this is the "Fang 2022" paper the project survey means; Neurocomputing 474:37–47; DOI |
| `king2023euler` | **Venue**: the Phase-1 report cites Euler at NDSS 2022 (no pages), the paper cites the ACM TOPS 2023 journal version. Confirm the article number/page range (35:1–35:36) and DOI 10.1145/3588771, which were not verified |
| `liu2024clap` | Authors' full names; JNCA 230, art. 103963 |
| `zhu2025efi` | Author list order and initials; TDSC 22(2):1431–1447 |
| `yang2022lccde` | GLOBECOM 2022 page numbers and DOI (left out) |
| `strom2018attack` | MITRE report number MP180360 and the revision year |
| `alamin2021hmm` | IEEE Access 9:49662–49682 |

## 2. Numbers cited from earlier reports, not re-run for the paper

| Value | Source | Why not re-run |
| --- | --- | --- |
| 78 contract checks | `docs/PART2_REPORT.md` line 27 | Stated in the paper as "cited from the project's integration report and were not re-run" |
| 83/83 browser end-to-end checks | `docs/PART2_REPORT.md` line 29 | Same; needs the full web build and Playwright |
| High preset 52–58 FPS; Medium at the 60 Hz cap | `docs/graphics_techniques.md` §9 (lines 154–163) | GPU-dependent measurement in headless Chromium; cited as such |
| Earlier rehearsal: Shadow 47.4–64.3 ms, Cut 72.3–113.1 ms | `docs/PART2_REPORT.md` lines 47–53 | A separate run before the tag; the paper reports it next to the new run and does not pool them |
| Seed-42 single split (Markov 0.583 < rule 0.604, uniform 0.597) | `lead-core/integration/results/paper_metrics.md` | Pre-existing result, quoted to show split sensitivity |

## 3. Things that could not be measured

- **ROC curve for the flow detector.** The LCCDE pipeline keeps hard labels only, so no score is available; the paper
  says so and reports precision, recall, F1 and FPR.
- **Live traffic or real intruder behaviour.** All routes are generated; the paper states this as a threat to validity.
- **Isolation Forest of the live dashboard.** Not evaluated (stated in Section IV-E).

## 4. Repository and build

- Tag `paper-source-2026-12` was created locally by this work (annotated, on commit `cc5e045`). It is **not on `origin`**
  yet; until it is pushed, readers of the paper cannot resolve it. Pushing it is a separate decision.
- The paper was compiled with Tectonic 0.17.0 (XeTeX, TeX Gyre Termes). Overleaf uses pdfLaTeX with Times; the font
  metrics match, but confirm there that the PDF is still 7 pages. Page 7 has about a quarter of the right column free.
- IEEEtran prints harmless `Font shape TU/ptm/... undefined` notices under XeTeX only.
- The photograph cover class is 20 tiles cut from one image (`matplotlib` sample data); this is stated in the paper.

## 5. To check by hand before submission

1. Author block: names, order, e-mail addresses and that "Dr. Nandini. C" is the preferred form of the guide's name.
2. The title, and whether the department wants "Bangalore" or "Bengaluru".
3. The references in §1 above.
4. Fig. 1 (TikZ) and the five data figures printed in greyscale.
5. The conference's own page limit and whether references count towards it.
