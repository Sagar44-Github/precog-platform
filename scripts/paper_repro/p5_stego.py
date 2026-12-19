"""Measure chi-square LSB detection on supplied PNG covers; no synthetic covers are generated."""
import csv
import json
import math
import platform
from pathlib import Path

import numpy as np
import scipy
import PIL
from PIL import Image
from scipy.stats import chi2

SEED = 0
Q_VALUES = (0.10, 0.25, 0.50, 1.00)
THRESHOLDS = np.logspace(-6, 0, 200)
ROOT = Path(__file__).resolve().parents[2]
DEFAULT_COVERS = ROOT / "paper_repro" / "input" / "covers"
OUT = ROOT / "results" / "paper_repro"


def statistic(pixels):
    hist = np.bincount(np.asarray(pixels, dtype=np.uint8).ravel(), minlength=256)
    value, active = 0.0, 0
    for even in range(0, 256, 2):
        mean = (int(hist[even]) + int(hist[even + 1])) / 2.0
        if mean >= 5:
            value += (int(hist[even]) - mean) ** 2 / mean
            active += 1
    df = active - 1
    p_value = float(chi2.sf(value, df)) if df > 0 else 1.0
    return value, df, p_value


def main():
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--cover-dir", type=Path, default=DEFAULT_COVERS)
    args = parser.parse_args()
    files = sorted(args.cover_dir.glob("*.png")) if args.cover_dir.is_dir() else []
    if len(files) < 200:
        raise SystemExit("Need at least 200 supplied PNG covers in %s; found %d" % (args.cover_dir, len(files)))
    rng = np.random.default_rng(SEED)
    clean_p, stego_p = [], {q: [] for q in Q_VALUES}
    for file_path in files:
        with Image.open(file_path) as image:
            base = np.asarray(image.convert("L"), dtype=np.uint8).copy()
        clean_p.append(statistic(base)[2])
        flat = base.ravel()
        for q in Q_VALUES:
            modified = flat.copy()
            count = int(math.floor(q * flat.size))
            selected = rng.choice(flat.size, size=count, replace=False)
            bits = rng.integers(0, 2, size=count, dtype=np.uint8)
            modified[selected] = (modified[selected] & 0xFE) | bits
            stego_p[q].append(statistic(modified)[2])
    eligible = [float(alpha) for alpha in THRESHOLDS if np.mean(np.asarray(clean_p) >= alpha) <= 0.05]
    if not eligible:
        raise SystemExit("No threshold in the requested logspace grid gives clean-image FPR <= 5%")
    operating_alpha = min(eligible)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "stego_roc.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["q", "alpha_s", "fpr", "recall"])
        for q in Q_VALUES:
            for alpha in THRESHOLDS:
                writer.writerow(["%.2f" % q, "%.17g" % alpha,
                                 "%.12g" % np.mean(np.asarray(clean_p) >= alpha),
                                 "%.12g" % np.mean(np.asarray(stego_p[q]) >= alpha)])
    with (OUT / "stego_recall.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["q", "recall", "fpr"])
        fpr = float(np.mean(np.asarray(clean_p) >= operating_alpha))
        for q in Q_VALUES:
            recall = float(np.mean(np.asarray(stego_p[q]) >= operating_alpha))
            writer.writerow(["%.2f" % q, "%.12g" % recall, "%.12g" % fpr])
    summary = {"seed": SEED, "n_covers": len(files), "alpha_s": operating_alpha,
               "clean_fpr": fpr, "q_values": list(Q_VALUES), "random_subset_size": "floor(q * pixel_count)",
               "python": platform.python_version(), "numpy": np.__version__, "scipy": scipy.__version__,
               "Pillow": PIL.__version__}
    (OUT / "stego_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print("Wrote results/paper_repro/stego_recall.csv, stego_roc.csv, and stego_summary.json")


if __name__ == "__main__":
    main()
