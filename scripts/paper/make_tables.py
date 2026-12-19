"""Write every LaTeX table of the paper straight from the raw result files, so no table value is typed by hand.

Run from the repository root (standard library only):
    .venv\\Scripts\\python.exe scripts\\paper\\make_tables.py
Inputs : results/paper/e1_detect/seed*/metrics_summary.json, results/paper/e2_forecast.json,
         results/paper/e4_graph_bench.csv, results/paper/e5_crypto.json, results/paper/e6_stego.json,
         results/paper/e6_stego_report_synthetic.json, results/paper/e7_audit.json, results/paper/e8_golden_path_runs.log
Outputs: docs/paper/tables/tab_*.tex
Conventions: rates to 3 or 4 decimals, times in microseconds or milliseconds as the header says; the best value per
column (or per row group, as each caption states) is bold.
"""
import csv
import json
import re
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "results" / "paper"
OUT = ROOT / "docs" / "paper" / "tables"


def load(name):
    return json.loads((RES / name).read_text(encoding="utf-8"))


def bold(text, flag):
    return r"\textbf{%s}" % text if flag else text


def write(name, lines):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")
    print("wrote", OUT / name)


def detection():
    runs = [load("e1_detect/seed0_full/metrics_summary.json")] + [
        load("e1_detect/seed%d_stratified/metrics_summary.json" % s) for s in range(1, 5)]
    models = ["LightGBM", "XGBoost", "CatBoost", "LCCDE"]
    keys = [("precision", False, 1), ("recall", False, 1), ("f1", False, 1),
            ("false_positive_rate", True, 100), ("macro_f1", False, 1)]
    stats = {m: {} for m in models}
    for m in models:
        for key, _low, scale in keys:
            values = [r["stratified"]["models"][m][key] * scale for r in runs]
            stats[m][key] = (statistics.mean(values), statistics.stdev(values))
    lines = []
    for m in models:
        cells = [m]
        for key, low, scale in keys:
            means = [stats[x][key][0] for x in models]
            best = min(means) if low else max(means)
            mean, sd = stats[m][key]
            if scale == 100:
                text = "%.2f (%d)" % (mean, round(sd * 100))
                flag = round(mean, 2) == round(best, 2)
            else:
                text = "%.4f (%d)" % (mean, round(sd * 10000))
                flag = round(mean, 4) == round(best, 4)
            cells.append(bold(text, flag))
        lines.append(" & ".join(cells) + r" \\")
    write("tab_detection.tex", lines)


def forecast():
    data = load("e2_forecast.json")["workspaces"]
    order = [("demo-6", "demo-6"), ("synth-enterprise-30", "ent-30"), ("synth-enterprise-120", "ent-120"),
             ("synth-enterprise-300", "ent-300"), ("synth-datacenter-300", "dc-300")]
    lines = []
    for key, short in order:
        o = data[key]["over_seeds"]
        d = data[key]["paired_differences"]["model_minus_rule_top1"]
        t1 = {"m": o["model_top1"]["mean"], "r": o["rule_top1"]["mean"], "u": o["uniform_expected_top1"]["mean"]}
        t3 = {"m": o["model_top3"]["mean"], "r": o["rule_top3"]["mean"], "u": o["uniform_expected_top3"]["mean"]}
        best1, best3 = max(t1.values()), max(t3.values())
        ll = {"m": o["model_logloss"]["mean"], "r": o["rule_logloss"]["mean"], "u": o["uniform_logloss"]["mean"]}
        bestll = min(ll.values())
        cells = [short, "%d" % data[key]["hosts"], "%.0f" % o["n_forecasts"]["mean"]]
        cells.append(bold("%.3f" % t1["m"], round(t1["m"], 3) == round(best1, 3)) + r"\,{\scriptsize(%.3f)}" % o["model_top1_se"]["mean"])
        cells += [bold("%.3f" % t1[k], round(t1[k], 3) == round(best1, 3)) for k in ("r", "u")]
        cells.append(r"%+.3f{\scriptsize$\pm$%.3f} (%d)" % (d["mean"], d["ci95_half_width_t29"], d["seeds_model_better"]))
        if t3["m"] == 1.0 and t3["u"] == 1.0:
            cells += [r"1.000$^{\dagger}$", r"1.000$^{\dagger}$", r"1.000$^{\dagger}$"]
        else:
            cells += [bold("%.3f" % t3[k], round(t3[k], 3) == round(best3, 3)) for k in ("m", "r", "u")]
        cells.append("%.3f" % o["model_ece_ranked"]["mean"])
        cells += [bold("%.3f" % ll[k], round(ll[k], 3) == round(bestll, 3)) for k in ("m", "r", "u")]
        lines.append(" & ".join(cells) + r" \\")
    write("tab_forecast.tex", lines)


