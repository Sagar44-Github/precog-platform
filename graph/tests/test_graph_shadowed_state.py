"""The 'shadowed' host state (deception containment) in the live graph: every transition and every attempt result."""
import pytest

from graph_net import STATES


def test_shadowed_is_a_known_state_and_reaches_the_contract(graph, contracts):
    assert STATES == ("normal", "shadowed", "compromised", "contained")
    graph.set_host_state("server-b", "shadowed")
    snapshot = graph.snapshot()
    contracts.validate("graph_snapshot", snapshot)
    assert graph.host_state("server-b") == "shadowed"


# ---------- set_host_state transitions ----------
def test_normal_to_shadowed_is_allowed(graph):
    graph.set_host_state("server-b", "shadowed")
    assert graph.host_state("server-b") == "shadowed"


def test_compromised_to_shadowed_is_allowed_and_keeps_the_path(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("host-a", "shadowed")
    assert graph.host_state("host-a") == "shadowed"
    assert graph.snapshot()["compromised_path"] == ["host-a"]


def test_shadowed_to_contained_is_allowed(graph):
    graph.set_host_state("server-b", "shadowed")
    graph.set_host_state("server-b", "contained")
    assert graph.host_state("server-b") == "contained"


def test_contained_to_shadowed_is_refused_and_changes_nothing(graph, world):
    graph.set_host_state("server-b", "contained")
    before = world.version
    with pytest.raises(ValueError) as info:
        graph.set_host_state("server-b", "shadowed")
    assert "contained" in str(info.value)
    assert graph.host_state("server-b") == "contained" and world.version == before


@pytest.mark.parametrize("start,end", [("normal", "compromised"), ("normal", "contained"), ("compromised", "contained"),
                                       ("contained", "normal"), ("contained", "compromised"), ("shadowed", "normal")])
def test_other_transitions_keep_their_previous_behaviour(graph, start, end):
    graph.set_host_state("server-b", start)
    graph.set_host_state("server-b", end)
    assert graph.host_state("server-b") == end


def test_shadowed_change_reaches_the_world_state(graph, world):
    graph.set_host_state("host-a", "shadowed")
    assert {h["host_id"]: h["state"] for h in world.graph()["hosts"]}["host-a"] == "shadowed"


# ---------- mark_compromised ----------
def test_a_shadowed_host_cannot_be_compromised_again(graph, world):
    graph.set_host_state("server-b", "shadowed")
    before = world.version
    assert graph.mark_compromised("server-b") is False
    assert graph.host_state("server-b") == "shadowed"
    assert graph.snapshot()["compromised_path"] == [] and world.version == before


# ---------- attempt ----------
def test_attempt_against_a_shadowed_host_answers_shadowed(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("server-b", "shadowed")
    assert graph.attempt("host-a", "server-b") == {"result": "shadowed", "from_host": "host-a", "to_host": "server-b"}
    assert graph.host_state("server-b") == "shadowed"


def test_a_shadowed_attempt_records_no_edge_to_the_real_host(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("server-b", "shadowed")
    graph.attempt("host-a", "server-b")
    snapshot = graph.snapshot()
    assert snapshot["edges"] == []
    assert snapshot["compromised_path"] == ["host-a"]


def test_attempt_from_a_shadowed_source_stays_in_the_decoy(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("host-a", "shadowed")
    assert graph.attempt("host-a", "server-b")["result"] == "shadowed"
    assert graph.host_state("server-b") == "normal" and graph.snapshot()["edges"] == []


def test_attempt_against_a_contained_host_still_answers_blocked(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("server-b", "contained")
    assert graph.attempt("host-a", "server-b")["result"] == "blocked"
    assert graph.snapshot()["edges"] == []


def test_attempt_after_shadow_then_cut_is_blocked(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("server-b", "shadowed")
    assert graph.attempt("host-a", "server-b")["result"] == "shadowed"
    graph.set_host_state("server-b", "contained")
    assert graph.attempt("host-a", "server-b")["result"] == "blocked"


def test_attempt_from_a_contained_source_toward_a_shadowed_host_is_blocked(graph):
    graph.set_host_state("host-a", "contained")
    graph.set_host_state("server-b", "shadowed")
    assert graph.attempt("host-a", "server-b")["result"] == "blocked"


def test_attempt_on_a_normal_host_still_succeeds(graph):
    graph.mark_compromised("host-a")
    assert graph.attempt("host-a", "host-b")["result"] == "success"
    assert graph.host_state("host-b") == "compromised"


def test_feasible_targets_leave_out_shadowed_hosts(graph):
    graph.mark_compromised("host-a")
    graph.set_host_state("server-b", "shadowed")
    assert "server-b" not in graph.feasible_targets("host-a")


def test_restore_accepts_a_shadowed_checkpoint(graph):
    graph.set_host_state("server-b", "shadowed")
    saved = graph.snapshot()
    graph.reset()
    graph.restore(saved)
    assert graph.host_state("server-b") == "shadowed"
