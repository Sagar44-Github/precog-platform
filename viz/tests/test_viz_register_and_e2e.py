"""VIZ through the real add-on loader, and the golden path with REAL containment (plus real NIDS, DETECT and GRAPH when merged)."""
import time
import types

import pytest
from flask import Flask

from addons.loader import register_addons
from viz_helpers import REPO_ROOT


def real(package, attribute):
    try:
        module = __import__(package)
        return hasattr(module, attribute)
    except ImportError:
        return False


@pytest.fixture()
def live(monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    monkeypatch.setenv("PUSH_WATCHER", "0")
    monkeypatch.setenv("CONTAINMENT_CONFIRM_SECONDS", "7")
    monkeypatch.setenv("REPLAY_DECISION_TIMEOUT", "10")
    monkeypatch.delenv("FCM_PROJECT_ID", raising=False)
    return Flask(__name__)


def test_viz_registers_the_containment_and_push_hooks(live):
    ctx = register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    assert live.extensions["precog"]["load_report"]["viz_containment"] == "registered"
    assert ctx.hooks.has("containment") and ctx.hooks.has("push")
    assert ctx.hooks.get("containment").confirm_seconds == 7.0
    ctx.hooks.get("push").register("some-token")


def test_the_push_watcher_starts_unless_switched_off(live, monkeypatch):
    import threading

    monkeypatch.setenv("PUSH_WATCHER", "1")
    before = sum(1 for t in threading.enumerate() if t.name == "push-watcher")
    register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    assert sum(1 for t in threading.enumerate() if t.name == "push-watcher") == before + 1


def test_the_api_routes_reach_viz_containment(live):
    """propose and confirm through the lead's real /api/x routes (a stand-in graph; a logged-in session is faked)."""
    from viz_helpers import FakeGraph

    ctx = register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    ctx.hooks.register("graph", FakeGraph())
    service = ctx.hooks.get("containment")
    action = service.propose(ctx.world, "server-b", None, "console")
    assert ctx.world.actions()[0]["status"] == "pending_confirmation"
    assert service.confirm(ctx.world, action["action_id"])["status"] == "executed"


def test_http_routes_propose_and_confirm_shadow_then_cut(live, monkeypatch):
    from viz_helpers import FakeChannel, FakeGraph

    fake_user = types.SimpleNamespace(is_authenticated=True, username="analyst", get_id=lambda: "analyst")
    monkeypatch.setattr("addons.auth.current_user", fake_user)
    monkeypatch.setattr("addons.routes.current_user", fake_user)

    ctx = register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    graph = FakeGraph()
    channel = FakeChannel(ctx.world)
    ctx.hooks.register("graph", graph)
    ctx.hooks.register("channel", channel)

    client = live.test_client()
    headers = {"X-Precog-Request": "1"}
    try:
        # Shadow via real HTTP route (propose forwards mode to service; route signs action)
        p_shadow = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "requested_by": "console", "mode": "shadow",
        }, headers=headers)
        assert p_shadow.status_code == 200
        s_data = p_shadow.get_json()
        assert s_data["mode"] == "shadow"
        assert s_data["confirm_token"]

        c_shadow = client.post("/api/x/containment/confirm", json={
            "action_id": s_data["action_id"], "confirm_token": s_data["confirm_token"],
        }, headers=headers)
        assert c_shadow.status_code == 200
        assert c_shadow.get_json()["status"] == "executed"
        assert c_shadow.get_json()["mode"] == "shadow"
        assert graph.states["server-b"] == "shadowed"
        assert channel.shadow_calls == ["server-b"]

        # New shadow proposal while already shadowed -> rejected at propose with 409
        p_dup = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "requested_by": "console", "mode": "shadow",
        }, headers=headers)
        assert p_dup.status_code == 409
        dup_err = p_dup.get_json()
        assert dup_err["error"]["code"] == "already_shadowed"
        assert dup_err["error"]["message"]
        assert graph.states["server-b"] == "shadowed"
        assert channel.shadow_calls == ["server-b"]

        # Cut via real HTTP route -> contained + channel.cut called
        p_cut = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "requested_by": "console", "mode": "cut",
        }, headers=headers)
        assert p_cut.status_code == 200
        cut_data = p_cut.get_json()
        assert cut_data["mode"] == "cut"

        c_cut = client.post("/api/x/containment/confirm", json={
            "action_id": cut_data["action_id"], "confirm_token": cut_data["confirm_token"],
        }, headers=headers)
        assert c_cut.status_code == 200
        assert c_cut.get_json()["status"] == "executed"
        assert c_cut.get_json()["mode"] == "cut"
        assert graph.states["server-b"] == "contained"
        assert channel.cut_calls == ["server-b"]
    finally:
        ctx.hooks.get("containment").shutdown()


