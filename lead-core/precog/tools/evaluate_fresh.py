"""Tests the forecast on thousands of NEW simulated attacks, on the demo network and on every bigger network.

The older test (evaluate_precog.py) holds back 60 of the 300 demo attacks. That leaves 149 forecasts and a standard error
of almost 4 points, too much to say whether Precog beats simple rules. The attacks are simulated, so more of them can be
made: this tool draws new ones with a seed that was never used for training, and tests the models exactly as the product
trains them.

Four numbers per network, all "the first guess was right":
    chance   a guess among the hosts the attacker can reach
    rules    the easiest host to attack, no learning
    precog   the model the product uses there
    limit    the best any forecast could do: it knows how the simulated attackers choose, but not their dice
The gap between precog and limit is what a better model could still win. The gap to 100% is the attackers' own randomness.

Run from the repo root:   python lead-core/precog/tools/evaluate_fresh.py            (about 10 seconds)
Writes lead-core/precog/results/fresh_attacks.json. The same seed always gives the same numbers.
"""
import argparse
import json
import math
import random
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
for folder in ("graph", "lead-core/backend", "lead-core/precog"):
    sys.path.insert(0, str(ROOT / folder))

from addons import synthetic_packs  # noqa: E402
from addons.lab import netgen  # noqa: E402
from graph_net import TOPOLOGY_FILE, Topology, load_hosts  # noqa: E402
from graph_replay import generator  # noqa: E402
from precog_engine.choice import ChoiceModel  # noqa: E402
from precog_engine.model import NodeModel  # noqa: E402

FRESH_SEED = 20261223
OUT = ROOT / "lead-core" / "precog" / "results" / "fresh_attacks.json"
LIVE = (("office-40", "Live console, office"), ("enterprise-120", "Live console, enterprise"), ("datacenter-150", "Live console, data centre"))
PACKS = ("synth-enterprise-30", "synth-enterprise-120", "synth-enterprise-300", "synth-datacenter-300")


def moves(routes, candidates_fn):
    """Every move of every route: (from, hosts it could go to, where it went, number of the move, the route)."""
    for route in routes:
        path = route["path"]
        for i in range(len(path) - 1):
            yield path[i], candidates_fn(path[i], path[: i + 1]), path[i + 1], i, route


def best(scores):
    """The candidate with the highest score; equal scores go to the host id, as in the product."""
    return min(scores, key=lambda host: (-scores[host], host))


def score(points, rankers, limit):
    """rankers: {name: f(here, candidates, stage) -> {host: score}}. limit(point) -> the chance the best guess is right."""
    totals, count, reach = defaultdict(float), 0, 0
    wins = losses = 0
    for point in points:
        here, candidates, went, stage, _route = point
        count += 1
        reach += len(candidates)
        totals["chance"] += 1 / len(candidates)
        right = {name: best(rank(here, candidates, stage)) == went for name, rank in rankers.items()}
        for name, hit in right.items():
            totals[name] += hit
        totals["limit"] += limit(point)
        wins += right["precog"] and not right["rules"]
        losses += right["rules"] and not right["precog"]
    lead = (wins - losses) / count
    return {"forecasts": count, "mean_candidates": round(reach / count, 1),
            **{name: round(total / count, 4) for name, total in sorted(totals.items())},
            "precog_std_error": round(math.sqrt((totals["precog"] / count) * (1 - totals["precog"] / count) / count), 4),
            # Both rank the same moves, so the error of the difference comes from the moves where only one was right.
            "lead_over_rules": round(lead, 4), "lead_std_error": round(math.sqrt(max((wins + losses) / count - lead ** 2, 0) / count), 4)}


def demo(count, seed):
    topology = Topology.from_files(load_hosts(ROOT / "contracts" / "data" / "hosts.json"), TOPOLOGY_FILE)
    model = NodeModel.load(ROOT / "lead-core" / "precog" / "precog_engine" / "data" / "node_model.json")
    routes = generator.generate_sequences(topology, count=count, seed=seed)["sequences"]
    belief = {}

    def choice(style, here, candidates):
        """How one attacker style chooses (graph_replay/generator.py), as probabilities."""
        if style == "wanderer":
            return {c: 1 / len(candidates) for c in candidates}
        weights = {c: max(topology.edge_probability(here, c), 0.01) for c in candidates}
        total = sum(weights.values())
        shares = {c: w / total for c, w in weights.items()}
        goal = {"data-hunter": "db-server", "domain-chaser": "domain-controller"}.get(style)
        distances = {c: topology.distance(c, goal) for c in candidates} if goal else {}
        distances = {c: d for c, d in distances.items() if d is not None}
        if not distances:
            return shares
        nearest = min(distances.values())
        aim = max((c for c, d in distances.items() if d == nearest), key=lambda c: (topology.edge_probability(here, c), c))
        return {c: 0.3 * share + (0.7 if c == aim else 0) for c, share in shares.items()}

    def limit(point):
        """Knows how the four styles choose and guesses the style from the moves so far."""
        here, candidates, went, stage, route = point
        styles = belief[id(route)] if stage else {s: 1 / len(generator.PROFILES) for s in generator.PROFILES}
        each = {s: choice(s, here, candidates) for s in styles}
        mixed = {c: sum(styles[s] * each[s][c] for s in styles) for c in candidates}
        belief[id(route)] = {s: styles[s] * each[s][went] / mixed[went] for s in styles}
        return mixed[best(mixed)]

    return score(moves(routes, lambda here, path: topology.candidates(here, exclude=path)),
                 {"rules": lambda here, candidates, stage: {c: topology.edge_probability(here, c) for c in candidates},
                  "precog": lambda here, candidates, stage: model.probabilities(here, candidates, stage=stage)}, limit)


