"""The golden-path-shadow scenario and the channel events in the replay controller."""
import json
import time

import pytest

from addons.errors import HookError
from graph_channel import ChannelHook
from graph_channel.honeytoken import HoneytokenSigner
from graph_replay import ScenarioError, check_scenario
from graph_replay.scenario import SCENARIOS_DIR, load_scenario
from detect_events import EventProcessor, TECHNIQUES_FILE, TechniqueTable
from detect_events.hosts import HostMap

FAST = 80.0
SIGNER = HoneytokenSigner(b"s" * 32)


@pytest.fixture()
def crig(rig):
    # Exercise DETECT's real channel payload inspection and alert persistence.
    hosts_file = SCENARIOS_DIR.parents[2] / "contracts" / "data" / "hosts.json"
    rig.events = EventProcessor(HostMap.from_file(hosts_file), TechniqueTable.from_file(TECHNIQUES_FILE), world=rig.world)
    rig.hooks.register("events", rig.events)
    rig.channel = ChannelHook(rig.world, rig.hooks, signer=SIGNER)
    rig.hooks.register("channel", rig.channel)
    rig.log = []

    def decide(host, mode):
        """What LEAD-CORE's signed confirm + VIZ's containment leave behind: an executed action with its mode.
        (The channel hook, not this helper, changes the graph.)"""
        rig.world.upsert_action({"action_id": "act-%06d" % (len(rig.world.actions()) + 1), "target_host": host, "forecast_id": None,
                                 "requested_by": "console", "status": "executed", "proposed_at": "2026-12-01T09:00:00Z",
                                 "confirmed_at": "2026-12-01T09:00:01Z", "result": None, "mode": mode})

    rig.decide = decide
    yield rig
    rig.channel.reset()


def wait_for_decision(rig, position, timeout=10):
    """Wait until the replay waits for a decision at this event position (so a decision is never resolved early)."""
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        status = rig.controller.status()
        if status["state"] == "waiting_for_decision" and status["position"] == position:
            return True
        time.sleep(0.005)
    return False


def finish(rig, first="shadow", second="cut"):
    rig.controller.start("golden-path-shadow", FAST)
    assert wait_for_decision(rig, 4)   # events 1-4 done; event 5 (first decoy command) waits for decision 1
    before = (list(rig.controller.channel_results), rig.channel.status(), rig.graph.host_state("server-b"), len(rig.world.channel_events()[0]))
    rig.decide("server-b", first) if first else rig.controller.resume()
    assert wait_for_decision(rig, 9)   # events 1-9 done, including an attempt while shadowed; event 10 waits for decision 2
    middle = (list(rig.controller.channel_results), rig.channel.status(), rig.graph.host_state("server-b"), rig.channel.telemetry())
    rig.decide("server-b", second) if second else rig.controller.resume()
    assert rig.controller.wait_until_done(15)
    return before, middle


# ---------- the scenario file ----------
def test_scenario_passes_validation_and_has_two_decisions(hosts):
    scenario = load_scenario(SCENARIOS_DIR / "golden-path-shadow.json", {h["host_id"] for h in hosts})
    kinds = [e["kind"] for e in scenario["events"]]
    assert kinds[:2] == ["technique", "channel_open"] and kinds.count("channel_command") == 6 and "channel_close" in kinds
    assert not any(event.get("technique_id") == "T1048" for event in scenario["events"])
    assert scenario["events"][7]["command"] == "download telemetry.bin"
    assert [e["seq"] for e in scenario["events"] if e.get("pause_for_decision")] == [5, 10]
    assert [scenario["events"][index]["kind"] for index in (8, 9, 10)] == ["attempt", "channel_close", "attempt"]


def test_library_lists_the_scenario_with_a_decision_point(library):
    item = next(s for s in library.summaries() if s["scenario_id"] == "golden-path-shadow")
    assert item["has_decision_point"] is True and item["events"] == 11


def test_other_scenarios_are_unchanged(library):
    assert len(library.get("golden-path")["events"]) == 5
    assert all(e["kind"] in ("technique", "traffic", "attempt") for e in library.get("golden-path")["events"])


