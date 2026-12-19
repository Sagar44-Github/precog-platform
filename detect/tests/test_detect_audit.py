import json
import threading

import pytest

from addons.contracts import ContractError
from detect_events.audit import GENESIS_HASH, AuditLog, compute_entry_hash, scrub, verify_audit


def test_record_writes_one_json_line_and_read_all_returns_it(audit):
    entry = audit.record("detection", "evt-000001", "something happened", ts="2026-10-03T10:00:00Z")
    lines = audit.path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 1 and json.loads(lines[0])["ref_id"] == "evt-000001"
    assert entry["prev_hash"] == GENESIS_HASH
    assert entry["hash"] == compute_entry_hash(entry, GENESIS_HASH)
    assert audit.read_all() == [entry]


def test_reading_a_missing_log_gives_an_empty_list(tmp_path):
    assert AuditLog(tmp_path / "nothing.jsonl").read_all() == []


def test_read_all_skips_a_corrupt_or_invalid_line_without_losing_good_entries(tmp_path, contracts):
    path = tmp_path / "audit.jsonl"
    good = {"ts": "2026-10-03T10:00:00Z", "type": "detection", "ref_id": "evt-1", "summary": "safe entry"}
    path.write_bytes((json.dumps(good) + "\n{broken json}\n" + json.dumps({"wrong": "shape"}) + "\n").encode("utf-8") + b"\xff\xfe\n")
    assert AuditLog(path, contracts).read_all() == [good]


def test_unknown_entry_type_is_refused(audit):
    with pytest.raises(ValueError):
        audit.record("gossip", "x", "y")


def test_entries_are_checked_against_the_contract(tmp_path, contracts):
    log = AuditLog(tmp_path / "a.jsonl", contracts)
    with pytest.raises(ContractError):
        log.record("detection", "evt-1", "")  # an empty summary breaks the audit_entry contract
    assert log.read_all() == []


def test_clear_removes_the_file(audit):
    audit.record("forecast", "fc-1", "x")
    audit.clear()
    assert audit.read_all() == []
    audit.clear()  # clearing twice is fine


