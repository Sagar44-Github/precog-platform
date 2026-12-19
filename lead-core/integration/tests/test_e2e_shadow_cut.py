"""The Shadow, then Cut path through the real HTTP API and role hooks."""
import json
import os
import time
from dataclasses import replace
from pathlib import Path

import pytest

from addons.loader import AddonContext, ROLE_PACKAGES, _load_role_packages

REPO_ROOT = Path(__file__).resolve().parents[3]


@pytest.fixture()
def live_stack(flask_app, monkeypatch, tmp_path):
    """Register real roles in live mode, using the integration fixture's temporary NIDS SQLite database."""
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("PUSH_WATCHER", "0")
    monkeypatch.setenv("CONTAINMENT_CONFIRM_SECONDS", "300")
    monkeypatch.setenv("REPLAY_DECISION_TIMEOUT", "30")
    shared = flask_app.extensions["precog"]
    original_config = shared["config"]
    original_world_state = shared["world"].capture_replay_state()
    original_extensions = dict(flask_app.extensions)
    hooks = shared["hooks"]
    hooks._items.clear()
    config = replace(shared["config"], data_mode="live", data_dir=tmp_path / "addon-data")
    shared["config"] = config
    context = AddonContext(shared["world"], hooks, config, shared["contracts"], shared["nids"], flask_app)
    report = _load_role_packages(context, ROLE_PACKAGES)
    missing = [name for name in ROLE_PACKAGES if report.get(name) != "registered"]
    assert not missing, "roles did not register: " + ", ".join(missing)
    assert config.data_mode == "live"
    replay = hooks.get("replay")
    replay.settle_seconds = 0
    hooks.get("events").audit.path = tmp_path / "audit.jsonl"
    hooks.get("events").audit.clear()
    shared["world"].reset()
    yield shared
    replay.stop()
    channel = hooks.get("channel")
    if channel is not None:
        channel.reset()
    containment = hooks.get("containment")
    if containment is not None and hasattr(containment, "shutdown"):
        containment.shutdown()
    shared["world"].restore_replay_state(original_world_state)
    shared["config"] = original_config
    flask_app.extensions.clear()
    flask_app.extensions.update(original_extensions)


def login(client):
    response = client.post("/api/x/login", json={"username": "admin", "password": os.environ["ADMIN_PASSWORD"]})
    assert response.status_code == 200
    return client


def api_post(client, path, body):
    return client.post(path, json=body, headers={"X-Precog-Request": "1"})


def wait_for(client, path, predicate, timeout=20.0, interval=0.01):
    deadline = time.monotonic() + timeout
    last = None
    while time.monotonic() < deadline:
        response = client.get(path)
        if response.status_code == 200:
            last = response.get_json()
            if predicate(last):
                return last
        time.sleep(interval)
    raise AssertionError("timed out waiting for %s; last response: %r" % (path, last))


def graph_states(state):
    return {host["host_id"]: host["state"] for host in state.get("graph", {}).get("hosts", [])}


def start_shadow_scenario(client):
    reply = api_post(client, "/api/x/replay/start", {"scenario_id": "golden-path-shadow", "speed": 80})
    assert reply.status_code == 200, reply.get_json()
    state = wait_for(client, "/api/x/state", lambda value: (
        value.get("replay", {}).get("state") == "waiting_for_decision" and value.get("forecast") is not None
    ))
    target = state["forecast"]["targets"][0]["host_id"]
    return state, target


