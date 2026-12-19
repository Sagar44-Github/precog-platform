"""E5: the deception-channel cryptography, measured on the repository modules.

Modules under test (unchanged): graph/graph_channel/crypto.py (X25519 + HKDF-SHA256 + AES-256-GCM, nonce = dir||seq,
AAD = session_id|direction|seq), lead-core/backend/addons/signing.py (Ed25519 single-use confirmation tokens),
detect/detect_events/stego.py (shannon_entropy), graph/graph_channel/decoy.py and honeytoken.py (decoy files).

Measured:
  1. handshake time (two key pairs + both derive_session_key calls)
  2. encrypt / decrypt time and throughput for message sizes 16 B .. 1 MiB (crypto layer only, no socket)
  3. tampering: N random single-bit flips of ciphertext||tag; wrong seq, wrong direction, wrong session id, wrong key
  4. replay: a (seq, ciphertext) pair decrypted twice with enforce_order (receiver) and an encrypt with a reused seq (sender)
  5. Ed25519 confirmations: first use, replay, altered binding, altered signature, expired
  6. diffusion ("avalanche"): 1-bit plaintext change (body and tag), 1-bit key change, 1-bit HKDF salt change
  7. byte entropy of ciphertexts >= 1 KiB and of the decoy files, against the expectation for uniform random bytes
Seeded with SEED for message contents and bit positions; keys come from the OS (as in the product).

Run:  .venv\\Scripts\\python.exe scripts\\paper\\e5_crypto.py
Writes results/paper/e5_crypto.json and results/paper/e5_crypto_timing.csv
"""
import csv
import math
import random
import sys
import time

from common import RESULTS, environment, mean_sd, percentile, write_json

from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # noqa: E402
from detect_events.stego import shannon_entropy  # noqa: E402
from graph_channel import crypto as ch  # noqa: E402
from graph_channel import honeytoken, lsb  # noqa: E402
from graph_channel.decoy import HIGH_ENTROPY_DUMP, STEGO_NOTE  # noqa: E402
from addons.errors import ApiError  # noqa: E402
from addons.signing import ActionSigner  # noqa: E402

SEED = 20261219
N_TAMPER = 10000
N_TRIALS = 1000
SIZES = [16, 64, 256, 1024, 4096, 16384, 65536, 262144, 1048576]
SID = "sess-paper-0001"


def reps_for(size):
    return 2000 if size <= 4096 else (400 if size <= 65536 else 60)


def bitdiff(a, b):
    return sum(bin(x ^ y).count("1") for x, y in zip(a, b))


def expected_uniform_entropy(n, k=256):
    """Miller-Madow first-order expectation of the plug-in entropy (bits) of n i.i.d. uniform bytes."""
    return math.log2(k) - (k - 1) / (2.0 * n * math.log(2))


