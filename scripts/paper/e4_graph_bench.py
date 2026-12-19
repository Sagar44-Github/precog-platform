"""E4: graph traversal runtime and agreement on the generated topologies.

Graphs: the seeded cyber-range presets of lead-core/backend/addons/lab/netgen.py (demo-6, office-40, enterprise-120,
datacenter-150; seed 1337, attack_edges = feasible attacker moves) and the two 300-host synthetic packs
(packs/synth-*-300/topology.json, feasible_edges).

Functions timed (all from the repository unless marked "reference"):
  BFS s-t path        lead-core/integration/collect_metrics.py  bfs_path            O(V+E)
  Dijkstra (1-p)      lead-core/integration/collect_metrics.py  dijkstra_path       O((V+E) log V)
  Dijkstra (-log p)   lead-core/backend/addons/lab/netgen.py    most_likely_path    O((V+E) log V)
  reachability        networkx.descendants (as graph_net.Topology.reachable_from)  O(V+E)
  Yen k=10 paths      networkx.shortest_simple_paths (as graph_net.Topology.paths)  O(k V (V+E))
  DFS reachability    iterative stack (reference implementation in this script)     O(V+E)
  bounded simple paths collect_metrics.simple_path_count (DFS), max 3 hops            exponential in hops
Queries: every entry point -> crown jewel (netgen presets) or every route source -> its route target (packs).
Each query is repeated REPEAT times; the median per-query time is reported (perf_counter_ns).

Run:  .venv\\Scripts\\python.exe scripts\\paper\\e4_graph_bench.py
Writes results/paper/e4_graph_bench.json and results/paper/e4_graph_bench.csv
"""
import csv
import json
import math
import sys
import time
from itertools import islice

from common import RESULTS, ROOT, environment, percentile, write_json

import networkx as nx  # noqa: E402
from addons.lab import netgen  # noqa: E402
from collect_metrics import bfs_path, dijkstra_path, simple_path_count  # noqa: E402

REPEAT = 200
SEED = 1337


def dfs_reachable(adjacency, source):
    seen, stack = {source}, [source]
    while stack:
        node = stack.pop()
        for nxt in adjacency.get(node, ()):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    seen.discard(source)
    return seen


def bfs_reachable(adjacency, source):
    from collections import deque
    seen, queue = {source}, deque([source])
    while queue:
        node = queue.popleft()
        for nxt in adjacency.get(node, ()):
            if nxt not in seen:
                seen.add(nxt)
                queue.append(nxt)
    seen.discard(source)
    return seen


def timed(fn, repeat=REPEAT):
    samples = []
    for _ in range(repeat):
        t0 = time.perf_counter_ns()
        fn()
        samples.append((time.perf_counter_ns() - t0) / 1000.0)
    return percentile(samples, 0.5)