@pytest.mark.parametrize("mutate,message", [
    (lambda s: s["events"].pop(1), "no channel is open"),
    (lambda s: s["events"].insert(2, dict(s["events"][1], seq=99, offset_ms=2500)), "already opened"),
    (lambda s: s["events"].insert(len(s["events"]) - 1, {"seq": 98, "offset_ms": 12000, "kind": "channel_command", "command": "ls"}), "no channel is open"),
])
def test_channel_order_is_checked(hosts, mutate, message):
    data = json.loads((SCENARIOS_DIR / "golden-path-shadow.json").read_text(encoding="utf-8"))
    mutate(data)
    for seq, event in enumerate(data["events"], 1):
        event["seq"] = seq
    with pytest.raises(ScenarioError) as info:
        check_scenario(data, {h["host_id"] for h in hosts})
    assert message in str(info.value)


@pytest.mark.parametrize("event", [
    {"seq": 2, "offset_ms": 1, "kind": "channel_open"},
    {"seq": 2, "offset_ms": 1, "kind": "channel_command"},
    {"seq": 2, "offset_ms": 1, "kind": "channel_command", "command": ""},
    {"seq": 2, "offset_ms": 1, "kind": "channel_close", "extra": 1},
])
def test_schema_rejects_malformed_channel_events(hosts, event):
    data = {"scenario_id": "x", "description": "x", "events": [{"seq": 1, "offset_ms": 0, "kind": "technique", "host": "host-a", "technique_id": "T1046"}, event]}
    with pytest.raises(ScenarioError):
        check_scenario(data, {h["host_id"] for h in hosts})


def test_unknown_host_in_channel_open_is_refused(hosts):
    data = {"scenario_id": "x", "description": "x", "events": [{"seq": 1, "offset_ms": 0, "kind": "channel_open", "host": "ghost"}]}
    with pytest.raises(ScenarioError) as info:
        check_scenario(data, {h["host_id"] for h in hosts})
    assert "ghost" in str(info.value)


# ---------- the replay ----------
def test_scenario_needs_the_channel_hook(rig):
    with pytest.raises(HookError) as info:
        rig.controller.start("golden-path-shadow", FAST)
    assert info.value.status == 501 and "channel" in info.value.message
    assert rig.controller.status()["state"] == "idle"


def test_full_shadow_then_cut_replay(crig):
    rig = crig
    before, middle = finish(rig)
    results = rig.controller.channel_results
    assert rig.controller.last_error is None and rig.controller.status()["state"] == "finished"

    # both analyst decisions were resolved through the existing mechanism, in order
    assert rig.controller.last_decision == "executed" and [a["mode"] for a in rig.world.actions()] == ["shadow", "cut"]

    # real commands happened before Shadow, over the real route; the channel was open and routed real at decision 1
    assert [r["command"] for r in before[0]] == ["whoami", "ls /srv/app"] and all(r["ok"] for r in before[0])
    assert before[1]["state"] == "open" and before[1]["route"] == "real" and before[2] == "normal"

    # Shadow: graph shadowed, same connection, decoy answered the four commands
    assert middle[1]["state"] == "shadowed" and middle[1]["route"] == "decoy" and middle[2] == "shadowed"
    decoy = [r for r in results if r["seq"] in (5, 6, 7, 8)]
    assert [r["command"] for r in decoy] == ["cat db_config.env", "download payroll.png", "download org-chart.png", "download telemetry.bin"] and all(r["ok"] for r in decoy)
    assert "SIMULATED decoy configuration" in decoy[0]["text"]
    assert decoy[3]["file"] == "telemetry.bin"

    # the feed records route 'decoy' for the shadowed traffic and 'real' before it
    feed = rig.world.channel_events()[0]
    commands = [e for e in feed if e["kind"] == "command"]
    assert len(commands) == 6
    assert [e["route"] for e in commands] == ["real", "real", "decoy", "decoy", "decoy", "decoy"]
    assert [e["seq"] for e in commands] == [1, 2, 3, 4, 5, 6]
    assert {e["session_id"] for e in commands} == {"ses-000001"}
    assert [e["kind"] for e in feed if e["kind"] in ("opened", "shadowed", "cut")] == ["opened", "shadowed", "cut"]
    assert {e["file"] for e in feed if e["kind"] == "exfil"} == {"payroll.png", "org-chart.png", "telemetry.bin"}
    assert feed[-1]["kind"] == "cut" and "commands_after_shadow=4" in feed[-1]["text"]
    telemetry = next(e for e in feed if e["kind"] == "exfil" and e["file"] == "telemetry.bin")
    assert telemetry["entropy"] == 8.0
    alerts = rig.world.alerts(50)
    assert any(a["source"] == "nids_detector" and a["technique_id"] == "T1048" and "telemetry.bin" in a["explanation"] for a in alerts)
    assert any(a["source"] == "nids_detector" and a["technique_id"] == "T1027.003" and "org-chart.png" in a["explanation"] for a in alerts)

    # Cut: the real host is contained, channel is cut, and the next attack attempt is blocked
    assert rig.graph.host_state("server-b") == "contained"
    assert rig.world.channel() == {"state": "cut", "session_id": "ses-000001", "route": None}
    assert rig.channel.router().socket_open() is False
    assert rig.precog.calls.count(("attempt", "host-a", "server-b", True)) == 2
    assert ("compromise", "server-b") not in rig.precog.calls
    assert any("redirected to a decoy" in a["explanation"] for a in rig.world.alerts(50))
    assert any("was blocked" in a["explanation"] and "Web Server B" in a["explanation"] for a in rig.world.alerts(50))
    assert rig.graph.snapshot()["edges"] == []  # no edge to the real host was ever recorded


