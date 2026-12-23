"""Seeded procedural network generator for the cyber-range (a labelled SIMULATION).

generate(preset, seed) is deterministic: the same preset and seed always give byte-identical JSON.

A network has
    zones           user campus, DMZ, internal servers, data centre, IoT, domain core (plus the edge/internet)
    hosts           typed assets (workstation, laptop, web server, database ...) with services, criticality (1-5),
                    simulated vulnerabilities (ids SIM-<seed>-NNNN, CVSS, exploitability), weak-credential flags,
                    data value, rack/slot placement for rack-mounted servers
    infra           internet cloud, edge firewall, core router, data-centre firewall, one switch per zone
    links           physical conduits (access, uplink, trunk, wan) with bandwidth and base load
    firewall_rules  zone-pair allow lists by port
    attack_edges    feasible attacker moves (src host -> dst host over an allowed, exposed service) with probability
    entry_points    hosts reachable from outside (DMZ services) or by phishing (campus endpoints)
    crown_jewel     the most critical data-centre database
    training        attack routes sampled from the same graph; Precog's forecast model is trained on them (train_forecast)
"""
from __future__ import annotations

import hashlib
import json
import math
import random
import time
from collections import deque

ZONES = {
    "campus": {"name": "User campus", "subnet": "10.10"},
    "dmz": {"name": "DMZ", "subnet": "172.16"},
    "servers": {"name": "Internal servers", "subnet": "10.20"},
    "datacenter": {"name": "Data centre", "subnet": "10.30"},
    "iot": {"name": "IoT / OT", "subnet": "10.40"},
    "core": {"name": "Domain core", "subnet": "10.50"},
}
ZONE_ORDER = ("campus", "dmz", "servers", "datacenter", "iot", "core")

# host type -> (zone, display, services, criticality, data value MB, os choices)
HOST_TYPES = {
    "workstation": ("campus", "Workstation", [(445, "smb"), (3389, "rdp")], 2, 40, ["Windows 11", "Windows 10"]),
    "laptop": ("campus", "Laptop", [(445, "smb"), (22, "ssh")], 2, 25, ["Windows 11", "macOS 15", "Ubuntu 24.04"]),
    "web_server": ("dmz", "Web server", [(80, "http"), (443, "https"), (22, "ssh")], 3, 60, ["Ubuntu 24.04", "Debian 12"]),
    "mail_server": ("dmz", "Mail gateway", [(25, "smtp"), (443, "https")], 3, 120, ["Debian 12"]),
    "vpn_gateway": ("dmz", "VPN gateway", [(1194, "openvpn"), (443, "https")], 4, 10, ["pfSense 2.7"]),
    "app_server": ("servers", "App server", [(8080, "http-alt"), (22, "ssh"), (445, "smb")], 3, 80, ["Ubuntu 24.04", "RHEL 9"]),
    "file_server": ("servers", "File server", [(445, "smb"), (22, "ssh")], 4, 900, ["Windows Server 2022"]),
    "mqtt_broker": ("servers", "MQTT broker", [(1883, "mqtt"), (22, "ssh")], 2, 15, ["Debian 12"]),
    "database": ("datacenter", "Database", [(5432, "postgres"), (3306, "mysql"), (22, "ssh")], 5, 4000, ["RHEL 9", "Ubuntu 24.04"]),
    "rack_server": ("datacenter", "Compute node", [(22, "ssh"), (6379, "redis"), (9100, "metrics")], 3, 200, ["Ubuntu 24.04"]),
    "storage": ("datacenter", "Storage array", [(2049, "nfs"), (22, "ssh")], 4, 6000, ["TrueNAS 24"]),
    "domain_controller": ("core", "Domain controller", [(389, "ldap"), (88, "kerberos"), (445, "smb")], 5, 300, ["Windows Server 2022"]),
    "pki_server": ("core", "PKI / CA", [(443, "https"), (445, "smb")], 5, 50, ["Windows Server 2022"]),
    "iot_camera": ("iot", "IP camera", [(554, "rtsp"), (80, "http"), (23, "telnet")], 1, 5, ["Embedded Linux"]),
    "iot_sensor": ("iot", "Sensor hub", [(1883, "mqtt"), (80, "http")], 1, 2, ["Embedded RTOS"]),
    "printer": ("iot", "Printer", [(9100, "jetdirect"), (80, "http")], 1, 3, ["Printer firmware"]),
    "plc": ("iot", "PLC controller", [(502, "modbus"), (80, "http")], 3, 1, ["PLC firmware"]),
}