def bench(name, nodes, edges, queries):
    adjacency = {n: [] for n in nodes}
    prob = {}
    for e in edges:
        adjacency[e["src"]].append(e["dst"])
        prob[(e["src"], e["dst"])] = e["probability"]
    for n in adjacency:
        adjacency[n] = sorted(set(adjacency[n]))
    graph = nx.DiGraph()
    graph.add_nodes_from(nodes)
    graph.add_edges_from((e["src"], e["dst"]) for e in edges)
    probability = lambda a, b: prob.get((a, b), 0.0)
    V, E = graph.number_of_nodes(), graph.number_of_edges()
    rows, agree_reach, agree_bfs_dij = [], 0, 0
    timings = {k: [] for k in ("bfs_path", "dijkstra_1mp", "dijkstra_neglog", "nx_descendants", "dfs_reach_ref",
                               "bfs_reach_ref", "yen_k10", "simple_paths_le3")}
    hops, dij_hops = [], []
    for source, target in queries:
        b = bfs_path(adjacency, source, target)
        d, _cost = dijkstra_path(adjacency, probability, source, target)
        m = netgen.most_likely_path(edges, source, target)
        reach_dfs = dfs_reachable(adjacency, source)
        reach_nx = set(nx.descendants(graph, source))
        agree_reach += int(reach_dfs == reach_nx == bfs_reachable(adjacency, source))
        agree_bfs_dij += int((b is None) == (d is None) == (m is None))
        if b:
            hops.append(len(b) - 1)
        if m:
            dij_hops.append(len(m) - 1)
        timings["bfs_path"].append(timed(lambda: bfs_path(adjacency, source, target)))
        timings["dijkstra_1mp"].append(timed(lambda: dijkstra_path(adjacency, probability, source, target)))
        timings["dijkstra_neglog"].append(timed(lambda: netgen.most_likely_path(edges, source, target)))
        timings["nx_descendants"].append(timed(lambda: nx.descendants(graph, source)))
        timings["dfs_reach_ref"].append(timed(lambda: dfs_reachable(adjacency, source)))
        timings["bfs_reach_ref"].append(timed(lambda: bfs_reachable(adjacency, source)))
        if b:
            timings["yen_k10"].append(timed(lambda: list(islice(nx.shortest_simple_paths(graph, source, target), 10)), repeat=20))
        t0 = time.perf_counter()
        count = simple_path_count(adjacency, source, target, 3)
        timings["simple_paths_le3"].append((time.perf_counter() - t0) * 1e6)
        rows.append({"source": source, "target": target, "bfs_hops": len(b) - 1 if b else None,
                     "most_likely_hops": len(m) - 1 if m else None, "simple_paths_le3": count,
                     "reachable_from_source": len(reach_nx)})
    summary = {"graph": name, "V": V, "E": E, "queries": len(queries), "reachability_sets_agree": agree_reach == len(queries),
               "bfs_dijkstra_reachability_agree": agree_bfs_dij == len(queries),
               "mean_bfs_hops": sum(hops) / len(hops) if hops else None,
               "mean_most_likely_hops": sum(dij_hops) / len(dij_hops) if dij_hops else None,
               "median_us": {k: percentile(v, 0.5) for k, v in timings.items() if v},
               "p95_us": {k: percentile(v, 0.95) for k, v in timings.items() if v},
               "median_us_per_V_plus_E": {k: percentile(v, 0.5) / (V + E) for k, v in timings.items() if v},
               "pairs": rows}
    return summary


def main():
    out = {"experiment": "E4 graph algorithms", "seed": SEED, "repeat": REPEAT, "environment": environment(), "graphs": []}
    for preset in netgen.PRESET_ORDER:
        net = netgen.generate(preset, SEED)
        nodes = [h["id"] for h in net["hosts"]]
        queries = [(s, net["crown_jewel"]) for s in net["entry_points"] if s != net["crown_jewel"]]
        result = bench("netgen:%s" % preset, nodes, net["attack_edges"], queries)
        result["source"] = "netgen.generate(%r, %d)" % (preset, SEED)
        out["graphs"].append(result)
        print(result["graph"], result["V"], result["E"], result["median_us"], flush=True)
    for pack in ("synth-enterprise-300", "synth-datacenter-300"):
        topo = json.loads((ROOT / "packs" / pack / "topology.json").read_text(encoding="utf-8"))
        nodes = [h["host_id"] for h in topo["hosts"]]
        edges = [{"src": e["src"], "dst": e["dst"], "probability": float(e.get("probability", e.get("likelihood", 0.5)))}
                 for e in topo["feasible_edges"]]
        routes = [json.loads(l) for l in (ROOT / "packs" / pack / "routes.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]
        queries = sorted({(r["path"][0], r["path"][-1]) for r in routes if r["path"][0] != r["path"][-1]})[:20]
        result = bench("pack:%s" % pack, nodes, edges, queries)
        result["source"] = "packs/%s/topology.json (first 20 distinct route endpoints)" % pack
        result["edge_probability_field"] = sorted(set(k for e in topo["feasible_edges"] for k in e))
        out["graphs"].append(result)
        print(result["graph"], result["V"], result["E"], result["median_us"], flush=True)
    out["command"] = ".venv\\Scripts\\python.exe scripts\\paper\\e4_graph_bench.py"
    write_json(RESULTS / "e4_graph_bench.json", out)
    with open(RESULTS / "e4_graph_bench.csv", "w", newline="", encoding="utf-8") as handle:
        keys = list(out["graphs"][0]["median_us"].keys())
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["graph", "V", "E", "queries", "reach_agree", "bfs_dij_agree"] + ["median_us_" + k for k in keys])
        for g in out["graphs"]:
            writer.writerow([g["graph"], g["V"], g["E"], g["queries"], g["reachability_sets_agree"], g["bfs_dijkstra_reachability_agree"]]
                            + ["%.3f" % g["median_us"][k] if k in g["median_us"] else "" for k in keys])


if __name__ == "__main__":
    sys.exit(main())
