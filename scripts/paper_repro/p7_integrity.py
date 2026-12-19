"""Test primitive integrity logic only; this does not import PreCog repository modules."""
import hashlib
import json
import platform
from pathlib import Path

import numpy as np
import cryptography
from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SEED = 0
N = 1000
CHAIN_LENGTH = 200
ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "results" / "paper_repro" / "p7_integrity_summary.json"


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")


def chain_hash(previous, record):
    return hashlib.sha256(previous + canonical(record)).digest()


def verify_chain(records, stored_hashes):
    previous = bytes(32)
    for index, record in enumerate(records):
        current = chain_hash(previous, record)
        if current != stored_hashes[index]:
            return index
        previous = current
    return None


def verify_token(public_key, payload_bytes, signature, now, seen):
    try:
        public_key.verify(signature, payload_bytes)
    except InvalidSignature:
        return False, "signature"
    data = json.loads(payload_bytes)
    if data["exp"] < now:
        return False, "expired"
    if data["nonce"] in seen:
        return False, "replay"
    seen.add(data["nonce"])
    return True, "accepted"


def main():
    rng = np.random.default_rng(SEED)
    key = rng.integers(0, 256, size=32, dtype=np.uint8).tobytes()
    aead = AESGCM(key)
    aes_rejected = 0
    for index in range(N):
        nonce = index.to_bytes(12, "big")
        plain = rng.integers(0, 256, size=64, dtype=np.uint8).tobytes()
        sealed = bytearray(aead.encrypt(nonce, plain, b"p7-aes-gcm"))
        byte_index = int(rng.integers(0, len(sealed)))
        sealed[byte_index] ^= 1 << int(rng.integers(0, 8))
        try:
            aead.decrypt(nonce, bytes(sealed), b"p7-aes-gcm")
        except InvalidTag:
            aes_rejected += 1

    signing_seed = rng.integers(0, 256, size=32, dtype=np.uint8).tobytes()
    private_key = Ed25519PrivateKey.from_private_bytes(signing_seed)
    public_key = private_key.public_key()
    now = 2_000_000_000
    valid_tokens, expired_tokens = [], []
    for index in range(N):
        valid = {"sid": "session-%04d" % index, "nonce": "nonce-%04d" % index,
                 "exp": now + 3600, "action": "shadow"}
        expired = {"sid": "session-%04d" % index, "nonce": "expired-%04d" % index,
                   "exp": now - 1, "action": "shadow"}
        valid_bytes, expired_bytes = canonical(valid), canonical(expired)
        valid_tokens.append((valid, valid_bytes, private_key.sign(valid_bytes)))
        expired_tokens.append((expired_bytes, private_key.sign(expired_bytes)))
    seen = set()
    accepted_first = sum(verify_token(public_key, payload, sig, now, seen)[0] for _, payload, sig in valid_tokens)
    replay_rejected = sum(not verify_token(public_key, payload, sig, now, seen)[0] for _, payload, sig in valid_tokens)
    expired_rejected = sum(not verify_token(public_key, payload, sig, now, set())[0] for payload, sig in expired_tokens)
    altered_rejected = 0
    for token, _, signature in valid_tokens:
        altered = dict(token)
        altered["action"] = "altered"
        altered_rejected += not verify_token(public_key, canonical(altered), signature, now, set())[0]

    exact_chain_index = 0
    for chain_number in range(N):
        records = [{"seq": i, "value": "chain-%04d-entry-%03d" % (chain_number, i)} for i in range(CHAIN_LENGTH)]
        hashes, previous = [], bytes(32)
        for record in records:
            previous = chain_hash(previous, record)
            hashes.append(previous)
        edited_index = int(rng.integers(0, CHAIN_LENGTH))
        records[edited_index] = dict(records[edited_index], value="edited")
        exact_chain_index += verify_chain(records, hashes) == edited_index

    result = {"label": "primitive-logic harness; cryptography primitives directly; repository modules not imported",
              "seed": SEED, "N": N, "chain_length": CHAIN_LENGTH,
              "aes_gcm_tamper_rejections": {"k": aes_rejected, "N": N},
              "ed25519_tokens_first_use_accepted": {"k": accepted_first, "N": N},
              "ed25519_replay_rejections": {"k": replay_rejected, "N": N},
              "ed25519_expired_rejections": {"k": expired_rejected, "N": N},
              "ed25519_altered_field_rejections": {"k": altered_rejected, "N": N},
              "hash_chain_verify_exact_edited_index": {"k": exact_chain_index, "N": N},
              "python": platform.python_version(), "numpy": np.__version__, "cryptography": cryptography.__version__}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))
    print("Wrote results/paper_repro/p7_integrity_summary.json")


if __name__ == "__main__":
    main()