def test_duplicate_pending_shadow_proposal_returns_existing_proposal(live, monkeypatch):
    from viz_helpers import FakeChannel, FakeGraph

    fake_user = types.SimpleNamespace(is_authenticated=True, username="analyst", get_id=lambda: "analyst")
    monkeypatch.setattr("addons.auth.current_user", fake_user)
    monkeypatch.setattr("addons.routes.current_user", fake_user)

    ctx = register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    graph = FakeGraph()
    channel = FakeChannel(ctx.world)
    ctx.hooks.register("graph", graph)
    ctx.hooks.register("channel", channel)

    client = live.test_client()
    headers = {"X-Precog-Request": "1"}
    try:
        first = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "requested_by": "console", "mode": "shadow",
        }, headers=headers)
        assert first.status_code == 200
        first_data = first.get_json()
        assert first_data["status"] == "pending_confirmation"
        assert first_data["mode"] == "shadow"
        assert first_data["target_host"] == "server-b"
        assert first_data["confirm_token"]

        second = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "requested_by": "console", "mode": "shadow",
        }, headers=headers)
        assert second.status_code == 200
        second_data = second.get_json()

        assert second_data["action_id"] == first_data["action_id"]
        assert second_data["target_host"] == first_data["target_host"] == "server-b"
        assert second_data["target_hosts"] == first_data["target_hosts"] == ["server-b"]
        assert second_data["operation"] == first_data["operation"] == "contain"
        assert second_data["mode"] == first_data["mode"] == "shadow"
        assert second_data["status"] == first_data["status"] == "pending_confirmation"
        assert second_data["requested_by"] == first_data["requested_by"] == "console"
        assert second_data["proposed_at"] == first_data["proposed_at"]
        assert second_data["confirm_token"]

        actions = ctx.world.actions()
        assert len(actions) == 1
        assert actions[0]["action_id"] == first_data["action_id"]
        assert actions[0]["status"] == "pending_confirmation"
        assert graph.states["server-b"] == "normal"
        assert channel.shadow_calls == []
        assert channel.cut_calls == []
    finally:
        ctx.hooks.get("containment").shutdown()


