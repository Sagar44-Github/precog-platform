"""Regression guard for the largest bundled workspace (synth-datacenter-300).

Profiled on 2026-12-18: activation took 1.34 s (most of it JSON-schema validation of 300 hosts), /state answered in
40 ms (25 KB) and /topology in 0.4 s (276 KB). The timeout reported in earlier audits was client-side (the old
force-graph console rendering 300 nodes and 2400 edges in software WebGL), not the backend. These bounds keep it so.
"""
import time

import pytest


@pytest.fixture()
def restore_demo(flask_app):
    yield
    manager = flask_app.extensions.get("precog_workspaces")
    if manager is not None and manager.active.pack_id != "demo-6":
        manager.activate("demo-6")


def test_datacenter_300_activates_and_serves_quickly(logged_in, restore_demo):
    start = time.perf_counter()
    reply = logged_in.post("/api/x/workspaces/synth-datacenter-300/activate", json={"confirm": True})
    activate_s = time.perf_counter() - start
    assert reply.status_code == 200, reply.get_data(as_text=True)
    assert activate_s < 15.0
    start = time.perf_counter()
    state = logged_in.get("/api/x/state")
    assert state.status_code == 200 and len(state.get_json()["graph"]["hosts"]) == 300
    assert time.perf_counter() - start < 3.0
    start = time.perf_counter()
    topology = logged_in.get("/api/x/topology")
    assert topology.status_code == 200
    assert time.perf_counter() - start < 6.0
