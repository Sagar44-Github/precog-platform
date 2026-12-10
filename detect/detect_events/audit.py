"""The audit log: one JSON line per detection, forecast, containment, and incident case change.

Nothing secret or personal may be written. scrub() removes anything that looks like a password,
token, key or email address before a line is saved. Each entry is linked into a SHA-256 hash
chain via ``prev_hash`` and ``hash`` so tampering can be detected with ``verify()``.
"""
import hashlib
import json
import re
import threading
from datetime import datetime, timezone
from pathlib import Path

ENTRY_TYPES = ("detection", "forecast", "containment", "incident", "workspace")
GENESIS_HASH = "GENESIS"
HASH_FIELDS = ("ts", "type", "ref_id", "summary", "prev_hash")

_SECRET_WORDS = re.compile(r"(?i)\b(password|passwd|pwd|secret|token|api[_-]?key|authorization)\b(\s*[:=]\s*)\S+")
_BEARER = re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/=-]+")
_LONG_HEX = re.compile(r"\b[0-9a-fA-F]{32,}\b")
_PRIVATE_KEY = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(-----END [A-Z ]*PRIVATE KEY-----|$)", re.S)
_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")


def scrub(text):
    """Return text with secrets and email addresses replaced by [redacted]."""
    text = _PRIVATE_KEY.sub("[redacted]", str(text))
    text = _BEARER.sub("Bearer [redacted]", text)  # first, so "Authorization: Bearer abc" loses the token too
    text = _SECRET_WORDS.sub(lambda m: m.group(1) + m.group(2) + "[redacted]", text)
    text = _LONG_HEX.sub("[redacted]", text)
    return _EMAIL.sub("[redacted]", text)


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def canonical_entry_json(entry):
    """Return deterministic JSON over the hashed audit fields, excluding ``hash``."""
    payload = {field: entry[field] for field in HASH_FIELDS}
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def compute_entry_hash(entry, prev_hash=None):
    """Calculate SHA-256 over ``prev_hash`` concatenated with the canonical serialized entry."""
    previous = entry["prev_hash"] if prev_hash is None else prev_hash
    canonical = canonical_entry_json(entry)
    return hashlib.sha256((previous + canonical).encode("utf-8")).hexdigest()