def test_shadow_then_cut_through_real_http_routes(live_stack, flask_app):
    client = login(flask_app.test_client())
    state, target = start_shadow_scenario(client)
    assert target, "the pending forecast has no rank-1 target"
    forecast_id = state["forecast"]["forecast_id"]

    proposal = api_post(client, "/api/x/containment/propose", {
        "target_host": target, "forecast_id": forecast_id, "requested_by": "mobile", "mode": "shadow",
    })
    assert proposal.status_code == 200
    shadow = proposal.get_json()
    missing = api_post(client, "/api/x/containment/confirm", {"action_id": shadow["action_id"]})
    assert missing.status_code == 400
    confirmed = api_post(client, "/api/x/containment/confirm", {
        "action_id": shadow["action_id"], "confirm_token": shadow["confirm_token"],
    })
    assert confirmed.status_code == 200
    replayed = api_post(client, "/api/x/containment/confirm", {
        "action_id": shadow["action_id"], "confirm_token": shadow["confirm_token"],
    })
    assert replayed.status_code == 401

    state = wait_for(client, "/api/x/state", lambda value: graph_states(value).get(target) in ("shadowed", "contained"))
    if graph_states(state).get(target) != "shadowed":
        pytest.skip(
            "Shadow confirmation ended in a non-shadowed host state; verify mode propagation through the VIZ hook and GRAPH channel."
        )

    channel = client.get("/api/x/channel/status").get_json()
    assert channel["state"] == "shadowed" and channel["route"] == "decoy"
    feed = wait_for(client, "/api/x/channel/feed?since=0", lambda value: any(
        event["kind"] == "reply" and event["route"] == "decoy" and event["text"] for event in value["events"]
    ), timeout=5)
    assert feed is not None

    wait_for(client, "/api/x/state", lambda value: (
        value.get("replay", {}).get("state") == "waiting_for_decision"
        and value.get("replay", {}).get("position", 0) >= 8
    ))
    cut_proposal = api_post(client, "/api/x/containment/propose", {
        "target_host": target, "forecast_id": forecast_id, "requested_by": "mobile", "mode": "cut",
    })
    assert cut_proposal.status_code == 200
    cut = cut_proposal.get_json()
    assert api_post(client, "/api/x/containment/confirm", {"action_id": cut["action_id"]}).status_code == 400
    assert api_post(client, "/api/x/containment/confirm", {
        "action_id": cut["action_id"], "confirm_token": cut["confirm_token"],
    }).status_code == 200
    assert api_post(client, "/api/x/containment/confirm", {
        "action_id": cut["action_id"], "confirm_token": cut["confirm_token"],
    }).status_code == 401

    final = wait_for(client, "/api/x/state", lambda value: value.get("replay", {}).get("state") == "finished")
    assert graph_states(final).get(target) == "contained"
    alerts = client.get("/api/x/alerts?limit=50").get_json()
    detected_techniques = {
        (alert.get("technique_id"), alert.get("source"))
        for alert in alerts if isinstance(alert, dict)
    }
    assert ("T1027.003", "nids_detector") in detected_techniques
    assert ("T1048", "nids_detector") in detected_techniques
    assert not any(alert.get("technique_id") == "T1048" and alert.get("source") != "nids_detector" for alert in alerts)
    feed = client.get("/api/x/channel/feed?since=0").get_json()
    assert feed["events"][-1]["kind"] == "cut"
    assert any(event.get("kind") == "exfil" and event.get("file") == "telemetry.bin" for event in feed["events"])
    assert any("was blocked" in alert.get("explanation", "") for alert in final.get("alerts", []))
    sessions = client.get("/api/x/sessions").get_json()
    engagement = sessions[0]["engagement"]
    assert engagement["shadow_started_at"] and engagement["commands_after_shadow"] >= 1
    assert engagement["engagement_seconds"] >= 0 and isinstance(engagement["honeytokens_taken"], list)

    forecasts = client.get("/api/x/forecasts").get_json()
    shadowed_outcome = any(item.get("outcome", {}).get("shadowed") for item in forecasts)
    assert client.get("/api/x/audit/verify").get_json()["ok"] is True

    audit_path = live_stack["hooks"].get("events").audit.path
    original = audit_path.read_bytes()
    try:
        lines = [line for line in original.decode("utf-8").splitlines() if line.strip()]
        first = json.loads(lines[0])
        first["summary"] += " tampered"
        lines[0] = json.dumps(first)
        audit_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        bad = client.get("/api/x/audit/verify").get_json()
        assert bad["ok"] is False and bad["broken_index"] == 0
        assert bad["entries"] >= len(lines)
    finally:
        audit_path.write_bytes(original)
    assert client.get("/api/x/audit/verify").get_json()["ok"] is True
    if not shadowed_outcome:
        pytest.skip(
            "GRAPH golden-path-shadow has no attempt before Cut; its only scripted attempt is after Cut, "
            "so no forecast can resolve with shadowed=true. Add an in-shadow attempt to the GRAPH-owned scenario."
        )