# zone mix per preset: zone -> [(host type, count)]
PRESETS = {
    "office-40": {"name": "Office (40 hosts)", "mix": {
        "campus": [("workstation", 14), ("laptop", 8)], "dmz": [("web_server", 2), ("mail_server", 1), ("vpn_gateway", 1)],
        "servers": [("app_server", 3), ("file_server", 2), ("mqtt_broker", 1)], "datacenter": [("database", 2), ("rack_server", 1)],
        "iot": [("iot_camera", 2), ("printer", 1)], "core": [("domain_controller", 2)]}},
    "enterprise-120": {"name": "Enterprise (120 hosts)", "mix": {
        "campus": [("workstation", 34), ("laptop", 18)], "dmz": [("web_server", 6), ("mail_server", 2), ("vpn_gateway", 2)],
        "servers": [("app_server", 14), ("file_server", 6), ("mqtt_broker", 2)],
        "datacenter": [("database", 6), ("rack_server", 8), ("storage", 2)],
        "iot": [("iot_camera", 6), ("iot_sensor", 4), ("printer", 3), ("plc", 1)], "core": [("domain_controller", 4), ("pki_server", 2)]}},
    "datacenter-150": {"name": "Data centre (150 hosts)", "mix": {
        "campus": [("workstation", 14), ("laptop", 8)], "dmz": [("web_server", 10), ("mail_server", 2), ("vpn_gateway", 2)],
        "servers": [("app_server", 26), ("file_server", 6), ("mqtt_broker", 2)],
        "datacenter": [("database", 14), ("rack_server", 40), ("storage", 6)],
        "iot": [("iot_camera", 6), ("iot_sensor", 4), ("plc", 2)], "core": [("domain_controller", 6), ("pki_server", 2)]}},
}
PRESET_ORDER = ("demo-6", "office-40", "enterprise-120", "datacenter-150")

# zone pair -> allowed destination ports (default deny)
FIREWALL = {
    ("internet", "dmz"): [80, 443, 25, 1194],
    ("campus", "campus"): [445, 3389, 22],
    ("campus", "dmz"): [22, 443],
    ("campus", "servers"): [445, 8080, 22, 3389],
    ("campus", "core"): [88],
    ("campus", "iot"): [23, 80, 554, 9100],
    ("dmz", "servers"): [8080, 22],
    ("servers", "servers"): [445, 22, 1883],
    ("servers", "datacenter"): [5432, 3306, 6379, 2049, 22],
    ("servers", "core"): [389, 88, 445],
    ("datacenter", "datacenter"): [22, 2049, 6379],
    ("datacenter", "core"): [88, 389],
    ("core", "servers"): [445, 3389, 22],
    ("core", "datacenter"): [22, 445],
    ("core", "campus"): [445, 3389],
    ("iot", "servers"): [1883],
}
VULN_TITLES = {
    "smb": "SMB signing disabled / relay", "rdp": "RDP pre-auth heap overflow", "ssh": "Weak SSH key exchange + reused key",
    "http": "Template injection in web app", "https": "Deserialisation in API endpoint", "smtp": "Mail header injection",
    "openvpn": "VPN portal path traversal", "http-alt": "Unauthenticated admin console", "mqtt": "Anonymous MQTT publish",
    "postgres": "Trust auth from app subnet", "mysql": "Default root credentials", "redis": "Unauthenticated Redis",
    "nfs": "World-readable export", "ldap": "Anonymous LDAP bind", "kerberos": "AS-REP roastable accounts",
    "rtsp": "Hard-coded camera credentials", "telnet": "Telnet enabled with default password", "jetdirect": "PJL file-system access",
    "modbus": "Unauthenticated Modbus writes", "metrics": "Exposed metrics with secrets",
}