def pack(pack_id, count, seed):
    folder = ROOT / "packs" / pack_id
    _routes, graph, candidates_fn, zones = synthetic_packs._evaluation_inputs(folder)
    topology = json.loads((folder / "topology.json").read_text(encoding="utf-8"))
    model = NodeModel.from_dict(json.loads((folder / "model.json").read_text(encoding="utf-8")))
    spec = {**synthetic_packs.SPECS[pack_id], "route_count": count}
    by_zone, outgoing = defaultdict(list), defaultdict(list)
    for host in topology["hosts"]:
        by_zone[host["zone"]].append(host["host_id"])
    for edge in topology["feasible_edges"]:
        outgoing[edge["src"]].append(edge["dst"])
    routes = synthetic_packs._make_routes(pack_id, spec, topology["hosts"], {z: sorted(h) for z, h in by_zone.items()}, outgoing, seed)

    def limit(point):
        """65 of 100 moves after the first go to a goal zone if one is in reach; everything else is a fair draw."""
        _here, candidates, _went, stage, _route = point
        goals = sum(1 for c in candidates if zones[c] in spec["goals"])
        return 0.65 / goals + 0.35 / len(candidates) if stage >= 1 and goals else 1 / len(candidates)

    return score(moves(routes, candidates_fn),
                 {"rules": lambda here, candidates, stage: {c: graph.edge_probability(here, c) for c in candidates},
                  "precog": lambda here, candidates, stage: model.probabilities(here, candidates, stage=stage)}, limit)


def live(preset, count, seed):
    network = netgen.generate(preset, 1337)
    model = netgen.train_forecast(network)
    counting = NodeModel.train(network["training"]["routes"], alpha=0.1, host_zones={h["id"]: h["zone"] for h in network["hosts"]})
    ease, reach = {}, defaultdict(list)
    for edge in network["attack_edges"]:
        ease[(edge["src"], edge["dst"])] = edge["probability"]
        reach[edge["src"]].append(edge["dst"])
    value = {h["id"]: h["criticality"] for h in network["hosts"]}
    routes = netgen._sample_routes(network["hosts"], network["attack_edges"], network["entry_points"], network["crown_jewel"], random.Random(seed), count)
    dice = random.Random(seed + 1)

    def limit(point):
        """These attackers weigh ease and value and then roll dice; the best guess is the highest weight."""
        here, candidates, _went, _stage, _route = point
        weights = {c: ease[(here, c)] ** 1.4 * value[c] ** 1.3 for c in candidates}
        aim, draws = best(weights), 20
        won = 0.0
        for _ in range(draws):  # the generator shakes every weight by up to 40% before it draws
            shaken = {c: w * dice.uniform(0.6, 1.4) for c, w in weights.items()}
            won += shaken[aim] / sum(shaken.values())
        return won / draws

    return score(moves(routes, lambda here, path: [c for c in reach[here] if c not in path]),
                 {"rules": lambda here, candidates, stage: {c: ease[(here, c)] for c in candidates},
                  "counting": lambda here, candidates, stage: counting.probabilities(here, candidates, stage=stage),
                  "precog": lambda here, candidates, stage: model.probabilities(here, candidates, stage=stage)}, limit)


NOTES = ("Every attack here is simulated, by the same programs that made the training attacks but with a seed never used for training. "
         "The numbers say how well Precog learned how these simulated attackers choose. They say nothing about real attackers. "
         "'limit' is the best possible score on these attackers, whose choices are partly random.")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--attacks", type=int, default=2500, help="new attacks per network")
    parser.add_argument("--seed", type=int, default=FRESH_SEED)
    parser.add_argument("--out", default=str(OUT))
    args = parser.parse_args(argv)
    networks = [{"network": "demo-6", "name": "Demo network", "hosts": 6, "model": "counting", **demo(args.attacks * 2, args.seed)}]
    for preset, name in LIVE:
        networks.append({"network": preset, "name": name, "hosts": int(preset.rsplit("-", 1)[1]), "model": "choice", **live(preset, args.attacks, args.seed)})
    for pack_id in PACKS:
        networks.append({"network": pack_id, "name": "Dataset, " + pack_id.split("-")[1].replace("datacenter", "data centre"), "hosts": int(pack_id.rsplit("-", 1)[1]), "model": "counting",
                         **pack(pack_id, args.attacks, args.seed)})
    result = {"seed": args.seed, "attacks_per_network": args.attacks, "networks": networks, "notes": NOTES}
    Path(args.out).write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8", newline="\n")
    print("%-28s %9s %7s %7s %7s %7s   lead over rules" % ("network", "forecasts", "chance", "rules", "precog", "limit"))
    for n in networks:
        print("%-28s %9d %7.3f %7.3f %7.3f %7.3f   %+.1f points, standard error %.1f" % (
            n["network"], n["forecasts"], n["chance"], n["rules"], n["precog"], n["limit"], n["lead_over_rules"] * 100, n["lead_std_error"] * 100))
    return 0


if __name__ == "__main__":
    sys.exit(main())
