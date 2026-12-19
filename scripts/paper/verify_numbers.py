"""Final verification pass: recompute every number quoted in the prose of docs/paper/main.tex from the raw result
files and check that the exact printed string occurs in the paper; also check generated tables, figures, \\ph{}
markers and the LaTeX log. Prints one PASS/FAIL line per item and exits 1 if anything fails.

Run from the repository root after compiling the paper (standard library only):
    .venv\\Scripts\\python.exe scripts\\paper\\verify_numbers.py
"""
import csv
import json
from decimal import ROUND_HALF_UP, Decimal
import re
import statistics
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "results" / "paper"
PAPER = ROOT / "docs" / "paper"
TEX = (PAPER / "main.tex").read_text(encoding="utf-8")
TEXT = re.sub(r"\s+", " ", TEX)
results = []


def check(label, ok, detail=""):
    results.append((label, bool(ok), detail))


def quoted(label, printed, value, digits=None, tol=None):
    """printed must occur in the paper and agree with value (rounded to `digits`, or within `tol`)."""
    present = printed in TEXT
    numbers = re.findall(r"\d+(?:\.\d+)?", printed.replace(",", ""))
    decimals = [x for x in numbers if "." in x]
    number = float((decimals or numbers)[0])  # the quoted value: first decimal number, else first number
    if tol is not None:
        agrees = abs(number - value) <= tol
    elif digits is not None:
        q = Decimal(1).scaleb(-digits)  # conventional half-up rounding, as printed in the paper
        agrees = Decimal(repr(value)).quantize(q, ROUND_HALF_UP) == Decimal(repr(number)).quantize(q, ROUND_HALF_UP)
    else:
        agrees = True
    check(label, present and agrees, "printed %r, source %r%s" % (printed, value, "" if present else " (string not found)"))


def load(name):
    return json.loads((RES / name).read_text(encoding="utf-8"))


