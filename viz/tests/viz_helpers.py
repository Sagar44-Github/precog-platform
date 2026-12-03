"""Shared helpers for VIZ's tests: path set-up, stand-ins for GRAPH's graph and DETECT's events, and the Rig. (A unique module name, so it never clashes with another role's conftest.)"""
import os
import sys
import tempfile
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
os.environ.setdefault("DATABASE_URL", "sqlite:///" + (Path(tempfile.mkdtemp(prefix="viz-tests-")) / "test.db").as_posix())
for folder in ("lead-core/backend", "viz", "graph", "detect", "lead-core/backend/nids"):
    path = str(REPO_ROOT / folder)
    if path not in sys.path:
        sys.path.insert(0, path)

from addons.contracts import Contracts  # noqa: E402
from addons.hooks import Hooks  # noqa: E402
from addons.world_state import WorldState  # noqa: E402
from viz_containment import ContainmentService  # noqa: E402

HOSTS = [("host-a", "Workstation A", "user"), ("host-b", "Workstation B", "user"), ("server-b", "Web Server B", "dmz")]


class FakeGraph:
    """A tiny stand-in for GRAPH's 'graph' hook, so VIZ's tests do not need GRAPH's code."""

    def __init__(self):
        self.states = {h: "normal" for h, _, _ in HOSTS}

    def host_state(self, host_id):
        if host_id not in self.states:
            raise ValueError("Unknown host '%s'. Known hosts: %s" % (host_id, ", ".join(self.states)))
        return self.states[host_id]

    def set_host_state(self, host_id, state):
        self.host_state(host_id)
        if state not in ("normal", "shadowed", "compromised", "contained"):
            raise ValueError("Unknown state '%s'" % state)
        self.states[host_id] = state

    def snapshot(self):
        return {"hosts": [{"host_id": h, "name": n, "zone": z, "state": self.states[h]} for h, n, z in HOSTS], "edges": [], "compromised_path": []}


class FakeChannel:
    """A tiny stand-in for GRAPH's 'channel' hook for Shadow -> Cut tests."""

    def __init__(self, world=None):
        self.world = world
        self.shadow_calls = []
        self.cut_calls = []
        self.state = "open"
        self.route = "real"
        self.session_id = "ses-000001"

    def shadow(self, host_id):
        self.shadow_calls.append(host_id)
        self.state = "shadowed"
        self.route = "decoy"
        if self.world is not None:
            self.world.set_channel({"state": "shadowed", "session_id": self.session_id, "route": "decoy"})

    def cut(self, host_id):
        self.cut_calls.append(host_id)
        self.state = "cut"
        self.route = None
        if self.world is not None:
            self.world.set_channel({"state": "cut", "session_id": self.session_id, "route": None})

    def status(self):
        return {"state": self.state, "session_id": self.session_id, "route": self.route}

    def telemetry(self):
        return {"shadow_calls": list(self.shadow_calls), "cut_calls": list(self.cut_calls)}


class FakeEvents:
    def __init__(self):
        self.audit = []

    def audit_record(self, entry_type, ref_id, summary):
        self.audit.append((entry_type, ref_id, summary))


class Rig:
    def __init__(self, world, contracts, confirm_seconds=5.0, with_channel=True):
        self.world, self.graph, self.events = world, FakeGraph(), FakeEvents()
        self.channel = FakeChannel(world)
        self.hooks = Hooks()
        self.hooks.register("graph", self.graph)
        self.hooks.register("events", self.events)
        if with_channel:
            self.hooks.register("channel", self.channel)
        self.service = ContainmentService(world, self.hooks, confirm_seconds=confirm_seconds, contracts=contracts, poll=0.01, reeval_wait=3.0)

    def wait(self, check, timeout=5.0):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if check():
                return True
            time.sleep(0.01)
        return False
