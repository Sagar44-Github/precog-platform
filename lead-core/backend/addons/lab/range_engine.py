"""The interactive cyber-range engine (a labelled SIMULATION: no real scans, attacks or enforcement happen).

One RangeSession per signed-in user. The user drives it: attacker actions, defender actions, and ticks that let the
automated side (scripted adversary, adaptive adversary or defender AI, depending on the game mode) act once.

Everything is deterministic for a given (preset, seed, mode, input log): all randomness comes from one seeded
random.Random, and the cryptographic keys of the simulated channels are derived from the seed. That is what makes
save/load work: an exported session is the seed plus the ordered input log, and import replays it.

Real components used here (not imitations):
    Precog forecasts     precog_engine.choice.ChoiceModel trained on routes sampled from the generated network,
                         metrics from precog_engine.metrics.session_metrics (precision@1/@3, calibration bins)
    encrypted C2         graph_channel.crypto: X25519 + HKDF + AES-256-GCM (ChannelCrypto)
    hidden data          graph_channel.lsb.embed on a generated cover, checked by detect_events.stego chi-square
    audit trail          SHA-256 hash chain over every event (verify with verify_audit())
"""
from __future__ import annotations

import copy
import hashlib
import hmac
import json
import math
import random
import secrets
import threading
import time

from ..errors import ApiError
from . import netgen

MODES = ("sandbox", "red", "blue", "auto")
ATTACKER_ACTIONS = ("initial_access", "scan", "brute_force", "exploit", "lateral_move", "exfiltrate", "persist",
                    "send_encrypted", "hide_in_image")
DEFENDER_ACTIONS = ("contain", "shadow", "cut_channel", "isolate_zone", "rotate_keys", "patch", "deploy_decoy", "inspect")
CONFIRM_ACTIONS = ("contain", "cut_channel", "isolate_zone")
CONFIRM_SECONDS = 45
MAX_TICKS = 60
DEFENDER_AP = 3
MAX_LOG = 4000
HOST_STATES = ("normal", "compromised", "contained", "shadowed")


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


