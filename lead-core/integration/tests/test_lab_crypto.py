"""Crypto Lab routes: the traced pipeline must match the real channel code byte for byte."""
import time

import pytest


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """Lab routes are rate limited per user; each test starts with empty buckets."""
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield

PLAIN = "Exfiltrate payroll.csv to 203.0.113.9"


@pytest.mark.parametrize("path", ["/api/x/lab/crypto/encrypt", "/api/x/lab/crypto/decrypt", "/api/x/lab/crypto/tamper",
                                  "/api/x/lab/crypto/rotate", "/api/x/lab/crypto/benchmark"])
def test_crypto_routes_need_login(client, path):
    reply = client.post(path, json={"plaintext": "x", "trace_id": "ct-x"})
    assert reply.status_code == 401
    assert reply.get_json()["error"]["code"] == "not_logged_in"


def _encrypt(client, **body):
    body.setdefault("plaintext", PLAIN)
    reply = client.post("/api/x/lab/crypto/encrypt", json=body)
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return reply.get_json()


def test_encrypt_runs_the_real_channel_and_verifies_the_trace(logged_in):
    data = _encrypt(logged_in, seed="demo")
    assert data["verified_against_library"] is True
    assert data["algorithm"] == "X25519 + HKDF-SHA256 + AES-256-GCM"
    assert [s["id"] for s in data["stages"]] == ["keygen", "exchange", "hkdf", "nonce", "aes_gcm"]
    assert data["stages"][1]["values"]["both_sides_equal"] is True
    assert data["stages"][2]["values"]["verified_against_library"] is True
    assert data["aes"]["rounds"] == 14 and len(data["aes"]["round_key_fingerprints"]) == 15
    first = data["aes"]["blocks"][0]
    assert [r["round"] for r in first["rounds"]] == list(range(15))
    assert [s["op"] for s in first["rounds"][1]["stages"]] == ["SubBytes", "ShiftRows", "MixColumns", "AddRoundKey"]
    assert [s["op"] for s in first["rounds"][14]["stages"]] == ["SubBytes", "ShiftRows", "AddRoundKey"]
    assert len(first["rounds"][1]["stages"][0]["matrix"]) == 4
    assert len(data["ciphertext"]) == 2 * len(PLAIN.encode()) and len(data["tag"]) == 32
    assert len(data["nonce"]) == 24 and data["aad"].endswith("|attacker_to_target|1")
    assert {e["id"] for e in data["equations"]} >= {"x25519", "hkdf", "nonce", "round", "ctr", "ghash"}
    assert 0 < data["entropy"]["ciphertext"] <= 8


def test_seeded_encryption_is_deterministic(logged_in):
    a = _encrypt(logged_in, seed="repeatable")
    b = _encrypt(logged_in, seed="repeatable")
    c = _encrypt(logged_in, seed="different")
    assert a["ciphertext"] == b["ciphertext"] and a["tag"] == b["tag"] and a["key_fingerprint"] == b["key_fingerprint"]
    assert a["key_fingerprint"] != c["key_fingerprint"]


@pytest.mark.parametrize("body,status", [
    ({"plaintext": ""}, 400), ({"plaintext": 5}, 400), ({"plaintext": "x" * 20000}, 413),
    ({"plaintext": "x", "direction": "sideways"}, 400), ({"plaintext": "x", "seed": ""}, 400), ({"plaintext": "x", "seed": "s" * 65}, 400),
])
def test_encrypt_rejects_bad_input(logged_in, body, status):
    assert logged_in.post("/api/x/lab/crypto/encrypt", json=body).status_code == status


def test_decrypt_reverses_and_checks_the_inverse_cipher(logged_in):
    data = _encrypt(logged_in)
    reply = logged_in.post("/api/x/lab/crypto/decrypt", json={"trace_id": data["trace_id"]})
    assert reply.status_code == 200
    out = reply.get_json()
    assert out["ok"] is True and out["plaintext"] == PLAIN and out["matches_original"] is True
    assert out["trace"]["tag_ok"] is True and out["trace_matches_library"] is True
    assert out["trace"]["blocks"][0]["inverse_check"]["matches"] is True
    assert [s["op"] for s in out["trace"]["blocks"][0]["inverse_check"]["rounds"][1]["stages"]] == ["InvShiftRows", "InvSubBytes", "AddRoundKey", "InvMixColumns"]


def test_decrypt_unknown_trace_is_404(logged_in):
    assert logged_in.post("/api/x/lab/crypto/decrypt", json={"trace_id": "ct-nope"}).status_code == 404
    assert logged_in.post("/api/x/lab/crypto/decrypt", json={}).status_code == 400


@pytest.mark.parametrize("target", ["ciphertext", "tag", "aad", "nonce"])
def test_tamper_breaks_authentication(logged_in, target):
    data = _encrypt(logged_in, seed="tamper")
    reply = logged_in.post("/api/x/lab/crypto/tamper", json={"trace_id": data["trace_id"], "bits": [3], "target": target})
    assert reply.status_code == 200, reply.get_data(as_text=True)
    out = reply.get_json()
    assert out["authenticated"] is False and out["library_error"]
    assert out["difference"]["flipped_bits"] == 1
    assert out["tag_check"]["differing_bits"] > 0 or target == "tag"