def _ip(zone, index):
    base = ZONES[zone]["subnet"]
    return "%s.%d.%d" % (base, 1 + index // 200, 10 + index % 200)


def _demo6(seed):
    """The bundled demo-6 network, re-expressed in the range format (zones mapped onto the range zones)."""
    from pathlib import Path

    root = Path(__file__).resolve().parents[4]
    topo = json.loads((root / "packs" / "demo-6" / "topology.json").read_text(encoding="utf-8"))
    type_map = {"host-a": ("workstation", "campus"), "host-b": ("workstation", "campus"), "server-b": ("web_server", "dmz"),
                "file-server": ("file_server", "servers"), "db-server": ("database", "datacenter"),
                "domain-controller": ("domain_controller", "core")}
    hosts = []
    for h in topo["hosts"]:
        kind, zone = type_map.get(h["host_id"], ("app_server", "servers"))
        asset = topo["assets"].get(h["host_id"], {})
        services = []
        for svc in asset.get("services", []):
            name, port = svc.split("/")
            services.append({"port": int(port), "name": name, "proto": "tcp"})
        vulns = [{"id": v["id"], "cvss": v["cvss"], "exploitability": round(min(0.95, v["cvss"] / 10.5), 3),
                  "service": v["service"].split("/")[0], "port": int(v["service"].split("/")[1]), "title": v["description"]}
                 for v in asset.get("vulns", [])]
        crit = max(1, min(5, int(round(asset.get("criticality", 0.5) * 5))))
        hosts.append({"id": h["host_id"], "name": h["name"], "type": kind, "zone": zone, "address": h["address"],
                      "os": HOST_TYPES[kind][5][0], "services": services, "criticality": crit, "vulns": vulns,
                      "weak_credentials": kind == "workstation", "data_mb": HOST_TYPES[kind][4], "rack": None, "slot": None,
                      "role": h.get("role", HOST_TYPES[kind][1])})
    edges = []
    by_id = {h["id"]: h for h in hosts}
    for e in topo["feasible_edges"]:
        dst = by_id[e["dst"]]
        port = dst["services"][0]["port"] if dst["services"] else 0
        best = max([v["exploitability"] for v in dst["vulns"]] + [0.3])
        edges.append({"src": e["src"], "dst": e["dst"], "port": port, "probability": round(best, 3)})
    return hosts, edges, ["host-a", "host-b", "server-b"]


def _make_hosts(preset, rng, seed):
    hosts = []
    counters = {}
    vuln_counter = [0]
    for zone in ZONE_ORDER:
        index = 0
        for kind, count in PRESETS[preset]["mix"].get(zone, []):
            for _ in range(count):
                counters[kind] = counters.get(kind, 0) + 1
                number = counters[kind]
                _, display, services, crit, data_mb, oses = HOST_TYPES[kind]
                svc = [{"port": p, "name": n, "proto": "tcp"} for p, n in services]
                vulns = []
                for s in svc:
                    if rng.random() < 0.45:
                        vuln_counter[0] += 1
                        cvss = round(min(10.0, max(3.1, rng.gauss(7.2, 1.5))), 1)
                        vulns.append({"id": "SIM-%d-%04d" % (seed % 10000, vuln_counter[0]), "cvss": cvss,
                                      "exploitability": round(min(0.92, max(0.08, cvss / 11.0 + rng.uniform(-0.12, 0.08))), 3),
                                      "service": s["name"], "port": s["port"], "title": VULN_TITLES.get(s["name"], "Simulated weakness")})
                crit_jitter = crit if kind in ("database", "domain_controller", "pki_server") else max(1, min(5, crit + rng.choice((-1, 0, 0, 0, 1))))
                hosts.append({
                    "id": "%s-%02d" % (kind.replace("_", "-"), number),
                    "name": "%s %02d" % (display, number), "type": kind, "zone": zone, "address": _ip(zone, index),
                    "os": rng.choice(oses), "services": svc, "criticality": crit_jitter, "vulns": vulns,
                    "weak_credentials": kind in ("workstation", "laptop", "iot_camera", "printer") and rng.random() < 0.35,
                    "data_mb": int(data_mb * rng.uniform(0.5, 1.6)), "rack": None, "slot": None, "role": display,
                })
                index += 1
    # rack placement (hierarchical scene graph: rack > server > status light)
    for zone, per_rack in (("datacenter", 8), ("servers", 6)):
        members = [h for h in hosts if h["zone"] == zone and h["type"] not in ("mqtt_broker",)]
        for i, h in enumerate(members):
            h["rack"] = "rack-%s-%02d" % (zone[:2], i // per_rack + 1)
            h["slot"] = i % per_rack
    return hosts


def _attack_edges(hosts, rng):
    by_zone = {}
    for h in hosts:
        by_zone.setdefault(h["zone"], []).append(h)
    edges = []
    for src in hosts:
        for (zfrom, zto), ports in FIREWALL.items():
            if zfrom != src["zone"]:
                continue
            candidates = [d for d in by_zone.get(zto, []) if d["id"] != src["id"]]
            if zfrom == zto:  # intra-zone lateral movement: a few peers, not a full mesh
                candidates = rng.sample(candidates, min(len(candidates), 3 if zfrom == "campus" else 2))
            elif len(candidates) > 6:
                candidates = rng.sample(candidates, 6)
            for dst in candidates:
                exposed = [s for s in dst["services"] if s["port"] in ports]
                if not exposed:
                    continue
                vuln_p = [v["exploitability"] for v in dst["vulns"] if v["port"] in ports]
                cred_p = 0.55 if dst["weak_credentials"] and any(s["name"] in ("smb", "rdp", "ssh", "telnet") for s in exposed) else 0.0
                p = max(vuln_p + [cred_p, 0.06])
                edges.append({"src": src["id"], "dst": dst["id"], "port": exposed[0]["port"], "probability": round(p, 3)})
    edges.sort(key=lambda e: (e["src"], e["dst"]))
    unique = {}
    for e in edges:
        unique.setdefault((e["src"], e["dst"]), e)
    return list(unique.values())


def _infra_and_links(hosts, rng):
    zones_present = [z for z in ZONE_ORDER if any(h["zone"] == z for h in hosts)]
    infra = [{"id": "internet", "name": "Internet", "type": "internet", "zone": "edge"},
             {"id": "edge-fw", "name": "Edge firewall", "type": "firewall", "zone": "edge"},
             {"id": "core-rtr", "name": "Core router", "type": "router", "zone": "edge"},
             {"id": "dc-fw", "name": "DC firewall", "type": "firewall", "zone": "edge"}]
    links = []

    def link(a, b, kind, bw):
        links.append({"id": "%s~%s" % (a, b), "a": a, "b": b, "kind": kind, "bandwidth_mbps": bw,
                      "base_load": round(rng.uniform(0.15, 0.65), 3)})

    link("internet", "edge-fw", "wan", 1000)
    link("edge-fw", "core-rtr", "trunk", 10000)
    link("core-rtr", "dc-fw", "trunk", 40000)
    for zone in zones_present:
        sw = "sw-" + zone
        infra.append({"id": sw, "name": "%s switch" % ZONES[zone]["name"], "type": "switch", "zone": zone})
        if zone == "dmz":
            link("edge-fw", sw, "trunk", 10000)
        elif zone in ("datacenter", "core"):
            link("dc-fw", sw, "trunk", 40000)
        else:
            link("core-rtr", sw, "uplink", 10000)
        for h in hosts:
            if h["zone"] == zone:
                link(sw, h["id"], "access", 1000 if h["type"] not in ("database", "storage", "rack_server") else 25000)
    return infra, links


def _sample_routes(hosts, edges, entry_points, crown, rng, count):
    """Attack campaigns sampled on this graph; they train Precog's forecast model (train_forecast below)."""
    by_src = {}
    for e in edges:
        by_src.setdefault(e["src"], []).append(e)
    crit = {h["id"]: h["criticality"] for h in hosts}
    routes = []
    for _ in range(count):
        here = rng.choice(entry_points)
        path = [here]
        for _step in range(rng.randint(2, 7)):
            options = [e for e in by_src.get(here, []) if e["dst"] not in path]
            if not options:
                break
            weights = [(e["probability"] ** 1.4) * (crit[e["dst"]] ** 1.3) * rng.uniform(0.6, 1.4) for e in options]
            here = rng.choices(options, weights=weights, k=1)[0]["dst"]
            path.append(here)
            if here == crown:
                break
        if len(path) >= 2:
            routes.append({"route_id": "r-%04d" % (len(routes) + 1), "path": path})
    return routes


def most_likely_path(edges, start, goal):
    """Dijkstra on -log(probability): the scripted adversary's planned route."""
    import heapq

    by_src = {}
    for e in edges:
        by_src.setdefault(e["src"], []).append(e)
    best = {start: 0.0}
    previous = {}
    heap = [(0.0, start)]
    while heap:
        cost, node = heapq.heappop(heap)
        if node == goal:
            break
        if cost > best.get(node, math.inf):
            continue
        for e in by_src.get(node, []):
            c = cost - math.log(max(e["probability"], 1e-6))
            if c < best.get(e["dst"], math.inf):
                best[e["dst"]] = c
                previous[e["dst"]] = node
                heapq.heappush(heap, (c, e["dst"]))
    if goal not in best:
        return None
    path = [goal]
    while path[-1] != start:
        path.append(previous[path[-1]])
    return list(reversed(path))


def generate(preset="office-40", seed=1337):
    if preset not in PRESET_ORDER:
        raise ValueError("Unknown preset %r. Choose one of %s." % (preset, ", ".join(PRESET_ORDER)))
    if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= 2 ** 31:
        raise ValueError("seed must be a whole number between 0 and 2^31")
    rng = random.Random("%s|%d" % (preset, seed))
    if preset == "demo-6":
        hosts, edges, entry_points = _demo6(seed)
        name = "Demo network (6 hosts)"
    else:
        hosts = _make_hosts(preset, rng, seed)
        edges = _attack_edges(hosts, rng)
        entry_points = sorted([h["id"] for h in hosts if h["zone"] == "dmz"] +
                              rng.sample([h["id"] for h in hosts if h["zone"] == "campus"], min(4, sum(1 for h in hosts if h["zone"] == "campus"))))
        name = PRESETS[preset]["name"]
    dbs = sorted((h for h in hosts if h["type"] == "database"), key=lambda h: (-h["criticality"], -h["data_mb"], h["id"]))
    crown = dbs[0]["id"] if dbs else max(hosts, key=lambda h: h["criticality"])["id"]
    for h in hosts:
        h["crown_jewel"] = h["id"] == crown
        h["entry_point"] = h["id"] in entry_points
    infra, links = _infra_and_links(hosts, rng)
    rules = [{"id": "fw-%02d" % (i + 1), "from_zone": a, "to_zone": b, "ports": ports, "action": "allow"}
             for i, ((a, b), ports) in enumerate(FIREWALL.items())]
    rules.append({"id": "fw-default", "from_zone": "*", "to_zone": "*", "ports": [], "action": "deny"})
    routes = _sample_routes(hosts, edges, entry_points, crown, rng, 60 if preset == "demo-6" else 420)
    zones = [{"id": z, "name": ZONES[z]["name"], "host_count": sum(1 for h in hosts if h["zone"] == z)}
             for z in ZONE_ORDER if any(h["zone"] == z for h in hosts)]
    network = {
        "format": "precog-range-network/1", "simulation": True,
        "network_id": "%s-s%d" % (preset, seed), "preset": preset, "seed": seed, "name": name,
        "zones": zones, "hosts": hosts, "infra": infra, "links": links, "firewall_rules": rules,
        "attack_edges": edges, "entry_points": entry_points, "crown_jewel": crown,
        "training": {"routes": routes, "route_count": len(routes)},
        "counts": {"hosts": len(hosts), "infra": len(infra), "links": len(links), "attack_edges": len(edges),
                   "vulns": sum(len(h["vulns"]) for h in hosts)},
    }
    network["digest"] = hashlib.sha256(json.dumps({k: v for k, v in network.items() if k != "training"}, sort_keys=True).encode()).hexdigest()
    return network


_FORECASTS = {}  # what was learned per network: the same network and seed always gives the same model


def train_forecast(network, edge_probability=None, criticality=None):
    """Precog's model for this network. The two lookups say how easy a move is and what a host is worth right now; a live
    session passes its own, so decoys count from the moment they stand."""
    from precog_engine.choice import ChoiceModel

    reach, ease = {}, {}
    for e in network["attack_edges"]:
        reach.setdefault(e["src"], []).append(e["dst"])
        ease[(e["src"], e["dst"])] = e["probability"]
    value = {h["id"]: h["criticality"] for h in network["hosts"]}
    learned = _FORECASTS.get(network["digest"])
    if learned is None:
        started = time.perf_counter()
        learned = ChoiceModel.train(network["training"]["routes"], lambda here, there: ease[(here, there)], value.__getitem__,
                                    lambda here, path: [c for c in reach.get(here, []) if c not in path],
                                    alpha=0.1, host_zones={h["id"]: h["zone"] for h in network["hosts"]})
        learned.train_ms = round((time.perf_counter() - started) * 1000, 2)
        if len(_FORECASTS) >= 8:
            _FORECASTS.pop(next(iter(_FORECASTS)))
        _FORECASTS[network["digest"]] = learned
    model = ChoiceModel(learned.markov, learned.weights, edge_probability or learned._edge_probability, criticality or learned._criticality)
    model.train_ms = learned.train_ms  # what learning took, also when it was learned for an earlier session
    return model


def physical_adjacency(network):
    adj = {}
    for l in network["links"]:
        adj.setdefault(l["a"], []).append((l["b"], l["id"]))
        adj.setdefault(l["b"], []).append((l["a"], l["id"]))
    return adj


def physical_path(adj, start, goal, blocked_links=()):
    """Shortest physical route (node ids and link ids) between two nodes avoiding cut links; None if unreachable."""
    if start == goal:
        return [start], []
    blocked = set(blocked_links)
    queue = deque([start])
    previous = {start: None}
    while queue:
        node = queue.popleft()
        for nxt, link_id in sorted(adj.get(node, [])):
            if nxt in previous or link_id in blocked:
                continue
            previous[nxt] = (node, link_id)
            if nxt == goal:
                nodes, link_ids = [goal], []
                while previous[nodes[-1]] is not None:
                    prev, lid = previous[nodes[-1]]
                    link_ids.append(lid)
                    nodes.append(prev)
                return list(reversed(nodes)), list(reversed(link_ids))
            queue.append(nxt)
    return None


def public_view(network):
    """The network without the training routes (those are large and only the engine needs them)."""
    view = {k: v for k, v in network.items() if k != "training"}
    view["training"] = {"route_count": network["training"]["route_count"]}
    return view
