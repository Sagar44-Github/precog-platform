"""Step trace, tamper test and honeytoken trace on the real deception channel (loopback only)."""
import hashlib

import pytest

from addons import channel_inspect


@pytest.fixture()
def live_channel(ctx, tmp_path):
    channel = ctx["hooks"].require("channel")
    events = ctx["hooks"].require("events")
    original_audit_path = events.audit.path
    events.audit.path = tmp_path / "audit.jsonl"
    channel.open_session("server-b", "ses-inspect")
    try:
        yield channel
    finally:
        if channel.status()["state"] in ("open", "shadowed"):
            channel.cut("server-b")
        events.audit.clear()
        events.audit.path = original_audit_path


def events_of(world, kind):
    return [event for event in world.channel_events(0)[0] if event["kind"] == kind and event["session_id"] == "ses-inspect"]


def test_trace_shows_real_nonce_aad_and_fingerprint_never_the_key(logged_in, world, live_channel):
    live_channel.send("ls")
    command = events_of(world, "command")[-1]
    trace = logged_in.get("/api/x/channel/trace/" + command["event_id"]).get_json()
    wire = trace["wire"]
    key = live_channel.router().session_key()
    assert wire["key_fingerprint"] == hashlib.sha256(key).digest()[:8].hex()
    assert key.hex() not in str(trace)
    assert wire["nonce_hex"] == (1).to_bytes(4, "big").hex() + command["seq"].to_bytes(8, "big").hex()
    assert wire["aad"] == "ses-inspect|attacker_to_target|%d" % command["seq"]
    assert wire["plaintext"] == {"type": "command", "text": "ls"}
    assert wire["ciphertext_length"] == command["ciphertext_len"]
    assert [step["step"] for step in trace["steps"]][0] == "Key exchange"


def test_trace_reports_the_real_tap_fields_for_each_event_kind(logged_in, world, live_channel):
    live_channel.send("ls")
    key = live_channel.router().session_key()
    fp = hashlib.sha256(key).digest()[:8].hex()
    command = events_of(world, "command")[-1]
    trace = logged_in.get("/api/x/channel/trace/" + command["event_id"]).get_json()
    tap = trace["tap"]
    assert trace["tap_fields"] == list(channel_inspect.TAP_FIELDS) and trace["tap_missing"] == [] and trace["tap_note"] is None
    from graph_channel import tap as tap_module
    assert tap["cipher_suite"] == tap_module.CIPHER_SUITE == trace["wire"]["cipher_suite"]
    assert tap["nonce_hex"] == trace["wire"]["nonce_hex"] and tap["aad"] == trace["wire"]["aad"]
    assert tap["cipher_preview"] == trace["wire"]["ciphertext_preview_hex"][:48]   # first 24 bytes
    assert tap["ciphertext_length"] == command["ciphertext_len"] == trace["wire"]["ciphertext_length"]
    assert tap["key_fingerprint"] == fp   # read from the session's opened event
    assert tap["route"] == "real"
    opened = events_of(world, "opened")[-1]
    trace = logged_in.get("/api/x/channel/trace/" + opened["event_id"]).get_json()
    assert trace["tap_fields"] == ["cipher_suite", "key_fingerprint"] and trace["tap"]["key_fingerprint"] == fp
    assert trace["tap_missing"] == [] and trace["tap_note"] is None
    assert key.hex() not in str(trace)


def test_trace_marks_a_field_missing_from_an_event_as_null_never_invented(world):
    event = {"event_id": "ch-x", "kind": "command", "session_id": "ses-none", "route": "real", "ciphertext_len": 40}
    tap, expected, missing = channel_inspect.tap_view(world, event)
    assert tap["ciphertext_length"] == 40 and tap["nonce_hex"] is None and tap["key_fingerprint"] is None
    assert missing == ["cipher_suite", "key_fingerprint", "nonce_hex", "aad", "cipher_preview"]


def test_short_payload_gets_length_and_note_not_entropy():
    short = channel_inspect.entropy_view(b"x" * 40)
    assert short["bits_per_byte"] is None and short["length"] == 40
    assert short["max_bits_per_byte"] == pytest.approx(5.3219, abs=1e-3)
    assert "7.8" in short["note"]
    long = channel_inspect.entropy_view(bytes(range(256)) * 4)
    assert long["bits_per_byte"] == 8.0 and long["note"] is None