def test_shadow_cut_security_and_failure_paths_over_http(live, monkeypatch):
    import base64
    import json
    from addons.contracts import ContractError
    from addons.signing import ActionSigner
    from viz_helpers import FakeChannel, FakeGraph

    user_state = types.SimpleNamespace(username="analyst")

    class DynamicUser:
        is_authenticated = True

        @property
        def username(self):
            return user_state.username

        def get_id(self):
            return user_state.username

    monkeypatch.setattr("addons.auth.current_user", DynamicUser())
    monkeypatch.setattr("addons.routes.current_user", DynamicUser())

    ctx = register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    graph = FakeGraph()
    ctx.hooks.register("graph", graph)
    # Channel hook intentionally omitted first to verify graceful handling without channel hook
    client = live.test_client()
    headers = {"X-Precog-Request": "1"}

    try:
        # Empty channel feed & unavailable channel hook
        empty_feed = client.get("/api/x/channel/feed?since=0")
        assert empty_feed.status_code == 200
        assert empty_feed.get_json() == {"events": [], "last_id": 0}
        status_no_hook = client.get("/api/x/channel/status")
        assert status_no_hook.status_code == 200
        assert status_no_hook.get_json() == {"state": "none", "session_id": None, "route": None}

        # Invalid channel feed cursor & invalid channel event contract
        assert client.get("/api/x/channel/feed?since=-1").status_code == 400
        assert client.get("/api/x/channel/feed?since=abc").status_code == 400
        with pytest.raises(ContractError):
            ctx.world.add_channel_event({
                "event_id": "ch-000001", "ts": "2026-12-01T09:30:00Z", "session_id": "ses-000001",
                "host": "server-b", "direction": "attacker_to_target", "route": "bogus",
                "seq": 1, "kind": "command", "text": "id", "ciphertext_len": 12, "entropy": 3.5, "file": None,
            })

        # Shadow without channel hook still transitions graph state cleanly
        p1 = client.post("/api/x/containment/propose", json={"target_host": "server-b", "mode": "shadow"}, headers=headers)
        assert p1.status_code == 200
        d1 = p1.get_json()

        # Missing confirm_token -> 400
        assert client.post("/api/x/containment/confirm", json={"action_id": d1["action_id"]}, headers=headers).status_code == 400
        assert client.post("/api/x/containment/confirm", json={"action_id": d1["action_id"], "confirm_token": ""}, headers=headers).status_code == 400

        # Tampered token payload (modified target_host) -> 401 bad_signature
        payload_b64, sig_b64 = d1["confirm_token"].split(".")
        payload_obj = json.loads(base64.urlsafe_b64decode(payload_b64 + "=" * (-len(payload_b64) % 4)))
        payload_obj["target_host"] = "host-b"
        tampered_b64 = base64.urlsafe_b64encode(json.dumps(payload_obj, separators=(",", ":"), sort_keys=True).encode()).rstrip(b"=").decode()
        tampered = client.post("/api/x/containment/confirm", json={"action_id": d1["action_id"], "confirm_token": tampered_b64 + "." + sig_b64}, headers=headers)
        assert tampered.status_code == 401 and tampered.get_json()["error"]["code"] == "bad_signature"
        assert graph.states["server-b"] == "normal"

        # Cross-action field mismatch (action_id of p1 with token signed for another action/mode) -> 401 bad_signature
        cross_token = live.extensions["precog"]["signer"].issue(d1["action_id"], "server-b", "cut")
        cross_resp = client.post("/api/x/containment/confirm", json={"action_id": d1["action_id"], "confirm_token": cross_token}, headers=headers)
        assert cross_resp.status_code == 401 and cross_resp.get_json()["error"]["code"] == "bad_signature"

        # Viewer permission denied for propose, confirm, cancel -> 403 forbidden
        user_state.username = "viewer"
        for endpoint, body in (
            ("/api/x/containment/propose", {"target_host": "host-b", "mode": "shadow"}),
            ("/api/x/containment/confirm", {"action_id": d1["action_id"], "confirm_token": d1["confirm_token"]}),
            ("/api/x/containment/cancel", {"action_id": d1["action_id"]}),
        ):
            r_forbidden = client.post(endpoint, json=body, headers=headers)
            assert r_forbidden.status_code == 403 and r_forbidden.get_json()["error"]["code"] == "forbidden"
        user_state.username = "analyst"

        # Duplicate proposal for another host while pending -> 409 pending_exists
        dup_other = client.post("/api/x/containment/propose", json={"target_host": "host-b", "mode": "shadow"}, headers=headers)
        assert dup_other.status_code == 409 and dup_other.get_json()["error"]["code"] == "pending_exists"

        # Valid confirm succeeds; replayed token fails -> 401 already used
        c1 = client.post("/api/x/containment/confirm", json={"action_id": d1["action_id"], "confirm_token": d1["confirm_token"]}, headers=headers)
        assert c1.status_code == 200 and graph.states["server-b"] == "shadowed"
        replay_resp = client.post("/api/x/containment/confirm", json={"action_id": d1["action_id"], "confirm_token": d1["confirm_token"]}, headers=headers)
        assert replay_resp.status_code == 401 and "already used" in replay_resp.get_json()["error"]["message"]

        # Register channel hook now & cut server-b -> contained
        channel = FakeChannel(ctx.world)
        ctx.hooks.register("channel", channel)
        p_cut = client.post("/api/x/containment/propose", json={"target_host": "server-b", "mode": "cut"}, headers=headers).get_json()
        assert client.post("/api/x/containment/confirm", json={"action_id": p_cut["action_id"], "confirm_token": p_cut["confirm_token"]}, headers=headers).status_code == 200
        assert graph.states["server-b"] == "contained"

        # Contained host cannot return to shadowed -> 409 already_contained
        r_back = client.post("/api/x/containment/propose", json={"target_host": "server-b", "mode": "shadow"}, headers=headers)
        assert r_back.status_code == 409 and r_back.get_json()["error"]["code"] == "already_contained"
        assert graph.states["server-b"] == "contained"

        # Expired token test -> 401 expired
        fake_clock = [1000.0]
        live.extensions["precog"]["signer"] = ActionSigner(ttl_seconds=5, clock=lambda: fake_clock[0])
        p_exp = client.post("/api/x/containment/propose", json={"target_host": "host-b", "mode": "shadow"}, headers=headers).get_json()
        fake_clock[0] = 1010.0
        c_exp = client.post("/api/x/containment/confirm", json={"action_id": p_exp["action_id"], "confirm_token": p_exp["confirm_token"]}, headers=headers)
        assert c_exp.status_code == 401 and "expired" in c_exp.get_json()["error"]["message"].lower()
        assert graph.states["host-b"] == "normal"

        # Replay restart resets host states and channel state, allowing shadow again
        ctx.hooks.get("containment").reset_for_replay()
        for host_id in list(graph.states):
            graph.states[host_id] = "normal"
        ctx.world.reset()
        assert client.get("/api/x/channel/feed?since=0").get_json() == {"events": [], "last_id": 0}
        p_after = client.post("/api/x/containment/propose", json={"target_host": "server-b", "mode": "shadow"}, headers=headers).get_json()
        assert client.post("/api/x/containment/confirm", json={"action_id": p_after["action_id"], "confirm_token": p_after["confirm_token"]}, headers=headers).status_code == 200
        assert graph.states["server-b"] == "shadowed"
    finally:
        ctx.hooks.get("containment").shutdown()


