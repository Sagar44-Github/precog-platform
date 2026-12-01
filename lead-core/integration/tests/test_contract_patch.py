"""The core deception-containment contracts include the shadowed lifecycle."""
import json
from pathlib import Path

import pytest

from addons.contracts import ContractError, Contracts


CONTRACTS_DIR = Path(__file__).resolve().parents[3] / "contracts"
CORE_CONTRACTS = {
    "packet_record", "security_event", "graph_snapshot", "forecast", "containment_action",
    "reeval_result", "audit_entry", "replay_status", "session_metrics", "session_record",
    "detection_report", "world_state", "channel_event",
}


def sample(name):
    return json.loads((CONTRACTS_DIR / "samples" / (name + ".sample.json")).read_text(encoding="utf-8"))


def test_thirteen_core_contracts_are_present():
    contracts = Contracts(CONTRACTS_DIR)
    assert len(CORE_CONTRACTS) == 13
    assert CORE_CONTRACTS <= set(contracts.names())


def test_shadowed_is_valid_and_paused_is_not_a_host_state():
    contracts = Contracts(CONTRACTS_DIR)
    graph = sample("graph_snapshot")
    graph["hosts"][0]["state"] = "shadowed"
    contracts.validate("graph_snapshot", graph)

    state = sample("world_state")
    state["graph"]["hosts"][0]["state"] = "paused"
    with pytest.raises(ContractError):
        contracts.validate("world_state", state)


def test_world_state_sample_includes_a_shadowed_host():
    state = sample("world_state")
    assert any(host["state"] == "shadowed" for host in state["graph"]["hosts"])


def test_channel_event_sample_is_a_valid_decoy_reply():
    contracts = Contracts(CONTRACTS_DIR)
    event = sample("channel_event")
    contracts.validate("channel_event", event)
    assert event["route"] == "decoy" and event["kind"] == "reply"