def test_tamper_flips_one_bit_and_gcm_rejects_it(logged_in, world, live_channel):
    live_channel.send("cat /etc/hostname")
    command = events_of(world, "command")[-1]
    result = logged_in.post("/api/x/channel/tamper", json={"event_id": command["event_id"], "bit": 10}).get_json()
    assert result["original_accepted"] is True
    assert result["tampered_rejected"] is True
    assert result["error"].startswith("AuthenticationError")
    assert result["bits_changed"] == 1
    assert result["diff_map"][1] == 1 and sum(result["diff_map"]) == 1
    bad = logged_in.post("/api/x/channel/tamper", json={"event_id": command["event_id"], "bit": 10 ** 9})
    assert bad.status_code == 400


def test_tamper_without_a_captured_frame_is_409(logged_in, world):
    world.add_channel_event({"event_id": "ch-000901", "ts": "2026-12-01T09:30:00Z", "session_id": "ses-old",
                             "host": "server-b", "direction": "attacker_to_target", "route": "real", "seq": 1,
                             "kind": "command", "text": "ls", "ciphertext_len": 40, "entropy": None, "file": None})
    reply = logged_in.post("/api/x/channel/tamper", json={"event_id": "ch-000901"})
    assert reply.status_code == 409
    trace = logged_in.get("/api/x/channel/trace/ch-000901").get_json()
    assert trace["wire"] is None and trace["wire_note"]


def test_honeytoken_trace_recovers_session_and_verifies_hmac(logged_in, world, live_channel):
    live_channel.shadow("server-b")
    live_channel.send("download payroll.png")
    exfil = events_of(world, "exfil")[-1]
    result = logged_in.post("/api/x/channel/honeytoken/trace", json={"event_id": exfil["event_id"]}).get_json()
    assert result["found"] is True
    assert result["session_id"] == "ses-inspect"
    assert result["hmac_valid"] is True
    metrics = result["metrics"]
    assert metrics["mse"] > 0 and metrics["psnr_db"] > 40 and metrics["ssim"] > 0.9
    assert "p_value" in metrics["chi_square_stego"]


def test_honeytoken_trace_rejects_a_changed_tag(ctx):
    from graph_channel import honeytoken, lsb
    signer = honeytoken.HoneytokenSigner(b"k" * 32)
    tag = bytearray(signer.make_tag("ses-inspect"))
    tag[-1] ^= 1
    png = lsb.embed(honeytoken.cover_image("payroll.png"), bytes(tag))
    result = channel_inspect.honeytoken_trace(png, "payroll.png", signer)
    assert result["found"] is True and result["hmac_valid"] is False and result["reason"]


def test_inspect_routes_require_login(client):
    assert client.get("/api/x/channel/trace/ch-000001").status_code == 401
    assert client.post("/api/x/channel/tamper", json={"event_id": "ch-000001"}).status_code == 401


def test_shadowed_host_cannot_be_contained_directly(logged_in, world, live_channel):
    live_channel.shadow("server-b")
    reply = logged_in.post("/api/x/containment/propose", json={"target_host": "server-b", "mode": "contain"})
    assert reply.status_code == 409
    assert reply.get_json()["error"]["code"] == "shadowed"


def test_channel_feed_since_agrees_with_state(logged_in, world, live_channel):
    def state_channel():
        return logged_in.get("/api/x/state").get_json()["channel"]

    first = logged_in.get("/api/x/channel/feed?since=0").get_json()
    assert state_channel()["session_id"] == first["events"][-1]["session_id"] == "ses-inspect"
    assert state_channel()["state"] == "open" and state_channel()["route"] == first["events"][-1]["route"] == "real"
    mark = first["last_id"]
    live_channel.shadow("server-b")
    live_channel.send("ls")
    tail = logged_in.get("/api/x/channel/feed?since=%d" % mark).get_json()
    assert [int(e["event_id"][-6:]) for e in tail["events"]] == list(range(mark + 1, tail["last_id"] + 1))
    assert all(int(e["event_id"][-6:]) > mark for e in tail["events"])
    channel = state_channel()
    assert channel["state"] == "shadowed" and channel["route"] == "decoy"
    assert any(e["kind"] == "shadowed" for e in tail["events"])
    assert tail["events"][-1]["route"] == channel["route"]
    live_channel.cut("server-b")
    after = logged_in.get("/api/x/channel/feed?since=%d" % tail["last_id"]).get_json()
    assert after["events"][-1]["kind"] == "cut"
    assert state_channel()["state"] == "cut"
    assert logged_in.get("/api/x/channel/feed?since=%d" % after["last_id"]).get_json()["events"] == []
