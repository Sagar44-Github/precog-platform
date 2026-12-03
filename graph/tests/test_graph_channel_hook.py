"""The channel hook end to end: graph state, world state, tap events, telemetry (graph_channel)."""
import pytest

import graph_channel
from addons.errors import HookError
from addons.hooks import Hooks
from graph_channel import ChannelClosed, ChannelHook, lsb
from graph_channel.honeytoken import HoneytokenSigner
from graph_channel.tap import shannon_entropy
from graph_channel.telemetry import Telemetry

SID = "ses-000001"


@pytest.fixture()
def chan(world, graph):
    hooks = Hooks()
    hooks.register("graph", graph)
    hook = ChannelHook(world, hooks, signer=HoneytokenSigner(b"c" * 32))
    hooks.register("channel", hook)
    graph.mark_compromised("server-b")
    yield hook
    hook.reset()


def events(world):
    return world.channel_events()[0]


def test_register_adds_the_channel_hook(world, graph):
    import types
    hooks = Hooks()
    graph_channel.register(types.SimpleNamespace(world=world, hooks=hooks))
    assert hooks.has("channel")


def test_open_session_publishes_state_and_an_opened_event(chan, world):
    info = chan.open_session("server-b", SID)
    assert info["session_id"] == SID and info["address"][0] == "127.0.0.1"
    assert world.channel() == {"state": "open", "session_id": SID, "route": "real"}
    first = events(world)[0]
    assert first["kind"] == "opened" and first["route"] == "real" and first["event_id"] == "ch-000001"


def test_commands_before_shadow_use_the_real_route_and_are_recorded(chan, world):
    chan.open_session("server-b", SID)
    assert "q3-report.txt" in chan.send("ls /srv/share")["text"]
    recorded = [e for e in events(world) if e["kind"] in ("command", "reply")]
    assert [(e["direction"], e["route"], e["kind"], e["seq"]) for e in recorded] == [
        ("attacker_to_target", "real", "command", 1), ("target_to_attacker", "real", "reply", 1)]
    assert recorded[0]["text"] == "ls /srv/share" and recorded[1]["ciphertext_len"] > 16
    assert all(0 <= e["entropy"] <= 8 for e in recorded)


def test_shadow_sets_graph_world_and_routes_to_the_decoy_over_the_same_socket(chan, world, graph):
    chan.open_session("server-b", SID)
    router = chan.router()
    local = chan._client.sock.getsockname()
    chan.send("ls")
    chan.shadow("server-b")
    assert graph.host_state("server-b") == "shadowed"
    assert world.channel() == {"state": "shadowed", "session_id": SID, "route": "decoy"}
    assert router.mode == "decoy" and router.socket_open() and chan._client.sock.getsockname() == local
    assert "payroll.png" in chan.send("ls /srv/share/hr")["text"]
    after = [e for e in events(world) if e["route"] == "decoy" and e["kind"] in ("command", "reply")]
    assert after and all(e["route"] == "decoy" for e in after)
    assert any(e["kind"] == "shadowed" for e in events(world))


def test_download_of_a_honeytoken_image_is_an_exfil_event_with_file_and_entropy(chan, world):
    chan.open_session("server-b", SID)
    chan.shadow("server-b")
    reply = chan.send("download payroll.png")
    exfil = [e for e in events(world) if e["kind"] == "exfil"]
    assert len(exfil) == 1 and exfil[0]["file"] == "payroll.png" and exfil[0]["route"] == "decoy"
    assert exfil[0]["entropy"] == pytest.approx(shannon_entropy(reply["data"]), abs=1e-6) and exfil[0]["entropy"] > 4
    assert chan.telemetry()["honeytokens_taken"] == ["payroll.png"]


def test_steganographic_image_can_be_found_with_lsb(chan):
    chan.open_session("server-b", SID)
    chan.shadow("server-b")
    data = chan.send("download org-chart.png")["data"]
    assert lsb.extract(data).startswith(b"SIMULATED-EXFIL")


def test_exfil_payload_is_forwarded_to_the_events_hook(chan, world):
    class EventSpy:
        def __init__(self):
            self.calls = []

        def process_channel_event(self, event, payload=None):
            self.calls.append((event, payload))

    spy = EventSpy()
    chan.hooks.register("events", spy)
    chan.open_session("server-b", SID)
    chan.shadow("server-b")
    reply = chan.send("download org-chart.png")

    exfil = [(event, payload) for event, payload in spy.calls if event["kind"] == "exfil"]
    assert len(exfil) == 1
    assert exfil[0][0]["file"] == "org-chart.png"
    assert exfil[0][1] == reply["data"]
    assert exfil[0][0] in events(world)


