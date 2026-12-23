"""Cyber-range engine routes: generator, game modes, confirmations, save/load, audit chain and results export."""
import json
import os
import time

import pytest

ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]  # set by conftest.py


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """Lab routes are rate limited per user; each test starts with empty buckets."""
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield


@pytest.mark.parametrize("method,path", [("get", "/api/x/range/presets"), ("post", "/api/x/range/session"),
                                         ("get", "/api/x/range/session"), ("post", "/api/x/range/action"),
                                         ("post", "/api/x/range/tick"), ("get", "/api/x/range/export"), ("get", "/api/x/results")])
def test_range_routes_need_login(client, method, path):
    assert getattr(client, method)(path).status_code == 401


def _session(client, **body):
    body.setdefault("preset", "demo-6")
    body.setdefault("mode", "sandbox")
    reply = client.post("/api/x/range/session", json=body)
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return reply.get_json()


def _act(client, side, action, target=None, expect=200, **extra):
    body = {"side": side, "action": action, "target": target}
    body.update(extra)
    reply = client.post("/api/x/range/action", json=body)
    assert reply.status_code == expect, reply.get_data(as_text=True)
    return reply.get_json()


def test_presets_and_generator_are_deterministic(logged_in):
    presets = logged_in.get("/api/x/range/presets").get_json()
    assert [p["id"] for p in presets["presets"]] == ["demo-6", "office-40", "enterprise-120", "datacenter-150"]
    assert [p["counts"]["hosts"] for p in presets["presets"]] == [6, 40, 120, 150]
    assert {m["id"] for m in presets["modes"]} == {"sandbox", "red", "blue", "auto"}
    a = logged_in.get("/api/x/range/generate?preset=enterprise-120&seed=9").get_json()
    b = logged_in.get("/api/x/range/generate?preset=enterprise-120&seed=9").get_json()
    c = logged_in.get("/api/x/range/generate?preset=enterprise-120&seed=10").get_json()
    assert a == b and a["digest"] != c["digest"]
    assert a["crown_jewel"] in {h["id"] for h in a["hosts"] if h["type"] == "database"}
    assert {z["id"] for z in a["zones"]} == {"campus", "dmz", "servers", "datacenter", "iot", "core"}
    racked = [h for h in a["hosts"] if h["rack"]]
    assert racked and all(isinstance(h["slot"], int) for h in racked)
    assert logged_in.get("/api/x/range/generate?preset=moon").status_code == 400
    assert logged_in.get("/api/x/range/generate?seed=abc").status_code == 400


@pytest.mark.parametrize("body", [{"preset": "huge"}, {"mode": "chaos"}, {"seed": -5}, {"seed": "7"}])
def test_session_rejects_bad_input(logged_in, body):
    assert logged_in.post("/api/x/range/session", json=dict({"preset": "demo-6"}, **body)).status_code == 400


def test_view_before_any_session_is_404(flask_app):
    client = flask_app.test_client()
    client.post("/api/x/login", json={"username": "analyst", "password": "test-analyst-password"})
    flask_app.extensions.get("precog_labs", {}).get("range") and flask_app.extensions["precog_labs"]["range"]._sessions.pop("analyst", None)
    assert client.get("/api/x/range/session").status_code == 404
    # The console's first load asks optionally, so an empty range is a plain answer.
    optional = client.get("/api/x/range/session?optional=1&network=1")
    assert optional.status_code == 200 and optional.get_json() == {"active": False}


def test_viewer_cannot_drive_the_range(flask_app):
    client = flask_app.test_client()
    assert client.post("/api/x/login", json={"username": "viewer", "password": "test-viewer-password"}).status_code == 200
    assert client.post("/api/x/range/session", json={"preset": "demo-6"}).status_code == 403


