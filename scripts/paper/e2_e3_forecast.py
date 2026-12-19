"""E2 (forecasting) and E3 (Shadow threshold study) for the paper.

Uses the repository's own evaluator (lead-core/precog/precog_engine/evaluation.py: evaluate) and model, unchanged.
For every workspace and every split seed it
  * trains and scores the Markov node model exactly as the product's evaluator does (route-held-out 80/20,
    alpha (and, for packs with zone metadata, context weights) chosen on a validation split of the training routes),
  * recomputes the held-out forecasts from the returned model and checks they reproduce the evaluator's Top-1,
  * adds the expected Top-1/Top-3 of a uniformly random ranking (mean of 1/|C| and min(3,|C|)/|C|),
  * sweeps the Shadow trigger threshold tau (forecast level) and replays each held-out route through the
    Shadow policy with the live-graph rules (route-level containment).

Workspaces: demo-6 (graph/graph_replay/training/sequences.json, 300 routes, generator seed 0) and the four
synthetic packs (packs/synth-*/routes.jsonl). Seeds 0..29.

Run from the repository root:
    .venv\\Scripts\\python.exe scripts\\paper\\e2_e3_forecast.py
Writes results/paper/e2_forecast.json, results/paper/e2_forecast_per_seed.csv, results/tau_sweep.csv,
results/paper/e3_route_containment.csv, results/paper/e2_calibration_pooled.json.
"""
import csv
import json
import math
import sys
import time
from pathlib import Path

from common import RESULTS, ROOT, binomial_se, environment, mean_sd, percentile, write_json

from graph_net import TOPOLOGY_FILE, Topology, load_hosts  # noqa: E402
from precog_engine.evaluation import _forecast_points, evaluate  # noqa: E402
from precog_engine.model import NodeModel, split_sequences  # noqa: E402

SEEDS = list(range(30))
TAUS = [round(0.05 * i, 2) for i in range(21)]
WORKSPACES = ["demo-6", "synth-enterprise-30", "synth-enterprise-120", "synth-enterprise-300", "synth-datacenter-300"]
CROWN = {"demo-6": {"db-server", "domain-controller"}}


def load_workspace(name):
    if name == "demo-6":
        data = json.loads((ROOT / "graph" / "graph_replay" / "training" / "sequences.json").read_text(encoding="utf-8"))
        topology = Topology.from_files(load_hosts(ROOT / "contracts" / "data" / "hosts.json"), TOPOLOGY_FILE)
        candidates = lambda here, path: topology.candidates(here, exclude=path)
        return {"routes": data["sequences"], "topology": topology, "candidates": candidates, "host_zones": None,
                "source": "graph/graph_replay/training/sequences.json", "hosts": len(topology.host_ids()),
                "generator_seed": data["seed"]}
    from addons.synthetic_packs import _evaluation_inputs
    pack = ROOT / "packs" / name
    routes, topology, candidates, host_zones = _evaluation_inputs(pack)
    stored = NodeModel.from_dict(json.loads((pack / "model.json").read_text(encoding="utf-8")))
    use_context = bool(stored.host_zones and stored.stage_zone_counts)
    manifest = json.loads((pack / "manifest.json").read_text(encoding="utf-8"))
    return {"routes": routes, "topology": topology, "candidates": candidates,
            "host_zones": host_zones if use_context else None, "source": "packs/%s/routes.jsonl" % name,
            "hosts": len(topology.host_ids()), "generator_seed": manifest.get("seed")}


def forecast_records(model, points):
    records = []
    for _profile, here, candidates, actual, stage in points:
        ranked = model.top(here, candidates, k=len(candidates), stage=stage)
        ids = [h for h, _ in ranked]
        records.append({"here": here, "n_candidates": len(candidates), "p1": ranked[0][1], "top1": ids[0] == actual,
                        "top3": actual in ids[:3], "ranked3": ranked[:3], "actual": actual,
                        "truth_p": dict(ranked).get(actual, 0.0)})
    return records


def top1_ece(records, bins=10):
    groups = {}
    for r in records:
        index = min(int(r["p1"] * bins), bins - 1)
        groups.setdefault(index, []).append(r)
    total = len(records)
    return sum(len(g) * abs(sum(x["p1"] for x in g) / len(g) - sum(x["top1"] for x in g) / len(g)) for g in groups.values()) / total


