"""Two one-click trust demos for the Security checks panel (simulation only).

- replay_check: a confirmation token is accepted once; the same token again is refused with HTTP 401.
  Uses the real ActionSigner that /api/x/containment/confirm calls before it changes anything.
- audit_tamper_check: copies the audit log to a temporary file, edits one line of the COPY, and verifies both.
  The real audit log is only read; its SHA-256 is compared before and after to prove it.
"""
from __future__ import annotations

import hashlib
import json
import secrets
import shutil
import tempfile
from pathlib import Path

from .errors import ApiError

MIN_COPY_ENTRIES = 4
RESULTS = {"replay": [], "audit": []}   # outcomes for the results export (this process only)


def replay_check(signer):
    action_id = "act-replaycheck-%s" % secrets.token_hex(4)
    token = signer.issue(action_id, "demo-host", "contain")
    signer.verify(token, action_id, "demo-host", "contain")
    try:
        signer.verify(token, action_id, "demo-host", "contain")
        second = {"accepted": True, "status": 200, "code": None, "message": "The replayed token was accepted (unexpected)."}
    except ApiError as exc:
        second = {"accepted": False, "status": exc.status, "code": exc.code, "message": exc.message}
    RESULTS["replay"].append(not second["accepted"] and second["status"] == 401)
    return {"action_id": action_id, "token_preview": token[:16] + "…", "first_use": {"accepted": True, "status": 200},
            "second_use": second, "state_changed": False, "simulation": True}


def _sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else None


def audit_tamper_check(live_log):
    from detect_events.audit import AuditLog  # put on sys.path by the add-on loader

    live_path = Path(live_log.path)
    live_hash_before = _sha256(live_path)
    with tempfile.TemporaryDirectory(prefix="precog-audit-check-") as folder:
        copy_path = Path(folder) / "audit-copy.jsonl"
        if live_path.is_file():
            shutil.copyfile(live_path, copy_path)
        copy = AuditLog(copy_path)
        copied = copy.verify()["entries"]
        seeded = 0
        while copy.verify()["entries"] < MIN_COPY_ENTRIES:
            seeded += 1
            copy.record("workspace", "check-%d" % seeded, "Security check filler entry %d (temporary copy only)" % seeded)
        before = copy.verify()
        lines = [line for line in copy_path.read_text(encoding="utf-8").splitlines() if line.strip()]
        index = len(lines) // 2
        entry = json.loads(lines[index])
        entry["summary"] = entry.get("summary", "") + " [edited]"
        lines[index] = json.dumps(entry, separators=(",", ":"))
        copy_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        tampered = copy.verify()
    live = live_log.verify()
    RESULTS["audit"].append(tampered["ok"] is False and tampered["broken_index"] == index)
    return {"copy": {"entries_copied": copied, "entries_seeded": seeded, "before": before,
                     "tampered_index": index, "after": tampered},
            "live": live, "live_log_unchanged": _sha256(live_path) == live_hash_before, "simulation": True}
