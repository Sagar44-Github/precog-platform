"""Collect held-out Precog, graph, channel and crypto measurements for the paper."""
import argparse
import heapq
import json
import math
import os
import random
import re
import statistics
import sys
import tempfile
import time
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
for folder in (ROOT / "graph", ROOT / "lead-core" / "precog", ROOT / "lead-core" / "backend"):
    if str(folder) not in sys.path:
        sys.path.insert(0, str(folder))


def calibration(probability_rows):
    bins = [[] for _ in range(10)]
    for probability, correct in probability_rows:
        index = min(int(probability * 10), 9)
        bins[index].append((probability, correct))
    table = []
    total = sum(len(items) for items in bins)
    error = 0.0
    for index, items in enumerate(bins):
        mean_confidence = sum(row[0] for row in items) / len(items) if items else None
        observed_rate = sum(row[1] for row in items) / len(items) if items else None
        if items:
            error += len(items) * abs(mean_confidence - observed_rate)
        table.append({
            "bin_low": round(index / 10, 1),
            "bin_high": round((index + 1) / 10, 1),
            "mean_confidence": round(mean_confidence, 4) if mean_confidence is not None else None,
            "observed_rate": round(observed_rate, 4) if observed_rate is not None else None,
            "count": len(items),
        })
    return table, round(error / total, 4) if total else None


def forecast_points(train_file, model_file, hosts_file, topology_file, seed):
    from graph_net.topology import Topology
    from precog_engine.model import NodeModel, split_sequences

    payload = json.loads(train_file.read_text(encoding="utf-8"))
    sequences = payload["sequences"]
    training, held_out = split_sequences(sequences, seed=seed, test_fraction=0.2)
    engine_model = NodeModel.load(model_file)
    model = NodeModel.train(training, alpha=engine_model.alpha, meta={"paper_seed": seed})
    hosts = json.loads(hosts_file.read_text(encoding="utf-8"))["hosts"]
    topology_data = json.loads(topology_file.read_text(encoding="utf-8"))
    if len(hosts) != 6:
        raise ValueError("Expected the demo six-host topology, found %d hosts" % len(hosts))
    topology = Topology(hosts, topology_data)
    points = []
    for sequence in held_out:
        path = sequence["path"]
        for index, (here, actual) in enumerate(zip(path, path[1:])):
            candidates = topology.candidates(here, exclude=path[: index + 1])
            if actual not in candidates:
                raise ValueError("Held-out route step %s -> %s is not a feasible candidate" % (here, actual))
            points.append((sequence.get("profile", "?"), here, candidates, actual, index))

    def ranker(kind, here, candidates, stage):
        if kind == "model":
            probabilities = model.probabilities(here, candidates, stage=stage)
        elif kind == "uniform":
            probabilities = {host: 1.0 / len(candidates) for host in candidates}
        else:
            weights = {host: max(topology.edge_probability(here, host), 0.01) for host in candidates}
            total = sum(weights.values())
            probabilities = {host: weight / total for host, weight in weights.items()}
        return sorted(probabilities.items(), key=lambda item: (-item[1], item[0]))

    def score(kind):
        first = top_three = more_than_three = 0
        probability_rows = []
        top_confidences = []
        for _profile, here, candidates, actual, stage in points:
            ranked = ranker(kind, here, candidates, stage)
            if not ranked:
                continue
            first += int(ranked[0][0] == actual)
            top_three += int(actual in [host for host, _ in ranked[:3]])
            more_than_three += int(len(candidates) > 3)
            top_confidences.append((ranked[0][1], ranked[0][0] == actual))
            probability_rows.extend((probability, host == actual) for host, probability in ranked)
        count = len(top_confidences)
        bins, ece = calibration(probability_rows)
        p1 = first / count if count else None
        return {
            "forecasts": count,
            "precision_at_1": round(p1, 4) if p1 is not None else None,
            "precision_at_1_standard_error": round(math.sqrt(p1 * (1 - p1) / count), 4) if count and p1 is not None else None,
            "precision_at_3": round(top_three / count, 4) if count else None,
            "expected_calibration_error": ece,
            "calibration_bins": bins,
            "fraction_with_more_than_3_candidates": round(more_than_three / count, 4) if count else None,
            "_top_confidences": top_confidences,
        }

    scores = {kind: score(kind) for kind in ("model", "rule_based", "uniform")}
    model_confidences = scores["model"].pop("_top_confidences")
    for item in scores.values():
        item.pop("_top_confidences", None)
    thresholds = []
    for step in range(19):
        threshold = round(step * 0.05, 2)
        triggered = [correct for confidence, correct in model_confidences if confidence >= threshold]
        count = len(triggered)
        wrong = sum(not correct for correct in triggered)
        thresholds.append({
            "tau": threshold,
            "coverage": round(count / len(model_confidences), 4) if model_confidences else None,
            "triggered_forecasts": count,
            "precision": round((count - wrong) / count, 4) if count else None,
            "false_shadow_rate": round(wrong / count, 4) if count else None,
        })
    return {
        "source": str(train_file.relative_to(ROOT)).replace("\\", "/"),
        "split_unit": "route sequence",
        "seed": seed,
        "training_routes": len(training),
        "held_out_routes": len(held_out),
        "engine_alpha": engine_model.alpha,
        "training_method": "node-level first-order Markov model fitted only on the 80% training routes",
        "n_forecasts": len(points),
        "model": scores["model"],
        "baseline_rule_based": scores["rule_based"],
        "baseline_uniform": scores["uniform"],
        "threshold_study": thresholds,
    }