def main():
    rng = random.Random(SEED)
    out = {"experiment": "E5 channel cryptography", "seed": SEED, "environment": environment()}

    # 1. handshake
    samples = []
    for _ in range(N_TRIALS):
        t0 = time.perf_counter_ns()
        a_priv, a_pub = ch.generate_keypair()
        b_priv, b_pub = ch.generate_keypair()
        k1 = ch.derive_session_key(a_priv, b_pub, SID)
        k2 = ch.derive_session_key(b_priv, a_pub, SID)
        samples.append((time.perf_counter_ns() - t0) / 1000.0)
        assert k1 == k2 and len(k1) == 32
    out["handshake_us"] = {"median": percentile(samples, 0.5), "p95": percentile(samples, 0.95), "n": N_TRIALS,
                           "what": "2x generate_keypair + 2x derive_session_key (X25519 + HKDF-SHA256)"}

    # 2. timing over sizes
    a_priv, a_pub = ch.generate_keypair()
    b_priv, b_pub = ch.generate_keypair()
    key = ch.derive_session_key(a_priv, b_pub, SID)
    timing_rows = []
    for size in SIZES:
        sender, receiver = ch.ChannelCrypto(key, SID), ch.ChannelCrypto(key, SID)
        plaintext = rng.randbytes(size)
        enc, dec = [], []
        for _ in range(reps_for(size)):
            t0 = time.perf_counter_ns()
            seq, ct = sender.encrypt(ch.DIR_A2T, plaintext)
            t1 = time.perf_counter_ns()
            assert receiver.decrypt(ch.DIR_A2T, seq, ct) == plaintext
            t2 = time.perf_counter_ns()
            enc.append((t1 - t0) / 1000.0)
            dec.append((t2 - t1) / 1000.0)
        e50, d50 = percentile(enc, 0.5), percentile(dec, 0.5)
        timing_rows.append({"bytes": size, "reps": len(enc), "encrypt_median_us": e50, "encrypt_p95_us": percentile(enc, 0.95),
                            "decrypt_median_us": d50, "decrypt_p95_us": percentile(dec, 0.95),
                            "encrypt_MBps": size / e50, "decrypt_MBps": size / d50, "overhead_bytes": len(ct) - size})
    out["timing"] = timing_rows

    # 3. tampering
    sender, receiver = ch.ChannelCrypto(key, SID), ch.ChannelCrypto(key, SID)
    rejected = 0
    for _ in range(N_TAMPER):
        pt = rng.randbytes(rng.randint(32, 512))
        seq, ct = sender.encrypt(ch.DIR_A2T, pt)
        damaged = bytearray(ct)
        bit = rng.randrange(len(damaged) * 8)
        damaged[bit // 8] ^= 1 << (bit % 8)
        try:
            receiver.decrypt(ch.DIR_A2T, seq, bytes(damaged), enforce_order=False)
        except ch.AuthenticationError:
            rejected += 1
    binding = {"wrong_seq": 0, "wrong_direction": 0, "wrong_session_id": 0, "wrong_key": 0}
    other_key = ch.derive_session_key(*ch.generate_keypair()[:1], ch.generate_keypair()[1], SID)
    other_session = ch.ChannelCrypto(key, SID + "-x")
    wrong_key_box = ch.ChannelCrypto(other_key, SID)
    for _ in range(N_TRIALS):
        pt = rng.randbytes(64)
        seq, ct = sender.encrypt(ch.DIR_A2T, pt)
        for name, call in (("wrong_seq", lambda: receiver.decrypt(ch.DIR_A2T, seq + 1, ct, enforce_order=False)),
                           ("wrong_direction", lambda: receiver.decrypt(ch.DIR_T2A, seq, ct, enforce_order=False)),
                           ("wrong_session_id", lambda: other_session.decrypt(ch.DIR_A2T, seq, ct, enforce_order=False)),
                           ("wrong_key", lambda: wrong_key_box.decrypt(ch.DIR_A2T, seq, ct, enforce_order=False))):
            try:
                call()
            except ch.AuthenticationError:
                binding[name] += 1
    out["tamper"] = {"single_bit_flips": N_TAMPER, "rejected": rejected, "binding_trials_each": N_TRIALS, "binding_rejected": binding}

    # 4. replay
    recv_replay = sender_reuse = 0
    s2, r2 = ch.ChannelCrypto(key, SID), ch.ChannelCrypto(key, SID)
    for _ in range(N_TRIALS):
        seq, ct = s2.encrypt(ch.DIR_A2T, rng.randbytes(48))
        r2.decrypt(ch.DIR_A2T, seq, ct)
        try:
            r2.decrypt(ch.DIR_A2T, seq, ct)
        except ch.NonceReuseError:
            recv_replay += 1
        try:
            s2.encrypt(ch.DIR_A2T, b"x", seq=seq)
        except ch.NonceReuseError:
            sender_reuse += 1
    out["replay"] = {"trials": N_TRIALS, "receiver_rejected_replayed_frame": recv_replay, "sender_refused_reused_seq": sender_reuse}

    # 5. Ed25519 confirmations
    now = [1_800_000_000.0]
    signer = ActionSigner(clock=lambda: now[0])
    counts = {"first_use_accepted": 0, "replay_rejected": 0, "altered_binding_rejected": 0, "altered_signature_rejected": 0,
              "expired_rejected": 0}
    issue_us, verify_us = [], []
    for i in range(N_TRIALS):
        action, target, mode = "act-%06d" % i, "server-b", rng.choice(["shadow", "cut", "contain"])
        t0 = time.perf_counter_ns()
        token = signer.issue(action, target, mode)
        t1 = time.perf_counter_ns()
        # altered binding and altered signature are checked before the first use (they must not consume the nonce)
        try:
            signer.verify(token, action, "db-server", mode)
        except ApiError:
            counts["altered_binding_rejected"] += 1
        body, sig = token.split(".")
        flipped = sig[:-2] + ("A" if sig[-2] != "A" else "B") + sig[-1]
        try:
            signer.verify(body + "." + flipped, action, target, mode)
        except ApiError:
            counts["altered_signature_rejected"] += 1
        t2 = time.perf_counter_ns()
        try:
            signer.verify(token, action, target, mode)
            counts["first_use_accepted"] += 1
        except ApiError:
            pass
        t3 = time.perf_counter_ns()
        issue_us.append((t1 - t0) / 1000.0)
        verify_us.append((t3 - t2) / 1000.0)
        try:
            signer.verify(token, action, target, mode)
        except ApiError:
            counts["replay_rejected"] += 1
        late = signer.issue(action + "-late", target, mode)
        now[0] += signer.ttl_seconds + 1
        try:
            signer.verify(late, action + "-late", target, mode)
        except ApiError:
            counts["expired_rejected"] += 1
    out["ed25519_confirmations"] = {"trials": N_TRIALS, "ttl_seconds": signer.ttl_seconds, **counts,
                                    "issue_median_us": percentile(issue_us, 0.5), "verify_median_us": percentile(verify_us, 0.5)}

    # 6. diffusion. Fixed-nonce encryptions below are an offline diagnostic only: the protocol never reuses a nonce.
    pt_body, pt_tag, key_body, salt_key = [], [], [], []
    for _ in range(N_TRIALS):
        k = rng.randbytes(32)
        nonce = (1).to_bytes(4, "big") + rng.randrange(1, 2 ** 32).to_bytes(8, "big")
        aad = ch.associated_data(SID, ch.DIR_A2T, 1)
        pt = bytearray(rng.randbytes(256))
        c1 = AESGCM(k).encrypt(nonce, bytes(pt), aad)
        bit = rng.randrange(len(pt) * 8)
        pt[bit // 8] ^= 1 << (bit % 8)
        c2 = AESGCM(k).encrypt(nonce, bytes(pt), aad)
        pt_body.append(bitdiff(c1[:-16], c2[:-16]))
        pt_tag.append(100.0 * bitdiff(c1[-16:], c2[-16:]) / 128)
        k2 = bytearray(k)
        kb = rng.randrange(256)
        k2[kb // 8] ^= 1 << (kb % 8)
        c3 = AESGCM(bytes(k2)).encrypt(nonce, bytes(pt), aad)
        key_body.append(100.0 * bitdiff(c2[:-16], c3[:-16]) / (8 * 256))
        p, q = ch.generate_keypair()
        r, s = ch.generate_keypair()
        sid = "sess-%08d" % rng.randrange(10 ** 8)
        sid2 = sid[:-1] + chr(ord(sid[-1]) ^ 1)
        salt_key.append(100.0 * bitdiff(ch.derive_session_key(p, s, sid), ch.derive_session_key(p, s, sid2)) / 256)
    out["diffusion"] = {"trials": N_TRIALS, "message_bytes": 256,
                        "plaintext_1bit_body_bits_changed": {"mean": mean_sd(pt_body)[0], "min": min(pt_body), "max": max(pt_body)},
                        "plaintext_1bit_tag_bits_changed_pct": dict(zip(("mean", "sd"), mean_sd(pt_tag))),
                        "key_1bit_body_bits_changed_pct": dict(zip(("mean", "sd"), mean_sd(key_body))),
                        "hkdf_salt_1bit_key_bits_changed_pct": dict(zip(("mean", "sd"), mean_sd(salt_key))),
                        "note": "AES-GCM encrypts in counter mode, so a 1-bit plaintext change flips exactly one ciphertext bit; "
                                "diffusion appears in the 128-bit tag and under a key change. Fixed nonces used only in this diagnostic."}

    # 7. entropy (only for >= 1 KiB, see the paper's entropy rule)
    sender = ch.ChannelCrypto(key, SID)
    entropy_rows = []
    text = (b"svc_backup : Wint3r-2026-Backup!\nsystemctl status webapp\nmysql -u backup -p\n" * 20000)
    for size in (1024, 4096, 65536, 1048576):
        pt = text[:size]
        _seq, ct = sender.encrypt(ch.DIR_A2T, pt)
        body = ct[:-16]
        entropy_rows.append({"bytes": size, "plaintext_entropy": shannon_entropy(pt), "ciphertext_entropy": shannon_entropy(body),
                             "expected_uniform_entropy": round(expected_uniform_entropy(size), 4)})
    payroll = honeytoken.HoneytokenSigner(b"k" * 32).embed(honeytoken.cover_image("payroll.png"), "sess-demo")
    org = lsb.embed(honeytoken.cover_image("org-chart.png"), STEGO_NOTE)
    files = {"payroll.png (honeytoken)": payroll, "org-chart.png (LSB note)": org, "telemetry.bin (decoy dump)": HIGH_ENTROPY_DUMP}
    out["entropy"] = {"ciphertexts": entropy_rows,
                      "decoy_files": {name: {"bytes": len(data), "entropy": shannon_entropy(data),
                                             "expected_uniform_entropy": round(expected_uniform_entropy(len(data)), 4)}
                                      for name, data in files.items()},
                      "rule": "Entropy is reported only for >= 1 KiB; an n-byte string cannot exceed log2(n) bits/byte."}
    out["command"] = ".venv\\Scripts\\python.exe scripts\\paper\\e5_crypto.py"
    write_json(RESULTS / "e5_crypto.json", out)
    with open(RESULTS / "e5_crypto_timing.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(timing_rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        for row in timing_rows:
            writer.writerow({k: ("%.4f" % v if isinstance(v, float) else v) for k, v in row.items()})
    print({k: out[k] for k in ("handshake_us", "tamper", "replay", "ed25519_confirmations")})
    print(out["diffusion"])
    print(out["entropy"])


if __name__ == "__main__":
    sys.exit(main())