def test_sandbox_attack_chain(logged_in):
    view = _session(logged_in)
    assert view["network"]["counts"]["hosts"] == 6 and view["status"] == "active"
    out = _act(logged_in, "attacker", "scan")
    assert out["event"]["action"] == "scan"
    err = _act(logged_in, "attacker", "exploit", "db-server", expect=409)
    assert err["error"]["code"] in ("unreachable", "scan_first")
    for _ in range(12):
        out = _act(logged_in, "attacker", "initial_access", "host-a")
        if out["event"]["result"] == "success":
            break
    assert out["state"]["hosts"]["host-a"]["state"] == "compromised"
    assert out["state"]["forecast"]["from_host"] == "host-a" and out["state"]["forecast"]["targets"]
    assert _act(logged_in, "attacker", "initial_access", "host-a", expect=409)["error"]["code"] == "already_compromised"
    scan = _act(logged_in, "attacker", "scan", "server-b")
    assert scan["event"]["detail"]["services"]
    enc = _act(logged_in, "attacker", "send_encrypted", "internet", source="host-a", params={"message": "whoami"})
    packet = enc["event"]["detail"]["packet"]
    assert packet["delivered"] is True and len(packet["tag"]) == 32 and packet["entropy"] > 0
    hidden = _act(logged_in, "attacker", "hide_in_image", "host-a")
    assert hidden["event"]["detail"]["stego"]["capacity"] > 0 and "p_value" in hidden["event"]["detail"]["stego"]


@pytest.mark.parametrize("body,code", [
    ({"side": "attacker", "action": "teleport"}, 400), ({"side": "nobody", "action": "scan"}, 400),
    ({"side": "attacker", "action": "exploit", "target": "no-such-host"}, 400), ({"side": "attacker", "action": 5}, 400),
    ({"side": "defender", "action": "isolate_zone", "target": "mars"}, 400), ({"side": "attacker", "action": "scan", "params": []}, 400),
])
def test_actions_validate_input(logged_in, body, code):
    _session(logged_in)
    assert logged_in.post("/api/x/range/action", json=body).status_code == code


def test_dangerous_defender_actions_need_confirmation(logged_in):
    _session(logged_in)
    proposal = _act(logged_in, "defender", "contain", "file-server")
    assert proposal["needs_confirmation"] is True and proposal["confirm_token"] and proposal["expires_in"] > 0
    view = logged_in.get("/api/x/range/session").get_json()
    assert view["hosts"]["file-server"]["state"] == "normal"
    done = logged_in.post("/api/x/range/confirm", json={"confirm_token": proposal["confirm_token"]})
    assert done.status_code == 200 and done.get_json()["state"]["hosts"]["file-server"]["state"] == "contained"
    assert logged_in.post("/api/x/range/confirm", json={"confirm_token": proposal["confirm_token"]}).status_code == 404
    assert _act(logged_in, "defender", "contain", "file-server", expect=409)["error"]["code"] == "already_contained"
    zone = _act(logged_in, "defender", "isolate_zone", "core")
    cancel = logged_in.post("/api/x/range/cancel", json={"confirm_token": zone["confirm_token"]})
    assert cancel.status_code == 200 and cancel.get_json()["cancelled"] is True
    shadow = _act(logged_in, "defender", "shadow", "db-server")
    assert shadow["state"]["hosts"]["db-server"]["state"] == "shadowed"
    assert _act(logged_in, "defender", "shadow", "db-server", expect=409)["error"]["code"] == "already_shadowed"
    assert _act(logged_in, "defender", "contain", "db-server", expect=409)["error"]["code"] == "shadowed"


def test_expired_confirmation_is_refused(logged_in, monkeypatch):
    from addons.lab import range_engine

    _session(logged_in)
    monkeypatch.setattr(range_engine, "CONFIRM_SECONDS", -1)
    proposal = _act(logged_in, "defender", "cut_channel", "edge-fw~core-rtr")
    reply = logged_in.post("/api/x/range/confirm", json={"confirm_token": proposal["confirm_token"]})
    assert reply.status_code == 409 and reply.get_json()["error"]["code"] == "expired"