def test_many_threads_writing_do_not_corrupt_lines(audit):
    def work(n):
        for i in range(25):
            audit.record("containment", "act-%d-%d" % (n, i), "line")

    threads = [threading.Thread(target=work, args=(n,)) for n in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(audit.read_all()) == 200


@pytest.mark.parametrize("text", [
    "login with password=hunter2 failed",
    "Authorization: Bearer abcDEF123._-token",
    "api_key: sk_live_123456",
    "token=abc123",
    "key is 0123456789abcdef0123456789abcdef0123",
    "mail me at student@example.com",
    "-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJBAKj34GkxFhD90vcNLYLInFEX6Ppy1tPf9Cnzj4p4WGeKLs1Pt8Qu\n-----END RSA PRIVATE KEY-----",
])
def test_secrets_and_emails_are_scrubbed(text):
    cleaned = scrub(text)
    assert "[redacted]" in cleaned
    for secret in ("hunter2", "abcDEF123", "sk_live_123456", "abc123", "0123456789abcdef", "student@example.com", "MIIBOgIBAAJBAKj34"):
        assert secret not in cleaned


def test_ordinary_text_is_not_changed():
    text = "HIGH alert on host-a: Workstation A sent a 2500-byte TCP packet to port 22."
    assert scrub(text) == text


def test_audit_log_scrubs_before_writing(audit):
    audit.record("detection", "evt-1", "found password=letmein in a packet")
    assert "letmein" not in audit.path.read_text(encoding="utf-8")


def test_hash_chain_links_entries_and_verifies_untampered_log(audit):
    first = audit.record("detection", "evt-1", "first alert", ts="2026-10-03T10:00:00Z")
    second = audit.record("forecast", "fc-1", "forecast created", ts="2026-10-03T10:00:01Z")
    third = audit.record("containment", "act-1", "shadow host", ts="2026-10-03T10:00:02Z")

    assert first["prev_hash"] == GENESIS_HASH
    assert second["prev_hash"] == first["hash"]
    assert third["prev_hash"] == second["hash"]
    assert first["hash"] != second["hash"] != third["hash"]

    result = audit.verify()
    assert result == {"ok": True, "broken_index": None, "entries": 3}
    assert verify_audit(audit) == result


def test_verify_handles_missing_and_empty_audit_log(tmp_path, contracts):
    missing = AuditLog(tmp_path / "missing.jsonl", contracts)
    assert missing.verify() == {"ok": True, "broken_index": None, "entries": 0}

    empty_path = tmp_path / "empty.jsonl"
    empty_path.write_text("\n  \n", encoding="utf-8")
    assert AuditLog(empty_path, contracts).verify() == {"ok": True, "broken_index": None, "entries": 0}


def test_verify_identifies_first_tampered_entry_index(audit):
    audit.record("detection", "evt-1", "entry zero", ts="2026-10-03T10:00:00Z")
    audit.record("detection", "evt-2", "entry one", ts="2026-10-03T10:00:01Z")
    audit.record("detection", "evt-3", "entry two", ts="2026-10-03T10:00:02Z")

    lines = audit.path.read_text(encoding="utf-8").splitlines()
    tampered = json.loads(lines[1])
    tampered["summary"] = "tampered entry one"
    lines[1] = json.dumps(tampered)
    audit.path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    assert audit.verify() == {"ok": False, "broken_index": 1, "entries": 3}


def test_verify_detects_tampered_prev_hash_hash_and_corrupt_line(audit):
    audit.record("detection", "evt-1", "entry zero", ts="2026-10-03T10:00:00Z")
    audit.record("detection", "evt-2", "entry one", ts="2026-10-03T10:00:01Z")

    lines = audit.path.read_text(encoding="utf-8").splitlines()
    bad_first = json.loads(lines[0])
    bad_first["prev_hash"] = "0" * 64
    lines[0] = json.dumps(bad_first)
    audit.path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    assert audit.verify() == {"ok": False, "broken_index": 0, "entries": 2}

    audit.clear()
    audit.record("detection", "evt-1", "entry zero", ts="2026-10-03T10:00:00Z")
    audit.record("detection", "evt-2", "entry one", ts="2026-10-03T10:00:01Z")
    lines = audit.path.read_text(encoding="utf-8").splitlines()
    lines[1] = "{not valid json"
    audit.path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    assert audit.verify() == {"ok": False, "broken_index": 1, "entries": 2}


def test_record_refuses_to_extend_a_corrupt_audit_chain(tmp_path):
    path = tmp_path / "audit.jsonl"
    audit = AuditLog(path)
    audit.record("detection", "evt-1", "first")
    with path.open("a", encoding="utf-8") as handle:
        handle.write("{invalid json}\n")

    before = path.read_bytes()
    with pytest.raises(ValueError, match="corrupt audit log"):
        AuditLog(path).record("detection", "evt-2", "second")
    assert path.read_bytes() == before


def test_verify_rejects_unsigned_extra_fields_without_contracts(tmp_path):
    audit = AuditLog(tmp_path / "audit.jsonl")
    audit.record("detection", "evt-1", "entry zero")
    entry = json.loads(audit.path.read_text(encoding="utf-8"))
    entry["unhashed"] = "tampered"
    audit.path.write_text(json.dumps(entry) + "\n", encoding="utf-8")

    assert audit.verify() == {"ok": False, "broken_index": 0, "entries": 1}


def test_verify_detects_inserted_and_deleted_entries_with_first_broken_index(audit):
    audit.record("detection", "evt-1", "entry zero", ts="2026-10-03T10:00:00Z")
    audit.record("forecast", "fc-1", "entry one", ts="2026-10-03T10:00:01Z")
    audit.record("containment", "act-1", "entry two", ts="2026-10-03T10:00:02Z")
    original_lines = audit.path.read_text(encoding="utf-8").splitlines()
    assert audit.verify() == {"ok": True, "broken_index": None, "entries": 3}

    # 1. Insert a self-consistent forged entry at index 1: index 1 passes, so index 2 is first broken.
    entry_zero = json.loads(original_lines[0])
    inserted = {
        "ts": "2026-10-03T10:00:00Z",
        "type": "detection",
        "ref_id": "evt-forged",
        "summary": "inserted entry",
        "prev_hash": entry_zero["hash"],
    }
    inserted["hash"] = compute_entry_hash(inserted, entry_zero["hash"])
    with_insert = [original_lines[0], json.dumps(inserted), original_lines[1], original_lines[2]]
    audit.path.write_text("\n".join(with_insert) + "\n", encoding="utf-8")
    assert audit.verify() == {"ok": False, "broken_index": 2, "entries": 4}

    # 2. Delete middle entry (index 1): displaced entry two now sits at index 1 with stale prev_hash.
    without_middle = [original_lines[0], original_lines[2]]
    audit.path.write_text("\n".join(without_middle) + "\n", encoding="utf-8")
    assert audit.verify() == {"ok": False, "broken_index": 1, "entries": 2}

    # 3. Delete first entry (index 0): remaining entry at index 0 no longer links to GENESIS.
    without_first = [original_lines[1], original_lines[2]]
    audit.path.write_text("\n".join(without_first) + "\n", encoding="utf-8")
    assert audit.verify() == {"ok": False, "broken_index": 0, "entries": 2}
