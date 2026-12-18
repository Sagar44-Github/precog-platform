"""Live lab and range responses follow the Phase 2 contracts (not just the checked-in samples)."""
from pathlib import Path

import pytest

from addons.contracts import Contracts

CONTRACTS_DIR = Path(__file__).resolve().parents[3] / "contracts"


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield


@pytest.fixture(scope="module")
def contracts():
    return Contracts(CONTRACTS_DIR)


def _ok(reply):
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return reply.get_json()


def test_crypto_trace_follows_contract(logged_in, contracts):
    trace = _ok(logged_in.post("/api/x/lab/crypto/encrypt", json={"plaintext": "exfil: payroll.csv " * 6, "seed": "contract"}))
    contracts.validate("lab_crypto_trace", trace)


@pytest.mark.parametrize("mode", ["plain", "sealed"])
def test_stego_embed_follows_contract(logged_in, contracts, mode):
    body = {"cover": "terrain", "size": 64, "message": "meet at dawn", "mode": mode}
    if mode == "sealed":
        body["passphrase"] = "contract-pass"
    contracts.validate("lab_stego_embed", _ok(logged_in.post("/api/x/lab/stego/embed", json=body)))


@pytest.mark.parametrize("preset,mode", [("demo-6", "sandbox"), ("office-40", "auto"), ("enterprise-120", "blue"), ("datacenter-150", "red")])
def test_range_session_and_actions_follow_contracts(logged_in, contracts, preset, mode):
    created = _ok(logged_in.post("/api/x/range/session", json={"preset": preset, "mode": mode, "seed": 11}))
    contracts.validate("range_session", created)
    network = created["network"]
    if mode in ("sandbox", "red"):
        entry = network["entry_points"][0]
        for _ in range(6):
            result = _ok(logged_in.post("/api/x/range/action", json={"side": "attacker", "action": "initial_access", "target": entry}))
            contracts.validate("range_action_result", result)
            if result["state"]["hosts"][entry]["state"] == "compromised":
                break
    if mode in ("sandbox", "blue", "auto"):
        target = network["crown_jewel"]
        ask = _ok(logged_in.post("/api/x/range/action", json={"side": "defender", "action": "contain", "target": target}))
        contracts.validate("range_action_result", ask)
        assert ask["needs_confirmation"] is True
        contracts.validate("range_action_result", _ok(logged_in.post("/api/x/range/confirm", json={"confirm_token": ask["confirm_token"]})))
    for _ in range(4):
        _ok(logged_in.post("/api/x/range/tick", json={"steps": 5}))
    view = _ok(logged_in.get("/api/x/range/session?network=1"))
    contracts.validate("range_session", view)
    contracts.validate("range_session_file", _ok(logged_in.get("/api/x/range/export")))


def test_results_table_follows_contract(logged_in, contracts):
    _ok(logged_in.post("/api/x/lab/crypto/benchmark", json={"sizes": [16, 256], "runs": 3}))
    _ok(logged_in.post("/api/x/range/session", json={"preset": "demo-6", "mode": "auto", "seed": 3}))
    _ok(logged_in.post("/api/x/range/tick", json={"steps": 10}))
    contracts.validate("results_table", _ok(logged_in.get("/api/x/results")))


def test_finished_game_follows_contract(logged_in, contracts):
    _ok(logged_in.post("/api/x/range/session", json={"preset": "office-40", "mode": "auto", "seed": 5}))
    view = None
    for _ in range(8):
        _ok(logged_in.post("/api/x/range/tick", json={"steps": 10}))
        view = _ok(logged_in.get("/api/x/range/session"))
        if view["status"] != "active":
            break
    assert view["status"] in ("attacker_won", "defender_won")
    assert view["events"][-1]["action"] == "game_over"
    contracts.validate("range_session", view)
