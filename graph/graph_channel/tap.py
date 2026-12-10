"""The tap: watches every channel frame, decrypts it with the session key and records a channel event.

Events go into the shared world state through its existing interface (world.add_channel_event). The tap does not store
events itself and does not invent a second storage; it only numbers them (ch-000001, ...) after the world's last id.
"""
import base64
import binascii
import json
import logging
import math
import threading
from collections import Counter
from datetime import datetime, timezone

from . import crypto

log = logging.getLogger("precog.channel.tap")
DIRECTIONS = (crypto.DIR_A2T, crypto.DIR_T2A)


def shannon_entropy(data):
    """Bits per byte (0 to 8) of `data`; 0.0 for empty input."""
    if not data:
        return 0.0
    total = len(data)
    return round(-sum(count / total * math.log2(count / total) for count in Counter(data).values()), 4)


def _utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Tap:
    def __init__(self, world, host, session_id, key_provider, clock=_utc, event_handler=None):
        """key_provider: callable returning the 32-byte session key (None until the handshake is done)."""
        self.world, self.host, self.session_id = world, host, session_id
        self._key_provider, self._clock = key_provider, clock
        self._event_handler = event_handler
        self._crypto = None
        self._lock = threading.Lock()
        self.failures = 0

    def _box(self):
        if self._crypto is None:
            key = self._key_provider()
            if key is None:
                return None
            self._crypto = crypto.ChannelCrypto(key, self.session_id)
        return self._crypto

    def _write(self, direction, route, seq, kind, text, ciphertext_len, entropy, file_name, payload=None):
        with self._lock:  # numbering and writing together, so two threads never take the same id
            event_id = self.world.channel_events()[1] + 1
            event = {
                "event_id": "ch-%06d" % event_id, "ts": self._clock(), "session_id": self.session_id, "host": self.host,
                "direction": direction, "route": route, "seq": seq, "kind": kind, "text": text,
                "ciphertext_len": ciphertext_len, "entropy": entropy, "file": file_name}
            self.world.add_channel_event(event)
        if self._event_handler is not None:
            try:
                self._event_handler(event, payload)
            except Exception:
                log.exception("channel event handler failed")
        return event_id

    def observe(self, direction, route, seq, ciphertext):
        """Decrypt one frame and record it. A frame that fails authentication is counted and not recorded."""
        box = self._box()
        if direction not in DIRECTIONS or box is None:
            self.failures += 1
            return None
        try:
            message = json.loads(box.decrypt(direction, seq, ciphertext, enforce_order=False).decode("utf-8"))
        except (crypto.CryptoError, ValueError):
            self.failures += 1
            return None
        if not isinstance(message, dict):
            self.failures += 1
            return None
        text = str(message.get("text", ""))
        file_name, entropy, kind = None, shannon_entropy(text.encode("utf-8")), "command" if direction == crypto.DIR_A2T else "reply"
        payload = None
        if direction == crypto.DIR_T2A and message.get("file"):
            kind, file_name = "exfil", str(message["file"])
            try:
                encoded = message.get("data") or ""
                payload = base64.b64decode(encoded, validate=True) if isinstance(encoded, str) else None
            except (binascii.Error, ValueError):
                payload = None
            entropy = shannon_entropy(payload or b"")
        return self._write(direction, route, seq, kind, text, len(ciphertext), entropy, file_name, payload)

    def record(self, kind, route, text, direction=crypto.DIR_T2A, seq=0):
        """A system event (opened, shadowed, cut) that is not a message on the wire."""
        return self._write(direction, route, seq, kind, text, 0, None, None)