def test_avalanche_numbers_are_honest(logged_in):
    data = _encrypt(logged_in, seed="aval")
    out = logged_in.post("/api/x/lab/crypto/tamper", json={"trace_id": data["trace_id"], "bits": [9]}).get_json()["avalanche"]
    assert out["gcm_ciphertext"]["flipped_bits"] == 1  # CTR mode: one bit in, one bit out
    assert 25 <= out["gcm_tag"]["percent"] <= 75
    assert 25 <= out["aes_block_plaintext_bit"]["percent"] <= 75
    assert 25 <= out["aes_block_key_bit"]["percent"] <= 75
    assert out["per_round_diffusion"][0]["differing_bits"] == 1 and out["per_round_diffusion"][-1]["differing_bits"] > 30


@pytest.mark.parametrize("bits", [[], [-1], [10 ** 6], [True], "3", list(range(65))])
def test_tamper_rejects_bad_bits(logged_in, bits):
    data = _encrypt(logged_in)
    assert logged_in.post("/api/x/lab/crypto/tamper", json={"trace_id": data["trace_id"], "bits": bits}).status_code == 400


def test_rotation_invalidates_old_ciphertext(logged_in):
    data = _encrypt(logged_in, seed="rotate")
    out = logged_in.post("/api/x/lab/crypto/rotate", json={"trace_id": data["trace_id"]}).get_json()
    assert out["generation"] == 1 and out["old_fingerprint"] != out["new_fingerprint"]
    assert out["old_ciphertext_under_new_key"]["authenticated"] is False
    again = logged_in.post("/api/x/lab/crypto/decrypt", json={"trace_id": data["trace_id"]}).get_json()
    assert again["ok"] is True and again["key_generation"] == 1


def test_benchmark_measures_real_timings(logged_in):
    reply = logged_in.post("/api/x/lab/crypto/benchmark", json={"sizes": [16, 1024, 16384], "runs": 10})
    assert reply.status_code == 200
    out = reply.get_json()
    assert [r["bytes"] for r in out["rows"]] == [16, 1024, 16384]
    for row in out["rows"]:
        stats = row["encrypt_ms"]
        assert 0 < stats["min"] <= stats["mean"] <= stats["max"] and stats["std"] >= 0
        assert row["throughput_mb_s"] > 0 and 7.0 < row["ciphertext_entropy"] <= 8.0 or row["bytes"] < 1024
    assert out["handshake_ms"]["mean"] > 0


@pytest.mark.parametrize("body", [{"runs": 2}, {"runs": 1000}, {"sizes": []}, {"sizes": [0]}, {"sizes": [2 ** 21]}, {"sizes": "16"}])
def test_benchmark_rejects_bad_parameters(logged_in, body):
    assert logged_in.post("/api/x/lab/crypto/benchmark", json=body).status_code == 400


def test_encrypt_performance_sanity(logged_in):
    start = time.perf_counter()
    _encrypt(logged_in, plaintext="A" * 4096)
    assert time.perf_counter() - start < 5.0


def test_no_raw_key_or_key_material_leaves_the_lab(logged_in):
    """Private keys, the shared secret, the HKDF PRK, the session key and its round keys appear only as fingerprints."""
    import hashlib
    import json

    from addons.lab import aes_trace, crypto_lab
    from graph_channel import crypto

    seed = "leak-check"
    data = _encrypt(logged_in, seed=seed)
    a_priv, a_pub = crypto_lab._keypair(seed, "attacker", 0)
    b_priv, b_pub = crypto_lab._keypair(seed, "target", 0)
    key = crypto.derive_session_key(a_priv, b_pub, data["session_id"])
    assert data["key_fingerprint"] == hashlib.sha256(key).digest()[:8].hex()
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
    shared = X25519PrivateKey.from_private_bytes(a_priv).exchange(X25519PublicKey.from_public_bytes(b_pub))
    _, hkdf = aes_trace.hkdf_sha256_trace(shared, data["session_id"].encode(), crypto.HKDF_INFO, crypto.KEY_LEN)
    secrets = {"key": key.hex(), "key_first_8_bytes": key[:8].hex(), "attacker_private": a_priv.hex(),
               "target_private": b_priv.hex(), "shared_secret": shared.hex(), "prk": hkdf["prk"]}
    secrets.update({"round_key_%d" % i: rk.hex() for i, rk in enumerate(aes_trace.expand_key(key))})
    replies = [data]
    trace_id = data["trace_id"]
    replies.append(logged_in.post("/api/x/lab/crypto/decrypt", json={"trace_id": trace_id}).get_json())
    replies.append(logged_in.post("/api/x/lab/crypto/tamper", json={"trace_id": trace_id, "bits": [3], "target": "ciphertext"}).get_json())
    replies.append(logged_in.post("/api/x/lab/crypto/rotate", json={"trace_id": trace_id}).get_json())
    text = json.dumps(replies).lower()
    leaked = [name for name, value in secrets.items() if value.lower() in text]
    assert not leaked, "raw key material in Crypto Lab replies: %s" % leaked