def bfs_path(adjacency, source, target):
    parents = {source: None}
    queue = deque([source])
    while queue:
        current = queue.popleft()
        if current == target:
            break
        for neighbor in adjacency[current]:
            if neighbor not in parents:
                parents[neighbor] = current
                queue.append(neighbor)
    if target not in parents:
        return None
    path, current = [], target
    while current is not None:
        path.append(current)
        current = parents[current]
    return list(reversed(path))


def dijkstra_path(adjacency, probability, source, target):
    distances = {source: 0.0}
    parents = {source: None}
    queue = [(0.0, source)]
    while queue:
        distance, current = heapq.heappop(queue)
        if distance != distances.get(current):
            continue
        if current == target:
            break
        for neighbor in adjacency[current]:
            cost = max(1.0 - probability(current, neighbor), 1e-9)
            next_distance = distance + cost
            if next_distance < distances.get(neighbor, float("inf")):
                distances[neighbor] = next_distance
                parents[neighbor] = current
                heapq.heappush(queue, (next_distance, neighbor))
    if target not in parents:
        return None, None
    path, current = [], target
    while current is not None:
        path.append(current)
        current = parents[current]
    return list(reversed(path)), distances[target]


def simple_path_count(adjacency, source, target, max_hops=6):
    if source == target:
        return 1
    count = 0

    def visit(current, seen, hops):
        nonlocal count
        if current == target:
            count += 1
            return
        if hops >= max_hops:
            return
        for neighbor in adjacency[current]:
            if neighbor not in seen:
                visit(neighbor, seen | {neighbor}, hops + 1)

    visit(source, {source}, 0)
    return count


def graph_search(hosts_file, topology_file):
    from graph_net.topology import Topology

    hosts = json.loads(hosts_file.read_text(encoding="utf-8"))["hosts"]
    topology = Topology(hosts, json.loads(topology_file.read_text(encoding="utf-8")))
    host_ids = topology.host_ids()
    adjacency = {host: sorted(topology.connections(host)) for host in host_ids}
    targets = ("db-server", "domain-controller")
    pairs, agreement_count = [], 0
    for source in host_ids:
        for target in targets:
            breadth = bfs_path(adjacency, source, target)
            weighted, cost = dijkstra_path(adjacency, topology.edge_probability, source, target)
            reachable_agrees = (breadth is None) == (weighted is None)
            agreement_count += int(reachable_agrees)
            pairs.append({
                "from": source,
                "to": target,
                "bfs_hops": len(breadth) - 1 if breadth else None,
                "bfs_path": breadth,
                "dijkstra_path": weighted,
                "dijkstra_cost": round(cost, 6) if cost is not None else None,
                "reachability_agrees": reachable_agrees,
                "simple_paths_up_to_6_hops": simple_path_count(adjacency, source, target, 6),
            })
    return {
        "hosts": len(host_ids),
        "edge_cost": "max(1 - edge_probability, 1e-9)",
        "pairs_checked": len(pairs),
        "reachability_agreement": agreement_count == len(pairs),
        "pairs": pairs,
    }