def rows(path):
    with open(path, encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


# ---------- E1 detection ----------
runs = [load("e1_detect/seed0_full/metrics_summary.json")] + [load("e1_detect/seed%d_stratified/metrics_summary.json" % s) for s in range(1, 5)]
ds = load("e1_detect/seed0_full/dataset_summary.json")
check("E1 rows in 56,661", ds["cleaning"]["rows_in"] == 56661 and "56,661" in TEXT)
check("E1 missing/inf rows 81", ds["cleaning"]["rows_with_missing_or_infinite_values"] == 81 and "removing 81 rows" in TEXT)
check("E1 duplicates 12,537", ds["cleaning"]["duplicate_rows_removed"] == 12537 and "12,537 duplicates" in TEXT)
check("E1 rows out 44,043", ds["cleaning"]["rows_out"] == 44043 and "44,043 flows" in TEXT)
cc = ds["class_counts"]
check("E1 class counts", [cc[k] for k in ("BENIGN", "DoS", "WebAttack", "BruteForce", "Bot", "PortScan", "Infiltration")] ==
      [21687, 16429, 2143, 1987, 1437, 324, 36] and "21,687 benign; 16,429 denial of service (DoS); 2,143 web attack; 1,987 brute force; 1,437 bot; 324 port scan; 36 infiltration" in TEXT)
check("E1 test rows 8,809 all seeds", all(r["stratified"]["test_rows"] == 8809 for r in runs) and "8,809 test flows" in TEXT)
check("E1 seeds 0-4, CatBoost 1000, SMOTE 1000", [r["seed"] for r in runs] == [0, 1, 2, 3, 4] and all(r["catboost_iterations"] == 1000 for r in runs)
      and all(r["smote"] is True and r["stratified"]["smote"]["target_per_class"] == 1000 for r in runs))
lf1 = statistics.mean(r["stratified"]["models"]["LCCDE"]["f1"] for r in runs)
quoted("Abstract LCCDE F1 0.997", "F1 0.997", lf1, 3)
fprs = [statistics.mean(r["stratified"]["models"][m]["false_positive_rate"] for r in runs) for m in ("LightGBM", "XGBoost", "CatBoost", "LCCDE")]
check("E1 FPR near 0.3%", all(0.0025 <= f <= 0.0031 for f in fprs) and "near 0.3\\%" in TEXT, "%s" % ["%.4f" % f for f in fprs])
best = {k: max(("LightGBM", "XGBoost", "CatBoost", "LCCDE"), key=lambda m: statistics.mean(r["stratified"]["models"][m][k] for r in runs))
        for k in ("recall", "f1", "macro_f1")}
check("E1 XGBoost best recall, F1, macro-F1", set(best.values()) == {"XGBoost"}, str(best))
per = {c: [r["stratified"]["lccde_per_class_f1"][c] for r in runs] for c in runs[0]["stratified"]["lccde_per_class_f1"]}
check("E1 mean per-class F1 >= 0.94 except infiltration", all(statistics.mean(v) >= 0.94 for c, v in per.items() if c != "Infiltration"),
      str({c: round(statistics.mean(v), 4) for c, v in per.items()}))
check("E1 infiltration F1 range 0.73-1.00", round(min(per["Infiltration"]), 2) == 0.73 and round(max(per["Infiltration"]), 2) == 1.0
      and "between 0.73 and 1.00" in TEXT)
unseen = {c: runs[0]["holdout"][c]["models"]["LCCDE"]["unseen_detection_rate"] for c in runs[0]["holdout"]}
check("E1 unseen max 6.1% (brute force)", max(unseen, key=unseen.get) == "BruteForce" and round(unseen["BruteForce"] * 100, 1) == 6.1
      and "6.1\\%" in TEXT, str({c: round(v, 4) for c, v in unseen.items()}))
check("E1 unseen 0% bot and infiltration", unseen["Bot"] == 0 and unseen["Infiltration"] == 0)

# ---------- E2 forecasting ----------
f = load("e2_forecast.json")["workspaces"]
d6 = f["demo-6"]["over_seeds"]
quoted("Abstract demo-6 Top-1 0.623", "Top-1 hit rate is 0.623", d6["model_top1"]["mean"], 3)
quoted("Abstract rule 0.612", "0.612 for a vulnerability-score rule", d6["rule_top1"]["mean"], 3)
quoted("Abstract uniform 0.518", "0.518 for a random ranking", d6["uniform_expected_top1"]["mean"], 3)
check("demo-6 Top-3 trivially 1.0", d6["model_top3"]["mean"] == 1.0 and d6["uniform_expected_top3"]["mean"] == 1.0 and d6["share_more_than_3"]["mean"] == 0)
packs = ["synth-enterprise-30", "synth-enterprise-120", "synth-enterprise-300", "synth-datacenter-300"]
t1 = [f[p]["over_seeds"]["model_top1"]["mean"] for p in packs]
check("Abstract packs Top-1 0.15-0.25", round(min(t1), 2) == 0.15 and round(max(t1), 2) == 0.25, str([round(v, 4) for v in t1]))
eces = [f[w]["over_seeds"]["model_ece_ranked"]["mean"] for w in f]
check("ECE below 0.05; range 0.022-0.046", max(eces) < 0.05 and round(min(eces), 3) == 0.022 and round(max(eces), 3) == 0.046,
      str([round(v, 4) for v in eces]))
pd = f["demo-6"]["paired_differences"]
quoted("demo-6 M-R 0.012", "by only 0.012", pd["model_minus_rule_top1"]["mean"], 3)
quoted("demo-6 CI 0.009", "$\\pm0.009$", pd["model_minus_rule_top1"]["ci95_half_width_t29"], 3)
check("demo-6 better in 20 of 30", pd["model_minus_rule_top1"]["seeds_model_better"] == 20 and "better in 20 of 30 splits" in TEXT)
quoted("demo-6 M-U 0.105", "random ranking by 0.105", pd["model_minus_uniform_expected_top1"]["mean"], 3)
seed42 = (ROOT / "lead-core" / "integration" / "results" / "paper_metrics.md").read_text(encoding="utf-8")
check("seed-42 split: Markov below rule and uniform", "| Markov model | 0.5827" in seed42 and "| Rule-based | 0.6043" in seed42 and "| Uniform | 0.5971" in seed42)
ent = ["synth-enterprise-30", "synth-enterprise-120", "synth-enterprise-300"]
dr = [f[p]["paired_differences"]["model_minus_rule_top1"] for p in ent]
check("enterprise M-R 0.052-0.085, 27-29 splits", round(min(x["mean"] for x in dr), 3) == 0.052 and round(max(x["mean"] for x in dr), 3) == 0.085
      and sorted(x["seeds_model_better"] for x in dr) == [27, 28, 29] and "0.052 to 0.085" in TEXT)
du3 = [f[p]["paired_differences"]["model_minus_uniform_expected_top3"]["mean"] for p in ent]
check("enterprise Top-3 over uniform 0.066-0.135", round(min(du3), 3) == 0.066 and round(max(du3), 3) == 0.135 and "0.066 to 0.135" in TEXT)
dc = f["synth-datacenter-300"]
quoted("dc-300 gain 0.018", "shrinks to 0.018", dc["paired_differences"]["model_minus_rule_top1"]["mean"], 3)
check("dc-300 rule wins Top-3, log loss ~ uniform", dc["over_seeds"]["rule_top3"]["mean"] > dc["over_seeds"]["model_top3"]["mean"]
      and abs(dc["over_seeds"]["model_logloss"]["mean"] - dc["over_seeds"]["uniform_logloss"]["mean"]) < 0.001)
quoted("latency demo-6 7.8 us", "7.8\\,$\\mu$s on demo-6", f["demo-6"]["forecast_latency_us_seed0"]["median"], 1)
quoted("latency ent-120 67 us", "67\\,$\\mu$s on ent-120", f["synth-enterprise-120"]["forecast_latency_us_seed0"]["median"], 0)
check("demo-6 topology 6 hosts 300 routes", f["demo-6"]["hosts"] == 6 and f["demo-6"]["routes"] == 300)
check("pack sizes 30/120/300/300 hosts, 180-360 routes", [f[p]["hosts"] for p in packs] == [30, 120, 300, 300]
      and min(f[p]["routes"] for p in packs) == 180 and max(f[p]["routes"] for p in packs) == 360)

# ---------- E3 threshold ----------
route = {(r["workspace"], r["tau"]): r for r in rows(RES / "e3_route_containment.csv")}
sweep = {(r["workspace"], r["tau"]): r for r in rows(ROOT / "results" / "tau_sweep.csv")}
g = lambda table, ws, tau, key: float(table[(ws, tau)][key])
check("demo-6 tau<=0.40 identical to tau=0", all(route[("demo-6", t)] == {**route[("demo-6", "0")], "tau": t} for t in ("0.05", "0.1", "0.2", "0.3", "0.4")))
quoted("tau<=0.4 precision 0.623", "Top-1 rate (0.623)", g(sweep, "demo-6", "0.4", "precision_mean"), 3)
quoted("tau<=0.4 routes 88.6%", "88.6\\%", g(route, "demo-6", "0.4", "route_containment_mean") * 100, 1)
quoted("tau<=0.4 false shadows 0.644", "0.644 false shadows", g(route, "demo-6", "0.4", "false_shadows_per_route_mean"), 3)
quoted("tau<=0.4 crown 12.3%", "12.3\\%", g(route, "demo-6", "0.4", "crown_reached_rate_mean") * 100, 1)
quoted("tau=0.5 precision 0.715", "precision rises to 0.715", g(sweep, "demo-6", "0.5", "precision_mean"), 3)
quoted("tau=0.5 routes 77.2%", "77.2\\%", g(route, "demo-6", "0.5", "route_containment_mean") * 100, 1)
quoted("tau=0.5 false shadows 0.311", "0.311 per route", g(route, "demo-6", "0.5", "false_shadows_per_route_mean"), 3)
check("tau>=0.75 same triggers as tau=1 (p=1 only)", sweep[("demo-6", "0.75")]["coverage_mean"] == sweep[("demo-6", "1")]["coverage_mean"]
      and g(sweep, "demo-6", "0.75", "precision_mean") == 1.0)
quoted("tau=0.75 routes 42.4%", "42.4\\%", g(route, "demo-6", "0.75", "route_containment_mean") * 100, 1)
quoted("tau=0.75 crown 79.8%", "79.8\\%", g(route, "demo-6", "0.75", "crown_reached_rate_mean") * 100, 1)
quoted("Abstract precision 0.62", "precision from 0.62", g(sweep, "demo-6", "0.4", "precision_mean"), 2)
quoted("Abstract routes 0.89", "from 0.89 to 0.42", g(route, "demo-6", "0.4", "route_containment_mean"), 2)
quoted("Abstract routes 0.42", "to 0.42", g(route, "demo-6", "0.75", "route_containment_mean"), 2)
quoted("ent-120 tau=0 false shadows 1.66", "1.66 false shadows", g(route, "synth-enterprise-120", "0", "false_shadows_per_route_mean"), 2)
quoted("ent-120 tau=0 routes 38.1%", "38.1\\%", g(route, "synth-enterprise-120", "0", "route_containment_mean") * 100, 1)
quoted("ent-120 Top-3 set 44.2%", "44.2\\%", g(sweep, "synth-enterprise-120", "0", "set_interception_mean") * 100, 1)
check("ent-120 Top-3 set 3 decoys", g(sweep, "synth-enterprise-120", "0", "set_decoys_per_forecast_mean") == 3.0)

# ---------- E4 graph ----------
gb = rows(RES / "e4_graph_bench.csv")
check("E4 BFS <= 43 us", round(max(float(r["median_us_bfs_path"]) for r in gb)) == 43)
check("E4 reach <= 255 us", round(max(float(r["median_us_nx_descendants"]) for r in gb)) == 255)
check("E4 weighted max 1.6 ms (datacenter-150)", round(max(max(float(r["median_us_dijkstra_1mp"]), float(r["median_us_dijkstra_neglog"])) for r in gb) / 1000, 1) == 1.6)
check("E4 Yen < 1 ms", max(float(r["median_us_yen_k10"]) for r in gb) < 1000)
check("E4 agreement everywhere", all(r["reach_agree"] == "True" and r["bfs_dij_agree"] == "True" for r in gb))
check("E4 queries 3-20", min(int(r["queries"]) for r in gb) == 3 and max(int(r["queries"]) for r in gb) == 20)

# ---------- E5 crypto ----------
c = load("e5_crypto.json")
check("E5 10,000 flips rejected", c["tamper"]["rejected"] == c["tamper"]["single_bit_flips"] == 10000 and "All 10,000 tampered" in TEXT)
quoted("E5 handshake 539 us", "539\\,$\\mu$s", c["handshake_us"]["median"], 0)
quoted("E5 token issue 64 us", "64\\,$\\mu$s", c["ed25519_confirmations"]["issue_median_us"], 0)
quoted("E5 token verify 154 us", "154\\,$\\mu$s", c["ed25519_confirmations"]["verify_median_us"], 0)
small = [r for r in c["timing"] if r["bytes"] <= 4096]
check("E5 seal <= 4 KiB 3.6-4.6 us", min(r["encrypt_median_us"] for r in small) == 3.6 and max(r["encrypt_median_us"] for r in small) == 4.6)
big = [r for r in c["timing"] if r["bytes"] == 1048576][0]
quoted("E5 1 MiB 557 us", "557\\,$\\mu$s", big["encrypt_median_us"], 0)
check("E5 1.9 GB/s", round(big["encrypt_MBps"] / 1000, 1) == 1.9 and "1.9\\,GB/s" in TEXT)
check("E5 reps 60-2000", min(r["reps"] for r in c["timing"]) == 60 and max(r["reps"] for r in c["timing"]) == 2000)
dif = c["diffusion"]
check("E5 1-bit plaintext flip -> 1 body bit", dif["plaintext_1bit_body_bits_changed"]["min"] == dif["plaintext_1bit_body_bits_changed"]["max"] == 1)
check("E5 tag 50.0%, key 50.0%", round(dif["plaintext_1bit_tag_bits_changed_pct"]["mean"], 1) == 50.0 and round(dif["key_1bit_body_bits_changed_pct"]["mean"], 1) == 50.0)
ent1k = [r for r in c["entropy"]["ciphertexts"] if r["bytes"] == 1024][0]
ent1m = [r for r in c["entropy"]["ciphertexts"] if r["bytes"] == 1048576][0]
check("E5 entropy 1 KiB 7.795 vs 7.820", round(ent1k["ciphertext_entropy"], 3) == 7.795 and round(ent1k["expected_uniform_entropy"], 3) == 7.820 and "7.795" in TEXT and "7.820" in TEXT)
check("E5 entropy 1 MiB 7.9998 both", ent1m["ciphertext_entropy"] == ent1m["expected_uniform_entropy"] == 7.9998 and "7.9998" in TEXT)
check("E5 entropy never reported below 1 KiB", min(r["bytes"] for r in c["entropy"]["ciphertexts"]) >= 1024)

# ---------- E7 audit ----------
a = load("e7_audit.json")["results"]
detect_kinds = ("edit", "edit_rehash", "delete", "insert_copy", "insert_forged", "swap")
check("E7 6,000 exact indices", sum(a[k]["correct"] for k in detect_kinds) == 6000 and "all 6,000 edits" in TEXT)
check("E7 three undetectable kinds pass as intact", all(a[k]["correct"] == 1000 and a[k]["expected"] == "intact" for k in ("truncate_tail", "append_forged", "rehash_suffix")))

# ---------- E6 stego ----------
e6 = load("e6_stego.json")
pa = e6["part_a_detection_quality"]
sc = pa["screenshot"]["rates"]
check("E6 MSE 0.051/0.125/0.250/0.500", ["%.3f" % sc[k]["mse"][0] for k in ("10%", "25%", "50%", "100%")] == ["0.051", "0.125", "0.250", "0.500"]
      and "0.051, 0.125, 0.250 and 0.500" in TEXT)
check("E6 PSNR 61.09 to 51.14", "%.2f" % sc["10%"]["psnr_db"][0] == "61.09" and "%.2f" % sc["100%"]["psnr_db"][0] == "51.14")
check("E6 mean SSIM >= 0.991 (0.998 terrain)", round(min(sc[k]["ssim"][0] for k in sc), 3) == 0.991
      and round(min(pa["lab-terrain"]["rates"][k]["ssim"][0] for k in sc), 3) == 0.998)
check("E6 FPR terrain 70%, photo 90%", pa["lab-terrain"]["clean_false_positive_rate"] == 0.7 and pa["photo"]["clean_false_positive_rate"] == 0.9)
aucs = [pa[k]["rates"][r]["auc"] for k in ("lab-terrain", "photo") for r in sc]
check("E6 AUC 0.74-1.00 on terrain and photo", round(min(aucs), 2) == 0.74 and round(max(aucs), 2) == 1.0)
check("E6 screenshot FPR 0, 60% (AUC 0.83) to 86% (AUC 0.93)", pa["screenshot"]["clean_false_positive_rate"] == 0
      and sc["10%"]["detection_rate"] == 0.6 and round(sc["10%"]["auc"], 2) == 0.83 and sc["100%"]["detection_rate"] == 0.86 and round(sc["100%"]["auc"], 2) == 0.93)
check("E6 cover counts 100/100/100/20", [pa[k]["covers"] for k in ("lab-terrain", "lab-city", "screenshot", "photo")] == [100, 100, 100, 20])
syn = load("e6_stego_report_synthetic.json")
check("E6 synthetic gradients 200, seed 42, trivial", syn["clean_images"] == 200 and syn["seed"] == 42 and syn["false_positive_rate"] == 0
      and all(v == 1.0 for v in syn["detection_rates"].values()))
hb = e6["part_b_honeytoken"]
check("E6 honeytoken PNG 50/50", all(hb[k]["sessions"] == 50 and hb[k]["trace_success_rate"] == 1.0 for k in ("byte_exact", "png_resave", "png_resave_optimize")))
check("E6 honeytoken JPEG 0/50, BER ~0.5", all(hb[k]["trace_success_rate"] == 0.0 for k in hb if k.startswith("jpeg"))
      and all(abs(hb[k]["tag_bit_error_rate_mean"] - 0.5) < 0.02 for k in hb if k.startswith("jpeg_q")))

# ---------- E8 end to end ----------
log = (RES / "e8_golden_path_runs.log").read_text(encoding="utf-8")
lat = [json.loads(m.replace("'", '"')) for m in re.findall(r"Run \d+: PASS; latencies=(\{[^}]*\})", log)][:5]
check("E8 5 of 5 consecutive", "consecutive successes: 5 of 5" in (RES / "e8_golden_rehearsal_console.log").read_text(encoding="utf-8"))
for key, lo, hi in (("event-to-visible", "27.9", "67.3"), ("confirm-to-state-change", "46.7", "89.8"), ("confirm-to-state-change-cut", "80.8", "127.2")):
    vals = [x[key] for x in lat]
    check("E8 %s %s-%s ms" % (key, lo, hi), "%.1f" % min(vals) == lo and "%.1f" % max(vals) == hi and ("%s to %s" % (lo, hi)) in TEXT)
check("E8 compromise-to-forecast 0.0 (same poll)", all(x["compromise-to-forecast"] == 0.0 for x in lat))
console = (RES / "e8_golden_rehearsal_console.log").read_text(encoding="utf-8")
check("E8 35 checks per run", console.count("PASS |") == 175 and "FAIL |" not in console)
check("E8 HTTP 401/400/409", "confirmation replay is rejected | " in console and "HTTP 401" in console and "HTTP 409" in console and "HTTP 400" in console)
pm = load("e8_collect/paper_metrics.json")
st = pm["shadow_telemetry"]
check("E8 20 accelerated replays, Shadow->Cut 1.0, 4 commands", st["runs_completed"] == 20 and st["shadow_to_cut_success"] == 1.0
      and st["mean_commands_after_shadow"] == 4 and st["std_commands_after_shadow"] == 0 and "In 20 accelerated replays" in TEXT)
part2 = (ROOT / "docs" / "PART2_REPORT.md").read_text(encoding="utf-8")
check("Part 2 rehearsal Shadow 47.4-64.3, Cut 72.3-113.1", all(v in part2 for v in ("47.4", "64.3", "72.3", "113.1")))
gfx = (ROOT / "docs" / "graphics_techniques.md").read_text(encoding="utf-8")
check("High preset 52-58 FPS", all(v in gfx for v in ("57.8", "57.7", "52.8", "52.1")))
pt = (RES / "pytest_full.txt").read_text(encoding="utf-8", errors="replace")
progress = "".join(re.sub(r"\s*\[.*\]", "", l.strip()) for l in pt.splitlines() if re.fullmatch(r"[.sFExX]+(\s+\[\s*\d+%\])?", l.strip()))
check("tests 931 passed 1 skipped 0 failed (re-run)", progress.count(".") == 931 and progress.count("s") == 1
      and not re.search(r"[FE]", progress) and "931 passed, 1 skipped" in TEXT)

# ---------- tables, figures, markers, log ----------
gen = subprocess.run([sys.executable, str(ROOT / "scripts" / "paper" / "make_tables.py")], capture_output=True, text=True)
status = subprocess.run(["git", "status", "--porcelain", "docs/paper/tables"], capture_output=True, text=True, cwd=ROOT).stdout
check("tables regenerate without error", gen.returncode == 0, gen.stderr[-200:])
for name in ("fig_calibration", "fig_tau", "fig_stego", "fig_detection", "fig_crypto"):
    path = PAPER / "figures" / (name + ".pdf")
    check("figure %s exists, is PDF and referenced" % name, path.exists() and path.read_bytes()[:4] == b"%PDF" and ("figures/%s.pdf" % name) in TEX)
body = TEX.split("\\begin{document}", 1)[1]
check("no \\ph{} markers in the paper body", "\\ph{" not in body)
logtext = (PAPER / "main.log").read_text(encoding="latin-1") if (PAPER / "main.log").exists() else ""
check("no undefined references or citations", logtext and not re.search(r"(Reference|Citation) .* undefined", logtext))
check("no overfull boxes", logtext and "Overfull" not in logtext)
pages = re.search(r"Output written on .*\((\d+) pages", logtext)
check("page count <= 7", pages and int(pages.group(1)) <= 7, pages.group(0) if pages else "no log")
for lab in re.findall(r"\\label\{([^}]+)\}", TEX):
    if lab.startswith(("fig:", "tab:")):
        check("label %s referenced" % lab, ("\\ref{%s}" % lab) in TEX)
check("tag hash in evidence log", "cc5e04570e2bc49a238b398fce0b0735bfd0eefb" in (PAPER / "EVIDENCE_LOG.md").read_text(encoding="utf-8")
      if (PAPER / "EVIDENCE_LOG.md").exists() else False)

failed = [r for r in results if not r[1]]
for label, ok, detail in results:
    print("%s | %s%s" % ("PASS" if ok else "FAIL", label, (" | " + detail) if detail and not ok else ""))
print("%d checks, %d failed" % (len(results), len(failed)))
sys.exit(1 if failed else 0)
