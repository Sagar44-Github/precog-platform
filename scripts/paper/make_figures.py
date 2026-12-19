"""Make every data figure of the paper from the raw result files (vector PDF, serif text, greyscale-safe).

Run from the repository root with an environment that has matplotlib (the DETECT offline environment has it):
    detect\\offline_model\\.venv\\Scripts\\python.exe scripts\\paper\\make_figures.py
Inputs : results/paper/e1_detect/seed{1..4}_stratified/metrics_summary.json,
         results/paper/e2_forecast.json, results/tau_sweep.csv, results/paper/e3_route_containment.csv,
         results/paper/e6_stego.json, results/paper/e6_stego_report_synthetic.json,
         results/paper/e1_detect/seed0_full/metrics_summary.json, results/paper/e5_crypto_timing.csv
Outputs: docs/paper/figures/fig_*.pdf
Colours: near-black, one accent blue and mid grey; every series also has its own marker and line style.
"""
import csv
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "results" / "paper"
OUT = ROOT / "docs" / "paper" / "figures"
K, A, G = "#1a1a1a", "#1f5fa8", "#8c8c8c"
COL_W = 3.45

plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "Times", "STIXGeneral", "DejaVu Serif"],
    "mathtext.fontset": "stix", "font.size": 8, "axes.labelsize": 8, "axes.titlesize": 8, "legend.fontsize": 6.5,
    "xtick.labelsize": 7, "ytick.labelsize": 7, "axes.linewidth": 0.6, "lines.linewidth": 1.1, "lines.markersize": 3.5,
    "axes.grid": True, "grid.color": "#d9d9d9", "grid.linewidth": 0.4, "axes.spines.top": False, "axes.spines.right": False,
    "legend.frameon": False, "pdf.fonttype": 42, "ps.fonttype": 42, "savefig.bbox": "tight", "savefig.pad_inches": 0.02,
})


def save(fig, name):
    OUT.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT / name)
    plt.close(fig)
    print("wrote", OUT / name)


