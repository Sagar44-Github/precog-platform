import copy

import pytest

from addons.loader import ROLE_PACKAGES, AddonContext, _load_role_packages


@pytest.fixture()
def incident_roles(flask_app, monkeypatch):
    """Re-register real roles because API fixtures may leave the shared hook registry empty."""
    monkeypatch.setenv("PUSH_WATCHER", "0")
    shared = flask_app.extensions["precog"]
    context = AddonContext(shared["world"], shared["hooks"], shared["config"], shared["contracts"], shared["nids"], flask_app)
    shared["hooks"]._items.clear()
    report = _load_role_packages(context, ROLE_PACKAGES)
    assert all(report.get(name) == "registered" for name in ROLE_PACKAGES)
    yield shared
    replay = shared["hooks"].get("replay")
    if replay is not None:
        replay.stop()
    containment = shared["hooks"].get("containment")
    if containment is not None:
        containment.shutdown()
    shared["hooks"]._items.clear()


def test_incidents_group_sample_session_evidence_and_filter(logged_in):
    response = logged_in.get("/api/x/incidents")
    assert response.status_code == 200
    body = response.get_json()
    assert body["total"] == 1
    incident = body["items"][0]
    assert incident["incident_id"] == "INC-0001"
    assert incident["status"] == "open"
    assert len(incident["alert_ids"]) >= 1
    assert set(incident["affected_hosts"]) >= {"host-a"}
    timeline = logged_in.get("/api/x/incidents/%s/timeline" % incident["incident_id"]).get_json()
    assert {entry["type"] for entry in timeline} >= {"alert"}

    filtered = logged_in.get("/api/x/incidents?q=host-a&severity=HIGH&status=open").get_json()
    assert filtered["total"] == 1
    assert logged_in.get("/api/x/incidents?status=invalid").status_code == 400
    assert logged_in.get("/api/x/incidents?cursor=-1").status_code == 400
    assert logged_in.get("/api/x/incidents/not-a-case").status_code == 400


def test_incident_notes_status_and_audit_survive_session_archive(logged_in, world, incident_roles, monkeypatch, tmp_path):
    incident_engine = incident_roles["hooks"].require("incidents")
    audit_path = tmp_path / "incident-audit.jsonl"
    monkeypatch.setattr(incident_engine.service.audit_log, "path", audit_path)
    incident_id = incident_engine.list_page()["items"][0]["incident_id"]
    note_response = logged_in.post("/api/x/incidents/%s/notes" % incident_id, json={"body": "Reviewed the scripted login sequence."})
    assert note_response.status_code == 201
    note = note_response.get_json()
    assert note["author"] == "admin" and note["body"].startswith("Reviewed")
    assert logged_in.post("/api/x/incidents/%s/notes" % incident_id, json={"body": " "}).status_code == 400
    assert logged_in.post("/api/x/incidents/%s/notes" % incident_id, json={"body": "x" * 2001}).status_code == 400

    changed = logged_in.post("/api/x/incidents/%s/status" % incident_id, json={"status": "closed", "reason": "Reviewed the case.", "confirm": True})
    assert changed.status_code == 200
    assert changed.get_json()["status"] == "closed"
    assert changed.get_json()["notes"][0]["note_id"] == note["note_id"]
    assert logged_in.post("/api/x/incidents/%s/status" % incident_id, json={"status": "resolved", "reason": "Invalid state.", "confirm": True}).status_code == 400

    audit = incident_roles["hooks"].require("incidents").service.audit_log.read_all()
    assert [item["type"] for item in audit] == ["note", "status_change"]
    assert audit[0]["text"] == "Reviewed the scripted login sequence."
    assert audit[1]["reason"] == "Reviewed the case."
    world._sessions.clear()


def test_report_calculates_session_only_forecast_metrics(logged_in, world):
    forecast = copy.deepcopy(world.forecasts()[0])
    world.resolve_forecast(forecast["forecast_id"], "hit", {"attempted_host": "server-b", "rank_hit": 1, "blocked": False, "shadowed": False})

    index = logged_in.get("/api/x/reports")
    assert index.status_code == 200
    report_item = next(item for item in index.get_json()["items"] if item["session_id"] == forecast.get("session_id", "ses-000001"))
    assert report_item["forecasts_resolved"] == 1

    response = logged_in.get("/api/x/reports/ses-000001")
    report = response.get_json()
    assert response.status_code == 200
    assert report["metrics"]["hit_rate"] == 1
    assert report["metrics"]["precision_at_1"] == 1
    assert report["metrics"]["precision_at_3"] == 1
    assert "Session counter, not the model's overall accuracy" in report["metrics"]["honesty_note"]
    assert logged_in.get("/api/x/reports/missing").status_code == 404


def test_incident_and_report_endpoints_require_login(client):
    for method, path in (
        ("get", "/api/x/incidents"),
        ("get", "/api/x/incidents/INC-0001"),
        ("post", "/api/x/incidents/INC-0001/notes"),
        ("patch", "/api/x/incidents/INC-0001/status"),
        ("get", "/api/x/reports"),
        ("get", "/api/x/reports/ses-000001"),
    ):
        response = getattr(client, method)(path, json={}) if method != "get" else client.get(path)
        assert response.status_code == 401, path
        assert response.get_json()["error"]["code"] == "not_logged_in"