class RangeSession:
    def __init__(self, owner, preset, seed, mode, audit_hook=None):
        if mode not in MODES:
            raise ApiError("bad_request", "'mode' must be one of %s." % ", ".join(MODES), 400)
        try:
            self.network = netgen.generate(preset, seed)
        except ValueError as exc:
            raise ApiError("bad_request", str(exc), 400) from None
        self.owner, self.preset, self.seed, self.mode = owner, preset, seed, mode
        self.session_id = "rng-" + hashlib.sha256(("%s|%s|%d|%s|%s" % (owner, preset, seed, mode, secrets.token_hex(4))).encode()).hexdigest()[:10]
        self.created_at = _now()
        self.rng = random.Random("range|%s|%d|%s" % (preset, seed, mode))
        self._secret = hashlib.sha256(("precog-range|%s|%d" % (preset, seed)).encode()).digest()
        self.audit_hook = audit_hook
        self.replaying = False
        self.lock = threading.RLock()
        self.hosts = {h["id"]: h for h in self.network["hosts"]}
        self.adj = netgen.physical_adjacency(self.network)
        self.edges = {}
        for e in self.network["attack_edges"]:
            self.edges.setdefault(e["src"], {})[e["dst"]] = e
        self.model = netgen.train_forecast(self.network, lambda here, there: self.edges[here][there]["probability"], lambda host: self.hosts[host]["criticality"])
        self.state = {hid: {"state": "normal", "scanned": False, "persistence": False, "patched": [], "detected": False,
                            "decoy": False, "isolated": False} for hid in self.hosts}
        self.links = {l["id"]: {"state": "normal", "load": l["base_load"], "encrypted": False, "tampered": False}
                      for l in self.network["links"]}
        self.isolated_zones = []
        self.attacker = {"foothold": [], "path": [], "position": None, "credentials": [], "stolen_keys": False,
                         "exfiltrated_mb": 0.0, "known": list(self.network["entry_points"]), "burned": [], "memory": {},
                         "c2_seq": 0, "channels": {}}
        self.defender = {"ap": DEFENDER_AP, "key_generation": 0, "decoys": [], "inspect_links": []}
        self.tick = 0
        self.events = []
        self.forecasts = []
        self.pending_forecast = None
        self.resolved = []
        self.score = {"attacker": 0, "defender": 0}
        self.status = "active"
        self.outcome = None
        self.pending = {}
        self.log = []
        self.audit_head = "GENESIS"
        self.packets = []
        self.stego_runs = []
        self.crypto_runs = []
        self.route = self._plan_route()
        self.route_index = 0
        self.objectives = self._objectives()
        self._event("system", "session_start", None, None, "success",
                    "%s network generated (seed %d): %d hosts, %d links, %d attack edges. Precog trained on %d routes in %.1f ms." % (
                        self.network["name"], seed, self.network["counts"]["hosts"], self.network["counts"]["links"],
                        self.network["counts"]["attack_edges"], self.network["training"]["route_count"], self.model.train_ms))

    # ---------- setup helpers ----------
    def _plan_route(self):
        best = None
        for entry in self.network["entry_points"]:
            path = netgen.most_likely_path(self.network["attack_edges"], entry, self.network["crown_jewel"])
            if path and (best is None or len(path) < len(best) or (len(path) == len(best) and path < best)):
                best = path
        return best or [self.network["entry_points"][0]]

    def _objectives(self):
        crown = self.hosts[self.network["crown_jewel"]]["name"]
        if self.mode == "red":
            return [{"id": "reach", "side": "attacker", "text": "Compromise the crown jewel: %s" % crown, "done": False},
                    {"id": "exfil", "side": "attacker", "text": "Exfiltrate data from it", "done": False},
                    {"id": "stealth", "side": "attacker", "text": "Avoid the defender AI's containment", "done": False}]
        if self.mode in ("blue", "auto"):
            who = "the scripted adversary" if self.mode == "blue" else "the adaptive (Precog-driven) adversary"
            return [{"id": "protect", "side": "defender", "text": "Keep %s away from %s" % (who, crown), "done": False},
                    {"id": "forecast", "side": "defender", "text": "Act on Precog forecasts before the attacker moves", "done": False},
                    {"id": "survive", "side": "defender", "text": "Hold out for %d ticks or end the chain" % MAX_TICKS, "done": False}]
        return [{"id": "explore", "side": "both", "text": "Sandbox: drive both sides freely", "done": False}]

    def _key(self, label):
        return hmac.new(self._secret, label.encode("utf-8"), hashlib.sha256).digest()

    def name(self, hid):
        if hid in self.hosts:
            return self.hosts[hid]["name"]
        for i in self.network["infra"]:
            if i["id"] == hid:
                return i["name"]
        return hid

    # ---------- events and audit ----------
    def _event(self, actor, action, source, target, result, summary, path=None, links=None, changes=None, extra=None, score=None):
        entry = {"seq": len(self.events) + 1, "tick": self.tick, "ts": _now(), "actor": actor, "action": action,
                 "source": source, "target": target, "result": result, "summary": summary, "path": path or [],
                 "links": links or [], "changes": changes or {}, "score": dict(self.score), "score_delta": score or {}}
        if extra:
            entry["detail"] = extra
        canonical = json.dumps({k: v for k, v in entry.items() if k not in ("ts",)}, sort_keys=True, separators=(",", ":"))
        digest = hashlib.sha256((self.audit_head + canonical).encode("utf-8")).hexdigest()
        entry["prev_hash"], entry["hash"] = self.audit_head, digest
        self.audit_head = digest
        self.events.append(entry)
        mirror = (actor == "defender" and result == "success") or action == "forecast" or (
            result in ("success", "redirected", "detected") and action in ("exploit", "lateral_move", "brute_force", "initial_access", "exfiltrate", "hide_in_image"))
        if self.audit_hook is not None and not self.replaying and mirror:
            kind = {"defender": "containment", "precog": "forecast"}.get(actor, "detection")
            try:
                self.audit_hook(kind, "%s-%04d" % (self.session_id, entry["seq"]), "[range] " + summary)
            except Exception:
                pass
        return entry

    def verify_audit(self):
        head = "GENESIS"
        for index, entry in enumerate(self.events):
            body = {k: v for k, v in entry.items() if k not in ("ts", "prev_hash", "hash")}
            canonical = json.dumps(body, sort_keys=True, separators=(",", ":"))
            digest = hashlib.sha256((head + canonical).encode("utf-8")).hexdigest()
            if entry["prev_hash"] != head or entry["hash"] != digest:
                return {"ok": False, "entries": len(self.events), "broken_index": index}
            head = digest
        return {"ok": True, "entries": len(self.events), "head": head}

    def _add(self, side, points):
        self.score[side] += points
        return {side: points}

    # ---------- graph queries ----------
    def _cut_links(self):
        return [lid for lid, l in self.links.items() if l["state"] == "cut"]

    def _route(self, a, b):
        found = netgen.physical_path(self.adj, a, b, self._cut_links())
        return found if found else (None, None)

    def _reachable(self, a, b):
        nodes, _ = self._route(a, b)
        if nodes is None:
            return False
        zone_a = self.hosts[a]["zone"] if a in self.hosts else None
        zone_b = self.hosts[b]["zone"] if b in self.hosts else None
        for z in self.isolated_zones:
            if (zone_a == z) != (zone_b == z):
                return False
        return True

    def successors(self, hid):
        return list(self.edges.get(hid, {}).keys())

    def feasible_targets(self, hid):
        return [d for d in self.successors(hid) if self.state[d]["state"] in ("normal", "shadowed")]

    def _launch_point(self, target, source=None):
        """The attacker-held host that can reach `target`; or 'internet' for exposed entry points."""
        if source:
            if source == "internet":
                return "internet" if target in self.network["entry_points"] else None
            if source not in self.attacker["foothold"]:
                raise ApiError("not_held", "The attacker does not control %s." % self.name(source), 409)
            return source if target in self.edges.get(source, {}) else None
        options = [h for h in self.attacker["foothold"] if target in self.edges.get(h, {})]
        if options:
            return max(options, key=lambda h: (self.edges[h][target]["probability"], h))
        return "internet" if target in self.network["entry_points"] else None

    # ---------- Precog ----------
    def _forecast_from(self, host):
        candidates = [c for c in self.feasible_targets(host)]
        if self.pending_forecast is not None:
            self.pending_forecast["status"] = "superseded"
            self.pending_forecast = None
        if not candidates:
            return None
        stage = self.attacker["path"].index(host) if host in self.attacker["path"] else max(len(self.attacker["path"]) - 1, 0)
        t = time.perf_counter()
        ranked = self.model.top(host, candidates, 3, stage=stage)
        compute_ms = round((time.perf_counter() - t) * 1000, 3)
        probabilities = self.model.probabilities(host, candidates, stage=stage)
        reasons = self.model.reasons(host, candidates, stage=stage) if hasattr(self.model, "reasons") else {}
        entropy = -sum(p * math.log2(p) for p in probabilities.values() if p > 0)
        forecast = {"forecast_id": "rf-%04d" % (len(self.forecasts) + 1), "tick": self.tick, "from_host": host, "stage": stage,
                    "targets": [dict({"rank": i + 1, "host_id": h, "confidence": round(p, 4)}, **({"reasons": reasons[h]} if h in reasons else {}))
                                for i, (h, p) in enumerate(ranked)],
                    "candidates": len(candidates), "entropy_bits": round(entropy, 4), "uniform": round(1 / len(candidates), 4),
                    "status": "pending", "outcome": None, "compute_ms": compute_ms}
        self.forecasts.append(forecast)
        self.pending_forecast = forecast
        self._event("precog", "forecast", host, ranked[0][0], "success",
                    "Precog forecast from %s: %s." % (self.name(host), ", ".join("%s %d%%" % (self.name(h), round(p * 100)) for h, p in ranked)),
                    extra={"forecast_id": forecast["forecast_id"], "targets": [{k: t[k] for k in ("rank", "host_id", "confidence")} for t in forecast["targets"]]})
        return forecast

    def _resolve_forecast(self, attempted, blocked, shadowed):
        forecast = self.pending_forecast
        if forecast is None:
            return None
        ids = [t["host_id"] for t in forecast["targets"]]
        rank = ids.index(attempted) + 1 if attempted in ids else None
        responded = any(e["actor"] == "defender" and e["target"] == attempted and e["result"] == "success"
                        and e["action"] in ("contain", "shadow", "cut_channel", "isolate_zone") for e in self.events)
        forecast["status"] = "hit" if rank else "miss"
        forecast["outcome"] = {"attempted_host": attempted, "rank_hit": rank, "blocked": bool(blocked and not shadowed),
                               "shadowed": bool(shadowed), "resolved_tick": self.tick}
        self.resolved.append({"forecast_id": forecast["forecast_id"], "targets": forecast["targets"], "attempted_host": attempted,
                              "rank_hit": rank, "blocked": bool(blocked and not shadowed), "shadowed": bool(shadowed),
                              "response_applied": responded})
        self.pending_forecast = None
        delta = {}
        if rank and (blocked or shadowed) and responded:
            delta = self._add("defender", 20)
            for o in self.objectives:
                if o["id"] == "forecast":
                    o["done"] = True
        self._event("precog", "forecast_resolved", forecast["from_host"], attempted, "hit" if rank else "miss",
                    "Forecast %s %s: attacker tried %s%s." % (forecast["forecast_id"], "hit at rank %d" % rank if rank else "missed",
                                                             self.name(attempted), " (blocked)" if blocked and not shadowed else (" (redirected to decoy)" if shadowed else "")),
                    extra={"forecast_id": forecast["forecast_id"], "rank_hit": rank}, score=delta)
        return forecast

    def metrics(self):
        from precog_engine.metrics import expected_calibration_error, session_metrics

        m = session_metrics(self.resolved, [])
        m["ece"] = expected_calibration_error(m["calibration_bins"])
        m["forecasts_made"] = len(self.forecasts)
        uniform = [f["uniform"] for f in self.forecasts if f["status"] in ("hit", "miss")]
        m["uniform_baseline_p1"] = round(sum(uniform) / len(uniform), 4) if uniform else None
        return m

    # ---------- attack mechanics ----------
    def _attempt(self, actor, action, source, target, base_probability, summary_verb, extra=None):
        """Common resolution of an attempt to take `target`: blocked, redirected (shadow/decoy) or rolled."""
        st = self.state[target]
        launch = source
        nodes, link_ids = self._route(launch if launch != "internet" else "internet", target)
        blocked_reason = None
        if st["state"] == "contained":
            blocked_reason = "%s is contained" % self.name(target)
        elif launch != "internet" and self.state[launch]["state"] == "contained":
            blocked_reason = "%s is contained" % self.name(launch)
        elif nodes is None or not self._reachable(launch, target):
            blocked_reason = "no open route (channel cut or zone isolated)"
        if blocked_reason:
            self._resolve_forecast(target, blocked=True, shadowed=False)
            mem = self.attacker["memory"]
            mem[target] = mem.get(target, 0) + 1
            delta = self._add("defender", 10)
            return self._event(actor, action, source, target, "blocked", "%s %s blocked: %s." % (summary_verb, self.name(target), blocked_reason),
                               path=nodes or [], links=link_ids or [], extra=extra, score=delta)
        if st["state"] == "shadowed" or st["decoy"]:
            self._resolve_forecast(target, blocked=False, shadowed=True)
            if target not in self.attacker["burned"]:
                self.attacker["burned"].append(target)
            st["detected"] = True
            delta = self._add("defender", 25 if st["decoy"] else 15)
            self.attacker["memory"][target] = self.attacker["memory"].get(target, 0) + 2
            return self._event(actor, action, source, target, "redirected",
                               "%s %s redirected into a %s: the attacker is now engaging a holographic twin, the real host is untouched." % (
                                   summary_verb, self.name(target), "decoy" if st["decoy"] else "shadow"),
                               path=nodes, links=link_ids, extra=extra, score=delta)
        roll = self.rng.random()
        self._resolve_forecast(target, blocked=False, shadowed=False)
        if roll < base_probability:
            return self._compromise(actor, action, source, target, nodes, link_ids, summary_verb, roll, base_probability, extra)
        detected = self.rng.random() < self._detection_chance(target)
        if detected:
            st["detected"] = True
        delta = self._add("defender", 2) if detected else {}
        return self._event(actor, action, source, target, "failure",
                           "%s %s failed (roll %.2f vs p %.2f)%s." % (summary_verb, self.name(target), roll, base_probability,
                                                                     ", and was detected" if detected else ""),
                           path=nodes, links=link_ids, extra=dict(extra or {}, roll=round(roll, 4), p=base_probability, detected=detected), score=delta)

    def attempt(self, action, source, target, verb):
        """A move that works for certain, unless the defender stops it (the class game)."""
        return self._attempt("attacker", action, source, target, 1.0, verb)

    def _detection_chance(self, target):
        zone = self.hosts[target]["zone"] if target in self.hosts else "campus"
        return {"core": 0.55, "datacenter": 0.45, "servers": 0.35, "dmz": 0.3, "campus": 0.2, "iot": 0.1}.get(zone, 0.2)

    def _compromise(self, actor, action, source, target, nodes, link_ids, verb, roll, p, extra):
        st = self.state[target]
        st["state"] = "compromised"
        if target not in self.attacker["foothold"]:
            self.attacker["foothold"].append(target)
        self.attacker["path"].append(target)
        self.attacker["position"] = target
        host = self.hosts[target]
        if host["type"] in ("domain_controller", "pki_server", "vpn_gateway"):
            self.attacker["stolen_keys"] = True
            if "domain-admin" not in self.attacker["credentials"]:
                self.attacker["credentials"].append("domain-admin")
        detected = self.rng.random() < self._detection_chance(target)
        st["detected"] = st["detected"] or detected
        points = host["criticality"] * 10
        delta = self._add("attacker", points)
        self.score["defender"] -= host["criticality"] * 5
        delta["defender"] = -host["criticality"] * 5
        event = self._event(actor, action, source, target, "success",
                            "%s %s succeeded (roll %.2f < p %.2f). %s is compromised%s." % (verb, self.name(target), roll, p, self.name(target),
                                                                                           " and the intrusion was detected" if detected else ", undetected"),
                            path=nodes, links=link_ids, changes={target: "compromised"},
                            extra=dict(extra or {}, roll=round(roll, 4), p=p, detected=detected), score=delta)
        if host.get("crown_jewel"):
            for o in self.objectives:
                if o["id"] == "reach":
                    o["done"] = True
            if self.mode in ("blue", "auto", "red"):
                self._finish("attacker_won", "The crown jewel %s was compromised." % host["name"])
        if self.status == "active":
            self._forecast_from(target)
        return event

    def _finish(self, status, reason):
        if self.status != "active":
            return
        self.status = status
        self.outcome = reason
        if status == "defender_won":
            for o in self.objectives:
                if o["side"] == "defender":
                    o["done"] = True
        self._event("system", "game_over", None, None, status, reason)

    def _require_target(self, target):
        if not isinstance(target, str) or target not in self.hosts:
            raise ApiError("bad_request", "'target' must be a host id in this network.", 400)
        return target

    # ---------- attacker actions ----------
    def attacker_action(self, action, target=None, source=None, params=None):
        params = params or {}
        if action not in ATTACKER_ACTIONS:
            raise ApiError("bad_request", "Unknown attacker action %r." % action, 400)
        if self.status != "active":
            raise ApiError("game_over", "This session has ended (%s). Reset to play again." % self.status, 409)
        if source is not None and source != "internet" and (not isinstance(source, str) or source not in self.hosts):
            raise ApiError("bad_request", "'source' must be a host id, 'internet' or omitted.", 400)
        handler = getattr(self, "_a_" + action)
        return handler(target, source, params)

    def _a_initial_access(self, target, source, params):
        target = self._require_target(target)
        if target not in self.network["entry_points"]:
            raise ApiError("not_entry_point", "%s is not reachable from outside (entry points: DMZ services and phishable endpoints)." % self.name(target), 409)
        if self.state[target]["state"] == "compromised":
            raise ApiError("already_compromised", "%s is already compromised." % self.name(target), 409)
        host = self.hosts[target]
        if host["zone"] == "campus":
            p, verb = (0.7 if host["weak_credentials"] else 0.55), "Phishing"
        else:
            exposed = [v["exploitability"] for v in host["vulns"] if v["id"] not in self.state[target]["patched"]]
            p, verb = max(exposed + [0.15]), "Exploiting exposed service on"
        return self._attempt("attacker", "initial_access", "internet", target, round(p, 3), verb)

    def _a_scan(self, target, source, params):
        if target is None:
            origins = list(self.attacker["foothold"]) or ["internet"]
            found = []
            for o in origins:
                found.extend(self.successors(o) if o != "internet" else self.network["entry_points"])
            found = sorted(set(found))
            new = [h for h in found if h not in self.attacker["known"]]
            self.attacker["known"].extend(new)
            delta = self._add("attacker", len(new))
            return self._event("attacker", "scan", origins[0], None, "success",
                               "Network sweep from %s discovered %d host(s)." % (", ".join(self.name(o) for o in origins[:3]), len(new)),
                               extra={"discovered": new}, score=delta)
        target = self._require_target(target)
        launch = self._launch_point(target, source)
        if launch is None:
            raise ApiError("unreachable", "No attacker-held host can reach %s." % self.name(target), 409)
        nodes, link_ids = self._route(launch, target)
        st = self.state[target]
        if st["state"] == "contained" or nodes is None:
            return self._event("attacker", "scan", launch, target, "blocked", "Scan of %s blocked." % self.name(target), path=nodes or [], links=link_ids or [])
        newly = not st["scanned"]
        st["scanned"] = True
        if target not in self.attacker["known"]:
            self.attacker["known"].append(target)
        detected = self.rng.random() < self._detection_chance(target) * 0.8
        st["detected"] = st["detected"] or detected
        host = self.hosts[target]
        services = ", ".join("%s/%d" % (s["name"], s["port"]) for s in host["services"])
        vulns = [v for v in host["vulns"] if v["id"] not in st["patched"]]
        delta = self._add("attacker", 2 if newly else 0)
        if detected:
            delta["defender"] = 1
            self.score["defender"] += 1
        return self._event("attacker", "scan", launch, target, "success",
                           "Scanned %s: %s; %d exploitable finding(s)%s." % (self.name(target), services, len(vulns), " (scan detected)" if detected else ""),
                           path=nodes, links=link_ids, extra={"services": host["services"], "vulns": vulns, "detected": detected}, score=delta)

    def _a_brute_force(self, target, source, params):
        target = self._require_target(target)
        launch = self._launch_point(target, source)
        if launch is None:
            raise ApiError("unreachable", "No attacker-held host can reach %s." % self.name(target), 409)
        if self.state[target]["state"] == "compromised":
            raise ApiError("already_compromised", "%s is already compromised." % self.name(target), 409)
        host = self.hosts[target]
        if not any(s["name"] in ("ssh", "rdp", "smb", "telnet", "ldap", "kerberos") for s in host["services"]):
            raise ApiError("no_login_service", "%s exposes no login service to brute-force." % self.name(target), 409)
        p = 0.72 if host["weak_credentials"] else 0.09
        if "domain-admin" in self.attacker["credentials"] and not self.attacker.get("keys_rotated_after"):
            p = max(p, 0.8)
        return self._attempt("attacker", "brute_force", launch, target, round(p, 3), "Brute-forcing credentials on", extra={"weak_credentials": host["weak_credentials"]})

    def _a_exploit(self, target, source, params):
        target = self._require_target(target)
        launch = self._launch_point(target, source)
        if launch is None:
            raise ApiError("unreachable", "No attacker-held host can reach %s." % self.name(target), 409)
        if self.state[target]["state"] == "compromised":
            raise ApiError("already_compromised", "%s is already compromised." % self.name(target), 409)
        if not self.state[target]["scanned"] and not self.state[target]["decoy"]:
            raise ApiError("scan_first", "Scan %s first to learn which weaknesses it has." % self.name(target), 409)
        vulns = [v for v in self.hosts[target]["vulns"] if v["id"] not in self.state[target]["patched"]]
        vuln_id = params.get("vuln_id")
        if vuln_id is not None:
            vulns = [v for v in vulns if v["id"] == vuln_id]
            if not vulns:
                raise ApiError("no_such_vuln", "%s has no unpatched weakness %s." % (self.name(target), vuln_id), 409)
        if not vulns:
            raise ApiError("no_vulns", "%s has no unpatched weaknesses." % self.name(target), 409)
        vuln = max(vulns, key=lambda v: (v["exploitability"], v["id"]))
        return self._attempt("attacker", "exploit", launch, target, vuln["exploitability"], "Exploiting %s on" % vuln["id"], extra={"vuln": vuln})

    def _a_lateral_move(self, target, source, params):
        target = self._require_target(target)
        if source is None or source == "internet":
            launch = self._launch_point(target)
            if launch in (None, "internet"):
                raise ApiError("unreachable", "No compromised host has a path to %s." % self.name(target), 409)
        else:
            if source not in self.attacker["foothold"]:
                raise ApiError("not_held", "The attacker does not control %s." % self.name(source), 409)
            if target not in self.edges.get(source, {}):
                raise ApiError("no_edge", "%s cannot reach %s over an allowed service." % (self.name(source), self.name(target)), 409)
            launch = source
        if self.state[target]["state"] == "compromised":
            raise ApiError("already_compromised", "%s is already compromised." % self.name(target), 409)
        p = self.edges[launch][target]["probability"]
        if "domain-admin" in self.attacker["credentials"]:
            p = max(p, 0.65)
        if self.state[launch]["persistence"]:
            p = min(0.95, p + 0.05)
        return self._attempt("attacker", "lateral_move", launch, target, round(p, 3), "Lateral movement from %s to" % self.name(launch))

    def _a_exfiltrate(self, target, source, params):
        host_id = self._require_target(target or source)
        if host_id not in self.attacker["foothold"]:
            raise ApiError("not_held", "The attacker does not control %s." % self.name(host_id), 409)
        st = self.state[host_id]
        nodes, link_ids = self._route(host_id, "internet")
        zone_isolated = self.hosts[host_id]["zone"] in self.isolated_zones
        if st["state"] == "contained" or nodes is None or zone_isolated:
            delta = self._add("defender", 15)
            return self._event("attacker", "exfiltrate", host_id, "internet", "blocked",
                               "Exfiltration from %s blocked (%s)." % (self.name(host_id), "host contained" if st["state"] == "contained" else "no route out"),
                               path=nodes or [], links=link_ids or [], score=delta)
        megabytes = round(self.hosts[host_id]["data_mb"] * self.rng.uniform(0.2, 0.6), 1)
        self.attacker["exfiltrated_mb"] += megabytes
        detected = self.rng.random() < 0.35
        delta = self._add("attacker", int(5 + megabytes / 100))
        for lid in link_ids:
            self.links[lid]["load"] = min(1.0, self.links[lid]["load"] + 0.25)
        event = self._event("attacker", "exfiltrate", host_id, "internet", "success",
                            "Exfiltrated %.1f MB from %s to the internet%s." % (megabytes, self.name(host_id), " (DLP alert raised)" if detected else ""),
                            path=nodes, links=link_ids, extra={"megabytes": megabytes, "detected": detected}, score=delta)
        if self.hosts[host_id].get("crown_jewel"):
            for o in self.objectives:
                if o["id"] == "exfil":
                    o["done"] = True
        return event

    def _a_persist(self, target, source, params):
        host_id = self._require_target(target or source)
        if host_id not in self.attacker["foothold"] or self.state[host_id]["state"] != "compromised":
            raise ApiError("not_held", "The attacker does not control %s." % self.name(host_id), 409)
        if self.state[host_id]["persistence"]:
            raise ApiError("already_persistent", "Persistence is already planted on %s." % self.name(host_id), 409)
        self.state[host_id]["persistence"] = True
        delta = self._add("attacker", 5)
        return self._event("attacker", "persist", host_id, host_id, "success", "Planted a scheduled-task implant on %s (persistence)." % self.name(host_id),
                           changes={host_id: "compromised"}, score=delta)

    def _channel_box(self, a, b):
        from graph_channel import crypto

        key_label = "%s>%s" % (a, b)
        channel = self.attacker["channels"].get(key_label)
        if channel is None:
            priv_a = self._key("c2-priv|%s" % a)
            priv_b = self._key("c2-priv|%s" % b)
            from cryptography.hazmat.primitives import serialization
            from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

            pub_b = X25519PrivateKey.from_private_bytes(priv_b).public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
            session = "%s|%s" % (self.session_id[:8], key_label)
            key = crypto.derive_session_key(priv_a, pub_b, session)
            channel = {"key": key, "session": session, "box": crypto.ChannelCrypto(key, session)}
            self.attacker["channels"][key_label] = channel
        return channel

    def _a_send_encrypted(self, target, source, params):
        from graph_channel import crypto

        src = source if source not in (None, "internet") else (self.attacker["position"] or None)
        if src is None or src not in self.attacker["foothold"]:
            raise ApiError("not_held", "Choose a compromised host to send from.", 409)
        dst = target or "internet"
        if dst != "internet":
            self._require_target(dst)
        message = params.get("message", "beacon %d: whoami; ipconfig /all" % (self.attacker["c2_seq"] + 1))
        if not isinstance(message, str) or not message or len(message) > 512:
            raise ApiError("bad_request", "'message' must be 1-512 characters.", 400)
        nodes, link_ids = self._route(src, dst)
        if nodes is None or self.state[src]["state"] == "contained":
            return self._event("attacker", "send_encrypted", src, dst, "blocked", "Encrypted channel from %s could not be opened (route cut)." % self.name(src),
                               path=nodes or [], links=link_ids or [])
        channel = self._channel_box(src, dst)
        t = time.perf_counter()
        seq, sealed = channel["box"].encrypt(crypto.DIR_A2T, message.encode("utf-8"))
        enc_ms = round((time.perf_counter() - t) * 1000, 4)
        self.attacker["c2_seq"] += 1
        tampered = any(lid in self.defender["inspect_links"] for lid in link_ids)
        delivered, error = True, None
        wire = bytearray(sealed)
        if tampered:
            wire[len(wire) // 2] ^= 0x10  # the defender's inline inspector modifies one bit in transit
            try:
                crypto.ChannelCrypto(channel["key"], channel["session"]).decrypt(crypto.DIR_A2T, seq, bytes(wire))
            except crypto.AuthenticationError as exc:
                delivered, error = False, "AuthenticationError: %s" % exc
        for lid in link_ids:
            self.links[lid]["encrypted"] = True
            if tampered:
                self.links[lid]["tampered"] = True
        from .crypto_lab import shannon_entropy

        packet = {"seq": seq, "from": src, "to": dst, "bytes": len(sealed), "ciphertext": sealed[:-16].hex()[:96],
                  "tag": sealed[-16:].hex(), "nonce": crypto._nonce(crypto.DIR_A2T, seq).hex(), "entropy": shannon_entropy(sealed[:-16]),
                  "key_fingerprint": hashlib.sha256(channel["key"]).hexdigest()[:16], "tampered": tampered, "delivered": delivered,
                  "error": error, "encrypt_ms": enc_ms}
        self.packets.append(packet)
        del self.packets[:-100]
        self.crypto_runs.append({"bytes": len(message), "encrypt_ms": enc_ms, "entropy": packet["entropy"], "tampered": tampered})
        delta = self._add("defender", 8) if tampered else self._add("attacker", 1)
        return self._event("attacker", "send_encrypted", src, dst, "failure" if tampered else "success",
                           ("Encrypted C2 packet #%d from %s was modified in transit by the inline inspector and FAILED authentication." % (seq, self.name(src)))
                           if tampered else ("Encrypted C2 packet #%d (%d bytes, AES-256-GCM, entropy %.2f bits/byte) sent from %s to %s." % (
                               seq, len(sealed), packet["entropy"], self.name(src), self.name(dst))),
                           path=nodes, links=link_ids, extra={"packet": packet}, score=delta)

    def _a_hide_in_image(self, target, source, params):
        from detect_events import stego as detect_stego
        from graph_channel import lsb
        from .stego_lab import generate_cover, to_png

        host_id = self._require_target(target or source or self.attacker["position"])
        if host_id not in self.attacker["foothold"]:
            raise ApiError("not_held", "The attacker does not control %s." % self.name(host_id), 409)
        if params.get("message"):
            message = params["message"]
        else:  # compressed/encrypted-looking export: base64 of seeded random bytes
            import base64

            blob = bytes(self.rng.getrandbits(8) for _ in range(int(self.rng.uniform(150, 1900))))
            message = ("%s export:" % self.name(host_id)) + base64.b64encode(blob).decode("ascii")
        if not isinstance(message, str) or len(message) > 6000:
            raise ApiError("bad_request", "'message' must be text up to 6000 characters.", 400)
        cover = to_png(generate_cover("city", 128, seed=len(self.stego_runs) + 1))
        t = time.perf_counter()
        try:
            stego_png = lsb.embed(cover, message.encode("utf-8"))
        except lsb.CapacityError as exc:
            return self._event("attacker", "hide_in_image", host_id, "internet", "failure", "Steganographic exfiltration failed: %s." % exc)
        embed_ms = round((time.perf_counter() - t) * 1000, 3)
        verdict = detect_stego.detect_lsb_chi_square(stego_png)
        nodes, link_ids = self._route(host_id, "internet")
        if nodes is None or self.state[host_id]["state"] == "contained":
            return self._event("attacker", "hide_in_image", host_id, "internet", "blocked", "Image upload from %s blocked (no route out)." % self.name(host_id),
                               path=nodes or [], links=link_ids or [])
        run = {"bytes": len(message), "capacity": lsb.capacity(cover), "p_value": verdict["p_value"], "chi_square": verdict["chi_square"],
               "suspicious": verdict["suspicious"], "embed_ms": embed_ms}
        self.stego_runs.append(run)
        if verdict["suspicious"]:
            self.state[host_id]["detected"] = True
            delta = self._add("defender", 10)
            result, words = "detected", "DETECT flagged it (chi-square p = %.3f >= 0.5, T1027.003)" % verdict["p_value"]
        else:
            delta = self._add("attacker", 6)
            result, words = "success", "it passed the chi-square check (p = %.3f)" % verdict["p_value"]
        return self._event("attacker", "hide_in_image", host_id, "internet", result,
                           "Hid %d bytes in a PNG (LSB, %.0f%% of capacity) and uploaded it from %s: %s." % (
                               len(message), 100 * len(message) / max(run["capacity"], 1), self.name(host_id), words),
                           path=nodes, links=link_ids, extra={"stego": run}, score=delta)

    # ---------- defender actions ----------
    def defender_action(self, action, target=None, params=None, confirmed=False):
        params = params or {}
        if action not in DEFENDER_ACTIONS:
            raise ApiError("bad_request", "Unknown defender action %r." % action, 400)
        if self.status != "active":
            raise ApiError("game_over", "This session has ended (%s). Reset to play again." % self.status, 409)
        if self.mode in ("blue", "auto") and self.defender["ap"] <= 0 and not self.replaying:
            raise ApiError("no_action_points", "No defender action points left this tick. Advance the clock.", 409)
        self._validate_defender(action, target, params)
        if action in CONFIRM_ACTIONS and not confirmed:
            token = secrets.token_urlsafe(12)
            self.pending[token] = {"action": action, "target": target, "params": params, "expires": time.monotonic() + CONFIRM_SECONDS}
            return {"needs_confirmation": True, "confirm_token": token, "expires_in": CONFIRM_SECONDS, "action": action,
                    "target": target, "summary": self._confirm_text(action, target, params)}
        event = getattr(self, "_d_" + action)(target, params)
        if self.mode in ("blue", "auto"):
            self.defender["ap"] -= 1
        return event

    def _confirm_text(self, action, target, params):
        if action == "contain":
            return "Contain %s? It is cut off from the network in this simulation." % self.name(target)
        if action == "cut_channel":
            return "Cut link %s? Traffic over it stops in this simulation." % target
        return "Isolate zone %s? Every host in it loses connectivity to other zones (business impact)." % target

    def confirm(self, token):
        entry = self.pending.pop(token, None) if isinstance(token, str) else None
        if entry is None:
            raise ApiError("not_found", "Unknown or already used confirmation token.", 404)
        if time.monotonic() > entry["expires"] and not self.replaying:
            raise ApiError("expired", "The confirmation expired. Propose the action again.", 409)
        result = self.defender_action(entry["action"], entry["target"], entry["params"], confirmed=True)
        return result, entry

    def cancel(self, token):
        entry = self.pending.pop(token, None) if isinstance(token, str) else None
        if entry is None:
            raise ApiError("not_found", "Unknown or already used confirmation token.", 404)
        return {"cancelled": True, "action": entry["action"], "target": entry["target"]}

    def _validate_defender(self, action, target, params):
        if action in ("contain", "shadow", "patch"):
            self._require_target(target)
            state = self.state[target]["state"]
            if action == "contain" and state == "contained":
                raise ApiError("already_contained", "%s is already contained." % self.name(target), 409)
            if action == "contain" and state == "shadowed":
                raise ApiError("shadowed", "%s is shadowed; cut its channel instead of containing the decoy twin." % self.name(target), 409)
            if action == "shadow" and state in ("shadowed", "contained"):
                raise ApiError("already_" + state, "%s is already %s." % (self.name(target), state), 409)
            if action == "shadow" and self.state[target]["decoy"]:
                raise ApiError("is_decoy", "%s is already a decoy." % self.name(target), 409)
        elif action in ("cut_channel", "inspect"):
            if target in self.hosts:
                return
            if target not in self.links:
                raise ApiError("bad_request", "'target' must be a link id or a host id.", 400)
            if action == "cut_channel" and self.links[target]["state"] == "cut":
                raise ApiError("already_cut", "Link %s is already cut." % target, 409)
        elif action in ("isolate_zone", "deploy_decoy"):
            zones = [z["id"] for z in self.network["zones"]]
            if target not in zones:
                raise ApiError("bad_request", "'target' must be a zone id (%s)." % ", ".join(zones), 400)
            if action == "isolate_zone" and target in self.isolated_zones:
                raise ApiError("already_isolated", "Zone %s is already isolated." % target, 409)

    def _d_contain(self, target, params):
        st = self.state[target]
        was = st["state"]
        st["state"] = "contained"
        if target in self.attacker["foothold"]:
            self.attacker["foothold"].remove(target)
            if self.attacker["position"] == target:
                self.attacker["position"] = self.attacker["foothold"][-1] if self.attacker["foothold"] else None
        crit = self.hosts[target]["criticality"]
        delta = self._add("defender", 12) if was == "compromised" else self._add("defender", -crit * 2)
        forecasted = self.pending_forecast and any(t["host_id"] == target for t in self.pending_forecast["targets"])
        event = self._event("defender", "contain", None, target, "success",
                            "Contained %s (was %s)%s." % (self.name(target), was, ", acting on the Precog forecast" if forecasted else
                                                          (", attacker evicted" if was == "compromised" else ", business impact %d" % (crit * 2))),
                            changes={target: "contained"}, extra={"previous": was, "forecasted": bool(forecasted)}, score=delta)
        self._check_chain_end()
        return event

    def _d_shadow(self, target, params):
        st = self.state[target]
        was = st["state"]
        st["state"] = "shadowed"
        if target in self.attacker["foothold"]:
            self.attacker["foothold"].remove(target)
        delta = self._add("defender", 3)
        return self._event("defender", "shadow", None, target, "success",
                           "Shadowed %s: a holographic decoy twin now answers the attacker; the real host is protected." % self.name(target),
                           changes={target: "shadowed"}, extra={"previous": was}, score=delta)

    def _links_of(self, target):
        if target in self.links:
            return [target]
        return [lid for lid, l in ((l["id"], l) for l in self.network["links"]) if target in (l["a"], l["b"])]

    def _d_cut_channel(self, target, params):
        lids = self._links_of(target)
        for lid in lids:
            self.links[lid]["state"] = "cut"
        delta = self._add("defender", -2)
        event = self._event("defender", "cut_channel", None, target, "success",
                            "Cut %d link(s) at %s; the conduit dissolves and traffic over it stops." % (len(lids), self.name(target)),
                            links=lids, changes={lid: "cut" for lid in lids}, score=delta)
        self._check_chain_end()
        return event

    def _d_isolate_zone(self, target, params):
        self.isolated_zones.append(target)
        for h, st in self.state.items():
            if self.hosts[h]["zone"] == target:
                st["isolated"] = True
        delta = self._add("defender", -20)
        event = self._event("defender", "isolate_zone", None, target, "success",
                            "Isolated zone %s: all inter-zone traffic for %d host(s) blocked (business impact -20)." % (
                                target, sum(1 for h in self.hosts.values() if h["zone"] == target)), changes={"zone:" + target: "isolated"}, score=delta)
        self._check_chain_end()
        return event

    def _d_rotate_keys(self, target, params):
        from graph_channel import crypto

        self.defender["key_generation"] += 1
        generation = self.defender["key_generation"]
        t = time.perf_counter()
        fingerprints = []
        for link in [l for l in self.network["links"] if l["kind"] in ("trunk", "uplink", "wan")]:
            from cryptography.hazmat.primitives import serialization
            from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

            pa = self._key("org|%s|a|%d" % (link["id"], generation))
            pb = self._key("org|%s|b|%d" % (link["id"], generation))
            pub_b = X25519PrivateKey.from_private_bytes(pb).public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
            key = crypto.derive_session_key(pa, pub_b, "org|%s" % link["id"])
            fingerprints.append({"link": link["id"], "fingerprint": hashlib.sha256(key).hexdigest()[:12]})
        ms = round((time.perf_counter() - t) * 1000, 3)
        had = self.attacker["stolen_keys"]
        self.attacker["stolen_keys"] = False
        if "domain-admin" in self.attacker["credentials"]:
            self.attacker["credentials"].remove("domain-admin")
        delta = self._add("defender", 8 if had else 1)
        self.crypto_runs.append({"rotation": generation, "links": len(fingerprints), "ms": ms})
        return self._event("defender", "rotate_keys", None, None, "success",
                           "Rotated %d inter-zone channel keys (X25519 + HKDF, generation %d) in %.1f ms%s." % (
                               len(fingerprints), generation, ms, "; the attacker's stolen credentials are now useless" if had else ""),
                           extra={"fingerprints": fingerprints[:8], "generation": generation}, score=delta)

    def _d_patch(self, target, params):
        st = self.state[target]
        open_vulns = [v["id"] for v in self.hosts[target]["vulns"] if v["id"] not in st["patched"]]
        vuln_id = params.get("vuln_id")
        chosen = [vuln_id] if vuln_id in open_vulns else open_vulns
        if not chosen:
            raise ApiError("nothing_to_patch", "%s has no open weaknesses." % self.name(target), 409)
        st["patched"].extend(chosen)
        if target in self.edges.get(target, {}):
            pass
        delta = self._add("defender", 2)
        return self._event("defender", "patch", None, target, "success", "Patched %s on %s." % (", ".join(chosen), self.name(target)),
                           extra={"patched": chosen}, score=delta)

    def _d_deploy_decoy(self, target, params):
        index = len(self.defender["decoys"]) + 1
        decoy_id = "decoy-%s-%02d" % (target, index)
        template = {"campus": "workstation", "dmz": "web_server", "servers": "file_server", "datacenter": "database",
                    "iot": "iot_camera", "core": "domain_controller"}[target]
        _, display, services, crit, data_mb, oses = netgen.HOST_TYPES[template]
        host = {"id": decoy_id, "name": "Decoy %s %02d" % (display, index), "type": template, "zone": target,
                "address": "%s.250.%d" % (netgen.ZONES[target]["subnet"], index), "os": oses[0],
                "services": [{"port": p, "name": n, "proto": "tcp"} for p, n in services], "criticality": 5,
                "vulns": [{"id": "DECOY-%02d" % index, "cvss": 9.8, "exploitability": 0.9, "service": services[0][1], "port": services[0][0],
                           "title": "Bait weakness (honeypot)"}], "weak_credentials": True, "data_mb": 0, "rack": None, "slot": None,
                "role": "Honeypot", "crown_jewel": False, "entry_point": False, "decoy": True}
        self.hosts[decoy_id] = host
        self.network["hosts"].append(host)
        self.state[decoy_id] = {"state": "normal", "scanned": True, "persistence": False, "patched": [], "detected": False, "decoy": True, "isolated": False}
        link = {"id": "sw-%s~%s" % (target, decoy_id), "a": "sw-" + target, "b": decoy_id, "kind": "access", "bandwidth_mbps": 1000, "base_load": 0.2}
        self.network["links"].append(link)
        self.links[link["id"]] = {"state": "normal", "load": 0.2, "encrypted": False, "tampered": False}
        self.adj = netgen.physical_adjacency(self.network)
        added = 0
        for src_id, src in self.hosts.items():
            if src_id == decoy_id:
                continue
            ports = netgen.FIREWALL.get((src["zone"], target))
            if ports or src["zone"] == target:
                self.edges.setdefault(src_id, {})[decoy_id] = {"src": src_id, "dst": decoy_id, "port": host["services"][0]["port"], "probability": 0.9}
                added += 1
        self.defender["decoys"].append(decoy_id)
        delta = self._add("defender", 2)
        return self._event("defender", "deploy_decoy", None, decoy_id, "success",
                           "Deployed %s in %s; %d hosts can now see it." % (host["name"], netgen.ZONES[target]["name"], added),
                           changes={decoy_id: "decoy"}, extra={"host": host}, score=delta)

    def _d_inspect(self, target, params):
        lids = self._links_of(target)
        for lid in lids:
            if lid not in self.defender["inspect_links"]:
                self.defender["inspect_links"].append(lid)
        delta = self._add("defender", 1)
        return self._event("defender", "inspect", None, target, "success",
                           "Inline inspection enabled on %d link(s) at %s: packets crossing it are modified and must re-authenticate." % (len(lids), self.name(target)),
                           links=lids, score=delta)

    def _check_chain_end(self):
        if self.status != "active" or self.mode == "sandbox":
            return
        if not self.attacker["foothold"] and self.attacker["path"]:
            reentry = [e for e in self.network["entry_points"] if self.state[e]["state"] == "normal" and e not in self.attacker["burned"]]
            if self.mode == "blue" or not reentry:
                self._finish("defender_won", "The attacker lost every foothold.")
            return
        frontier = [d for h in self.attacker["foothold"] for d in self.feasible_targets(h) if self._reachable(h, d)]
        if self.attacker["path"] and not frontier and not any(self.state[h]["state"] == "compromised" for h in self.attacker["foothold"]):
            self._finish("defender_won", "No reachable targets remain for the attacker.")

    # ---------- the clock and the automated side ----------
    def advance(self, steps=1):
        produced = []
        for _ in range(steps):
            if self.status != "active":
                break
            self.tick += 1
            self.defender["ap"] = DEFENDER_AP
            for lid, link in self.links.items():
                link["load"] = round(max(0.05, link["load"] * 0.85 + 0.15 * self.rng.uniform(0.1, 0.7)), 3)
                link["encrypted"] = link["encrypted"] and self.rng.random() < 0.6
                link["tampered"] = link["tampered"] and self.rng.random() < 0.5
            before = len(self.events)
            if self.mode in ("blue", "auto"):
                self._adversary_step()
            elif self.mode == "red":
                self._defender_ai_step()
            if self.status == "active" and self.tick >= MAX_TICKS and self.mode != "sandbox":
                self._finish("defender_won", "Time limit reached (%d ticks) without losing the crown jewel." % MAX_TICKS)
            if len(self.events) == before:
                self._event("system", "tick", None, None, "success", "Tick %d." % self.tick)
            produced.extend(self.events[before:])
        return produced

    def _adversary_step(self):
        a = self.attacker
        if not a["foothold"]:
            if a["path"] and self.mode == "blue":
                return self._event("attacker", "idle", None, None, "failure", "The scripted adversary has no foothold left.")
            entries = [e for e in self.network["entry_points"] if self.state[e]["state"] in ("normal", "shadowed")]
            if not entries:
                return self._finish("defender_won", "Every entry point is contained.")
            if self.mode == "blue":
                target = self.route[0] if self.route[0] in entries else entries[0]
            else:
                weights = [(1 + self.hosts[e]["criticality"]) / (1 + 3 * a["memory"].get(e, 0)) for e in entries]
                target = self.rng.choices(entries, weights=weights, k=1)[0]
            return self._a_initial_access(target, None, {})
        here = a["position"] if a["position"] in a["foothold"] else a["foothold"][-1]
        host = self.hosts[here]
        # opportunistic actions on high-value footholds
        if host["data_mb"] >= 300 and self.rng.random() < (0.5 if self.mode == "auto" else 0.3):
            return self._a_exfiltrate(here, None, {})
        if self.mode == "auto" and host["criticality"] >= 3 and self.rng.random() < 0.2:
            return self._a_hide_in_image(here, None, {})
        if self.mode == "auto" and self.tick % 4 == 0:
            return self._a_send_encrypted("internet", here, {})
        if self.mode == "auto" and not self.state[here]["persistence"] and self.rng.random() < 0.15:
            return self._a_persist(here, None, {})
        target, source = self._choose_next(here)
        if target is None:
            self._check_chain_end()
            return self._event("attacker", "idle", here, None, "failure", "The adversary found no reachable target from %s." % self.name(here))
        if not self.state[target]["scanned"] and not self.state[target]["decoy"]:
            return self._a_scan(target, source, {})
        vulns = [v for v in self.hosts[target]["vulns"] if v["id"] not in self.state[target]["patched"]]
        edge_p = self.edges[source][target]["probability"] if source in self.edges and target in self.edges[source] else 0
        best_vuln = max([v["exploitability"] for v in vulns] + [0])
        if best_vuln >= edge_p and vulns:
            return self._a_exploit(target, source, {})
        return self._a_lateral_move(target, source, {})

    def _choose_next(self, here):
        a = self.attacker
        if self.mode == "blue":
            path = self.route
            for i, hop in enumerate(path):
                if self.state[hop]["state"] == "compromised":
                    continue
                if self.state[hop]["state"] in ("normal", "shadowed") and i > 0:
                    src = path[i - 1] if path[i - 1] in a["foothold"] else self._launch_point(hop)
                    if src not in (None, "internet") and a["memory"].get(hop, 0) < 2:
                        return hop, src
                break
        # adaptive: ease x value (as in the simulated attacks Precog learned from), minus what it learned here. It never
        # looks at the forecast: an attacker that follows Precog's own numbers would make every forecast look good.
        best = None
        for src in a["foothold"]:
            if self.state[src]["state"] != "compromised":
                continue
            candidates = [c for c in self.feasible_targets(src) if c not in a["burned"]]
            if not candidates:
                continue
            for c in candidates:
                value = self.edges[src][c]["probability"] ** 1.4 * self.hosts[c]["criticality"] ** 1.3
                value /= (1 + 2.5 * a["memory"].get(c, 0))
                value *= self.rng.uniform(0.6, 1.4)
                if best is None or value > best[0]:
                    best = (value, c, src)
        return (best[1], best[2]) if best else (None, None)

    def _defender_ai_step(self):
        """Red-team mode: an automated defender reacts to forecasts and detections."""
        f = self.pending_forecast
        if f and f["targets"] and self.rng.random() < 0.45:
            top = f["targets"][0]
            if top["confidence"] >= 0.2 and self.state[top["host_id"]]["state"] == "normal":
                action = "shadow" if self.rng.random() < 0.5 else "contain"
                return self.defender_action(action, top["host_id"], confirmed=True)
        detected = [h for h in self.attacker["foothold"] if self.state[h]["detected"] and self.state[h]["state"] == "compromised"]
        if detected and self.rng.random() < 0.35:
            return self._d_contain(detected[0], {})
        return None

    # ---------- views ----------
    def view(self, since=0, include_network=False):
        m = self.metrics()
        view = {
            "session_id": self.session_id, "simulation": True, "preset": self.preset, "seed": self.seed, "mode": self.mode,
            "created_at": self.created_at, "tick": self.tick, "max_ticks": MAX_TICKS, "status": self.status, "outcome": self.outcome,
            "score": dict(self.score), "objectives": copy.deepcopy(self.objectives),
            "hosts": {h: dict(s, patched=list(s["patched"])) for h, s in self.state.items()},
            "links": {lid: dict(l) for lid, l in self.links.items()},
            "isolated_zones": list(self.isolated_zones),
            "attacker": {"foothold": list(self.attacker["foothold"]), "path": list(self.attacker["path"]), "position": self.attacker["position"],
                         "credentials": list(self.attacker["credentials"]), "stolen_keys": self.attacker["stolen_keys"],
                         "exfiltrated_mb": round(self.attacker["exfiltrated_mb"], 1), "known": len(self.attacker["known"]),
                         "burned": list(self.attacker["burned"])},
            "defender": {"ap": self.defender["ap"], "ap_max": DEFENDER_AP, "key_generation": self.defender["key_generation"],
                         "decoys": list(self.defender["decoys"]), "inspect_links": list(self.defender["inspect_links"])},
            "forecast": copy.deepcopy(self.pending_forecast), "forecasts": copy.deepcopy(self.forecasts[-60:]),
            "metrics": m, "events": [e for e in self.events if e["seq"] > since], "last_seq": len(self.events),
            "packets": self.packets[-20:], "route_hint": self.route if self.mode == "blue" else None,
            "model": {**self.model.describe(),
                      "train_ms": self.model.train_ms, "routes": self.network["training"]["route_count"]},
            "audit_head": self.audit_head,
        }
        if include_network:
            view["network"] = netgen.public_view(self.network)
        return view

    def state_digest(self):
        body = {"hosts": self.state, "links": self.links, "attacker": {k: v for k, v in self.attacker.items() if k != "channels"},
                "score": self.score, "tick": self.tick, "status": self.status, "isolated": self.isolated_zones,
                "forecasts": [(f["forecast_id"], f["status"]) for f in self.forecasts], "events": [(e["action"], e["result"], e["target"]) for e in self.events]}
        return hashlib.sha256(json.dumps(body, sort_keys=True, default=str).encode()).hexdigest()


class RangeManager:
    """One session per user, plus the input log used for save/load."""

    def __init__(self, audit_hook=None):
        self._lock = threading.Lock()
        self._sessions = {}
        self.audit_hook = audit_hook

    def create(self, user, preset, seed, mode):
        session = RangeSession(user, preset, seed, mode, audit_hook=self.audit_hook)
        with self._lock:
            self._sessions[user] = session
        return session

    def get(self, user):
        with self._lock:
            session = self._sessions.get(user)
        if session is None:
            raise ApiError("no_session", "Start a range session first (POST /api/x/range/session).", 404)
        return session

    def peek(self, user):
        with self._lock:
            return self._sessions.get(user)

    @staticmethod
    def _record(session, entry):
        if len(session.log) >= MAX_LOG:
            raise ApiError("log_full", "This session's input log is full; export and reset.", 409)
        session.log.append(entry)

    def act(self, user, side, action, target=None, source=None, params=None):
        session = self.get(user)
        with session.lock:
            if side == "attacker":
                if session.mode in ("blue", "auto"):
                    raise ApiError("wrong_side", "In %s mode the attacker is automated; you play the defender." % session.mode, 409)
                result = session.attacker_action(action, target, source, params)
            elif side == "defender":
                if session.mode == "red":
                    raise ApiError("wrong_side", "In red-team mode the defender is automated; you play the attacker.", 409)
                result = session.defender_action(action, target, params)
            else:
                raise ApiError("bad_request", "'side' must be 'attacker' or 'defender'.", 400)
            if not (isinstance(result, dict) and result.get("needs_confirmation")):
                self._record(session, {"op": "action", "side": side, "action": action, "target": target, "source": source, "params": params or {}})
            return result

    def confirm(self, user, token):
        session = self.get(user)
        with session.lock:
            result, entry = session.confirm(token)
            self._record(session, {"op": "action", "side": "defender", "action": entry["action"], "target": entry["target"],
                                   "source": None, "params": entry["params"], "confirmed": True})
            return result

    def cancel(self, user, token):
        session = self.get(user)
        with session.lock:
            return session.cancel(token)

    def tick(self, user, steps=1):
        session = self.get(user)
        if isinstance(steps, bool) or not isinstance(steps, int) or not 1 <= steps <= 10:
            raise ApiError("bad_request", "'steps' must be between 1 and 10.", 400)
        with session.lock:
            events = session.advance(steps)
            self._record(session, {"op": "tick", "steps": steps})
            return events

    def export(self, user):
        session = self.get(user)
        with session.lock:
            return {"format": "precog-range-session/1", "simulation": True, "preset": session.preset, "seed": session.seed,
                    "mode": session.mode, "log": list(session.log), "exported_at": _now(), "state_digest": session.state_digest(),
                    "summary": {"tick": session.tick, "status": session.status, "score": dict(session.score), "events": len(session.events),
                                "audit_head": session.audit_head}}

    def import_session(self, user, data):
        if not isinstance(data, dict) or data.get("format") != "precog-range-session/1":
            raise ApiError("bad_request", "Send a session exported by /api/x/range/export (format precog-range-session/1).", 400)
        log = data.get("log")
        if not isinstance(log, list) or len(log) > MAX_LOG:
            raise ApiError("bad_request", "'log' must be a list of at most %d entries." % MAX_LOG, 400)
        session = RangeSession(user, data.get("preset"), data.get("seed"), data.get("mode"), audit_hook=self.audit_hook)
        session.replaying = True
        try:
            for index, entry in enumerate(log):
                if not isinstance(entry, dict) or entry.get("op") not in ("action", "tick"):
                    raise ApiError("bad_request", "Log entry %d is not an action or a tick." % index, 400)
                if entry["op"] == "tick":
                    session.advance(int(entry.get("steps", 1)))
                elif entry.get("side") == "attacker":
                    session.attacker_action(entry.get("action"), entry.get("target"), entry.get("source"), entry.get("params") or {})
                else:
                    session.defender_action(entry.get("action"), entry.get("target"), entry.get("params") or {}, confirmed=True)
                session.log.append(entry)
        except ApiError as exc:
            raise ApiError("replay_failed", "Replaying the log failed at entry %d: %s" % (len(session.log), exc.message), 400) from None
        finally:
            session.replaying = False
        expected = data.get("state_digest")
        with self._lock:
            self._sessions[user] = session
        return session, (expected is None or expected == session.state_digest())

    def reset(self, user):
        old = self.get(user)
        return self.create(user, old.preset, old.seed, old.mode)