def graph():
    with open(RES / "e4_graph_bench.csv", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    cols = ["median_us_bfs_path", "median_us_dijkstra_1mp", "median_us_dijkstra_neglog", "median_us_nx_descendants",
            "median_us_dfs_reach_ref", "median_us_yen_k10"]
    lines = []
    for r in rows:
        name = r["graph"].split(":", 1)[1].replace("synth-enterprise", "ent").replace("synth-datacenter", "dc")
        cells = [name, r["V"], r["E"]] + ["%.1f" % float(r[c]) for c in cols]
        lines.append(" & ".join(cells) + r" \\")
    write("tab_graph.tex", lines)


def integrity():
    c = load("e5_crypto.json")
    a = load("e7_audit.json")["results"]
    t, b, rp, s = c["tamper"], c["tamper"]["binding_rejected"], c["replay"], c["ed25519_confirmations"]

    def group(values, trials, word):
        """'all <word>' when every trial gave the expected outcome, otherwise the raw counts."""
        return (word if word == "index exact" else "all %s" % word) if all(v == trials for v in values) else "/".join(str(v) for v in values) + " of %d" % trials

    rows = [
        ("Channel", "1-bit flip in nonce, body or tag", "%d" % t["single_bit_flips"],
         group([t["rejected"]], t["single_bit_flips"], "rejected")),
        ("Channel", "wrong seq., direction, session or key", r"4$\times$%d" % t["binding_trials_each"],
         group([b["wrong_seq"], b["wrong_direction"], b["wrong_session_id"], b["wrong_key"]], t["binding_trials_each"], "rejected")),
        ("Channel", "replayed frame; reused sender seq.", r"2$\times$%d" % rp["trials"],
         group([rp["receiver_rejected_replayed_frame"], rp["sender_refused_reused_seq"]], rp["trials"], "rejected")),
        ("Token", "first use", "%d" % s["trials"], group([s["first_use_accepted"]], s["trials"], "accepted")),
        ("Token", "replay, altered payload/sig., expired", r"4$\times$%d" % s["trials"],
         group([s["replay_rejected"], s["altered_binding_rejected"], s["altered_signature_rejected"], s["expired_rejected"]],
               s["trials"], "rejected")),
        ("Audit", "edit, edit+rehash, delete, insert copy, insert forged, swap", r"6$\times$%d" % a["edit"]["trials"],
         group([a[k]["correct"] for k in ("edit", "edit_rehash", "delete", "insert_copy", "insert_forged", "swap")],
               a["edit"]["trials"], "index exact")),
        ("Audit", r"truncate tail, forged append, rehashed suffix$^{\ddagger}$", r"3$\times$%d" % a["truncate_tail"]["trials"],
         group([a[k]["correct"] for k in ("truncate_tail", "append_forged", "rehash_suffix")],
               a["truncate_tail"]["trials"], "undetected")),
    ]
    write("tab_integrity.tex", [" & ".join(r) + r" \\" for r in rows])


def stego():
    ext = load("e6_stego.json")["part_a_detection_quality"]
    syn = load("e6_stego_report_synthetic.json")
    lines = []
    lines.append(r"gradient$^{\S}$ & 200 & %.2f & %s & -- \\" % (
        syn["false_positive_rate"], " / ".join("%.2f" % syn["embedding_rates"][k]["detection_rate"] for k in ("10%", "25%", "50%", "100%"))))
    for key, label in (("lab-terrain", "terrain"), ("lab-city", "city"), ("screenshot", "screenshot"), ("photo", "photo tiles")):
        e = ext[key]
        det = " / ".join("%.2f" % e["rates"][k]["detection_rate"] for k in ("10%", "25%", "50%", "100%"))
        auc = " / ".join("%.2f" % e["rates"][k]["auc"] for k in ("10%", "100%"))
        lines.append(r"%s & %d & %.2f & %s & %s \\" % (label, e["covers"], e["clean_false_positive_rate"], det, auc))
    write("tab_stego.tex", lines)
    quality = []
    for k in ("10%", "25%", "50%", "100%"):
        r = ext["screenshot"]["rates"][k]
        rt = ext["lab-terrain"]["rates"][k]
        quality.append(r"%s & %d & %.3f & %.2f & %.4f & %.4f \\" % (
            k.replace("%", r"\%"), r["mean_payload_bytes"], r["mse"][0], r["psnr_db"][0], rt["ssim"][0], r["ssim"][0]))
    write("tab_stego_quality.tex", quality)


def e2e():
    text = (RES / "e8_golden_path_runs.log").read_text(encoding="utf-8")
    runs = re.findall(r"Run (\d+): PASS; latencies=(\{[^}]*\})", text)
    rows, cols = [], ["event-to-visible", "confirm-to-state-change", "confirm-to-state-change-cut"]
    seen = set()
    values = {c: [] for c in cols}
    for number, payload in runs:
        if number in seen:
            continue
        seen.add(number)
        lat = json.loads(payload.replace("'", '"'))
        for c in cols:
            values[c].append(lat[c])
        rows.append("%s & %s \\\\" % (number, " & ".join("%.1f" % lat[c] for c in cols)))
    rows.append(r"\midrule")
    rows.append("median & %s \\\\" % " & ".join("%.1f" % statistics.median(values[c]) for c in cols))
    write("tab_e2e.tex", rows)


if __name__ == "__main__":
    detection()
    forecast()
    graph()
    integrity()
    stego()
    e2e()
