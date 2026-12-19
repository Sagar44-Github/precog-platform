"""DETECT through the real add-on loader, with a bare Flask app (no NIDS needed)."""
import json
import types

import pytest
from flask import Flask

from addons.hooks import Hooks
from addons.loader import register_addons
from detect_helpers import REPO_ROOT, packet


@pytest.fixture()
def booted(monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    app = Flask(__name__)
    ctx = register_addons(app, REPO_ROOT, types.SimpleNamespace(), packages=("detect_events",))
    return app, ctx


def test_register_adds_the_events_hook(booted):
    app, ctx = booted
    assert ctx.hooks.has("events")
    assert app.extensions["precog"]["load_report"] == {"detect_events": "registered"}
    health = app.test_client().get("/api/x/health").get_json()
    assert "events" in health["hooks"] and health["modules"]["detect_events"] == "registered"


def test_hooked_processor_feeds_the_shared_world_state(booted):
    _, ctx = booted
    events = ctx.hooks.get("events").process_packets([packet()])
    assert ctx.world.alerts()[0]["event_id"] == events[0]["event_id"]
    ctx.hooks.get("events").process_technique("host-a", "T1110", compromise=True)
    assert len(ctx.world.alerts()) == 2


def test_live_mode_without_a_report_file_keeps_going(booted):
    _, ctx = booted
    # no detect/offline_model/results/detection_report.json is needed for the server to start
    assert ctx.world.detection_report() is None or isinstance(ctx.world.detection_report(), dict)


def test_live_mode_loads_a_valid_report(monkeypatch, tmp_path):
    results = tmp_path / "repo" / "detect" / "offline_model" / "results"
    results.mkdir(parents=True)
    report = json.loads((REPO_ROOT / "contracts" / "samples" / "detection_report.sample.json").read_text(encoding="utf-8"))
    report["model"] = "From a results file"
    (results / "detection_report.json").write_text(json.dumps(report), encoding="utf-8")
    # a copy of just enough of the repo layout: contracts and detect_events data
    import shutil
    shutil.copytree(REPO_ROOT / "contracts", tmp_path / "repo" / "contracts")
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    app = Flask(__name__)
    ctx = register_addons(app, tmp_path / "repo", types.SimpleNamespace(), packages=("detect_events",))
    assert ctx.world.detection_report()["model"] == "From a results file"


def test_a_broken_report_does_not_stop_the_server(monkeypatch, tmp_path):
    results = tmp_path / "repo" / "detect" / "offline_model" / "results"
    results.mkdir(parents=True)
    (results / "detection_report.json").write_text('{"model": "incomplete"}', encoding="utf-8")
    import shutil
    shutil.copytree(REPO_ROOT / "contracts", tmp_path / "repo" / "contracts")
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    app = Flask(__name__)
    ctx = register_addons(app, tmp_path / "repo", types.SimpleNamespace(), packages=("detect_events",))
    assert ctx.hooks.has("events") and ctx.world.detection_report() is None


def test_sample_mode_keeps_the_sample_report(monkeypatch, tmp_path):
    monkeypatch.setenv("DATA_MODE", "sample")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    app = Flask(__name__)
    ctx = register_addons(app, REPO_ROOT, types.SimpleNamespace(), packages=("detect_events",))
    assert ctx.world.detection_report()["dataset"] == "CICIDS2017" and "Sample" in ctx.world.detection_report()["notes"]


def test_the_audit_file_goes_into_the_configured_data_folder(monkeypatch, tmp_path):
    # PRECOG_DATA_DIR moves the data folder, and the audit log with it, so tests and test servers never touch the real one.
    monkeypatch.setenv("DATA_MODE", "live")
    monkeypatch.setenv("WEB_DIST", str(tmp_path / "no-web"))
    monkeypatch.setenv("PRECOG_DATA_DIR", str(tmp_path / "data"))
    ctx = register_addons(Flask(__name__), REPO_ROOT, types.SimpleNamespace(), packages=("detect_events",))
    ctx.hooks.get("events").process_packets([packet()])
    audit_file = tmp_path / "data" / "audit" / "audit.jsonl"
    assert audit_file.is_file()
    ctx.hooks.get("events").reset()
    assert not audit_file.exists()


def test_the_default_data_folder_is_the_ignored_one(monkeypatch):
    from addons.config import Config
    monkeypatch.delenv("PRECOG_DATA_DIR", raising=False)
    assert Config.from_env(REPO_ROOT).data_dir == (REPO_ROOT / "lead-core" / "backend" / "data").resolve()
    assert "lead-core/backend/data/" in (REPO_ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()


def test_events_hook_exposes_verify_audit_and_channel_processing(booted):
    _, ctx = booted
    events = ctx.hooks.get("events")
    events.reset()
    assert events.verify_audit() == {"ok": True, "broken_index": None, "entries": 0}
    events.process_packets([packet()])
    assert events.verify_audit() == {"ok": True, "broken_index": None, "entries": 1}
    assert events.process_channel_event({
        "event_id": "ch-000099", "ts": "2026-12-01T09:30:00Z", "session_id": "ses-1",
        "host": "server-b", "direction": "target_to_attacker", "route": "decoy", "seq": 1,
        "kind": "exfil", "text": "download: secret.bin", "ciphertext_len": 128, "entropy": 7.9, "file": "secret.bin",
    })["technique_id"] == "T1048"
    assert events.verify_audit() == {"ok": True, "broken_index": None, "entries": 2}
    events.reset()


def test_audit_verify_http_route_reports_untouched_edited_inserted_and_deleted(booted, monkeypatch, tmp_path):
    from flask_login import LoginManager, UserMixin

    class _TestUser(UserMixin):
        id = "admin"
        username = "admin"

    app, ctx = booted
    app.secret_key = "test-audit-verify-secret"
    login_manager = LoginManager(app)
    login_manager.user_loader(lambda user_id: _TestUser() if user_id == "admin" else None)

    events = ctx.hooks.get("events")
    temp_audit = tmp_path / "audit.jsonl"
    monkeypatch.setattr(events.audit, "path", temp_audit)
    events.audit.clear()

    client = app.test_client()
    assert client.get("/api/x/audit/verify").status_code == 401

    with client.session_transaction() as sess:
        sess["_user_id"] = "admin"

    events.audit_record("detection", "evt-1", "entry zero")
    events.audit_record("forecast", "fc-1", "entry one")
    events.audit_record("containment", "act-1", "entry two")
    original_lines = temp_audit.read_text(encoding="utf-8").splitlines()

    # 1. Untouched chain
    resp = client.get("/api/x/audit/verify")
    assert resp.status_code == 200
    assert resp.get_json() == {"ok": True, "broken_index": None, "entries": 3}

    # 2. Edited entry (index 1)
    edited = json.loads(original_lines[1])
    edited["summary"] = "tampered summary"
    temp_audit.write_text("\n".join([original_lines[0], json.dumps(edited), original_lines[2]]) + "\n", encoding="utf-8")
    resp = client.get("/api/x/audit/verify")
    assert resp.status_code == 200
    assert resp.get_json() == {"ok": False, "broken_index": 1, "entries": 3}

    # 3. Inserted entry (self-consistent entry inserted at index 1 breaks original entry displaced to index 2)
    from detect_events.audit import compute_entry_hash

    entry_zero = json.loads(original_lines[0])
    inserted = {
        "ts": "2026-10-03T10:00:00Z",
        "type": "detection",
        "ref_id": "evt-forged",
        "summary": "inserted entry",
        "prev_hash": entry_zero["hash"],
    }
    inserted["hash"] = compute_entry_hash(inserted, entry_zero["hash"])
    temp_audit.write_text(
        "\n".join([original_lines[0], json.dumps(inserted), original_lines[1], original_lines[2]]) + "\n",
        encoding="utf-8",
    )
    resp = client.get("/api/x/audit/verify")
    assert resp.status_code == 200
    assert resp.get_json() == {"ok": False, "broken_index": 2, "entries": 4}

    # 4. Deleted entry (middle entry deleted -> index 1 breaks; first entry deleted -> index 0 breaks)
    temp_audit.write_text("\n".join([original_lines[0], original_lines[2]]) + "\n", encoding="utf-8")
    resp = client.get("/api/x/audit/verify")
    assert resp.status_code == 200
    assert resp.get_json() == {"ok": False, "broken_index": 1, "entries": 2}

    temp_audit.write_text("\n".join([original_lines[1], original_lines[2]]) + "\n", encoding="utf-8")
    resp = client.get("/api/x/audit/verify")
    assert resp.status_code == 200
    assert resp.get_json() == {"ok": False, "broken_index": 0, "entries": 2}
