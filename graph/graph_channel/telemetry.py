"""Engagement telemetry: how long the attacker stayed in the decoy and what they took.

snapshot() returns exactly the shape of the session record's `engagement` field (contracts/session_record):

    {"shadow_started_at": str|None, "commands_after_shadow": int, "engagement_seconds": float, "honeytokens_taken": [str]}
"""
import threading
import time
from datetime import datetime, timezone


def utc_text():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Telemetry:
    def __init__(self, clock=time.monotonic, now_text=utc_text):
        self._clock, self._now_text = clock, now_text
        self._lock = threading.Lock()
        self.reset()

    def reset(self):
        with self._lock:
            self._shadow_started_at = None
            self._started = None      # monotonic time the engagement timer started
            self._stopped = None      # monotonic time it stopped (None while running)
            self._commands = 0
            self._honeytokens = []

    @property
    def running(self):
        with self._lock:
            return self._started is not None and self._stopped is None

    def start_shadow(self):
        """Start the engagement timer. A second call changes nothing."""
        with self._lock:
            if self._started is None:
                self._shadow_started_at = self._now_text()
                self._started = self._clock()

    def record_command(self, route):
        """Count a command that arrived while shadowed (route 'decoy' with the timer running)."""
        with self._lock:
            if route == "decoy" and self._started is not None and self._stopped is None:
                self._commands += 1

    def record_taken(self, file_name, honeytoken):
        with self._lock:
            if honeytoken and file_name not in self._honeytokens:
                self._honeytokens.append(file_name)

    def stop(self):
        """Stop the engagement timer; the duration is frozen from now on."""
        with self._lock:
            if self._started is not None and self._stopped is None:
                self._stopped = self._clock()

    def snapshot(self):
        with self._lock:
            if self._started is None:
                seconds = 0.0
            else:
                seconds = round(max(0.0, (self._stopped if self._stopped is not None else self._clock()) - self._started), 3)
            return {"shadow_started_at": self._shadow_started_at, "commands_after_shadow": self._commands,
                    "engagement_seconds": seconds, "honeytokens_taken": list(self._honeytokens)}
