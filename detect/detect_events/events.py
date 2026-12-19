"""Turns detections into security events: the readable alerts every other part of the product uses.

Two kinds of input:
  * process_packets(rows)   - packets already labelled by NIDS's detector. Only alerts become events.
  * process_technique(...)  - a scripted attack-technique event (imitating an attack simulation tool).

Each event follows the security_event contract, is shown to the analyst through the world state,
and is written to the audit log.
"""
import itertools
import math
import threading
from datetime import datetime, timezone
from pathlib import Path

from .audit import utc_now, verify_audit as _verify_audit
from .explain import explain_channel_event, explain_dataset_event, explain_packet, explain_technique
from .stego import PNG_MAGIC, detect_lsb_chi_square, shannon_entropy

ALERT_SEVERITIES = ("HIGH", "MEDIUM", "LOW")
DEFAULT_RISK = {"HIGH": 90.0, "MEDIUM": 65.0, "LOW": 35.0}
HIGH_ENTROPY_THRESHOLD = 7.0
MIN_ENTROPY_DISPLAY_BYTES = 1024
IMAGE_EXTENSIONS = (".png", ".bmp", ".tif", ".tiff", ".gif", ".jpg", ".jpeg", ".webp")
PACKET_FIELDS = (
    "id", "timestamp", "src_ip", "dst_ip", "protocol", "src_port", "dst_port", "packet_size", "flags",
    "anomaly", "risk_score", "suspicious_port", "alert", "severity",
)


def packet_to_dict(packet):
    """Copy the fields we need from a NIDS Packet object (or any object with the same attributes)."""
    return {name: getattr(packet, name, None) for name in PACKET_FIELDS}


def to_iso_utc(value):
    """Accept a datetime or text such as '2026-10-03 10:00:01' and return '2026-10-03T10:00:01Z'.
    A time without a zone is treated as UTC. Anything unreadable becomes 'now' so an alert is never lost."""
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str) and value.strip():
        text = value.strip().replace("Z", "+00:00")
        try:
            moment = datetime.fromisoformat(text)
        except ValueError:
            return utc_now()
    else:
        return utc_now()
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _clamp_score(value, default):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    if number != number:  # NaN
        return default
    return round(max(0.0, min(100.0, number)), 2)