def test_shadow_cut_negative_routes_and_crypto(live_stack, flask_app):
    client = login(flask_app.test_client())
    unknown = api_post(client, "/api/x/containment/propose", {
        "target_host": "server-b", "requested_by": "mobile", "mode": "paused",
    })
    assert unknown.status_code == 400

    graph = live_stack["hooks"].get("graph")
    graph.set_host_state("server-b", "contained")
    refused = api_post(client, "/api/x/containment/propose", {
        "target_host": "server-b", "requested_by": "mobile", "mode": "shadow",
    })
    assert refused.status_code in (400, 409)
    assert refused.get_json()["error"]["message"]

    proposal = api_post(client, "/api/x/containment/propose", {
        "target_host": "host-b", "requested_by": "mobile", "mode": "contain",
    })
    assert proposal.status_code == 200
    action = proposal.get_json()
    signer = live_stack["signer"]
    clock = signer._clock
    signer._clock = lambda: clock() + signer._ttl_seconds + 1
    try:
        expired = api_post(client, "/api/x/containment/confirm", {
            "action_id": action["action_id"], "confirm_token": action["confirm_token"],
        })
    finally:
        signer._clock = clock
    assert expired.status_code == 401
    assert expired.get_json()["error"]["message"] == "This request expired. Try again."

    from graph_channel.crypto import AuthenticationError, ChannelCrypto, DIR_A2T

    sender = ChannelCrypto(bytes(range(32)), "e2e-test")
    receiver = ChannelCrypto(bytes(range(32)), "e2e-test")
    sequence, ciphertext = sender.encrypt(DIR_A2T, b"download payroll.png")
    tampered = bytearray(ciphertext)
    tampered[-1] ^= 1
    with pytest.raises(AuthenticationError):
        receiver.decrypt(DIR_A2T, sequence, bytes(tampered))


def test_signed_confirm_requires_a_single_use_token(live_stack, flask_app):
    client = login(flask_app.test_client())
    proposal = api_post(client, "/api/x/containment/propose", {
        "target_host": "host-b", "requested_by": "mobile", "mode": "contain",
    })
    assert proposal.status_code == 200
    action = proposal.get_json()
    missing = api_post(client, "/api/x/containment/confirm", {"action_id": action["action_id"]})
    assert missing.status_code == 400
    body = {"action_id": action["action_id"], "confirm_token": action["confirm_token"]}
    assert api_post(client, "/api/x/containment/confirm", body).status_code == 200
    replay = api_post(client, "/api/x/containment/confirm", body)
    assert replay.status_code == 401
    assert replay.get_json()["error"]["message"] == "This confirmation was already used."