def test_defender_tools_change_the_world(logged_in):
    _session(logged_in, preset="office-40", seed=3)
    rot = _act(logged_in, "defender", "rotate_keys")
    assert rot["event"]["detail"]["generation"] == 1 and rot["event"]["detail"]["fingerprints"]
    decoy = _act(logged_in, "defender", "deploy_decoy", "servers")
    decoy_id = decoy["event"]["target"]
    assert decoy["state"]["hosts"][decoy_id]["decoy"] is True
    host = next(h for h in logged_in.get("/api/x/range/session?network=1").get_json()["network"]["hosts"] if h["vulns"])
    patched = _act(logged_in, "defender", "patch", host["id"])
    assert set(patched["event"]["detail"]["patched"]) == {v["id"] for v in host["vulns"]}
    insp = _act(logged_in, "defender", "inspect", "edge-fw~core-rtr")
    assert insp["state"]["defender"]["inspect_links"] == ["edge-fw~core-rtr"]


def test_modes_enforce_sides_and_the_adversary_moves(logged_in):
    _session(logged_in, preset="office-40", mode="auto", seed=11)
    assert _act(logged_in, "attacker", "scan", expect=409)["error"]["code"] == "wrong_side"
    for _ in range(4):
        reply = logged_in.post("/api/x/range/tick", json={"steps": 5})
        assert reply.status_code == 200
    state = logged_in.get("/api/x/range/session").get_json()
    assert state["tick"] >= 5 and state["attacker"]["path"]
    assert state["forecasts"] and state["metrics"]["forecasts_made"] >= 1
    assert logged_in.post("/api/x/range/tick", json={"steps": 50}).status_code == 400
    _session(logged_in, preset="demo-6", mode="red")
    assert _act(logged_in, "defender", "rotate_keys", expect=409)["error"]["code"] == "wrong_side"


def test_blue_mode_follows_the_planned_route(logged_in):
    view = _session(logged_in, preset="demo-6", mode="blue")
    assert view["route_hint"][0] in view["network"]["entry_points"] and view["route_hint"][-1] == view["network"]["crown_jewel"]
    logged_in.post("/api/x/range/tick", json={"steps": 10})
    state = logged_in.get("/api/x/range/session").get_json()
    assert state["attacker"]["path"][0] == view["route_hint"][0]


def test_defender_action_points_are_limited(logged_in):
    _session(logged_in, preset="office-40", mode="blue")
    for _ in range(3):
        _act(logged_in, "defender", "rotate_keys")
    assert _act(logged_in, "defender", "rotate_keys", expect=409)["error"]["code"] == "no_action_points"
    logged_in.post("/api/x/range/tick", json={})
    _act(logged_in, "defender", "rotate_keys")


def test_export_import_reproduces_the_session(logged_in):
    _session(logged_in, preset="enterprise-120", mode="auto", seed=21)
    logged_in.post("/api/x/range/tick", json={"steps": 4})
    view = logged_in.get("/api/x/range/session").get_json()
    if view["forecast"]:
        prop = _act(logged_in, "defender", "contain", view["forecast"]["targets"][0]["host_id"])
        logged_in.post("/api/x/range/confirm", json={"confirm_token": prop["confirm_token"]})
    _act(logged_in, "defender", "deploy_decoy", "datacenter")
    logged_in.post("/api/x/range/tick", json={"steps": 6})
    exported = logged_in.get("/api/x/range/export").get_json()
    before = logged_in.get("/api/x/range/session").get_json()
    imported = logged_in.post("/api/x/range/import", json=exported)
    assert imported.status_code == 200, imported.get_data(as_text=True)
    after = imported.get_json()
    assert after["import"]["state_digest_matches"] is True
    assert after["hosts"] == before["hosts"] and after["score"] == before["score"] and after["tick"] == before["tick"]
    assert logged_in.post("/api/x/range/import", json={"format": "other"}).status_code == 400
    broken = dict(exported, log=[{"op": "action", "side": "attacker", "action": "teleport"}])
    assert logged_in.post("/api/x/range/import", json=broken).status_code == 400


def test_audit_chain_verifies_and_detects_tampering(logged_in, flask_app):
    _session(logged_in, preset="office-40", mode="auto", seed=5)
    logged_in.post("/api/x/range/tick", json={"steps": 6})
    assert logged_in.get("/api/x/range/audit/verify").get_json()["ok"] is True
    session = flask_app.extensions["precog_labs"]["range"].get("admin")
    session.events[1]["summary"] = "edited"
    verdict = logged_in.get("/api/x/range/audit/verify").get_json()
    assert verdict["ok"] is False and verdict["broken_index"] == 1