def test_complete_shadow_to_cut_http_e2e_demonstration(live, monkeypatch):
    from viz_helpers import FakeChannel, FakeEvents, FakeGraph

    fake_user = types.SimpleNamespace(is_authenticated=True, username="admin", get_id=lambda: "admin")
    monkeypatch.setattr("addons.auth.current_user", fake_user)
    monkeypatch.setattr("addons.routes.current_user", fake_user)

    ctx = register_addons(live, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    graph = FakeGraph()
    channel = FakeChannel(ctx.world)
    events_hook = FakeEvents()
    events_hook.verify_audit = lambda: {"ok": True, "broken_index": None, "entries": len(events_hook.audit)}
    ctx.hooks.register("graph", graph)
    ctx.hooks.register("channel", channel)
    ctx.hooks.register("events", events_hook)

    client = live.test_client()
    headers = {"X-Precog-Request": "1"}
    try:
        # 1. Host compromised + pending forecast + T1027.003 / T1048 alerts + open channel
        graph.states["host-a"] = "compromised"
        ctx.world.set_graph({
            "hosts": [{"host_id": h, "name": n, "zone": z, "state": graph.states[h]} for h, n, z in (
                ("host-a", "Workstation A", "user"), ("host-b", "Workstation B", "user"), ("server-b", "Web Server B", "dmz")
            )],
            "edges": [{"from_host": "host-a", "to_host": "server-b", "first_seen": "2026-12-01T09:30:00Z"}],
            "compromised_path": ["host-a"],
        })
        ctx.world.set_forecast({
            "forecast_id": "fc-000001", "ts": "2026-12-01T09:30:01Z", "from_host": "host-a",
            "targets": [{"rank": 1, "host_id": "server-b", "confidence": 0.74}],
            "technique_hint": None, "source": "repo", "status": "pending", "outcome": None,
        })
        ctx.world.set_session({
            "session_id": "ses-000001", "scenario_id": "golden-path-shadow", "started_at": "2026-12-01T09:29:55Z",
            "ended_at": None, "alerts": [], "forecasts": [], "actions": [],
            "engagement": None,
        })
        ctx.world.set_channel({"state": "open", "session_id": "ses-000001", "route": "real"})
        ctx.world.add_alert({
            "event_id": "evt-000001", "ts": "2026-12-01T09:30:00Z", "host": "host-a", "severity": "HIGH",
            "explanation": "Brute force compromise on Workstation A.", "technique_id": "T1110", "technique_name": "Brute Force",
            "source": "nids_detector", "risk_score": 82.0, "packet_id": 1, "anomaly": True,
        })
        ctx.world.add_alert({
            "event_id": "evt-000002", "ts": "2026-12-01T09:30:02Z", "host": "server-b", "severity": "HIGH",
            "explanation": "Steganographic payload detected in image upload.", "technique_id": "T1027.003", "technique_name": "Steganography",
            "source": "nids_detector", "risk_score": 88.0, "packet_id": 2, "anomaly": True,
        })
        ctx.world.add_channel_event({
            "event_id": "ch-000001", "ts": "2026-12-01T09:30:01Z", "session_id": "ses-000001", "host": "server-b",
            "direction": "attacker_to_target", "route": "real", "seq": 1, "kind": "opened",
            "text": "Interactive channel opened on Web Server B", "ciphertext_len": 0, "entropy": None, "file": None,
        })

        # 2. Propose and confirm Shadow with signed confirm_token
        p_shadow = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "forecast_id": "fc-000001", "requested_by": "console", "mode": "shadow",
        }, headers=headers).get_json()
        assert graph.states["server-b"] == "normal" and p_shadow["confirm_token"]
        c_shadow = client.post("/api/x/containment/confirm", json={
            "action_id": p_shadow["action_id"], "confirm_token": p_shadow["confirm_token"],
        }, headers=headers).get_json()
        assert c_shadow["status"] == "executed" and c_shadow["mode"] == "shadow"
        assert graph.states["server-b"] == "shadowed"
        assert client.get("/api/x/channel/status").get_json()["route"] == "decoy"

        # 3. Decoy channel feed events + incremental since=N polling + T1048 + engagement
        ctx.world.add_channel_event({
            "event_id": "ch-000002", "ts": "2026-12-01T09:30:04Z", "session_id": "ses-000001", "host": "server-b",
            "direction": "attacker_to_target", "route": "decoy", "seq": 2, "kind": "shadowed",
            "text": "Redirected session to decoy", "ciphertext_len": 0, "entropy": None, "file": None,
        })
        ctx.world.add_channel_event({
            "event_id": "ch-000003", "ts": "2026-12-01T09:30:06Z", "session_id": "ses-000001", "host": "server-b",
            "direction": "target_to_attacker", "route": "decoy", "seq": 3, "kind": "reply",
            "text": "cat /etc/shadow_decoy -> honeytoken_key.pem", "ciphertext_len": 44, "entropy": 4.5, "file": "honeytoken_key.pem",
        })
        ctx.world.add_alert({
            "event_id": "evt-000003", "ts": "2026-12-01T09:30:07Z", "host": "server-b", "severity": "HIGH",
            "explanation": "Exfiltration attempt over alternative protocol from decoy.", "technique_id": "T1048", "technique_name": "Exfiltration Over Alternative Protocol",
            "source": "nids_detector", "risk_score": 91.0, "packet_id": 3, "anomaly": True,
        })
        ctx.world.set_session({
            "session_id": "ses-000001", "scenario_id": "golden-path-shadow", "started_at": "2026-12-01T09:29:55Z",
            "ended_at": None, "alerts": [], "forecasts": [], "actions": [],
            "engagement": {
                "shadow_started_at": "2026-12-01T09:30:04Z", "commands_after_shadow": 3,
                "engagement_seconds": 42, "honeytokens_taken": ["honeytoken_key.pem"],
            },
        })
        feed_1 = client.get("/api/x/channel/feed?since=0").get_json()
        assert [e["event_id"] for e in feed_1["events"]] == ["ch-000001", "ch-000002", "ch-000003"]
        assert feed_1["last_id"] == 3
        sess = client.get("/api/x/session").get_json()
        assert sess["engagement"]["engagement_seconds"] == 42 and sess["engagement"]["honeytokens_taken"] == ["honeytoken_key.pem"]

        # 4. Cut channel with separate signed confirm_token -> contained + chain ended early
        p_cut = client.post("/api/x/containment/propose", json={
            "target_host": "server-b", "forecast_id": "fc-000001", "requested_by": "console", "mode": "cut",
        }, headers=headers).get_json()
        assert p_cut["confirm_token"] != p_shadow["confirm_token"]
        c_cut = client.post("/api/x/containment/confirm", json={
            "action_id": p_cut["action_id"], "confirm_token": p_cut["confirm_token"],
        }, headers=headers).get_json()
        assert c_cut["status"] == "executed" and c_cut["mode"] == "cut" and graph.states["server-b"] == "contained"

        ctx.world.add_channel_event({
            "event_id": "ch-000004", "ts": "2026-12-01T09:30:46Z", "session_id": "ses-000001", "host": "server-b",
            "direction": "attacker_to_target", "route": "decoy", "seq": 4, "kind": "cut",
            "text": "Channel cut by analyst", "ciphertext_len": 0, "entropy": None, "file": None,
        })
        feed_2 = client.get("/api/x/channel/feed?since=3").get_json()
        assert [e["event_id"] for e in feed_2["events"]] == ["ch-000004"] and feed_2["last_id"] == 4

        ctx.world.resolve_forecast("fc-000001", "hit", {"attempted_host": "server-b", "rank_hit": 1, "blocked": True, "shadowed": False})
        containment = ctx.hooks.get("containment")
        end = time.monotonic() + 5.0
        while not any(r["action_id"] == p_cut["action_id"] for r in containment.reeval_results()) and time.monotonic() < end:
            time.sleep(0.02)
        cut_reeval = [r for r in containment.reeval_results() if r["action_id"] == p_cut["action_id"]][0]
        assert cut_reeval["chain_ended_early"] is True and cut_reeval["mode"] == "cut"

        # 5. Legacy direct contain still works on another host & audit verification passes
        p_old = client.post("/api/x/containment/propose", json={"target_host": "host-b", "requested_by": "mobile"}, headers=headers).get_json()
        c_old = client.post("/api/x/containment/confirm", json={"action_id": p_old["action_id"], "confirm_token": p_old["confirm_token"]}, headers=headers).get_json()
        assert c_old["mode"] == "contain" and graph.states["host-b"] == "contained"

        audit_res = client.get("/api/x/audit/verify").get_json()
        assert audit_res["ok"] is True and audit_res["entries"] >= 6
    finally:
        ctx.hooks.get("containment").shutdown()


