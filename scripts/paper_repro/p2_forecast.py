"""Reproduce the route-level Markov forecast evaluation. Run from the repo root."""
import csv
import json
import math
import platform
import random
from collections import Counter
from pathlib import Path

import networkx as nx
import numpy as np

SEED = 0
ROOT = Path(__file__).resolve().parents[2]
INPUT = ROOT / "graph" / "graph_replay" / "training" / "sequences.json"
OUT = ROOT / "results" / "paper_repro"
EDGES = [("host-a", "host-b"), ("host-a", "server-b"), ("host-a", "file-server"),
         ("host-b", "host-a"), ("host-b", "server-b"), ("host-b", "file-server"),
         ("server-b", "file-server"), ("server-b", "db-server"),
         ("file-server", "db-server"), ("file-server", "domain-controller"),
         ("db-server", "domain-controller")]
ALPHAS = (0.01, 0.1, 0.5, 1.0, 2.0)


def count_edges(paths):
    counts = Counter()
    for path in paths:
        counts.update(zip(path, path[1:]))
    return counts


def rows_for(paths, graph, counts, alpha):
    rows = []
    for route_index, path in enumerate(paths):
        for pos in range(len(path) - 1):
            source, truth = path[pos], path[pos + 1]
            candidates = sorted(set(graph.successors(source)) - set(path[:pos + 1]))
            if not candidates:
                continue
            if truth not in candidates:
                raise ValueError("Route %d has a next host outside unvisited out-neighbours: %s" % (route_index, path))
            total = sum(counts[(source, target)] for target in candidates)
            if total == 0:
                probabilities = {target: 1.0 / len(candidates) for target in candidates}
            else:
                denom = total + alpha * len(candidates)
                probabilities = {target: (counts[(source, target)] + alpha) / denom for target in candidates}
            ranked = sorted(candidates, key=lambda target: (-probabilities[target], target))
            rows.append({"correct": ranked[0] == truth, "confidence": probabilities[ranked[0]],
                         "truth_probability": probabilities[truth], "uniform": 1.0 / len(candidates)})
    return rows


def metrics(rows):
    n = len(rows)
    if not n:
        raise ValueError("No eligible held-out transitions were found")
    p = sum(row["correct"] for row in rows) / n
    ece = 0.0
    for bin_index in range(10):
        lo, hi = bin_index / 10.0, (bin_index + 1) / 10.0
        bucket = [row for row in rows if lo <= row["confidence"] < hi or (bin_index == 9 and row["confidence"] == 1.0)]
        if bucket:
            acc = sum(row["correct"] for row in bucket) / len(bucket)
            conf = sum(row["confidence"] for row in bucket) / len(bucket)
            ece += len(bucket) / n * abs(acc - conf)
    return {"N": n, "top1": p, "uniform_baseline": sum(r["uniform"] for r in rows) / n,
            "SE": math.sqrt(p * (1.0 - p) / n), "ECE_10_equal_width": ece}


def main():
    np.random.seed(SEED)
    with INPUT.open(encoding="utf-8") as f:
        sequences = json.load(f)["sequences"]
    paths = [item["path"] for item in sequences]
    indices = list(range(len(paths)))
    random.Random(SEED).shuffle(indices)
    n_train = int(0.8 * len(indices))
    train_indices, test_indices = indices[:n_train], indices[n_train:]
    n_val = int(0.2 * len(train_indices))
    fit_indices, val_indices = train_indices[:-n_val], train_indices[-n_val:]
    fit_counts = count_edges(paths[i] for i in fit_indices)
    graph = nx.DiGraph()
    graph.add_edges_from(EDGES)

    # Select by highest validation correct count, then lowest validation log loss, then lower alpha.
    val_scores = []
    for alpha in ALPHAS:
        rows = rows_for([paths[i] for i in val_indices], graph, fit_counts, alpha)
        val_scores.append((sum(r["correct"] for r in rows), -sum(math.log(r["truth_probability"]) for r in rows) / len(rows), alpha))
    best_correct = max(x[0] for x in val_scores)
    best_loss = min(x[1] for x in val_scores if x[0] == best_correct)
    selected_alpha = min(x[2] for x in val_scores if x[0] == best_correct and abs(x[1] - best_loss) <= 1e-15)

    test_counts = count_edges(paths[i] for i in train_indices)
    test_rows = rows_for([paths[i] for i in test_indices], graph, test_counts, selected_alpha)
    summary = metrics(test_rows)
    summary.update({"seed": SEED, "selected_alpha": selected_alpha, "routes_total": len(paths),
                    "routes_train": len(train_indices), "routes_validation": len(val_indices),
                    "routes_test": len(test_indices), "validation_alpha_scores": [
                        {"alpha": alpha, "top1": correct / len(rows_for([paths[i] for i in val_indices], graph, fit_counts, alpha)),
                         "mean_log_loss": loss} for correct, loss, alpha in val_scores],
                    "python": platform.python_version(), "numpy": np.__version__, "networkx": nx.__version__})
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "p2_summary.json").open("w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2)
    with (OUT / "tau_sweep.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["tau", "cov", "prec"])
        for step in range(21):
            tau = step * 0.05
            selected = [row for row in test_rows if row["confidence"] >= tau]
            writer.writerow(["%.2f" % tau, "%.12g" % (len(selected) / len(test_rows)),
                             "" if not selected else "%.12g" % (sum(r["correct"] for r in selected) / len(selected))])
    print(json.dumps(summary, indent=2))
    print("Wrote results/paper_repro/p2_summary.json and results/paper_repro/tau_sweep.csv")


if __name__ == "__main__":
    main()
