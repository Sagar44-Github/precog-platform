"""Joins everything to the NIDS Flask app. Called once at start-up from run_app.py."""
import importlib
import hashlib
import json
import logging
import os
import sys
import threading
from dataclasses import dataclass
from pathlib import Path

from .config import Config
from .auth import ensure_demo_accounts
from .contracts import Contracts
from .hooks import Hooks
from .routes import bp
from .sample_loader import load_samples
from .webapp import register_webapp
from .world_state import WorldState
from .signing import ActionSigner
from .workspaces import WorkspaceManager
from .dataset_pipeline import DatasetPipeline
from .uploads import UploadManager, upload_limit

log = logging.getLogger("precog.addons")

# Folders that hold each role's Python packages (added to Python's search path).
ROLE_FOLDERS = ("detect", "graph", "viz", "lead-core/precog")
# Each package may define register(ctx). Missing packages are skipped, never fatal.
ROLE_PACKAGES = ("detect_events", "graph_replay", "graph_channel", "graph_net", "viz_containment", "precog_engine", "addons.incident_engine", "addons.replay_studio", "addons.network_twin", "addons.precog_lab", "addons.governance")


class _AuditContractCompat:
    """Add chain hashes for the current audit writer until DETECT owns that behavior."""

    def __init__(self, contracts):
        self._contracts = contracts
        self._last_hash = None
        self._lock = threading.Lock()

    def validate(self, name, instance):
        if name == "audit_entry" and isinstance(instance, dict) and ("prev_hash" not in instance or "hash" not in instance):
            with self._lock:
                previous = self._last_hash or "GENESIS"
                content = dict(instance, prev_hash=previous)
                canonical = json.dumps(content, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
                digest = hashlib.sha256(canonical).hexdigest()
                instance.update(prev_hash=previous, hash=digest)
                self._last_hash = digest
        return self._contracts.validate(name, instance)

    def reset(self):
        with self._lock:
            self._last_hash = None

    def __getattr__(self, name):
        return getattr(self._contracts, name)


def _bridge_audit_contract(hooks):
    events = hooks.get("events")
    audit = getattr(events, "audit", None) if events is not None else None
    contracts = getattr(audit, "_contracts", None) if audit is not None else None
    if audit is None or contracts is None:
        return
    adapter = _AuditContractCompat(contracts)
    audit._contracts = adapter
    clear = audit.clear

    def clear_and_reset(*args, **kwargs):
        result = clear(*args, **kwargs)
        adapter.reset()
        return result

    audit.clear = clear_and_reset


@dataclass
class AddonContext:
    """What every role module receives in its register(ctx) function."""
    world: WorldState
    hooks: Hooks
    config: Config
    contracts: object
    nids: object
    flask_app: object
    dataset_context: object = None


def _load_role_packages(ctx, packages):
    report = {}
    for name in packages:
        try:
            module = importlib.import_module(name)
        except ModuleNotFoundError as exc:
            # Only "this package is missing" is fine. A missing library inside it is a real error.
            if exc.name == name:
                report[name] = "missing"
                continue
            log.exception("Module %s could not be imported", name)
            report[name] = "error: %s" % exc
            continue
        except Exception as exc:  # a bug in a role's code must not stop the whole server
            log.exception("Module %s could not be imported", name)
            report[name] = "error: %s" % exc
            continue
        register = getattr(module, "register", None)
        if register is None:
            report[name] = "loaded (no register function yet)"
            continue
        try:
            register(ctx)
            report[name] = "registered"
        except Exception as exc:
            log.exception("Module %s failed in register()", name)
            report[name] = "error: %s" % exc
    hooks = getattr(ctx, "hooks", None)
    if hooks is not None:
        _bridge_audit_contract(hooks)
    return report


def register_addons(flask_app, repo_root, nids, packages=ROLE_PACKAGES):
    config = Config.from_env(repo_root)
    max_upload_bytes = upload_limit()
    flask_app.config["MAX_CONTENT_LENGTH"] = max_upload_bytes + 256 * 1024
    flask_app.extensions["precog_upload_max_bytes"] = max_upload_bytes
    # Some isolated role tests deliberately boot add-ons without the NIDS database.
    # Create optional demo accounts only when the real user/password store is available.
    if nids is not None and all(hasattr(nids, name) for name in ("SessionLocal", "User", "bcrypt")):
        ensure_demo_accounts(nids)
    contracts = Contracts(config.contracts_dir) if config.validate_contracts else None
    world = WorldState(contracts)
    hooks = Hooks()
    signer = ActionSigner(os.getenv("SIGNING_KEY") or None, ttl_seconds=config.containment_confirm_seconds)

    for folder in ROLE_FOLDERS:
        path = str(config.repo_root / folder)
        if path not in sys.path:
            sys.path.append(path)

    ctx = AddonContext(world=world, hooks=hooks, config=config, contracts=contracts, nids=nids, flask_app=flask_app)
    load_report = _load_role_packages(ctx, packages)

    flask_app.extensions["precog"] = {
        "world": world, "hooks": hooks, "config": config, "contracts": contracts,
        "nids": nids, "load_report": load_report, "signer": signer,
    }
    # Small role-registration tests and deployments that intentionally omit the pack
    # bundle retain their historical lightweight startup behavior.
    default_pack = config.repo_root / "packs" / "demo-6" / "manifest.json"
    if default_pack.is_file() and hooks.has("graph") and hooks.has("replay") and hooks.has("precog"):
        manager = WorkspaceManager(ctx)
        flask_app.extensions["precog_workspaces"] = manager
        pipeline = DatasetPipeline(ctx, manager)
        flask_app.extensions["precog_pipeline"] = pipeline
        flask_app.extensions["precog_uploads"] = UploadManager(config.data_dir, config.data_dir / "user_packs",
                                                                 config.contracts_dir)
    flask_app.register_blueprint(bp)
    register_webapp(flask_app, config)

    if config.data_mode == "sample":
        load_samples(world, config.contracts_dir)
        log.info("Sample mode: the world state was filled from contracts/samples")
        incidents = hooks.get("incidents")
        if incidents is not None:
            incidents.refresh()
    return ctx