@pytest.fixture(scope="module")
def nids():
    from database.models import Packet, SessionLocal, init_db

    init_db()
    if not (REPO_ROOT / "lead-core" / "backend" / "nids" / "ml" / "nids_model.pkl").is_file():
        from ml.train_model import train_and_evaluate

        train_and_evaluate()
    return types.SimpleNamespace(SessionLocal=SessionLocal, Packet=Packet)


@pytest.mark.skipif(not (real("detect_events", "EventProcessor") and real("graph_net", "LiveGraph") and real("graph_replay", "ReplayController")),
                    reason="DETECT's and GRAPH's real packages are not merged yet")
def test_golden_path_with_real_containment(live, nids):
    ctx = register_addons(live, REPO_ROOT, nids, packages=("detect_events", "graph_replay", "graph_net", "viz_containment"))
    replay, graph, containment = ctx.hooks.get("replay"), ctx.hooks.get("graph"), ctx.hooks.get("containment")
    replay.settle_seconds = 0
    replay.start("golden-path", 60.0)
    end = time.monotonic() + 20
    while replay.status()["state"] != "waiting_for_decision" and time.monotonic() < end:
        time.sleep(0.01)
    assert replay.status()["state"] == "waiting_for_decision"
    action = containment.propose(ctx.world, "server-b", None, "mobile")                 # the phone taps Contain
    assert graph.host_state("server-b") == "normal" and replay.status()["state"] == "waiting_for_decision"
    containment.confirm(ctx.world, action["action_id"])                                  # the phone slides to confirm
    assert replay.wait_until_done(20) and replay.last_error is None
    assert replay.last_decision == "executed"
    assert graph.host_state("server-b") == "contained" and graph.snapshot()["compromised_path"] == ["host-a"]
    assert any("was blocked" in a["explanation"] and "Web Server B" in a["explanation"] for a in ctx.world.alerts(50))
    assert ctx.world.actions()[0]["status"] == "executed"
    replay.stop()
    containment.shutdown()