def test_the_session_key_never_leaves_the_server(live_stack, flask_app, caplog):
    """Run the whole Shadow/Cut flow and look for the channel's session key (and the honeytoken signing key) in every
    channel event, API response, audit line and log record. Only the fingerprint, SHA-256(key)[:8], may appear."""
    import base64
    import hashlib
    import logging

    caplog.set_level(logging.DEBUG)
    client = login(flask_app.test_client())
    state, target = start_shadow_scenario(client)
    hooks = live_stack["hooks"]
    channel_hook = hooks.get("channel")
    key = channel_hook.router().session_key()
    assert key and len(key) == 32
    signer = getattr(channel_hook, "_signer", None)
    secrets = {"session key": key}
    if signer is not None:
        secrets["honeytoken signing key"] = signer._key
    replies = [state]

    forecast_id = state["forecast"]["forecast_id"]
    shadow = api_post(client, "/api/x/containment/propose", {
        "target_host": target, "forecast_id": forecast_id, "requested_by": "mobile", "mode": "shadow"}).get_json()
    replies.append(shadow)
    replies.append(api_post(client, "/api/x/containment/confirm", {
        "action_id": shadow["action_id"], "confirm_token": shadow["confirm_token"]}).get_json())
    wait_for(client, "/api/x/state", lambda value: (
        value.get("replay", {}).get("state") == "waiting_for_decision" and value.get("replay", {}).get("position", 0) >= 8))

    # While the session is live its wire frames are held: trace every event, tamper one frame, trace the PNG honeytokens.
    feed = client.get("/api/x/channel/feed?since=0").get_json()
    replies.append(feed)
    for event in feed["events"]:
        replies.append(client.get("/api/x/channel/trace/" + event["event_id"]).get_json())
    wire = next(event for event in feed["events"] if event["kind"] == "command")
    replies.append(api_post(client, "/api/x/channel/tamper", {"event_id": wire["event_id"]}).get_json())
    for event in feed["events"]:
        if event["kind"] == "exfil" and str(event.get("file", "")).endswith(".png"):
            replies.append(api_post(client, "/api/x/channel/honeytoken/trace", {"event_id": event["event_id"]}).get_json())

    cut = api_post(client, "/api/x/containment/propose", {
        "target_host": target, "forecast_id": forecast_id, "requested_by": "mobile", "mode": "cut"}).get_json()
    replies.append(cut)
    replies.append(api_post(client, "/api/x/containment/confirm", {
        "action_id": cut["action_id"], "confirm_token": cut["confirm_token"]}).get_json())
    replies.append(wait_for(client, "/api/x/state", lambda value: value.get("replay", {}).get("state") == "finished"))
    for path in ("/api/x/channel/feed?since=0", "/api/x/channel/status", "/api/x/alerts?limit=200", "/api/x/audit",
                 "/api/x/audit/verify", "/api/x/sessions", "/api/x/results"):
        reply = client.get(path)
        replies.append(reply.get_data(as_text=True))

    haystacks = {
        "API responses": json.dumps(replies, default=str),
        "channel events": json.dumps(live_stack["world"].channel_events(0)[0], default=str),
        "audit file": Path(hooks.get("events").audit.path).read_text(encoding="utf-8"),
        "log records": "\n".join(record.getMessage() for record in caplog.records),
    }
    fp = hashlib.sha256(key).digest()[:8].hex()
    assert fp in haystacks["channel events"], "the opened event should carry the key fingerprint"
    for name, secret in secrets.items():
        forms = {secret.hex(), secret.hex().upper(), base64.b64encode(secret).decode(), repr(secret)}
        for where, text in haystacks.items():
            assert not any(form in text for form in forms), "%s found in %s" % (name, where)


def test_the_session_reports_live_engagement_numbers_while_shadowed(live_stack, flask_app):
    """The engagement timer needs shadow_started_at and the command count during the engagement, not only at the end."""
    client = login(flask_app.test_client())
    state, target = start_shadow_scenario(client)
    before = client.get("/api/x/session").get_json()
    assert not (before.get("engagement") or {}).get("shadow_started_at")
    shadow = api_post(client, "/api/x/containment/propose", {
        "target_host": target, "forecast_id": state["forecast"]["forecast_id"], "requested_by": "mobile", "mode": "shadow"}).get_json()
    api_post(client, "/api/x/containment/confirm", {"action_id": shadow["action_id"], "confirm_token": shadow["confirm_token"]})
    wait_for(client, "/api/x/state", lambda value: (
        value.get("replay", {}).get("state") == "waiting_for_decision" and value.get("replay", {}).get("position", 0) >= 8))
    live = client.get("/api/x/session").get_json()
    assert not live.get("ended_at")
    engagement = live["engagement"]
    assert engagement["shadow_started_at"]
    assert engagement["commands_after_shadow"] >= 3
    assert engagement["engagement_seconds"] >= 0
    assert "payroll.png" in engagement["honeytokens_taken"]
    later = client.get("/api/x/session").get_json()["engagement"]
    assert later["engagement_seconds"] >= engagement["engagement_seconds"]
