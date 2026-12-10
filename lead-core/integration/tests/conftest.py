"""Test set-up. Runs before every test file.

Environment variables are set BEFORE the backend is imported, because NIDS reads its
database address at import time. Each test run uses a fresh temporary database.
"""
import os

import sys

import tempfile
from pathlib import Path

import pytest
from flask.testing import FlaskClient


BACKEND = Path(__file__).resolve().parents[2] / "backend"
REPO_ROOT = BACKEND.parent.parent

\
_tmp = tempfile.mkdtemp(prefix="precog-tests-")
os.environ["DATABASE_URL"] = "sqlite:///" + (Path(_tmp) / "test.db").as_posix()

os.environ["SECRET_KEY"] = "test-secret-key-not-for-real-use"

os.environ["ADMIN_PASSWORD"] = "test-admin-password"
os.environ["ANALYST_PASSWORD"] = "test-analyst-password"
os.environ["VIEWER_PASSWORD"] = "test-viewer-password"

os.environ["DATA_MODE"] = "sample"

os.environ["VALIDATE_CONTRACTS"] = "1"

os.environ["AUTO_TRAIN_MODEL"] = "1"

os.environ["WEB_DIST"] = str(Path(_tmp) / "no-dist-here")
os.environ["PRECOG_DATA_DIR"] = str(Path(_tmp) / "addon-data")

sys.path.insert(0, str(BACKEND))

ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]


@pytest.fixture(scope="session")

def flask_app():
    from run_app import create_app

    app = create_app()
    app.config["TESTING"] = True
    class PrecogTestClient(FlaskClient):
        def open(self, *args, **kwargs):
            method = (kwargs.get("method") or "GET").upper()
            path = str(args[0] if args else kwargs.get("path", ""))
            if method in ("POST", "PUT", "PATCH", "DELETE") and path.startswith("/api/x/") and path != "/api/x/login":
                if "json" not in kwargs and "data" not in kwargs:
                    kwargs["json"] = {}
                headers = dict(kwargs.get("headers") or {})
                headers.setdefault("X-Precog-Request", "1")
                kwargs["headers"] = headers
            return super().open(*args, **kwargs)
    app.test_client_class = PrecogTestClient
    return app


@pytest.fixture()
def ctx(flask_app):
    return flask_app.extensions["precog"]


@pytest.fixture()
def world(flask_app):
    """Reset shared runtime hooks as well as the sample state between tests."""
    ctx = flask_app.extensions["precog"]
    pipeline = flask_app.extensions.get("precog_pipeline")
    if pipeline is not None:
        pipeline.stop()
    replay = ctx["hooks"].get("replay")
    if replay is not None and replay.status().get("state") in ("running", "paused", "waiting_for_decision"):
        replay.stop()
    manager = flask_app.extensions.get("precog_workspaces")
    if manager is not None and manager.active.pack_id != "demo-6":
        manager.activate("demo-6")
    for hook_name in ("events", "graph", "precog"):
        hook = ctx["hooks"].get(hook_name)
        if hook is not None and hasattr(hook, "reset"):
            hook.reset()
    containment = ctx["hooks"].get("containment")
    if containment is not None and hasattr(containment, "reset_for_replay"):
        containment.reset_for_replay()
    from addons.sample_loader import load_samples

    world = ctx["world"]
    world.reset()
    load_samples(world, ctx["config"].contracts_dir)
    return world


@pytest.fixture()
def hooks(ctx):
    """Temporarily isolate hook stand-ins, then restore the app's real role modules."""
    original = dict(ctx["hooks"]._items)
    ctx["hooks"]._items.clear()
    try:
        yield ctx["hooks"]
    finally:
        ctx["hooks"]._items.clear()
        ctx["hooks"]._items.update(original)


@pytest.fixture()
def client(flask_app, world):
    return flask_app.test_client()


@pytest.fixture()
def logged_in(client):
    reply = client.post("/api/x/login", json={"username": "admin", "password": ADMIN_PASSWORD})
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return client


@pytest.fixture(autouse=True)
def restore_role_registry(flask_app):
    """Keep shared add-on roles available even when legacy fixtures isolate hook stand-ins."""
    extension = flask_app.extensions["precog"]
    baseline = extension.setdefault("_test_role_registry", dict(extension["hooks"]._items))
    yield
    hooks = extension["hooks"]
    hooks._items.clear()
    hooks._items.update(baseline)


@pytest.fixture(autouse=True)
def restore_demo_role_passwords(flask_app):
    """Keep role-account password changes inside one integration test."""
    nids = flask_app.extensions["precog"]["nids"]
    session = nids.SessionLocal()
    try:
        previous = {}
        for username in ("analyst", "viewer"):
            user = session.query(nids.User).filter_by(username=username).first()
            previous[username] = user.password_hash if user is not None else None
    finally:
        session.close()
    yield
    session = nids.SessionLocal()
    try:
        for username, password_hash in previous.items():
            user = session.query(nids.User).filter_by(username=username).first()
            if password_hash is None:
                if user is not None:
                    session.delete(user)
            elif user is None:
                session.add(nids.User(username=username, password_hash=password_hash))
            else:
                user.password_hash = password_hash
        session.commit()
    finally:
        session.close()
