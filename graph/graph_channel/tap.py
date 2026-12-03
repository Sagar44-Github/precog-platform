"""The tap: watches every channel frame, decrypts it with the session key and records a channel event.

Events go into the shared world state through its existing interface (world.add_channel_event). The tap does not store
events itself and does not invent a second storage; it only numbers them (ch-000001, ...) after the world's last id.
"""
import json
import math
import threading
from collections import Counter
from datetime import datetime, timezone

from . import crypto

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
    def __init__(self, world, host, session_id, key_provider, clock=_utc):
        """key_provider: callable returning the 32-byte session key (None until the handshake is done)."""
        self.world, self.host, self.session_id = world, host, session_id
        self._key_provider, self._clock = key_provider, clock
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

    def _write(self, direction, route, seq, kind, text, ciphertext_len, entropy, file_name):
        with self._lock:  # numbering and writing together, so two threads never take the same id
            event_id = self.world.channel_events()[1] + 1
            self.world.add_channel_event({
                "event_id": "ch-%06d" % event_id, "ts": self._clock(), "session_id": self.session_id, "host": self.host,
                "direction": direction, "route": route, "seq": seq, "kind": kind, "text": text,
                "ciphertext_len": ciphertext_len, "entropy": entropy, "file": file_name})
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
        text = str(message.get("text", ""))
        file_name, entropy, kind = None, shannon_entropy(text.encode("utf-8")), "command" if direction == crypto.DIR_A2T else "reply"
        if direction == crypto.DIR_T2A and message.get("file"):
            import base64

            kind, file_name = "exfil", str(message["file"])
            entropy = shannon_entropy(base64.b64decode(message.get("data") or ""))
        return self._write(direction, route, seq, kind, text, len(ciphertext), entropy, file_name)

    def record(self, kind, route, text, direction=crypto.DIR_T2A, seq=0):
        """A system event (opened, shadowed, cut) that is not a message on the wire."""
        return self._write(direction, route, seq, kind, text, 0, None, None)