def test_cut_closes_socket_contains_host_and_writes_final_event(chan, world, graph):
    chan.open_session("server-b", SID)
    chan.shadow("server-b")
    for command in ("ls /srv/share/hr", "cat readme.txt", "download payroll.png"):
        chan.send(command)
    chan.cut("server-b")
    assert graph.host_state("server-b") == "contained"
    assert world.channel() == {"state": "cut", "session_id": SID, "route": None}
    router = chan.router()
    assert router.socket_open() is False and router.decoy.active is False
    final = events(world)[-1]
    assert final["kind"] == "cut" and final["route"] == "decoy"
    assert "commands_after_shadow=3" in final["text"] and "payroll.png" in final["text"]
    with pytest.raises(ChannelClosed) as info:
        chan.send("ls")
    assert isinstance(info.value.__cause__, ConnectionResetError)
    assert chan.status()["state"] == "cut" and chan.status()["route"] is None


def test_next_attack_attempt_after_cut_is_blocked(chan, graph):
    graph.mark_compromised("host-a")
    chan.open_session("server-b", SID)
    chan.shadow("server-b")
    assert graph.attempt("host-a", "server-b")["result"] == "shadowed"
    chan.cut("server-b")
    assert graph.attempt("host-a", "server-b")["result"] == "blocked"


def test_telemetry_totals(chan):
    assert chan.telemetry() == {"shadow_started_at": None, "commands_after_shadow": 0, "engagement_seconds": 0.0, "honeytokens_taken": []}
    chan.open_session("server-b", SID)
    chan.send("ls")
    chan.send("ls /srv/share")
    assert chan.telemetry()["commands_after_shadow"] == 0  # commands before Shadow do not count
    chan.shadow("server-b")
    for command in ("ls /srv/share/hr", "download payroll.png", "download payroll.png", "download notes.txt"):
        chan.send(command)
    chan.cut("server-b")
    totals = chan.telemetry()
    assert set(totals) == {"shadow_started_at", "commands_after_shadow", "engagement_seconds", "honeytokens_taken"}
    assert totals["commands_after_shadow"] == 4 and totals["honeytokens_taken"] == ["payroll.png"]
    assert totals["shadow_started_at"] and totals["engagement_seconds"] >= 0


def test_telemetry_is_valid_for_the_session_record_contract(chan, world, contracts):
    chan.open_session("server-b", SID)
    chan.shadow("server-b")
    chan.send("ls")
    chan.cut("server-b")
    contracts.validate("session_record", {"session_id": SID, "scenario_id": "x", "started_at": "2026-12-01T09:00:00Z", "ended_at": None,
                                          "forecasts": [], "actions": [], "alerts": [], "engagement": chan.telemetry()})


def test_engagement_timer_stops_at_cut():
    clock = iter([10.0, 14.5, 99.0, 200.0])
    t = Telemetry(clock=lambda: next(clock), now_text=lambda: "2026-12-01T09:00:00Z")
    t.start_shadow()           # 10.0
    t.record_command("real")   # a real-route command is never counted
    t.record_command("decoy")
    t.stop()                   # 14.5
    t.record_command("decoy")  # after the timer stopped
    assert t.snapshot()["engagement_seconds"] == 4.5 and t.snapshot()["commands_after_shadow"] == 1


def test_errors_for_missing_or_wrong_channel(chan):
    with pytest.raises(HookError):
        chan.shadow("server-b")
    with pytest.raises(ChannelClosed):
        chan.send("ls")
    chan.open_session("server-b", SID)
    with pytest.raises(HookError):
        chan.open_session("server-b", SID)
    with pytest.raises(HookError):
        chan.cut("file-server")


def test_shadow_of_an_already_contained_host_is_refused(chan, graph):
    chan.open_session("server-b", SID)
    graph.set_host_state("server-b", "contained")
    with pytest.raises(HookError) as info:
        chan.shadow("server-b")
    assert info.value.code == "cannot_shadow"


def test_tap_counts_frames_it_cannot_authenticate(chan, world):
    chan.open_session("server-b", SID)
    tap = chan._tap
    assert tap.observe("attacker_to_target", "real", 99, b"x" * 40) is None and tap.failures == 1
