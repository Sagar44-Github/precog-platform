"""Step C fixes from VIZ's review: one confirm window for token, timer and UI; absolute expires_at plus server_time;
restored pending actions keep their remaining time; Contain on a shadowed host is refused on every path."""
import base64
import json
import time
import types
from datetime import datetime

import pytest
from flask import Flask

from addons import register_addons
from addons.errors import HookError
from viz_helpers import REPO_ROOT, FakeChannel, FakeGraph, Rig


def epoch(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()


def token_exp(token):
    payload = token.split(".")[0]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))["exp"]


class Wall:
    def __init__(self, now=1_800_000_000.0):
        self.now = now

    def __call__(self):
        return self.now


def test_a_proposed_action_carries_its_absolute_expiry(world, contracts):
    wall = Wall()
    rig = Rig(world, contracts, confirm_seconds=30.0)
    rig.service._wall = wall
    try:
        action = rig.service.propose(rig.world, "server-b", None, "console", mode="shadow")
        assert epoch(action["expires_at"]) == pytest.approx(wall.now + 30.0, abs=0.001)
        stored = [a for a in rig.world.actions() if a["action_id"] == action["action_id"]][0]
        assert stored["expires_at"] == action["expires_at"]
        # The duplicate proposal returns the same action and therefore the same deadline, not a fresh window.
        wall.now += 12.0
        again = rig.service.propose(rig.world, "server-b", None, "console", mode="shadow")
        assert again["action_id"] == action["action_id"] and again["expires_at"] == action["expires_at"]
    finally:
        rig.service.shutdown()


def test_a_restored_pending_action_keeps_its_remaining_time(world, contracts):
    wall = Wall()
    rig = Rig(world, contracts, confirm_seconds=60.0)
    rig.service._wall = wall
    try:
        action = rig.service.propose(rig.world, "server-b", None, "console", mode="shadow")
        wall.now += 25.0                                  # 35 s left when the checkpoint is taken
        checkpoint = rig.service.checkpoint_state()
        assert checkpoint["remaining"][action["action_id"]] == pytest.approx(35.0)
        wall.now += 500.0                                 # restored much later (for example a replay rewind)
        rig.service.restore_checkpoint(checkpoint)
        restored = [a for a in rig.world.actions() if a["action_id"] == action["action_id"]][0]
        assert restored["status"] == "pending_confirmation"
        assert epoch(restored["expires_at"]) == pytest.approx(wall.now + 35.0, abs=0.001)
        assert rig.service._pending[action["action_id"]]["deadline"] == pytest.approx(wall.now + 35.0)
        # An old checkpoint without the record falls back to the action's own deadline, never a full new window.
        wall.now += 10.0
        rig.service.restore_checkpoint({"counter": checkpoint["counter"], "reeval": {}})
        assert rig.service._pending[action["action_id"]]["deadline"] == pytest.approx(wall.now + 25.0)
    finally:
        rig.service.shutdown()


def test_a_restored_action_whose_time_ran_out_expires_at_once(world, contracts):
    rig = Rig(world, contracts, confirm_seconds=60.0)
    try:
        action = rig.service.propose(rig.world, "server-b", None, "console", mode="shadow")
        rig.service.restore_checkpoint({"counter": 1, "reeval": {}, "remaining": {action["action_id"]: 0.0}})
        assert rig.wait(lambda: [a for a in rig.world.actions() if a["action_id"] == action["action_id"]][0]["status"] == "expired")
    finally:
        rig.service.shutdown()


def test_contain_on_a_shadowed_host_is_refused_by_playbooks_too(world, contracts):
    rig = Rig(world, contracts)
    try:
        shadow = rig.service.propose(rig.world, "server-b", None, "console", mode="shadow")
        rig.service.confirm(rig.world, shadow["action_id"])
        with pytest.raises(HookError) as info:
            rig.service.propose_many(rig.world, ["host-a", "server-b"], None, "console", "zone")
        assert info.value.status == 409 and info.value.code == "shadowed"
        assert not [a for a in rig.world.actions() if a["status"] == "pending_confirmation"]
    finally:
        rig.service.shutdown()


