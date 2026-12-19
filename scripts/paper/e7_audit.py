"""E7: tamper detection of the hash-chained audit log (detect/detect_events/audit.py, unchanged).

A fresh log of L=200 entries is written with AuditLog.record (all five entry types). For each tamper type, T=1000
trials pick a random position k, apply the change to a copy of the file, and call AuditLog.verify(), which returns
the index of the first entry that fails. The expected index is fixed in advance for every type:

  edit            change the summary of entry k, keep its stored hash                         -> k
  edit_rehash     change entry k and recompute its own hash (later entries untouched), k < L-1  -> k+1
  delete          remove entry k, k < L-1                                                       -> k
  insert_copy     insert a copy of a random entry j before position k                           -> k (k+1 if j = k)
  insert_forged   insert a correctly chained forged entry before position k, k < L              -> k+1
  swap            swap entries k and k+1                                                        -> k
Known undetectable cases (no external anchor), each tested T times and expected to verify as intact:
  truncate_tail   delete the last entry
  append_forged   append a correctly chained forged entry at the end
  rehash_suffix   change entry k and recompute every hash from k to the end

Run:  .venv\\Scripts\\python.exe scripts\\paper\\e7_audit.py
Writes results/paper/e7_audit.json
"""
import json
import random
import shutil
import sys
import tempfile
import time
from pathlib import Path

from common import RESULTS, environment, write_json

from detect_events.audit import ENTRY_TYPES, GENESIS_HASH, AuditLog, compute_entry_hash  # noqa: E402

SEED = 99
L = 200
T = 1000


def read_lines(path):
    return [json.loads(l) for l in Path(path).read_text(encoding="utf-8").splitlines() if l.strip()]


def write_lines(path, entries):
    Path(path).write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in entries), encoding="utf-8")


def rechain(entries, start):
    prev = GENESIS_HASH if start == 0 else entries[start - 1]["hash"]
    for i in range(start, len(entries)):
        entries[i]["prev_hash"] = prev
        entries[i]["hash"] = compute_entry_hash(entries[i], prev)
        prev = entries[i]["hash"]
    return entries


def forged(prev_hash, rng):
    entry = {"ts": "2026-12-19T00:00:00Z", "type": rng.choice(ENTRY_TYPES), "ref_id": "forged-%d" % rng.randrange(10 ** 6),
             "summary": "forged entry", "prev_hash": prev_hash}
    entry["hash"] = compute_entry_hash(entry, prev_hash)
    return entry


def main():
    rng = random.Random(SEED)
    work = Path(tempfile.mkdtemp(prefix="precog-audit-paper-"))
    try:
        base = work / "audit.jsonl"
        log = AuditLog(base)
        for i in range(L):
            log.record(ENTRY_TYPES[i % len(ENTRY_TYPES)], "ref-%04d" % i, "event %d on host-%d" % (i, i % 6),
                       ts="2026-12-19T10:%02d:%02dZ" % (i // 60, i % 60))
        intact = log.verify()
        assert intact["ok"] and intact["entries"] == L
        original = read_lines(base)
        trial_path = work / "trial.jsonl"
        checker = AuditLog(trial_path)
        results = {}

        def run(name, make, expect):
            correct, timings = 0, []
            for _ in range(T):
                entries = [dict(e) for e in original]
                k = make(entries)
                write_lines(trial_path, entries)
                t0 = time.perf_counter()
                verdict = checker.verify()
                timings.append((time.perf_counter() - t0) * 1000)
                want = expect(k)
                ok = (verdict["ok"] and want is None) or (not verdict["ok"] and verdict["broken_index"] == want)
                correct += int(ok)
            results[name] = {"trials": T, "correct": correct, "expected": "intact" if expect(0) is None else "first broken index",
                             "verify_ms_mean": sum(timings) / len(timings)}

        def edit(e):
            k = rng.randrange(L); e[k]["summary"] += " (edited)"; return k

        def edit_rehash(e):
            k = rng.randrange(L - 1); e[k]["summary"] += " (edited)"; e[k]["hash"] = compute_entry_hash(e[k], e[k]["prev_hash"]); return k

        def delete(e):
            k = rng.randrange(L - 1); del e[k]; return k

        def insert_copy(e):
            # A copy of entry j placed before position k. If j == k the copy is itself a valid entry k and the first
            # broken link is the original entry k, now at k+1; otherwise the copy breaks the chain at k.
            k = rng.randrange(1, L)
            j = rng.randrange(L)
            e.insert(k, dict(original[j])); return k if j != k else k + 1

        def insert_forged(e):
            k = rng.randrange(L); e.insert(k, forged(GENESIS_HASH if k == 0 else e[k - 1]["hash"], rng)); return k

        def swap(e):
            k = rng.randrange(L - 1); e[k], e[k + 1] = e[k + 1], e[k]; return k

        def truncate_tail(e):
            del e[-1]; return L - 1

        def append_forged(e):
            e.append(forged(e[-1]["hash"], rng)); return L

        def rehash_suffix(e):
            k = rng.randrange(L); e[k]["summary"] += " (edited)"; rechain(e, k); return k

        run("edit", edit, lambda k: k)
        run("edit_rehash", edit_rehash, lambda k: k + 1)
        run("delete", delete, lambda k: k)
        run("insert_copy", insert_copy, lambda k: k)
        run("insert_forged", insert_forged, lambda k: k + 1)
        run("swap", swap, lambda k: k)
        run("truncate_tail", truncate_tail, lambda k: None)
        run("append_forged", append_forged, lambda k: None)
        run("rehash_suffix", rehash_suffix, lambda k: None)
        out = {"experiment": "E7 audit hash chain", "seed": SEED, "entries": L, "trials_per_type": T,
               "environment": environment(), "intact_verify": intact, "results": results,
               "command": ".venv\\Scripts\\python.exe scripts\\paper\\e7_audit.py",
               "note": "truncate_tail, append_forged and rehash_suffix are expected to pass verification: a hash chain "
                       "without an external anchor (published head hash or signature) cannot detect them."}
        write_json(RESULTS / "e7_audit.json", out)
        for k, v in results.items():
            print(k, v)
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