class AuditLog:
    def __init__(self, path, contracts=None):
        self.path = Path(path)
        self._contracts = contracts
        self._lock = threading.Lock()
        self._last_hash = None
        self._last_size = None
        self._last_mtime_ns = None

    def _read_tail_hash_locked(self):
        if not self.path.is_file():
            return GENESIS_HASH
        raw_lines = [line for line in self.path.read_bytes().splitlines() if line.strip()]
        expected_prev = GENESIS_HASH
        for index, raw_line in enumerate(raw_lines):
            try:
                entry = json.loads(raw_line.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ValueError("Cannot append to a corrupt audit log at entry %d" % index) from exc
            if not isinstance(entry, dict) or set(entry) != {*HASH_FIELDS, "hash"}:
                raise ValueError("Cannot append to an invalid audit log at entry %d" % index)
            if any(not isinstance(entry.get(field), str) or not entry[field] for field in (*HASH_FIELDS, "hash")):
                raise ValueError("Cannot append to an invalid audit log at entry %d" % index)
            if entry["type"] not in ENTRY_TYPES or entry["prev_hash"] != expected_prev:
                raise ValueError("Cannot append to a broken audit chain at entry %d" % index)
            if self._contracts is not None:
                try:
                    self._contracts.validate("audit_entry", entry)
                except ValueError as exc:
                    raise ValueError("Cannot append to an invalid audit log at entry %d" % index) from exc
            expected_hash = compute_entry_hash(entry, expected_prev)
            if entry["hash"] != expected_hash:
                raise ValueError("Cannot append to a tampered audit log at entry %d" % index)
            expected_prev = expected_hash
        return expected_prev

    def record(self, entry_type, ref_id, summary, ts=None):
        if entry_type not in ENTRY_TYPES:
            raise ValueError("Audit type must be one of %s, not %r" % (", ".join(ENTRY_TYPES), entry_type))
        with self._lock:
            if not self.path.is_file():
                prev_hash = GENESIS_HASH
            else:
                stat = self.path.stat()
                if (self._last_hash is not None and self._last_size == stat.st_size
                        and self._last_mtime_ns == stat.st_mtime_ns):
                    prev_hash = self._last_hash
                else:
                    prev_hash = self._read_tail_hash_locked()
            entry = {
                "ts": ts or utc_now(),
                "type": entry_type,
                "ref_id": str(ref_id),
                "summary": scrub(summary),
                "prev_hash": prev_hash,
            }
            entry["hash"] = compute_entry_hash(entry, prev_hash)
            if self._contracts is not None:
                self._contracts.validate("audit_entry", entry)
            line = json.dumps(entry, ensure_ascii=False)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            with self.path.open("a", encoding="utf-8") as handle:
                handle.write(line + "\n")
            stat = self.path.stat()
            self._last_hash = entry["hash"]
            self._last_size = stat.st_size
            self._last_mtime_ns = stat.st_mtime_ns
        return entry

    def read_all(self):
        with self._lock:
            if not self.path.is_file():
                return []
            lines = self.path.read_bytes().decode("utf-8", errors="replace").splitlines()
        entries = []
        for line in lines:
            if not line.strip():
                continue
            try:
                entry = json.loads(line)
                if not isinstance(entry, dict):
                    continue
                if self._contracts is not None:
                    self._contracts.validate("audit_entry", entry)
            except (json.JSONDecodeError, ValueError):
                # A damaged line must not make the whole read-only audit view unavailable.
                continue
            entries.append(entry)
        return entries

    def verify(self):
        """Validate the entire hash chain and identify the first invalid or tampered entry index."""
        with self._lock:
            if not self.path.is_file():
                return {"ok": True, "broken_index": None, "entries": 0}
            raw_lines = [line for line in self.path.read_bytes().splitlines() if line.strip()]
        total = len(raw_lines)
        if total == 0:
            return {"ok": True, "broken_index": None, "entries": 0}

        expected_prev = GENESIS_HASH
        for index, raw_line in enumerate(raw_lines):
            try:
                entry = json.loads(raw_line.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return {"ok": False, "broken_index": index, "entries": total}
            if not isinstance(entry, dict):
                return {"ok": False, "broken_index": index, "entries": total}
            if set(entry) != {*HASH_FIELDS, "hash"}:
                return {"ok": False, "broken_index": index, "entries": total}
            for field in (*HASH_FIELDS, "hash"):
                if not isinstance(entry.get(field), str) or not entry[field]:
                    return {"ok": False, "broken_index": index, "entries": total}
            if entry["type"] not in ENTRY_TYPES:
                return {"ok": False, "broken_index": index, "entries": total}
            if self._contracts is not None:
                try:
                    self._contracts.validate("audit_entry", entry)
                except ValueError:
                    return {"ok": False, "broken_index": index, "entries": total}
            if entry["prev_hash"] != expected_prev:
                return {"ok": False, "broken_index": index, "entries": total}
            expected_hash = compute_entry_hash(entry, expected_prev)
            if entry["hash"] != expected_hash:
                return {"ok": False, "broken_index": index, "entries": total}
            expected_prev = expected_hash
        return {"ok": True, "broken_index": None, "entries": total}

    def clear(self):
        with self._lock:
            if self.path.is_file():
                self.path.unlink()
            self._last_hash = None
            self._last_size = None
            self._last_mtime_ns = None


def verify_audit(audit_log):
    """Public helper delegating to ``AuditLog.verify()``."""
    if audit_log is None:
        return {"ok": True, "broken_index": None, "entries": 0}
    return audit_log.verify()
