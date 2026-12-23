"""Tests the anomaly detector on attack types it has never seen: all of them, because it only learns normal traffic.

Run from the repo root:   python detect/offline_model/run_anomaly.py            (about 2 minutes)
Needs the CICIDS2017 sample (see README.md). Writes results/anomaly_report.json.

Normal flows are split 60/20/20: to learn from, to set the alarm level, and to count false alarms. No attack is used for
any choice, so every attack row is a test row. Repeated with several splits; the report gives the mean and the range.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import det_cicids as cicids  # noqa: E402
from det_anomaly import AnomalyDetector  # noqa: E402

HERE = Path(__file__).resolve().parent
DATA = HERE / "vendor" / "Intrusion-Detection-System-Using-Machine-Learning" / "data" / "CICIDS2017_sample.csv"
OUT = HERE / "results" / "anomaly_report.json"
TRAINED = HERE / "results" / "metrics_summary.json"  # the ensemble's result per attack type that was left out of its training
LEVELS = (0.01, 0.02, 0.05)
SHOWN = 0.05


def one_split(x, y, names, seed):
    """{level: {"false_alarms": share, "found": {attack type: share}}}"""
    order = np.random.RandomState(seed).permutation(np.flatnonzero(y == 0))
    cut, end = int(0.6 * len(order)), int(0.8 * len(order))
    detector = AnomalyDetector().fit(x[order[:cut]], x[order[cut:end]])
    normal = detector.score(x[order[end:]])
    attacks = {name: detector.score(x[y == code]) for code, name in enumerate(names) if code}
    return {level: {"false_alarms": float((normal > detector.threshold(level)).mean()),
                    "found": {name: float((scores > detector.threshold(level)).mean()) for name, scores in attacks.items()}} for level in LEVELS}


def report(splits, counts):
    def summary(values):
        return {"mean": round(float(np.mean(values)), 4), "min": round(float(np.min(values)), 4), "max": round(float(np.max(values)), 4)}

    levels = [{"allowed_false_alarms": level, "false_alarms": summary([s[level]["false_alarms"] for s in splits]),
               "found": {name: summary([s[level]["found"][name] for s in splits]) for name in counts}} for level in LEVELS]
    return {"model": "Nearest-neighbour distance + Local Outlier Factor, trained on normal traffic only", "dataset": "CICIDS2017 (5% sample from the Western OC2 Lab repository)",
            "splits": len(splits), "attack_rows": counts, "shown_level": SHOWN, "levels": levels,
            "notes": "No attack was used in training or for choosing the alarm level. The pair of methods itself was picked from nine after looking at this dataset, "
                     "so expect somewhat less on other data. Lab data, not live traffic; the live detector does not use this model. "
                     "At 5% false alarms one normal flow in twenty raises an alarm, far too many to page a person for: it is a second opinion next to the trained detector."}


def trained_detector():
    """{attack type: share the trained ensemble found when that type was left out of its training}"""
    holdout = json.loads(TRAINED.read_text(encoding="utf-8"))["holdout"]
    return {name: round(run["models"]["LCCDE"]["unseen_detection_rate"], 4) for name, run in holdout.items()}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--data", default=str(DATA))
    parser.add_argument("--splits", type=int, default=5)
    parser.add_argument("--out", default=str(OUT))
    args = parser.parse_args(argv)
    if not Path(args.data).is_file():
        raise SystemExit("The CICIDS2017 sample was not found at %s. detect/offline_model/README.md says where to get it." % args.data)
    frame, _info = cicids.clean(cicids.load_csv(args.data))
    x, y, names = cicids.encode(frame)
    x = x.to_numpy("float64")
    splits = []
    for seed in range(args.splits):
        splits.append(one_split(x, y, names, seed))
        print("split %d: %s" % (seed, "  ".join("%s %.2f" % item for item in splits[-1][SHOWN]["found"].items())), flush=True)
    result = report(splits, {name: int((y == code).sum()) for code, name in enumerate(names) if code})
    result["trained_detector_found"] = trained_detector()
    Path(args.out).write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8", newline="\n")
    for level in result["levels"]:
        print("allowed %.0f%%, measured %.1f%% false alarms:  %s" % (level["allowed_false_alarms"] * 100, level["false_alarms"]["mean"] * 100,
              "  ".join("%s %.0f%%" % (name, r["mean"] * 100) for name, r in level["found"].items())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
