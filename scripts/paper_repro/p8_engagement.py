"""Summarize supplied replay session records; missing socket/trace fields stay unavailable."""
import csv
import json
import platform
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RECORD_DIR = ROOT / "paper_repro" / "input" / "session_records"
TRACE_CSV = ROOT / "paper_repro" / "input" / "honeytoken_traces.csv"
OUT = ROOT / "results" / "paper_repro" / "p8_engagement_summary.json"


def mean_sd(values):
    return {"mean": statistics.mean(values) if values else None,
            "sample_sd": statistics.stdev(values) if len(values) > 1 else (0.0 if values else None),
            "n": len(values)}


def main():
    files = sorted(RECORD_DIR.rglob("session_record.json")) if RECORD_DIR.is_dir() else []
    if not files:
        raise SystemExit("No supplied session_record.json files found under %s" % RECORD_DIR)
    records = [json.loads(path.read_text(encoding="utf-8")) for path in files]
    commands, seconds = [], []
    socket_values = []
    for record in records:
        engagement = record.get("engagement") or {}
        if "commands_after_shadow" in engagement:
            commands.append(float(engagement["commands_after_shadow"]))
        if "engagement_seconds" in engagement:
            seconds.append(float(engagement["engagement_seconds"]))
        socket_value = record.get("socket_kept_open", engagement.get("socket_kept_open"))
        if isinstance(socket_value, bool):
            socket_values.append(socket_value)

    traces, correct = 0, 0
    if TRACE_CSV.is_file():
        with TRACE_CSV.open(newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                traces += 1
                owner = row.get("owner_session_id", "")
                traced = row.get("traced_session_id", "")
                correct += bool(owner) and owner == traced
    result = {"seed": 0, "python": platform.python_version(), "N_session_records": len(records),
              "socket_open_kept_count": sum(socket_values) if records and len(socket_values) == len(records) else None,
              "socket_status_records_available": len(socket_values),
              "socket_status_note": "Requires boolean socket_kept_open in each record; no inference from engagement fields.",
              "commands_after_shadow": mean_sd(commands), "engagement_seconds": mean_sd(seconds),
              "honeytoken_trace_rows": traces, "honeytokens_traced_to_owner_session": correct if TRACE_CSV.is_file() else None,
              "honeytoken_trace_note": "Optional honeytoken_traces.csv columns: token_id,owner_session_id,traced_session_id."}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    print("Wrote results/paper_repro/p8_engagement_summary.json")


if __name__ == "__main__":
    main()
