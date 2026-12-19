"""Measure byte entropy for supplied text, PNG, gzip, and AES-GCM payloads."""
import csv
import gzip
import json
import math
import platform
import statistics
from pathlib import Path

import numpy as np
import cryptography
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SEED = 0
PAYLOAD_BYTES = 1024
ROOT = Path(__file__).resolve().parents[2]
INPUT = ROOT / "paper_repro" / "input"
COMMANDS = INPUT / "commands.txt"
REPLIES = INPUT / "decoy_replies.txt"
PNG_DIR = INPUT / "png_bytes"
OUT = ROOT / "results" / "paper_repro"
SID = "paper-entropy-evaluation"
DIRECTION = "attacker_to_target"
DIRECTION_ID = 1


def entropy(data):
    if not data:
        return 0.0
    counts = np.bincount(np.frombuffer(data, dtype=np.uint8), minlength=256)
    probs = counts[counts > 0] / len(data)
    return float(-np.sum(probs * np.log2(probs)))


def fixed_payload(text, label):
    raw = text.encode("utf-8")
    if len(raw) > PAYLOAD_BYTES:
        raise ValueError("%s is %d bytes, longer than the %d-byte payload limit" % (label, len(raw), PAYLOAD_BYTES))
    return raw.ljust(PAYLOAD_BYTES, b"\x00")


def read_lines(path, minimum=1):
    if not path.is_file():
        raise SystemExit("Missing input: %s" % path)
    lines = [line for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]
    if len(lines) < minimum:
        raise SystemExit("Need at least %d non-empty lines in %s; found %d" % (minimum, path, len(lines)))
    return lines


def summarize(values):
    return {"n": len(values), "mean_bits_per_byte": statistics.mean(values),
            "sample_sd_bits_per_byte": statistics.stdev(values) if len(values) > 1 else 0.0}


def main():
    np.random.seed(SEED)
    commands = read_lines(COMMANDS, minimum=200)
    replies = read_lines(REPLIES)
    png_files = sorted(PNG_DIR.glob("*.png")) if PNG_DIR.is_dir() else []
    if not png_files:
        raise SystemExit("Supply at least one real PNG in %s for the PNG-byte entropy comparison" % PNG_DIR)

    categories = {}
    rows = []

    def add(category, index, blob):
        value = entropy(blob)
        categories.setdefault(category, []).append(value)
        rows.append([category, index, len(blob), "%.17g" % value])

    command_payloads = []
    for index, text in enumerate(commands):
        payload = fixed_payload(text, "command line %d" % (index + 1))
        command_payloads.append((text, payload))
        add("plain_shell_command", index, payload)
        add("gzip_compressed_command_text", index, gzip.compress(text.encode("utf-8"), mtime=0))
    for index, text in enumerate(replies):
        add("decoy_reply", index, fixed_payload(text, "decoy reply line %d" % (index + 1)))
    for index, file_path in enumerate(png_files):
        add("png_file_bytes", index, file_path.read_bytes())

    key_rng = np.random.default_rng(SEED)
    key = key_rng.integers(0, 256, size=32, dtype=np.uint8).tobytes()
    aead = AESGCM(key)
    ciphertext_body_values = []
    for index, (_, payload) in enumerate(command_payloads, start=1):
        direction = DIRECTION_ID.to_bytes(4, "big")
        seq = index.to_bytes(8, "big")
        nonce = direction + seq
        aad = ("%s|%s|%d" % (SID, DIRECTION, index)).encode("utf-8")
        sealed = aead.encrypt(nonce, payload, aad)  # AESGCM returns 1024 ciphertext bytes plus a 16-byte tag.
        body = sealed[:PAYLOAD_BYTES]
        ciphertext_body_values.append(entropy(body))
        add("aesgcm_ciphertext_body", index - 1, body)
        add("aesgcm_ciphertext_plus_tag", index - 1, sealed)

    clean = categories["plain_shell_command"] + categories["decoy_reply"]
    candidates = sorted(set(clean) | {math.nextafter(max(clean), math.inf)})
    eta = next(value for value in candidates if sum(x >= value for x in clean) / len(clean) <= 0.01)
    theory = 8.0 - 255.0 / (2.0 * PAYLOAD_BYTES * math.log(2.0))
    summary = {"seed": SEED, "payload_bytes": PAYLOAD_BYTES, "text_padding": "UTF-8 then NUL-pad to 1024; reject longer samples",
               "AESGCM": "deterministic test key from NumPy seed 0; direction ID 1; sequence starts at 1; AAD is sid|direction|sequence",
               "ciphertext_entropy_definition": "1024-byte ciphertext body; authentication tag excluded; plus-tag is also reported separately",
               "eta_pooled_plain_and_replies": eta,
               "false_positive_rate_plain": sum(x >= eta for x in categories["plain_shell_command"]) / len(categories["plain_shell_command"]),
               "false_positive_rate_replies": sum(x >= eta for x in categories["decoy_reply"]) / len(categories["decoy_reply"]),
               "ciphertext_body_recall": sum(x >= eta for x in ciphertext_body_values) / len(ciphertext_body_values),
               "theoretical_8_minus_255_over_2nln2": theory,
               "classes": {name: summarize(values) for name, values in categories.items()},
               "python": platform.python_version(), "numpy": np.__version__, "cryptography": cryptography.__version__}
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "p6_entropy_per_payload.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["class", "sample_index", "n_bytes", "H_bits_per_byte"])
        writer.writerows(rows)
    (OUT / "p6_entropy_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print("Wrote results/paper_repro/p6_entropy_summary.json and p6_entropy_per_payload.csv")


if __name__ == "__main__":
    main()