def tau_metrics(records, tau):
    n = len(records)
    trig = [r for r in records if r["p1"] >= tau]
    tp = sum(r["top1"] for r in trig)
    fp = len(trig) - tp
    positives = sum(r["top1"] for r in records)
    # Set policy: shadow every Top-3 candidate whose probability is at least tau.
    intercepted = decoys = with_set = 0
    for r in records:
        chosen = [h for h, p in r["ranked3"] if p >= tau]
        decoys += len(chosen)
        with_set += 1 if chosen else 0
        intercepted += 1 if r["actual"] in chosen else 0
    return {"coverage": len(trig) / n, "precision": tp / len(trig) if trig else None,
            "recall": tp / positives if positives else None, "interception": tp / n, "false_shadow_per_forecast": fp / n,
            "set_interception": intercepted / n, "set_decoys_per_forecast": decoys / n,
            "set_precision": intercepted / with_set if with_set else None}


def route_policy(model, routes, topology, tau, crown):
    """Replay held-out routes under: Shadow the rank-1 host when its probability >= tau (analyst assumed to confirm).
    Live-graph rules: a shadowed host leaves the feasible set of later forecasts; a move into any shadowed host is
    intercepted (graph_net/live_graph.py attempt -> 'shadowed'). The attacker is assumed not to adapt (counterfactual replay)."""
    contained = hops_sum = decoys = false_shadows = crown_reached = 0
    contained_routes = 0
    for route in routes:
        path = route["path"]
        shadowed = set()
        stopped_at = None
        for i in range(len(path) - 1):
            here, actual = path[i], path[i + 1]
            if actual in shadowed:
                stopped_at = i
                break
            candidates = topology.candidates(here, exclude=list(path[: i + 1]) + sorted(shadowed))
            if not candidates:
                break
            ranked = model.top(here, candidates, k=1, stage=i)
            host, p = ranked[0]
            if p >= tau:
                shadowed.add(host)
                if host == actual:
                    stopped_at = i
                    break
                false_shadows += 1
        decoys += len(shadowed)
        if stopped_at is not None:
            contained_routes += 1
            hops_sum += stopped_at  # hosts compromised after the entry host before interception
        reached = path[1: (stopped_at + 1) if stopped_at is not None else len(path)]
        if crown and any(h in crown for h in reached):
            crown_reached += 1
    n = len(routes)
    return {"route_containment": contained_routes / n,
            "mean_hops_before_containment": hops_sum / contained_routes if contained_routes else None,
            "decoys_per_route": decoys / n, "false_shadows_per_route": false_shadows / n,
            "crown_reached_rate": crown_reached / n if crown else None}


def pooled_bins(pairs, bins=10):
    groups = {}
    for conf, hit in pairs:
        index = min(int(conf * bins), bins - 1)
        groups.setdefault(index, []).append((conf, hit))
    out = []
    for index in sorted(groups):
        g = groups[index]
        out.append({"bin_low": index / bins, "bin_high": (index + 1) / bins, "count": len(g),
                    "mean_confidence": sum(c for c, _ in g) / len(g), "observed_rate": sum(h for _, h in g) / len(g)})
    total = len(pairs)
    ece = sum(b["count"] * abs(b["mean_confidence"] - b["observed_rate"]) for b in out) / total
    return out, ece


