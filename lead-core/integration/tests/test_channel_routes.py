"""Authenticated channel status and bounded event-feed routes."""


def channel_event(number):
    return {
        "event_id": "ch-%06d" % number,
        "ts": "2026-12-01T09:30:00Z",
        "session_id": "ses-000001",
        "host": "server-b",
        "direction": "attacker_to_target",
        "route": "decoy",
        "seq": number,
        "kind": "command",
        "text": "uname -a",
        "ciphertext_len": 24,
        "entropy": 4.2,
        "file": None,
    }


def test_feed_filters_since_and_rejects_non_whole_numbers(logged_in, world):
    for number in range(1, 4):
        world.add_channel_event(channel_event(number))
    reply = logged_in.get("/api/x/channel/feed?since=1")
    assert reply.status_code == 200
    assert [event["event_id"] for event in reply.get_json()["events"]] == ["ch-000002", "ch-000003"]
    assert reply.get_json()["last_id"] == 3
    assert logged_in.get("/api/x/channel/feed?since=1.5").status_code == 400


def test_feed_is_bounded_to_the_last_200_events(logged_in, world):
    for number in range(1, 206):
        world.add_channel_event(channel_event(number))
    result = logged_in.get("/api/x/channel/feed").get_json()
    assert len(result["events"]) == 200
    assert result["events"][0]["event_id"] == "ch-000006"
    assert result["events"][-1]["event_id"] == "ch-000205"
    assert result["last_id"] == 205


def test_status_includes_world_channel_and_hook_telemetry(logged_in, hooks, world):
    class Channel:
        def telemetry(self):
            return {"events": 7}

    hooks.register("channel", Channel())
    world.set_channel({"state": "shadowed", "session_id": "ses-000001", "route": "decoy"})
    result = logged_in.get("/api/x/channel/status").get_json()
    assert result == {
        "state": "shadowed", "session_id": "ses-000001", "route": "decoy", "telemetry": {"events": 7},
    }


def test_channel_routes_require_login(client):
    assert client.get("/api/x/channel/feed").status_code == 401
    assert client.get("/api/x/channel/status").status_code == 401


def test_decoy_stego_exfil_reaches_detect_and_audit(logged_in, ctx, world, tmp_path):
    channel = ctx["hooks"].require("channel")
    events = ctx["hooks"].require("events")
    original_audit_path = events.audit.path
    events.audit.path = tmp_path / "audit.jsonl"
    events.audit.clear()
    channel.open_session("server-b", "ses-channel-detect")
    try:
        channel.shadow("server-b")
        reply = channel.send("download org-chart.png")
        assert reply["file"] == "org-chart.png" and reply["data"]
        alerts = [item for item in world.alerts() if item["technique_id"] == "T1027.003"]
        assert len(alerts) == 1
        assert alerts[0]["host"] == "server-b"

        binary_reply = channel.send("download telemetry.bin")
        assert binary_reply["file"] == "telemetry.bin" and binary_reply["data"]
        t1048_alerts = [item for item in world.alerts() if item["technique_id"] == "T1048"]
        assert len(t1048_alerts) == 1
        assert t1048_alerts[0]["source"] == "nids_detector"
        assert "Shannon entropy=8.0000 bits/byte" in t1048_alerts[0]["explanation"]

        verified = logged_in.get("/api/x/audit/verify")
        assert verified.status_code == 200
        assert verified.get_json()["ok"] is True
        assert verified.get_json()["entries"] == 2
    finally:
        if channel.status()["state"] in ("open", "shadowed"):
            channel.cut("server-b")
        events.audit.clear()
        events.audit.path = original_audit_path