class EventProcessor:
    def __init__(self, hosts, techniques, audit=None, world=None, contracts=None,
                 high_entropy_threshold=HIGH_ENTROPY_THRESHOLD):
        self.hosts = hosts
        self.techniques = techniques
        self.audit = audit
        self.world = world
        self.contracts = contracts
        self.high_entropy_threshold = float(high_entropy_threshold)
        self._lock = threading.Lock()
        self._counter = itertools.count(1)
        self._seen_channel_alerts = set()
        self.skipped_unlabelled = 0

    # ---------- helpers ----------
    def _next_id(self):
        with self._lock:
            return "evt-%06d" % next(self._counter)

    def _finish(self, event):
        """Check the contract, show the event to the world state, write the audit line."""
        if self.contracts is not None:
            self.contracts.validate("security_event", event)
        if self.world is not None:
            self.world.add_alert(event)
        if self.audit is not None:
            self.audit.record("detection", event["event_id"], "%s alert on %s: %s" % (
                event["severity"], event["host"], event["explanation"]), ts=event["ts"])
        return event

    # ---------- inputs ----------
    def process_packets(self, rows):
        """rows: dicts (or packet_to_dict results) of packets labelled by NIDS. Returns the new events."""
        events = []
        for row in rows:
            severity = row.get("severity")
            if severity is None:
                self.skipped_unlabelled += 1
                continue
            if severity not in ALERT_SEVERITIES:
                continue  # NORMAL traffic is not an alert
            src_ip, dst_ip = row.get("src_ip"), row.get("dst_ip")
            port = row.get("dst_port")
            technique = self.techniques.technique_for_port(port) if port is not None else None
            event = {
                "event_id": self._next_id(),
                "ts": to_iso_utc(row.get("timestamp")),
                "host": self.hosts.host_or_address(src_ip),
                "packet_id": row.get("id"),
                "anomaly": row.get("anomaly") == -1,
                "risk_score": _clamp_score(row.get("risk_score"), DEFAULT_RISK[severity]),
                "severity": severity,
                "explanation": explain_packet(
                    self.hosts.name_of(src_ip), self.hosts.name_of(dst_ip), row.get("protocol") or "network",
                    port, row.get("packet_size") if row.get("packet_size") is not None else "unknown", severity, technique),
                "technique_id": technique["id"] if technique else None,
                "technique_name": technique["name"] if technique else None,
                "source": "nids_detector",
            }
            events.append(self._finish(event))
        return events

    def process_technique(self, host, technique_id, note=None, compromise=False, severity="HIGH", risk_score=None):
        """A scripted technique event. Unknown hosts or technique ids are errors, so a typo in a scenario file shows up at once."""
        if not self.hosts.is_known(host):
            raise ValueError("Unknown host '%s'. Known hosts: %s" % (host, ", ".join(self.hosts.host_ids())))
        if severity not in ALERT_SEVERITIES:
            raise ValueError("severity must be one of %s" % ", ".join(ALERT_SEVERITIES))
        technique = self.techniques.require(technique_id)
        event = {
            "event_id": self._next_id(),
            "ts": utc_now(),
            "host": host,
            "packet_id": None,
            "anomaly": True,
            "risk_score": _clamp_score(risk_score, DEFAULT_RISK[severity]),
            "severity": severity,
            "explanation": explain_technique(self.hosts.name_of(host), technique, note, compromise),
            "technique_id": technique["id"],
            "technique_name": technique["name"],
            "source": "scripted",
        }
        return self._finish(event)

    def process_dataset_event(self, row, compromise=False):
        """Publish one bounded dataset-pipeline alert using pack host names and provenance.

        This path is separate from NIDS packet processing: large packs never enter NIDS's
        retained packet table or its whole-table detector reads.
        """
        if not isinstance(row, dict):
            raise ValueError("dataset event must be an object")
        host = row.get("host")
        if not self.hosts.is_known(host):
            raise ValueError("Unknown dataset host '%s'" % host)
        severity = row.get("severity", "HIGH")
        if row.get("blocked"):
            severity = "HIGH"
        elif row.get("source") == "graph_novelty" and severity not in ALERT_SEVERITIES:
            severity = "MEDIUM"
        if severity not in ALERT_SEVERITIES:
            return None
        source = row.get("source")
        if source not in ("dataset_labels", "graph_novelty", "recorded_counterfactual"):
            raise ValueError("source must identify a supported dataset pipeline mode")
        technique_id = row.get("technique_id")
        technique = self.techniques.get(technique_id) if technique_id else None
        if technique_id and technique is None:
            raise ValueError("Unknown mapped technique '%s'" % technique_id)
        event = {
            "event_id": self._next_id(),
            "ts": to_iso_utc(row.get("timestamp")),
            "host": host,
            "packet_id": row.get("packet_id") if isinstance(row.get("packet_id"), int) and not isinstance(row.get("packet_id"), bool) else None,
            "anomaly": source != "dataset_labels" or bool(row.get("label")),
            "risk_score": DEFAULT_RISK[severity],
            "severity": severity,
            "explanation": explain_dataset_event(
                self.hosts.name_of(host), row.get("label"), row.get("attack_class"),
                technique=technique, blocked=bool(row.get("blocked")),
                detector_mode="graph-novelty" if source == "graph_novelty" else "labels",
            ),
            "technique_id": technique["id"] if technique else None,
            "technique_name": technique["name"] if technique else None,
            "source": source,
        }
        return self._finish(event)

    def _channel_alert(self, record, technique_id, fallback_name, detail, risk_score=None):
        event_id = record.get("event_id")
        dedup_key = (event_id, technique_id) if isinstance(event_id, str) and event_id else None
        if dedup_key is not None:
            with self._lock:
                if dedup_key in self._seen_channel_alerts:
                    return None
                self._seen_channel_alerts.add(dedup_key)

        host_raw = record.get("host")
        host = self.hosts.host_or_address(host_raw if isinstance(host_raw, str) else None)
        kind = record.get("kind") if isinstance(record.get("kind"), str) else "channel"
        file_name = record.get("file") if isinstance(record.get("file"), str) and record.get("file").strip() else None
        technique = self.techniques.get(technique_id)
        if technique is None:
            technique_name = fallback_name
        else:
            technique_name = technique["name"]
        severity = "HIGH"
        event = {
            "event_id": self._next_id(),
            "ts": to_iso_utc(record.get("ts")),
            "host": host,
            "packet_id": None,
            "anomaly": True,
            "risk_score": _clamp_score(risk_score, DEFAULT_RISK[severity]),
            "severity": severity,
            "explanation": explain_channel_event(
                self.hosts.name_of(host), kind, file_name=file_name, technique=technique, detail=detail,
            ),
            "technique_id": technique_id,
            "technique_name": technique_name,
            "source": "nids_detector",
        }
        return self._finish(event)

    def process_channel_event(self, record, payload=None):
        """Inspect one channel_event record for LSB steganography (T1027.003) or high-entropy exfil (T1048).

        Returns the raised security_event dict, or None when no alert is warranted,
        the event was already alerted, or required payloads are missing/unavailable.
        """
        if not isinstance(record, dict):
            return None

        event_id = record.get("event_id")
        session_id = record.get("session_id") if isinstance(record.get("session_id"), str) else None
        kind = record.get("kind") if isinstance(record.get("kind"), str) else ""
        file_name = record.get("file") if isinstance(record.get("file"), str) and record.get("file").strip() else None
        text = record.get("text") if isinstance(record.get("text"), str) else ""

        has_payload_bytes = isinstance(payload, (bytes, bytearray, memoryview)) and len(payload) > 0
        payload_is_png = has_payload_bytes and bytes(payload[:len(PNG_MAGIC)]) == PNG_MAGIC
        file_is_image = bool(file_name and Path(file_name).suffix.lower() in IMAGE_EXTENSIONS)
        is_image_event = file_is_image or payload_is_png

        if is_image_event:
            stego_input = None
            if payload is not None:
                if has_payload_bytes:
                    stego_input = bytes(payload)
            elif file_name:
                try:
                    if Path(file_name).is_file():
                        stego_input = file_name
                except OSError:
                    stego_input = None
            if stego_input is not None:
                # Pairs-of-Values (PoV) chi-square test: LSB embedding tends to equalize
                # adjacent (2k, 2k+1) pixel-value frequencies, so a p-value near 1 is
                # suspicious in this detector. This is a heuristic indicator, not proof
                # of steganography.
                stego_result = detect_lsb_chi_square(stego_input)
                if stego_result["suspicious"] and stego_result["input_kind"] == "png":
                    ref_parts = []
                    if isinstance(event_id, str) and event_id:
                        ref_parts.append("channel event %s" % event_id)
                    if session_id:
                        ref_parts.append("session %s" % session_id)
                    prefix = ("In " + ", ".join(ref_parts) + ", ") if ref_parts else ""
                    detail = (
                        "%sLSB chi-square heuristic flagged suspicious pixel distribution "
                        "(score=%.3f, p=%.3f, chi2=%.2f)"
                    ) % (prefix, stego_result["score"], stego_result["p_value"], stego_result["chi_square"])
                    return self._channel_alert(record, "T1027.003", "Steganography", detail)
                if stego_result["input_kind"] == "png" or payload is None:
                    return None
            else:
                return None

        if kind == "exfil":
            raw_entropy = record.get("entropy")
            valid_raw_entropy = (
                float(raw_entropy)
                if isinstance(raw_entropy, (int, float))
                and not isinstance(raw_entropy, bool)
                and math.isfinite(raw_entropy)
                else None
            )

            # Keep alert classification on its original source priority: record entropy,
            # then supplied payload bytes, then an available file, then fallback text.
            classification_entropy = valid_raw_entropy
            display_entropy = None
            payload_size = None
            measured_bytes = None   # size of the real payload bytes or file, when they are at hand
            explicit_empty_payload = isinstance(payload, (bytes, bytearray, memoryview)) and len(payload) == 0
            if payload is not None:
                if isinstance(payload, (bytes, bytearray, memoryview)):
                    payload_size = measured_bytes = len(payload)
                    display_entropy = shannon_entropy(payload) if payload_size > 0 else 0.0
                    if payload_size == 0:
                        # An explicit empty payload is authoritative and cannot alert from metadata.
                        classification_entropy = 0.0
                    elif classification_entropy is None:
                        classification_entropy = display_entropy
            elif file_name:
                try:
                    file_path = Path(file_name)
                    if file_path.is_file():
                        payload_size = measured_bytes = file_path.stat().st_size
                        display_entropy = shannon_entropy(file_path)
                        if classification_entropy is None:
                            classification_entropy = display_entropy
                except OSError:
                    payload_size = None
                    display_entropy = None
                    classification_entropy = valid_raw_entropy

            # Explicit payloads, including b"", must not fall through to another source.
            # Text can still supply display measurements when record entropy classifies the alert.
            if not explicit_empty_payload and display_entropy is None and text:
                text_bytes = text.encode("utf-8")
                payload_size = len(text_bytes)
                display_entropy = shannon_entropy(text_bytes)
                if classification_entropy is None:
                    classification_entropy = display_entropy

            # n bytes can never exceed log2(n) bits/byte (8 at most). A claimed entropy above that ceiling for the real
            # payload is impossible metadata, so the measured value (or the ceiling) classifies instead. The reply text
            # is not the payload, so its length is no ceiling for the tap's entropy.
            if classification_entropy is not None and measured_bytes:
                ceiling = math.log2(min(measured_bytes, 256)) if measured_bytes > 1 else 0.0
                if classification_entropy > ceiling + 1e-9:
                    classification_entropy = display_entropy if display_entropy is not None else ceiling

            if classification_entropy is not None and classification_entropy >= self.high_entropy_threshold:
                ref_parts = []
                if isinstance(event_id, str) and event_id:
                    ref_parts.append("channel event %s" % event_id)
                if session_id:
                    ref_parts.append("session %s" % session_id)
                prefix = ("In " + ", ".join(ref_parts) + ", ") if ref_parts else ""
                if payload_size is not None and payload_size >= MIN_ENTROPY_DISPLAY_BYTES:
                    detail = (
                        "%sShannon entropy=%.4f bits/byte on %d-byte payload "
                        "(alert threshold %.2f)"
                    ) % (prefix, display_entropy, payload_size, self.high_entropy_threshold)
                elif payload_size is not None:
                    detail = (
                        "%sHigh-entropy exfiltration indicator on %d-byte payload "
                        "(numerical entropy omitted under %d bytes)"
                    ) % (prefix, payload_size, MIN_ENTROPY_DISPLAY_BYTES)
                else:
                    detail = (
                        "%sHigh-entropy exfiltration indicator meets or exceeds threshold %.2f "
                        "(payload byte length unavailable)"
                    ) % (prefix, self.high_entropy_threshold)
                return self._channel_alert(record, "T1048", "Exfiltration Over Alternative Protocol", detail)

        return None

    # ---------- shared services ----------
    def audit_record(self, entry_type, ref_id, summary):
        """Other roles (forecasts, containment) write their audit lines through this method."""
        if self.audit is None:
            return None
        return self.audit.record(entry_type, ref_id, summary)

    def verify_audit(self):
        """Verify the audit hash chain through the shared events hook."""
        return _verify_audit(self.audit)

    def reset(self, clear_audit=True):
        """Start a fresh replay: event numbers begin again at evt-000001."""
        with self._lock:
            self._counter = itertools.count(1)
            self._seen_channel_alerts.clear()
            self.skipped_unlabelled = 0
        if clear_audit and self.audit is not None:
            self.audit.clear()