@pytest.fixture()
def app(monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    monkeypatch.setenv("PUSH_WATCHER", "0")
    monkeypatch.setenv("CONTAINMENT_CONFIRM_SECONDS", "9")
    monkeypatch.delenv("FCM_PROJECT_ID", raising=False)
    fake_user = types.SimpleNamespace(is_authenticated=True, username="analyst", get_id=lambda: "analyst")
    monkeypatch.setattr("addons.auth.current_user", fake_user)
    monkeypatch.setattr("addons.routes.current_user", fake_user)
    flask_app = Flask(__name__)
    ctx = register_addons(flask_app, REPO_ROOT, types.SimpleNamespace(), packages=("viz_containment",))
    graph = FakeGraph()
    ctx.hooks.register("graph", graph)
    ctx.hooks.register("channel", FakeChannel(ctx.world))
    yield flask_app, ctx, graph
    ctx.hooks.get("containment").shutdown()


HEADERS = {"X-Precog-Request": "1"}


def test_one_value_sets_token_lifetime_backend_timer_and_reply_deadline(app):
    flask_app, ctx, _graph = app
    signer = flask_app.extensions["precog"]["signer"]
    containment = ctx.hooks.get("containment")
    assert ctx.config.containment_confirm_seconds == signer.ttl_seconds == containment.confirm_seconds == 9.0
    before = time.time()
    reply = flask_app.test_client().post("/api/x/containment/propose", json={
        "target_host": "server-b", "requested_by": "console", "mode": "shadow"}, headers=HEADERS)
    after = time.time()
    assert reply.status_code == 200
    data = reply.get_json()
    expires, server = epoch(data["expires_at"]), epoch(data["server_time"])
    assert before - 0.01 <= server <= after + 0.01
    assert expires - server == pytest.approx(9.0, abs=0.5)
    assert token_exp(data["confirm_token"]) <= expires + 0.001
    assert containment._pending[data["action_id"]]["deadline"] == pytest.approx(expires, abs=0.001)


def test_cancel_replies_with_the_cancelled_action_and_a_second_cancel_is_a_clear_conflict(app):
    flask_app, ctx, graph = app
    client = flask_app.test_client()
    action = client.post("/api/x/containment/propose", json={
        "target_host": "server-b", "requested_by": "console", "mode": "shadow"}, headers=HEADERS).get_json()
    first = client.post("/api/x/containment/cancel", json={"action_id": action["action_id"]}, headers=HEADERS)
    assert first.status_code == 200 and first.get_json()["status"] == "cancelled" and first.get_json()["server_time"]
    assert action["action_id"] not in ctx.hooks.get("containment")._pending
    second = client.post("/api/x/containment/cancel", json={"action_id": action["action_id"]}, headers=HEADERS)
    assert second.status_code == 409 and second.get_json()["error"]["code"] == "not_pending"
    missing = client.post("/api/x/containment/cancel", json={"action_id": "act-999999"}, headers=HEADERS)
    assert missing.status_code == 404
    assert graph.states["server-b"] == "normal"


def test_the_shadow_contract_holds_and_contain_on_shadowed_is_refused(app):
    flask_app, _ctx, graph = app
    client = flask_app.test_client()
    first = client.post("/api/x/containment/propose", json={
        "target_host": "server-b", "requested_by": "console", "mode": "shadow"}, headers=HEADERS)
    duplicate = client.post("/api/x/containment/propose", json={
        "target_host": "server-b", "requested_by": "console", "mode": "shadow"}, headers=HEADERS)
    assert first.status_code == duplicate.status_code == 200
    assert duplicate.get_json()["action_id"] == first.get_json()["action_id"]
    confirm = client.post("/api/x/containment/confirm", json={
        "action_id": first.get_json()["action_id"], "confirm_token": duplicate.get_json()["confirm_token"]}, headers=HEADERS)
    assert confirm.status_code == 200 and graph.states["server-b"] == "shadowed"

    again = client.post("/api/x/containment/propose", json={
        "target_host": "server-b", "requested_by": "console", "mode": "shadow"}, headers=HEADERS)
    assert again.status_code == 409 and again.get_json()["error"]["code"] == "already_shadowed"
    contain = client.post("/api/x/containment/propose", json={
        "target_host": "server-b", "requested_by": "console", "mode": "contain"}, headers=HEADERS)
    assert contain.status_code == 409 and contain.get_json()["error"]["code"] == "shadowed"
    assert "Cut channel" in contain.get_json()["error"]["message"]
    playbook = client.post("/api/x/containment/playbooks/propose", json={
        "playbook": "host", "target_host": "server-b"}, headers=HEADERS)
    assert playbook.status_code == 409 and playbook.get_json()["error"]["code"] == "shadowed"
    assert graph.states["server-b"] == "shadowed"