def test_engagement_is_written_to_the_session_record(crig, contracts):
    finish(crig)
    session = crig.world.sessions()[0]
    contracts.validate("session_record", session)
    engagement = session["engagement"]
    assert set(engagement) == {"shadow_started_at", "commands_after_shadow", "engagement_seconds", "honeytokens_taken"}
    assert engagement["commands_after_shadow"] == 4 and engagement["honeytokens_taken"] == ["payroll.png"]
    assert engagement["shadow_started_at"] and engagement["engagement_seconds"] >= 0
    assert session["scenario_id"] == "golden-path-shadow" and session["ended_at"]


def test_other_scenarios_leave_engagement_empty(rig, contracts):
    rig.controller.start("golden-path", FAST)
    assert rig.wait_for("waiting_for_decision")
    rig.contain("server-b")
    assert rig.controller.wait_until_done(10)
    assert rig.world.sessions()[0]["engagement"] is None


def test_without_shadow_the_commands_stay_real_and_the_attempt_succeeds(crig):
    rig = crig
    finish(rig, first=None, second=None)
    commands = [e for e in rig.world.channel_events()[0] if e["kind"] == "command"]
    assert {e["route"] for e in commands} == {"real"}
    assert rig.graph.host_state("server-b") == "compromised"  # nothing was shadowed or cut
    assert rig.world.sessions()[0]["engagement"]["commands_after_shadow"] == 0
    assert rig.world.channel()["state"] == "cut"  # channel_close ended it without containing the host


def test_shadow_without_cut_then_attempt_is_redirected_not_succeeded(crig):
    rig = crig
    finish(rig, first="shadow", second=None)
    assert rig.graph.host_state("server-b") == "shadowed"
    assert rig.graph.snapshot()["edges"] == [] and rig.graph.snapshot()["compromised_path"] == ["host-a"]
    assert any("redirected to a decoy" in a["explanation"] for a in rig.world.alerts(50))
    assert ("compromise", "server-b") not in rig.precog.calls


def test_restart_closes_the_old_channel(crig):
    rig = crig
    rig.controller.start("golden-path-shadow", 1.0)
    end = time.monotonic() + 10
    while rig.channel.status()["state"] != "open" and time.monotonic() < end:
        time.sleep(0.01)
    router = rig.channel.router()
    rig.controller.stop()
    assert rig.channel.status()["state"] == "none" and router.socket_open() is False