def read_csv(path):
    with open(path, encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def fnum(value):
    return float(value) if value not in ("", None) else float("nan")


def fig_calibration():
    data = json.loads((RES / "e2_forecast.json").read_text(encoding="utf-8"))["workspaces"]
    fig, ax = plt.subplots(figsize=(COL_W, 1.8))
    ax.plot([0, 1], [0, 1], ls=":", color=G, lw=0.9, label="ideal")
    styles = {"demo-6": (K, "o", "-"), "synth-enterprise-120": (A, "s", "--")}
    for name, (color, marker, ls) in styles.items():
        cal = data[name]["pooled_calibration_ranked"]
        x = [b["mean_confidence"] for b in cal["bins"] if b["count"] >= 20]
        y = [b["observed_rate"] for b in cal["bins"] if b["count"] >= 20]
        label = "%s (%d h), ECE %.3f" % (name, data[name]["hosts"], cal["ece"])
        ax.plot(x, y, ls=ls, marker=marker, color=color, label=label)
    ax.set_xlim(0, 1.02)
    ax.set_ylim(0, 1.02)
    ax.set_xlabel("stated forecast probability")
    ax.set_ylabel("observed hit frequency")
    ax.legend(loc="lower right")
    save(fig, "fig_calibration.pdf")


def fig_tau():
    sweep = read_csv(ROOT / "results" / "tau_sweep.csv")
    route = read_csv(RES / "e3_route_containment.csv")
    fig, axes = plt.subplots(1, 3, figsize=(7.1, 2.15))
    handles = {}
    for ax, ws, title in ((axes[0], "demo-6", "(a) demo-6 (6 hosts)"), (axes[1], "synth-enterprise-120", "(b) synth-enterprise-120")):
        s = [r for r in sweep if r["workspace"] == ws]
        q = [r for r in route if r["workspace"] == ws]
        tau = [fnum(r["tau"]) for r in s]
        handles["p"], = ax.plot(tau, [fnum(r["precision_mean"]) for r in s], color=K, marker="o", ls="-", label="Shadow precision")
        handles["i"], = ax.plot(tau, [fnum(r["interception_mean"]) for r in s], color=A, marker="s", ls="-", label="interception per forecast")
        handles["r"], = ax.plot(tau, [fnum(r["route_containment_mean"]) for r in q], color=K, marker="^", ls="--", label="route intercepted (any hop)")
        if ws == "demo-6":
            handles["c"], = ax.plot(tau, [fnum(r["crown_reached_rate_mean"]) for r in q], color=G, marker="D", ls=":", label="crown jewel reached")
        ax.set_title(title, loc="left")
        ax.set_xlabel(r"threshold $\tau$")
        ax.set_ylim(-0.02, 1.04)
        ax.set_xlim(0, 1)
    axes[0].set_ylabel("rate (mean of 30 splits)")
    fig.legend([handles[k] for k in ("p", "i", "r", "c")], [handles[k].get_label() for k in ("p", "i", "r", "c")],
               loc="upper left", ncol=4, fontsize=6.3, bbox_to_anchor=(0.04, 1.08))
    ax = axes[2]
    notes = {("demo-6", "0"): (r"$\tau\leq$0.4", (-4, 6), "right"), ("demo-6", "0.5"): (r"$\tau$=0.5", (5, -3), "left"),
             ("demo-6", "0.75"): (r"$\tau\geq$0.75", (5, -3), "left"),
             ("synth-enterprise-120", "0"): (r"$\tau$=0", (0, 6), "center"),
             ("synth-enterprise-120", "0.2"): (r"$\tau$=0.2", (0, 6), "center")}
    for ws, color, marker, ls in (("demo-6", K, "o", "-"), ("synth-enterprise-120", A, "s", "--")):
        q = [r for r in route if r["workspace"] == ws]
        ax.plot([fnum(r["false_shadows_per_route_mean"]) for r in q], [fnum(r["route_containment_mean"]) for r in q],
                color=color, marker=marker, ls=ls, label=ws)
        for r in q:
            key = (ws, r["tau"])
            if key in notes:
                text, off, ha = notes[key]
                ax.annotate(text, (fnum(r["false_shadows_per_route_mean"]), fnum(r["route_containment_mean"])),
                            textcoords="offset points", xytext=off, fontsize=6, color=K, ha=ha)
    ax.set_title("(c) containment vs false shadows", loc="left")
    ax.set_xlabel("false shadows per route")
    ax.set_ylabel("routes intercepted")
    ax.set_ylim(-0.02, 1.04)
    ax.set_xlim(-0.08, 1.85)
    ax.legend(loc="upper right", fontsize=6)
    fig.tight_layout(w_pad=1.0)
    save(fig, "fig_tau.pdf")


def fig_stego():
    ext = json.loads((RES / "e6_stego.json").read_text(encoding="utf-8"))["part_a_detection_quality"]
    syn = json.loads((RES / "e6_stego_report_synthetic.json").read_text(encoding="utf-8"))
    series = [("synthetic gradient (n=200)", 1 - 1 + syn["false_positive_rate"],
               [syn["embedding_rates"][k]["detection_rate"] for k in ("10%", "25%", "50%", "100%")], K, "o", "-")]
    names = {"lab-terrain": ("terrain texture", A, "s", "-"), "lab-city": ("city texture", G, "^", "-"),
             "screenshot": ("UI screenshot crops", K, "D", "--"), "photo": ("photo tiles", A, "v", ":")}
    for key, (label, color, marker, ls) in names.items():
        e = ext[key]
        series.append(("%s (n=%d)" % (label, e["covers"]), e["clean_false_positive_rate"],
                       [e["rates"][k]["detection_rate"] for k in ("10%", "25%", "50%", "100%")], color, marker, ls))
    fig, ax = plt.subplots(figsize=(COL_W, 1.85))
    x = [0, 10, 25, 50, 100]
    for label, fpr, rates, color, marker, ls in series:
        ax.plot(x, [fpr] + rates, color=color, marker=marker, ls=ls, label=label)
    ax.axvspan(-4, 4, color="#efefef", zorder=0, lw=0)
    ax.set_xlabel("embedded payload (% of LSB capacity)")
    ax.set_ylabel("flagged as stego (p $\\geq$ 0.5)")
    ax.set_xlim(-4, 104)
    ax.set_ylim(-0.03, 1.05)
    ax.set_xticks(x)
    ax.set_xticklabels(["clean\n(FPR)", "10", "25", "50", "100"])
    ax.legend(loc="lower right", fontsize=6)
    save(fig, "fig_stego.pdf")


def fig_detection():
    import statistics
    m = json.loads((RES / "e1_detect" / "seed0_full" / "metrics_summary.json").read_text(encoding="utf-8"))
    runs = [m] + [json.loads((RES / "e1_detect" / ("seed%d_stratified" % s) / "metrics_summary.json").read_text(encoding="utf-8"))
                  for s in range(1, 5)]
    classes = ["Bot", "BruteForce", "DoS", "Infiltration", "PortScan", "WebAttack"]
    per_seed = [[r["stratified"]["lccde_per_class_f1"][c] for r in runs] for c in classes]
    f1 = [statistics.mean(v) for v in per_seed]
    f1_sd = [statistics.stdev(v) for v in per_seed]
    unseen = [m["holdout"][c]["models"]["LCCDE"]["unseen_detection_rate"] for c in classes]
    fig, ax = plt.subplots(figsize=(COL_W, 1.95))
    pos = list(range(len(classes)))
    w = 0.38
    ax.bar([p - w / 2 for p in pos], f1, width=w, color=G, yerr=f1_sd, capsize=1.5,
           error_kw={"elinewidth": 0.6, "ecolor": K}, label="F1, type in training (5 seeds, mean $\\pm$ SD)")
    ax.bar([p + w / 2 for p in pos], unseen, width=w, color=A, label="flagged as attack, type held out (seed 0)")
    for p, u in zip(pos, unseen):
        ax.text(p + w / 2, u + 0.03, "%.2f" % u, ha="center", va="bottom", fontsize=6, color=K)
    ax.set_xticks(pos)
    ax.set_xticklabels(classes, rotation=0, fontsize=6.3)
    ax.set_ylim(0, 1.08)
    ax.set_yticks([0, 0.25, 0.5, 0.75, 1.0])
    ax.set_ylabel("rate")
    ax.legend(loc="lower center", ncol=2, fontsize=6, bbox_to_anchor=(0.5, 1.0), borderaxespad=0.2)
    ax.grid(axis="x", visible=False)
    save(fig, "fig_detection.pdf")


def fig_crypto():
    rows = read_csv(RES / "e5_crypto_timing.csv")
    size = [int(r["bytes"]) for r in rows]
    fig, ax = plt.subplots(figsize=(COL_W, 1.7))
    ax.plot(size, [fnum(r["encrypt_median_us"]) for r in rows], color=K, marker="o", ls="-", label="encrypt (median)")
    ax.plot(size, [fnum(r["decrypt_median_us"]) for r in rows], color=A, marker="s", ls="--", label="decrypt + verify (median)")
    ax.set_xscale("log", base=2)
    ax.set_yscale("log")
    ax.set_xlabel("message size (bytes)")
    ax.set_ylabel(r"time per message ($\mu$s)")
    ax.set_xticks([16, 256, 4096, 65536, 1048576])
    ax.set_xticklabels(["16", "256", "4 Ki", "64 Ki", "1 Mi"])
    ax.legend(loc="upper left")
    save(fig, "fig_crypto.pdf")


if __name__ == "__main__":
    fig_calibration()
    fig_tau()
    fig_stego()
    fig_detection()
    fig_crypto()
