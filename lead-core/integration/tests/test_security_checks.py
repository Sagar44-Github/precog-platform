"""Security checks panel: replayed confirmation token refused; audit tamper only on a temporary copy."""
import hashlib


def test_replay_check_refuses_the_second_use_with_401(logged_in):
    result = logged_in.post("/api/x/security/replay-check").get_json()
    assert result["first_use"]["accepted"] is True
    assert result["second_use"] == {"accepted": False, "status": 401, "code": "bad_signature",
                                    "message": "This confirmation was already used."}
    assert result["state_changed"] is False


def test_real_confirm_route_rejects_a_used_token(logged_in, world):
    proposed = logged_in.post("/api/x/containment/propose", json={"target_host": "server-b", "mode": "contain"}).get_json()
    body = {"action_id": proposed["action_id"], "confirm_token": proposed["confirm_token"]}
    assert logged_in.post("/api/x/containment/confirm", json=body).status_code == 200
    replay = logged_in.post("/api/x/containment/confirm", json=body)
    assert replay.status_code == 401
    assert replay.get_json()["error"]["code"] == "bad_signature"


def test_audit_tamper_check_never_touches_the_real_log(logged_in, ctx, tmp_path):
    events = ctx["hooks"].require("events")
    original = events.audit.path
    events.audit.path = tmp_path / "audit.jsonl"
    try:
        events.audit.clear()
        events.audit.record("detection", "evt-000001", "first")
        events.audit.record("forecast", "fc-000001", "second")
        before = hashlib.sha256(events.audit.path.read_bytes()).hexdigest()
        result = logged_in.post("/api/x/security/audit-tamper-check").get_json()
        assert result["copy"]["before"]["ok"] is True
        assert result["copy"]["after"]["ok"] is False
        assert result["copy"]["after"]["broken_index"] == result["copy"]["tampered_index"]
        assert result["live"]["ok"] is True and result["live"]["entries"] == 2
        assert result["live_log_unchanged"] is True
        assert hashlib.sha256(events.audit.path.read_bytes()).hexdigest() == before
    finally:
        events.audit.clear()
        events.audit.path = original


def test_security_checks_need_login(client):
    assert client.post("/api/x/security/replay-check").status_code == 401
    assert client.post("/api/x/security/audit-tamper-check").status_code == 401