def crypto_sanity(seed=73, iterations=1000):
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    rng = random.Random(seed)
    key = os.urandom(32)
    aead = AESGCM(key)
    timings = []
    rejected = 0
    roundtrips = 0
    components = ["ciphertext", "aad", "nonce"] * (iterations // 3)
    components.extend(("ciphertext", "aad", "nonce")[:iterations % 3])
    rng.shuffle(components)
    mutation_counts = {name: 0 for name in ("ciphertext", "aad", "nonce")}
    for index in range(iterations):
        nonce = os.urandom(12)
        aad = ("paper-check|session-%04d|attacker_to_target|%d" % (index, index + 1)).encode("utf-8")
        plaintext = rng.randbytes(48 + index % 80)
        started = time.perf_counter()
        ciphertext = aead.encrypt(nonce, plaintext, aad)
        if aead.decrypt(nonce, ciphertext, aad) == plaintext:
            roundtrips += 1
        timings.append((time.perf_counter() - started) * 1_000_000)

        damaged_ciphertext, damaged_aad, damaged_nonce = bytearray(ciphertext), bytearray(aad), bytearray(nonce)
        component = components[index]
        mutation_counts[component] += 1
        selected = {"ciphertext": damaged_ciphertext, "aad": damaged_aad, "nonce": damaged_nonce}[component]
        byte_index = rng.randrange(len(selected))
        selected[byte_index] ^= 1 << rng.randrange(8)
        try:
            aead.decrypt(bytes(damaged_nonce), bytes(damaged_ciphertext), bytes(damaged_aad))
        except InvalidTag:
            rejected += 1
    return {
        "roundtrips": roundtrips,
        "tamper_attempts": iterations,
        "tamper_rejected": rejected,
        "all_tampering_rejected": roundtrips == iterations and rejected == iterations,
        "mean_encrypt_decrypt_microseconds": round(sum(timings) / len(timings), 2) if timings else None,
        "tamper_rejections_by_component": mutation_counts,
        "mutation_components": "random single-bit mutation in each of ciphertext, AAD and nonce (uniformly mixed)",
        "seed": seed,
    }


def _wait_for(predicate, timeout=10.0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = predicate()
        if value:
            return value
        time.sleep(0.005)
    return None


def shadow_telemetry(root, runs=20, seed=202600, speed=80.0, analyst_delay=0.01):
    required = ("events", "graph", "replay", "containment", "channel", "precog")
    original_cwd = Path.cwd()
    temp = tempfile.TemporaryDirectory(prefix="precog-paper-", ignore_cleanup_errors=True)
    old_env = {key: os.environ.get(key) for key in (
        "DATA_MODE", "PUSH_WATCHER", "DATABASE_URL", "PRECOG_DATA_DIR", "WEB_DIST",
        "SECRET_KEY", "ADMIN_PASSWORD", "REPLAY_DECISION_TIMEOUT", "VALIDATE_CONTRACTS",
    )}
    try:
        temp_root = Path(temp.name)
        db = (temp_root / "nids.sqlite").as_posix()
        os.environ.update({
            "DATA_MODE": "live",
            "PUSH_WATCHER": "0",
            "DATABASE_URL": "sqlite:///" + db,
            "PRECOG_DATA_DIR": str(temp_root / "addon-data"),
            "WEB_DIST": str(temp_root / "no-web-dist"),
            "SECRET_KEY": os.environ.get("SECRET_KEY", "paper-metrics-ephemeral-secret"),
            "ADMIN_PASSWORD": os.environ.get("ADMIN_PASSWORD", "paper-metrics-only"),
            "REPLAY_DECISION_TIMEOUT": "30",
            "VALIDATE_CONTRACTS": "1",
        })
        os.chdir(root)
        from run_app import create_app

        app = create_app()
        shared = app.extensions["precog"]
        hooks = shared["hooks"]
        missing = [name for name in required if not hooks.has(name)]
        if missing:
            return {"runs_requested": runs, "mean_engagement_seconds": None,
                    "mean_commands_after_shadow": None, "shadow_to_cut_success": None,
                    "normalized_event_sequence_deterministic": None,
                    "note": "Missing live-stack hooks: " + ", ".join(missing)}
        replay, channel, graph, world = hooks.get("replay"), hooks.get("channel"), hooks.get("graph"), shared["world"]
        replay.settle_seconds = 0
        telemetry_rows, normalized_sequences, failures = [], [], []
        successful_cuts = 0
        for index in range(runs):
            run_seed = seed
            random.seed(run_seed)
            try:
                # ReplayController has no seed argument; reuse the same session input for this comparison.
                replay._session_counter = 0
                replay.start("golden-path-shadow", speed)
                first = _wait_for(lambda: replay.status() if replay.status().get("state") == "waiting_for_decision" else None)
                if first is None:
                    raise TimeoutError("first Shadow decision point did not appear")
                time.sleep(analyst_delay)
                channel.shadow("server-b")
                replay.resume()
                second = _wait_for(lambda: replay.status() if (
                    replay.status().get("state") == "waiting_for_decision"
                    and replay.status().get("position", 0) >= 8
                ) else None)
                if second is None:
                    raise TimeoutError("second Cut decision point did not appear")
                time.sleep(analyst_delay)
                channel.cut("server-b")
                replay.resume()
                finished = _wait_for(lambda: replay.status() if replay.status().get("state") == "finished" else None, 10.0)
                if finished is None:
                    raise TimeoutError("replay did not finish")
                if replay.last_error:
                    raise RuntimeError(replay.last_error)
                snapshot = world.snapshot()
                host_states = {host["host_id"]: host["state"] for host in snapshot.get("graph", {}).get("hosts", [])}
                alerts = snapshot.get("alerts", [])
                blocked = any("was blocked" in alert.get("explanation", "") for alert in alerts)
                events, _last_id = world.channel_events(since=0)
                telemetry = channel.telemetry()
                normalized = []
                for event in events:
                    item = {key: event.get(key) for key in (
                        "host", "direction", "route", "seq", "kind", "text", "ciphertext_len", "entropy", "file",
                    )}
                    if item["kind"] == "cut" and isinstance(item["text"], str):
                        item["text"] = re.sub(r"engagement_seconds=[0-9.]+", "engagement_seconds=<duration>", item["text"])
                    normalized.append(item)
                normalized_sequences.append(normalized)
                telemetry_rows.append(telemetry)
                successful_cuts += int(
                    channel.status().get("state") == "cut"
                    and host_states.get("server-b") == "contained"
                    and bool(events and events[-1].get("kind") == "cut")
                    and blocked
                )
            except Exception as exc:
                failures.append("run %d: %s: %s" % (index + 1, type(exc).__name__, exc))
                replay.stop()
        deterministic = bool(normalized_sequences) and all(
            sequence == normalized_sequences[0] for sequence in normalized_sequences[1:]
        )
        differences = []
        if normalized_sequences:
            baseline = normalized_sequences[0]
            for run_index, sequence in enumerate(normalized_sequences[1:], start=2):
                if sequence == baseline:
                    continue
                limit = max(len(baseline), len(sequence))
                mismatch = next((index for index in range(limit)
                                 if index >= len(baseline) or index >= len(sequence) or baseline[index] != sequence[index]), None)
                differences.append({"run": run_index, "event_index": mismatch,
                                    "baseline": baseline[mismatch] if mismatch is not None and mismatch < len(baseline) else None,
                                    "observed": sequence[mismatch] if mismatch is not None and mismatch < len(sequence) else None})
                if len(differences) == 3:
                    break
        telemetry_notes = [
            "Replay and GRAPH channel hooks ran in-process; analyst actions called channel.shadow/cut directly at pause points.",
            "Analyst actions call the real channel hook directly; signed HTTP confirmation is checked by test_e2e_shadow_cut.py.",
            "Timestamps, session IDs and the time-derived duration in the final cut summary are omitted from the determinism comparison; key material and nonces are never exported.",
        ]
        if len(normalized_sequences) > 1 and not deterministic:
            telemetry_notes.append(
                "Event determinism did not hold: the session-tagged decoy payroll image's byte count, ciphertext length and entropy varied between runs; this is produced by graph/graph_channel/honeytoken.py. See determinism_differences."
            )
        telemetry_notes.append(
            "ReplayController has no seed argument; this comparison repeats one fixed scenario seed and resets its session counter, while OS-generated channel keys and nonces stay random."
        )
        engagements = [float(row["engagement_seconds"]) for row in telemetry_rows if row.get("engagement_seconds") is not None]
        commands = [int(row["commands_after_shadow"]) for row in telemetry_rows if row.get("commands_after_shadow") is not None]
        return {
            "runs_requested": runs,
            "runs_completed": len(telemetry_rows),
            "seeds": [seed for _index in range(runs)],
            "replay_speed": speed,
            "fixed_analyst_delay_seconds_at_each_decision": analyst_delay,
            "mean_engagement_seconds": round(statistics.mean(engagements), 4) if engagements else None,
            "std_engagement_seconds": round(statistics.pstdev(engagements), 4) if len(engagements) > 1 else (0.0 if engagements else None),
            "mean_commands_after_shadow": round(statistics.mean(commands), 4) if commands else None,
            "std_commands_after_shadow": round(statistics.pstdev(commands), 4) if len(commands) > 1 else (0.0 if commands else None),
            "shadow_to_cut_success": round(successful_cuts / runs, 4) if runs else None,
            "successful_cuts": successful_cuts,
            "normalized_event_sequence_deterministic": deterministic if len(normalized_sequences) > 1 else None,
            "determinism_differences": differences,
            "normalized_event_sequence_sample": normalized_sequences[0] if normalized_sequences else None,
            "notes": telemetry_notes + failures,
        }
    except Exception as exc:
        return {"runs_requested": runs, "mean_engagement_seconds": None,
                "mean_commands_after_shadow": None, "shadow_to_cut_success": None,
                "normalized_event_sequence_deterministic": None,
                "note": "%s: %s" % (type(exc).__name__, exc)}
    finally:
        try:
            shared = locals().get("shared")
            if shared:
                replay = shared["hooks"].get("replay")
                if replay is not None:
                    replay.stop()
                containment = shared["hooks"].get("containment")
                if containment is not None and hasattr(containment, "shutdown"):
                    containment.shutdown()
        except Exception:
            pass
        try:
            from database.models import engine
            engine.dispose()
        except Exception:
            pass
        for key, value in old_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
        temp.cleanup()
        os.chdir(original_cwd)


def markdown_report(report):
    lines = ["# Precog paper metrics", "", "Generated from held-out routes and repeatable in-process checks.", "",
             "## Forecast evaluation", "",
             "Held-out split: {training_routes} training routes / {held_out_routes} held-out routes; n = {n_forecasts} forecasts; engine alpha = {engine_alpha}.".format(**report["forecast"]), "",
             "| Ranker | Precision@1 | SE@1 | Precision@3 | ECE | >3 candidates |",
             "|---|---:|---:|---:|---:|---:|"]
    for key, label in (("model", "Markov model"), ("baseline_rule_based", "Rule-based"), ("baseline_uniform", "Uniform")):
        item = report["forecast"][key]
        lines.append("| %s | %s | %s | %s | %s | %s |" % (
            label, item["precision_at_1"], item["precision_at_1_standard_error"], item["precision_at_3"],
            item["expected_calibration_error"], item["fraction_with_more_than_3_candidates"],
        ))
    lines.extend(["", "### Markov calibration bins", "", "| Bin | Mean confidence | Observed rate | Candidate predictions |", "|---|---:|---:|---:|"])
    for item in report["forecast"]["model"]["calibration_bins"]:
        lines.append("| %.1f–%.1f | %s | %s | %d |" % (
            item["bin_low"], item["bin_high"], item["mean_confidence"], item["observed_rate"], item["count"],
        ))
    lines.extend(["", "## Shadow threshold study", "", "| τ | Coverage | Precision | False-shadow rate | Triggered |", "|---:|---:|---:|---:|---:|"])
    for item in report["forecast"]["threshold_study"]:
        lines.append("| %.2f | %s | %s | %s | %d |" % (
            item["tau"], item["coverage"], item["precision"], item["false_shadow_rate"], item["triggered_forecasts"],
        ))
    lines.extend(["", "## Graph search", "", "BFS and Dijkstra reachability agree: **%s**. Dijkstra cost is the sum of max(1 − edge probability, 1e−9)." % report["graph_search"]["reachability_agreement"], "",
                  "| From | To | BFS hops | BFS route | Dijkstra route | Dijkstra cost | Simple paths ≤6 hops |", "|---|---|---:|---|---|---:|---:|"])
    for pair in report["graph_search"]["pairs"]:
        lines.append("| %s | %s | %s | %s | %s | %s | %s |" % (
            pair["from"], pair["to"], pair["bfs_hops"], " → ".join(pair["bfs_path"] or []),
            " → ".join(pair["dijkstra_path"] or []), pair["dijkstra_cost"], pair["simple_paths_up_to_6_hops"],
        ))
    telemetry = report["shadow_telemetry"]
    crypto = report["crypto_sanity"]
    lines.extend(["", "## Shadow telemetry", "",
                  "| Runs | Mean engagement seconds | SD | Mean commands after Shadow | SD | Shadow-to-Cut success | Deterministic normalized events |",
                  "|---:|---:|---:|---:|---:|---:|---|"])
    lines.append("| %s | %s | %s | %s | %s | %s | %s |" % (
        telemetry.get("runs_completed"), telemetry.get("mean_engagement_seconds"), telemetry.get("std_engagement_seconds"),
        telemetry.get("mean_commands_after_shadow"), telemetry.get("std_commands_after_shadow"),
        telemetry.get("shadow_to_cut_success"), telemetry.get("normalized_event_sequence_deterministic"),
    ))
    lines.extend(["", "## Crypto sanity", "", "| Round trips | Tamper attempts rejected | All tampering rejected | Mean encrypt + decrypt (µs) |", "|---:|---:|---|---:|"])
    lines.append("| %s | %s/%s | %s | %s |" % (
        crypto["roundtrips"], crypto["tamper_rejected"], crypto["tamper_attempts"],
        crypto["all_tampering_rejected"], crypto["mean_encrypt_decrypt_microseconds"],
    ))
    lines.extend(["", "## Notes", ""])
    for note in report["notes"]:
        lines.append("- " + note)
    for note in telemetry.get("notes", []):
        lines.append("- " + note)
    if telemetry.get("note"):
        lines.append("- Shadow telemetry unavailable: " + telemetry["note"])
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=int, default=42, help="held-out route split seed")
    parser.add_argument("--replays", type=int, default=20, help="number of high-speed channel telemetry runs")
    parser.add_argument("--output-dir", default=str(ROOT / "lead-core" / "integration" / "results"))
    args = parser.parse_args(argv)
    os.chdir(ROOT)
    output = Path(args.output_dir).resolve()
    forecast = forecast_points(
        ROOT / "graph" / "graph_replay" / "training" / "sequences.json",
        ROOT / "lead-core" / "precog" / "precog_engine" / "data" / "node_model.json",
        ROOT / "contracts" / "data" / "hosts.json",
        ROOT / "graph" / "graph_net" / "data" / "topology.json",
        args.seed,
    )
    report = {
        "forecast": forecast,
        "graph_search": graph_search(ROOT / "contracts" / "data" / "hosts.json", ROOT / "graph" / "graph_net" / "data" / "topology.json"),
        "shadow_telemetry": shadow_telemetry(ROOT, runs=args.replays),
        "crypto_sanity": crypto_sanity(),
        "notes": [
            "Forecast metrics use only the held-out 20% route sequences; the golden path is excluded from training and scoring.",
            "A route sequence is the split unit because sequences.json has no separate route ID field.",
            "Precision@3 is trivially 100% when candidate sets contain at most three hosts; the reported fraction shows how often larger sets occur.",
            "The existing golden-path-shadow scenario has no attack attempt before Cut; its only attempt is after Cut, so it cannot yield shadowed=true for the same forecast that must later be blocked.",
            "VIZ's mode-aware containment service is integrated and LEAD-CORE passes the requested mode. The HTTP E2E reaches Cut, but the GRAPH scenario has no pre-Cut attempt to resolve a forecast with shadowed=true.",
            "No in-process socketpair fallback is present in GRAPH's channel router; hosted demos require loopback TCP sockets to work.",
        ],
    }
    output.mkdir(parents=True, exist_ok=True)
    (output / "paper_metrics.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    (output / "paper_metrics.md").write_text(markdown_report(report), encoding="utf-8")
    print("Wrote %s" % (output / "paper_metrics.json"))
    print("Wrote %s" % (output / "paper_metrics.md"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
