"""Shared helpers for the paper experiment scripts (scripts/paper/*.py).

Every script writes its raw output under results/ and prints the command that produced it.
Run from the repository root with the backend environment:  .venv\\Scripts\\python.exe scripts\\paper\\<script>.py
"""
import json
import math
import platform
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RESULTS = ROOT / "results" / "paper"
for folder in ("lead-core/precog", "lead-core/backend", "graph", "detect", "lead-core/integration"):
    path = str(ROOT / folder)
    if path not in sys.path:
        sys.path.insert(0, path)


def git_commit():
    try:
        return subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    except Exception:  # pragma: no cover - git missing
        return None


def environment():
    info = {"python": platform.python_version(), "platform": platform.platform(), "processor": platform.processor(),
            "commit": git_commit(), "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    for name in ("numpy", "networkx", "cryptography", "PIL", "scipy"):
        try:
            module = __import__(name)
            info[name] = getattr(module, "__version__", None)
        except ImportError:
            info[name] = None
    return info


def write_json(path, payload):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=1, sort_keys=False, default=float) + "\n", encoding="utf-8")
    return path


def mean_sd(values):
    values = [float(v) for v in values if v is not None]
    if not values:
        return None, None
    m = sum(values) / len(values)
    if len(values) < 2:
        return m, 0.0
    return m, math.sqrt(sum((v - m) ** 2 for v in values) / (len(values) - 1))


def binomial_se(p, n):
    return math.sqrt(p * (1.0 - p) / n) if n else None


def percentile(values, q):
    values = sorted(values)
    if not values:
        return None
    k = (len(values) - 1) * q
    lo, hi = math.floor(k), math.ceil(k)
    return values[lo] if lo == hi else values[lo] + (values[hi] - values[lo]) * (k - lo)