def test_range_mirrors_into_the_shared_audit_log(logged_in):
    _session(logged_in, preset="demo-6", mode="sandbox")
    _act(logged_in, "defender", "rotate_keys")
    entries = logged_in.get("/api/x/audit?limit=50").get_json()
    items = entries.get("items", entries) if isinstance(entries, dict) else entries
    assert any("[range]" in item.get("summary", "") for item in items)


def test_largest_preset_performance(logged_in):
    start = time.perf_counter()
    view = _session(logged_in, preset="datacenter-150", mode="auto", seed=99)
    for _ in range(4):
        logged_in.post("/api/x/range/tick", json={"steps": 5})
    assert view["network"]["counts"]["hosts"] == 150
    assert time.perf_counter() - start < 15.0


def test_results_export_formats(logged_in):
    logged_in.post("/api/x/lab/crypto/benchmark", json={"sizes": [64], "runs": 5})
    enc = logged_in.post("/api/x/lab/crypto/encrypt", json={"plaintext": "results"}).get_json()
    logged_in.post("/api/x/lab/crypto/tamper", json={"trace_id": enc["trace_id"], "bits": [1]})
    logged_in.post("/api/x/lab/stego/embed", json={"message": "results", "cover": "city", "size": 64})
    _session(logged_in, preset="office-40", mode="auto")
    logged_in.post("/api/x/range/tick", json={"steps": 8})
    data = logged_in.get("/api/x/results").get_json()
    groups = {r["group"] for r in data["rows"]}
    assert {"crypto", "stego", "precog", "game"} <= groups
    csv_reply = logged_in.get("/api/x/results?format=csv")
    assert csv_reply.mimetype == "text/csv" and csv_reply.get_data(as_text=True).startswith("group,metric,value,unit,source")
    tex = logged_in.get("/api/x/results?format=latex").get_data(as_text=True)
    assert "\\begin{tabular}" in tex and "precision@1" in tex
    assert logged_in.get("/api/x/results?format=xml").status_code == 400


def test_range_import_body_limit_is_raised_but_bounded(logged_in):
    _session(logged_in)
    big = {"format": "precog-range-session/1", "preset": "demo-6", "seed": 1337, "mode": "sandbox",
           "log": [{"op": "tick", "steps": 1}] * 2000}
    body = json.dumps(big)
    assert 32 * 1024 < len(body) < 1024 * 1024
    reply = logged_in.post("/api/x/range/import", data=body, content_type="application/json")
    assert reply.status_code == 200


# ---------- the forecast model of the live console ----------
def test_the_forecast_learned_that_easy_and_valuable_hosts_are_attacked(logged_in):
    view = _session(logged_in, preset="office-40", seed=7, mode="sandbox")
    model = view["model"]
    assert model["kind"].startswith("Target choice model") and model["routes"] > 100 and model["train_ms"] > 0
    assert model["weights"]["ease of the move"] > 0.8 and model["weights"]["value of the target"] > 0.8, "learned from the simulated attacks"


def test_the_same_network_is_learned_once():
    from addons.lab import netgen

    network = netgen.generate("office-40", 4242)
    first, second = netgen.train_forecast(network), netgen.train_forecast(network, lambda a, b: 0.5, lambda h: 1)
    assert first.weights is second.weights and first.markov is second.markov
    here = network["entry_points"][0]
    near = sorted({e["dst"] for e in network["attack_edges"] if e["src"] == here})
    assert first.probabilities(here, near) != second.probabilities(here, near), "each session brings its own view of the network"


def test_the_automatic_attacker_never_reads_the_forecast():
    """Otherwise the forecast would be tested against itself."""
    from addons.lab.range_engine import RangeSession

    def moves(blind):
        s = RangeSession("u", "office-40", 11, "auto")
        if blind:
            s.model.probabilities = lambda here, candidates, stage=0: {c: 1 / len(candidates) for c in candidates}
        for _ in range(12):
            if s.status == "active":
                s.advance()
        return [(e["action"], e["source"], e["target"], e["result"]) for e in s.events if e["actor"] == "attacker"]

    seen = moves(False)
    assert len(seen) > 5 and seen == moves(True)
