"""Print the requested BFS, simple-path, and Dijkstra statistics for the fixed graph."""
import json
import math
import platform
from pathlib import Path

import networkx as nx

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "results" / "paper_repro" / "p4_paths.txt"
CVSS = {"host-a": 6.5, "host-b": 6.5, "server-b": 9.8, "file-server": 8.1,
        "db-server": 9.1, "domain-controller": 7.5}
EDGES = [("host-a", "host-b"), ("host-a", "server-b"), ("host-a", "file-server"),
         ("host-b", "host-a"), ("host-b", "server-b"), ("host-b", "file-server"),
         ("server-b", "file-server"), ("server-b", "db-server"),
         ("file-server", "db-server"), ("file-server", "domain-controller"),
         ("db-server", "domain-controller")]


def main():
    graph = nx.DiGraph()
    graph.add_edges_from(EDGES)
    for source, target in graph.edges:
        probability = CVSS[target] / 10.0
        graph[source][target]["p"] = probability
        graph[source][target]["weight"] = -math.log(probability)
    lines = ["seed=0 (no random sampling); Python=%s; networkx=%s" % (platform.python_version(), nx.__version__)]
    for source in ("host-a", "host-b"):
        for target in ("db-server", "domain-controller"):
            paths = list(nx.all_simple_paths(graph, source, target))
            lengths = [len(path) - 1 for path in paths]
            hops = nx.shortest_path_length(graph, source, target)
            route = nx.dijkstra_path(graph, source, target, weight="weight")
            product = math.prod(graph[u][v]["p"] for u, v in zip(route, route[1:]))
            lines.append("%s -> %s | BFS_hops=%d | simple_paths=%d | edge_length_range=%d-%d | Dijkstra=%s | probability_product=%.17g" %
                         (source, target, hops, len(paths), min(lengths), max(lengths), "->".join(route), product))
    actual = {}
    for line in lines[1:]:
        fields = line.split(" | ")
        pair = fields[0]
        actual[pair] = {key: value for key, value in (field.split("=", 1) for field in fields[1:])}
    checks = {
        "both_sources_db_server": all(actual[s + " -> db-server"]["BFS_hops"] == "2" and
                                      actual[s + " -> db-server"]["simple_paths"] == "6" and
                                      actual[s + " -> db-server"]["edge_length_range"] == "2-4" for s in ("host-a", "host-b")),
        "both_sources_domain_controller": all(actual[s + " -> domain-controller"]["BFS_hops"] == "2" and
                                               actual[s + " -> domain-controller"]["simple_paths"] == "10" and
                                               actual[s + " -> domain-controller"]["edge_length_range"] == "2-5" for s in ("host-a", "host-b")),
        "host_a_db_dijkstra": actual["host-a -> db-server"]["Dijkstra"] == "host-a->server-b->db-server" and
                              abs(float(actual["host-a -> db-server"]["probability_product"]) - 0.8918) < 1e-12,
        "host_a_domain_dijkstra": actual["host-a -> domain-controller"]["Dijkstra"] == "host-a->server-b->db-server->domain-controller" and
                                  abs(float(actual["host-a -> domain-controller"]["probability_product"]) - 0.66885) < 1e-12,
    }
    lines.append("sanity_checks=" + json.dumps(checks, sort_keys=True))
    lines.append("sanity_all_match=" + str(all(checks.values())))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    print("Wrote results/paper_repro/p4_paths.txt")


if __name__ == "__main__":
    main()