def main():
    started = time.time()
    summary = {"experiment": "E2 forecasting + E3 threshold study", "seeds": SEEDS, "taus": TAUS,
               "environment": environment(), "workspaces": {}}
    per_seed_rows, tau_rows, route_rows = [], [], []
    for name in WORKSPACES:
        ws = load_workspace(name)
        seed_results, tau_by_seed, route_by_seed = [], {t: [] for t in TAUS}, {t: [] for t in TAUS}
        pooled_pairs, pooled_top1 = [], []
        latencies = []
        for seed in SEEDS:
            model, result = evaluate(ws["routes"], ws["candidates"], ws["topology"].edge_probability, seed=seed,
                                     test_fraction=0.2, extended_metrics=True, host_zones=ws["host_zones"])
            _train, test = split_sequences(ws["routes"], seed=seed, test_fraction=0.2)
            points = list(_forecast_points(test, ws["candidates"]))
            records = forecast_records(model, points)
            n = len(records)
            p1 = sum(r["top1"] for r in records) / n
            if abs(round(p1, 4) - result["node_model"]["precision_at_1"]) > 1e-9:
                raise SystemExit("Recomputed Top-1 %.4f does not match the evaluator %.4f (%s seed %d)" % (
                    p1, result["node_model"]["precision_at_1"], name, seed))
            if seed == 0:
                for _profile, here, candidates, _actual, stage in points:
                    t0 = time.perf_counter()
                    for _ in range(50):
                        model.top(here, candidates, k=3, stage=stage)
                    latencies.append((time.perf_counter() - t0) / 50 * 1e6)
            exp_u1 = sum(1.0 / r["n_candidates"] for r in records) / n
            exp_u3 = sum(min(3, r["n_candidates"]) / r["n_candidates"] for r in records) / n
            row = {"workspace": name, "seed": seed, "n_forecasts": n, "train_routes": result["split"]["training_sequences"],
                   "test_routes": result["split"]["test_sequences"], "alpha": result["alpha"]["chosen"],
                   "model_top1": p1, "model_top1_se": binomial_se(p1, n),
                   "model_top3": result["node_model"]["precision_at_3"],
                   "model_ece_ranked": result["node_model"]["expected_calibration_error"],
                   "model_ece_top1": top1_ece(records), "model_mrr": result["node_model"]["mean_reciprocal_rank"],
                   "model_logloss": result["node_model"]["log_loss"],
                   "rule_top1": result["baseline_rule_based"]["precision_at_1"],
                   "rule_top3": result["baseline_rule_based"]["precision_at_3"],
                   "rule_ece_ranked": result["baseline_rule_based"]["expected_calibration_error"],
                   "rule_logloss": result["baseline_rule_based"]["log_loss"],
                   "uniform_alpha_top1": result["baseline_uniform"]["precision_at_1"],
                   "uniform_expected_top1": exp_u1, "uniform_expected_top3": exp_u3,
                   "uniform_logloss": result["baseline_uniform"]["log_loss"],
                   "share_more_than_3": result["node_model"]["share_with_more_than_3_candidates"],
                   "max_candidates": result["node_model"]["max_candidates"],
                   "context_weight": (result.get("prediction_context") or {}).get("context_weight"),
                   "source_zone_weight": (result.get("prediction_context") or {}).get("source_zone_weight")}
            seed_results.append({**row, "calibration_bins_ranked": result["node_model"]["calibration_bins"]})
            per_seed_rows.append(row)
            for r in records:
                pooled_top1.append((r["p1"], 1.0 if r["top1"] else 0.0))
                for host, p in r["ranked3"]:
                    pooled_pairs.append((p, 1.0 if host == r["actual"] else 0.0))
            for tau in TAUS:
                tau_by_seed[tau].append(tau_metrics(records, tau))
                route_by_seed[tau].append(route_policy(model, test, ws["topology"], tau, CROWN.get(name)))
        # aggregate
        agg = {}
        for key in ("n_forecasts", "model_top1", "model_top1_se", "model_top3", "model_ece_ranked", "model_ece_top1",
                    "model_mrr", "model_logloss", "rule_top1", "rule_top3", "rule_logloss", "uniform_alpha_top1",
                    "uniform_expected_top1", "uniform_expected_top3", "uniform_logloss", "share_more_than_3"):
            m, sd = mean_sd([r[key] for r in seed_results])
            agg[key] = {"mean": m, "sd": sd}
        diffs = {}
        for base in ("rule_top1", "uniform_expected_top1", "uniform_alpha_top1"):
            d = [r["model_top1"] - r[base] for r in seed_results]
            m, sd = mean_sd(d)
            diffs["model_minus_" + base] = {"mean": m, "sd": sd, "ci95_half_width_t29": 2.045 * sd / math.sqrt(len(d)),
                                             "seeds_model_better": sum(x > 0 for x in d), "seeds_tied": sum(x == 0 for x in d),
                                             "seeds": len(d)}
        d3 = [r["model_top3"] - r["uniform_expected_top3"] for r in seed_results]
        m3, sd3 = mean_sd(d3)
        diffs["model_minus_uniform_expected_top3"] = {"mean": m3, "sd": sd3, "seeds_model_better": sum(x > 0 for x in d3),
                                                      "seeds": len(d3)}
        bins, ece_pooled = pooled_bins(pooled_pairs)
        bins1, ece1_pooled = pooled_bins(pooled_top1)
        seed0 = seed_results[0]
        summary["workspaces"][name] = {
            "source": ws["source"], "hosts": ws["hosts"], "routes": len(ws["routes"]), "generator_seed": ws["generator_seed"],
            "uses_zone_context": ws["host_zones"] is not None, "seed0": seed0, "over_seeds": agg, "paired_differences": diffs,
            "pooled_calibration_ranked": {"bins": bins, "ece": ece_pooled, "predictions": len(pooled_pairs)},
            "pooled_calibration_top1": {"bins": bins1, "ece": ece1_pooled, "predictions": len(pooled_top1)},
            "forecast_latency_us_seed0": {"median": percentile(latencies, 0.5), "p95": percentile(latencies, 0.95),
                                          "calls": len(latencies) * 50},
        }
        for tau in TAUS:
            row = {"workspace": name, "tau": tau, "seeds": len(SEEDS)}
            for key in tau_by_seed[tau][0]:
                m, sd = mean_sd([x[key] for x in tau_by_seed[tau]])
                row[key + "_mean"], row[key + "_sd"] = m, sd
            s0 = tau_by_seed[tau][0]
            for key in ("coverage", "precision", "interception", "false_shadow_per_forecast"):
                row[key + "_seed0"] = s0[key]
            tau_rows.append(row)
            rrow = {"workspace": name, "tau": tau, "seeds": len(SEEDS)}
            for key in route_by_seed[tau][0]:
                m, sd = mean_sd([x[key] for x in route_by_seed[tau]])
                rrow[key + "_mean"], rrow[key + "_sd"] = m, sd
            route_rows.append(rrow)
        print("%-22s hosts=%3d n~%5.1f Top1 %.4f±%.4f rule %.4f uni %.4f Top3 %.4f uniTop3 %.4f ECE %.4f" % (
            name, ws["hosts"], agg["n_forecasts"]["mean"], agg["model_top1"]["mean"], agg["model_top1"]["sd"],
            agg["rule_top1"]["mean"], agg["uniform_expected_top1"]["mean"], agg["model_top3"]["mean"],
            agg["uniform_expected_top3"]["mean"], agg["model_ece_ranked"]["mean"]), flush=True)

    RESULTS.mkdir(parents=True, exist_ok=True)

    def write_csv(path, rows):
        with open(path, "w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
            writer.writeheader()
            for row in rows:
                writer.writerow({k: ("%.6g" % v if isinstance(v, float) else v) for k, v in row.items()})

    write_csv(RESULTS / "e2_forecast_per_seed.csv", per_seed_rows)
    write_csv(ROOT / "results" / "tau_sweep.csv", tau_rows)
    write_csv(RESULTS / "e3_route_containment.csv", route_rows)
    summary["runtime_seconds"] = round(time.time() - started, 1)
    summary["command"] = ".venv\\Scripts\\python.exe scripts\\paper\\e2_e3_forecast.py"
    summary["notes"] = [
        "Route-held-out 80/20 split per seed (precog_engine.model.split_sequences); alpha chosen on a validation split of the training routes only.",
        "model_ece_ranked is the repository definition: every Top-3 target of every forecast is one prediction, 10 equal-width bins.",
        "uniform_alpha_top1 is the evaluator's deterministic uniform baseline (ties broken alphabetically); uniform_expected_top1 is the expected Top-1 of a random ranking, mean(1/|C|).",
        "Across-seed SD measures split variability; the 30 test sets overlap, so they are not independent replications.",
        "Route-level containment assumes every proposed Shadow is confirmed and that the attacker follows the recorded route (no adaptation).",
    ]
    write_json(RESULTS / "e2_forecast.json", summary)
    print("runtime %.1f s" % (time.time() - started))


if __name__ == "__main__":
    sys.exit(main())
