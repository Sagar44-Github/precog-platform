"""Crypto Lab: runs the REAL channel cryptography (graph/graph_channel/crypto.py) on user input and explains it.

Pipeline, exactly as the deception channel does it:
    1. X25519 key pairs for the two endpoints          graph_channel.crypto.generate_keypair / from_private_bytes
    2. shared secret, HKDF-SHA256(salt=session id,
       info=b"precog-channel-v1") -> 32-byte key        graph_channel.crypto.derive_session_key
    3. nonce = direction id (4 bytes) || seq (8 bytes), AAD = "session|direction|seq"
    4. AES-256-GCM                                       graph_channel.crypto.ChannelCrypto.encrypt / decrypt

Every number returned comes from those calls. The round-by-round AES/GCM states come from addons.lab.aes_trace and
are only returned after they are checked byte-for-byte against the library output (`verified_against_library`).
"""
from __future__ import annotations

import hashlib
import hmac
import math
import secrets
import statistics
import threading
import time
from collections import Counter, OrderedDict

from ..errors import ApiError
from . import aes_trace

MAX_PLAINTEXT_BYTES = 16384  # traced round by round; whole files go through crypto_tools.SealedFile
TRACE_BLOCKS = 4
MAX_TRACES_PER_USER = 32
BENCH_SIZES = (16, 64, 256, 1024, 4096, 16384, 65536)
MAX_BENCH_SIZE = 1 << 20
MAX_BENCH_RUNS = 400


def _channel():
    from graph_channel import crypto  # imported lazily: graph/ is put on sys.path by the add-on loader

    return crypto


def _ms(start):
    return round((time.perf_counter() - start) * 1000.0, 4)


def shannon_entropy(data: bytes) -> float:
    if not data:
        return 0.0
    counts = Counter(data)
    total = len(data)
    return round(-sum((c / total) * math.log2(c / total) for c in counts.values()), 4)


def _fingerprint(key: bytes) -> str:
    return hashlib.sha256(key).hexdigest()[:16]


def _seeded_private(seed: str, label: str, generation: int) -> bytes:
    """Deterministic 32-byte X25519 scalar for reproducible demos (clamping is applied by X25519 itself)."""
    return hmac.new(seed.encode("utf-8"), ("%s|%d" % (label, generation)).encode("utf-8"), hashlib.sha256).digest()


def _keypair(seed, label, generation):
    crypto = _channel()
    if seed is None:
        return crypto.generate_keypair()
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

    private = X25519PrivateKey.from_private_bytes(_seeded_private(seed, label, generation))
    return (private.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption()),
            private.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw))


def _matrix(hex_block):
    data = bytes.fromhex(hex_block)
    return aes_trace.state_matrix(data) if len(data) == 16 else None


def _equations(first_block, key_fp, nonce_hex, aad_text, tag_hex, h_hex, rounds, shared_fp=""):
    """LaTeX equations, symbolic and with the session's real values substituted. Keys appear only as fingerprints."""
    p0 = first_block.get("plaintext", "") if first_block else ""
    c0 = first_block.get("ciphertext", "") if first_block else ""
    ks0 = first_block.get("keystream", "") if first_block else ""
    ctr0 = first_block.get("counter_block", "") if first_block else ""
    short = lambda h, n=8: (h[:n] + "\\ldots") if len(h) > n else h  # noqa: E731
    return [
        {"id": "x25519", "title": "Key agreement (X25519)",
         "symbolic": r"S = \mathrm{X25519}(a,\,B) = \mathrm{X25519}(b,\,A),\quad A = a\cdot G,\; B = b\cdot G",
         "numeric": r"\mathrm{fp}(S) = \mathrm{SHA256}(S)_{0..7} = \mathtt{%s}\ (\text{equal on both sides})" % shared_fp},
        {"id": "hkdf", "title": "Key derivation (HKDF-SHA256)",
         "symbolic": r"PRK = \mathrm{HMAC}_{salt}(S),\quad K = T(1) = \mathrm{HMAC}_{PRK}(info \,\|\, \mathtt{0x01})",
         "numeric": r"\mathrm{fp}(K) = \mathrm{SHA256}(K)_{0..7} = \mathtt{%s}\ (K\text{ is 256 bits, never shown})" % key_fp},
        {"id": "nonce", "title": "Nonce construction",
         "symbolic": r"N = d_{32} \,\|\, seq_{64},\quad AAD = sid \,\|\, dir \,\|\, seq",
         "numeric": r"N = \mathtt{%s},\quad AAD = \text{``%s''}" % (nonce_hex, aad_text.replace("_", r"\_"))},
        {"id": "round", "title": "AES round function (r = 1 .. %d)" % (rounds - 1),
         "symbolic": r"s_{r} = \mathrm{AddRoundKey}\big(\mathrm{MixColumns}(\mathrm{ShiftRows}(\mathrm{SubBytes}(s_{r-1}))),\,K_r\big)",
         "numeric": r"N_r = %d,\ \text{final round omits MixColumns}" % rounds},
        {"id": "mixcolumns", "title": "MixColumns over GF(2^8)",
         "symbolic": r"\begin{bmatrix}s'_0\\s'_1\\s'_2\\s'_3\end{bmatrix} = \begin{bmatrix}2&3&1&1\\1&2&3&1\\1&1&2&3\\3&1&1&2\end{bmatrix}\begin{bmatrix}s_0\\s_1\\s_2\\s_3\end{bmatrix} \bmod (x^8+x^4+x^3+x+1)",
         "numeric": r"\text{see per-round state grid}"},
        {"id": "ctr", "title": "Counter-mode encryption (block 0)",
         "symbolic": r"C_i = P_i \oplus E_K(\mathrm{inc}_{32}^{\,i}(J_0)),\quad J_0 = N \,\|\, 0^{31}1",
         "numeric": r"\mathtt{%s} = \mathtt{%s} \oplus E_K(\mathtt{%s}) = \mathtt{%s} \oplus \mathtt{%s}" % (
             short(c0, 16), short(p0, 16), short(ctr0, 16), short(p0, 16), short(ks0, 16))},
        {"id": "ghash", "title": "Authentication (GHASH)",
         "symbolic": r"H = E_K(0^{128}),\quad X_i = (X_{i-1} \oplus B_i)\cdot H \in GF(2^{128}),\quad T = E_K(J_0) \oplus X_m",
         "numeric": r"H = \mathtt{%s},\quad T = \mathtt{%s}" % (short(h_hex, 16), tag_hex)},
    ]


class CryptoLab:
    def __init__(self):
        self._lock = threading.Lock()
        self._traces = {}          # user -> OrderedDict(trace_id -> record)
        self.results = {}          # user -> {"benchmarks": [...], "avalanche": [...], "entropy": [...]}

    # ---------- storage ----------
    def _store(self, user, record):
        with self._lock:
            bucket = self._traces.setdefault(user, OrderedDict())
            bucket[record["trace_id"]] = record
            while len(bucket) > MAX_TRACES_PER_USER:
                bucket.popitem(last=False)

    def _get(self, user, trace_id):
        if not isinstance(trace_id, str) or not trace_id:
            raise ApiError("bad_request", "'trace_id' must be a trace id returned by /lab/crypto/encrypt.", 400)
        with self._lock:
            record = self._traces.get(user, {}).get(trace_id)
        if record is None:
            raise ApiError("not_found", "No crypto trace %s for this user (traces are kept in memory)." % trace_id, 404)
        return record

    def _result_bucket(self, user):
        with self._lock:
            return self.results.setdefault(user, {"benchmarks": [], "avalanche": [], "entropy": [], "traces": []})

    # ---------- encrypt ----------
    def encrypt(self, user, plaintext, session_id=None, direction=None, seed=None):
        crypto = _channel()
        if not isinstance(plaintext, str):
            raise ApiError("bad_request", "'plaintext' must be text.", 400)
        data = plaintext.encode("utf-8")
        if not data:
            raise ApiError("bad_request", "'plaintext' must not be empty.", 400)
        if len(data) > MAX_PLAINTEXT_BYTES:
            raise ApiError("too_large", "'plaintext' is limited to %d bytes in the lab." % MAX_PLAINTEXT_BYTES, 413)
        direction = direction or crypto.DIR_A2T
        if direction not in crypto.DIRECTIONS:
            raise ApiError("bad_request", "'direction' must be one of %s." % ", ".join(crypto.DIRECTIONS), 400)
        if seed is not None and (not isinstance(seed, str) or not seed.strip() or len(seed) > 64):
            raise ApiError("bad_request", "'seed' must be 1-64 characters when given.", 400)
        session_id = session_id or ("lab-" + (hashlib.sha256(seed.encode()).hexdigest()[:10] if seed else secrets.token_hex(5)))
        if not isinstance(session_id, str) or len(session_id) > 64:
            raise ApiError("bad_request", "'session_id' must be text up to 64 characters.", 400)

        stages = []
        t = time.perf_counter()
        a_priv, a_pub = _keypair(seed, "attacker", 0)
        b_priv, b_pub = _keypair(seed, "target", 0)
        stages.append({"id": "keygen", "label": "X25519 key pairs", "ms": _ms(t),
                       "values": {"attacker_public": a_pub.hex(), "target_public": b_pub.hex(),
                                  "attacker_private_fingerprint": _fingerprint(a_priv),
                                  "target_private_fingerprint": _fingerprint(b_priv)}})

        t = time.perf_counter()
        from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
        shared_a = X25519PrivateKey.from_private_bytes(a_priv).exchange(X25519PublicKey.from_public_bytes(b_pub))
        shared_b = X25519PrivateKey.from_private_bytes(b_priv).exchange(X25519PublicKey.from_public_bytes(a_pub))
        stages.append({"id": "exchange", "label": "Shared secret (both sides)", "ms": _ms(t),
                       "values": {"shared_secret_fingerprint": _fingerprint(shared_a), "both_sides_equal": shared_a == shared_b}})

        t = time.perf_counter()
        key = crypto.derive_session_key(a_priv, b_pub, session_id)          # the channel's real derivation
        key_peer = crypto.derive_session_key(b_priv, a_pub, session_id)
        hkdf_ms = _ms(t)
        traced_key, hkdf_trace = aes_trace.hkdf_sha256_trace(shared_a, session_id.encode("utf-8"), crypto.HKDF_INFO, crypto.KEY_LEN)
        if traced_key != key or key != key_peer:
            raise ApiError("trace_mismatch", "HKDF trace did not reproduce the channel key.", 500)
        stages.append({"id": "hkdf", "label": "HKDF-SHA256 session key", "ms": hkdf_ms,
                       "values": {"salt": session_id, "info": crypto.HKDF_INFO.decode(),
                                  "prk_fingerprint": _fingerprint(bytes.fromhex(hkdf_trace["prk"])),
                                  "key_fingerprint": _fingerprint(key),
                                  "verified_against_library": True}})

        box = crypto.ChannelCrypto(key, session_id)
        t = time.perf_counter()
        seq, sealed = box.encrypt(direction, data)
        gcm_ms = _ms(t)
        nonce = crypto._nonce(direction, seq)
        aad = crypto.associated_data(session_id, direction, seq)
        ciphertext, tag = sealed[:-16], sealed[-16:]
        stages.append({"id": "nonce", "label": "Nonce and associated data", "ms": 0.0,
                       "values": {"direction": direction, "direction_id": crypto.DIRECTIONS[direction], "seq": seq,
                                  "nonce": nonce.hex(), "aad": aad.decode("utf-8")}})

        t = time.perf_counter()
        traced_ct, traced_tag, gcm = aes_trace.gcm_encrypt(key, nonce, data, aad, trace_blocks=TRACE_BLOCKS)
        trace_ms = _ms(t)
        verified = traced_ct == ciphertext and traced_tag == tag
        if not verified:
            raise ApiError("trace_mismatch", "The AES-GCM trace did not reproduce the library ciphertext.", 500)
        for block in gcm["blocks"]:
            for rnd in block.get("rounds", []):
                for stage in rnd["stages"]:
                    stage["matrix"] = _matrix(stage["state"])
        stages.append({"id": "aes_gcm", "label": "AES-256-GCM (library)", "ms": gcm_ms,
                       "values": {"ciphertext": ciphertext.hex(), "tag": tag.hex(), "rounds": gcm["rounds"],
                                  "trace_ms": trace_ms, "verified_against_library": verified}})

        entropy = shannon_entropy(ciphertext)
        trace_id = "ct-" + secrets.token_hex(6)
        record = {"trace_id": trace_id, "session_id": session_id, "direction": direction, "seq": seq, "key": key,
                  "nonce": nonce, "aad": aad, "ciphertext": ciphertext, "tag": tag, "plaintext": data, "generation": 0,
                  "seed": seed, "priv": (a_priv, b_priv), "created": time.time()}
        self._store(user, record)
        bucket = self._result_bucket(user)
        bucket["entropy"].append({"trace_id": trace_id, "bytes": len(data), "plaintext_entropy": shannon_entropy(data),
                                  "ciphertext_entropy": entropy})
        bucket["traces"].append({"trace_id": trace_id, "bytes": len(data), "stages": {s["id"]: s["ms"] for s in stages}})
        del bucket["entropy"][:-200], bucket["traces"][:-200]
        histogram = [0] * 16
        for byte in ciphertext:
            histogram[byte >> 4] += 1
        return {
            "trace_id": trace_id, "simulation": True, "algorithm": "X25519 + HKDF-SHA256 + AES-256-GCM",
            "source": "graph/graph_channel/crypto.py (ChannelCrypto, derive_session_key)",
            "session_id": session_id, "direction": direction, "seq": seq, "plaintext_bytes": len(data),
            "plaintext_hex": data.hex(), "ciphertext": ciphertext.hex(), "tag": tag.hex(), "nonce": nonce.hex(),
            "aad": aad.decode("utf-8"), "key_fingerprint": _fingerprint(key),
            "verified_against_library": verified, "stages": stages,
            "aes": {"rounds": gcm["rounds"], "round_key_fingerprints": gcm["round_key_fingerprints"],
                    "key_schedule": gcm["key_schedule"],
                    "h": gcm["h"], "j0": gcm["j0"], "ek_j0": gcm["ek_j0"], "s": gcm["s"],
                    "blocks": gcm["blocks"], "traced_blocks": min(TRACE_BLOCKS, len(gcm["blocks"])),
                    "total_blocks": len(gcm["blocks"]), "ghash": gcm["ghash"]},
            "entropy": {"plaintext": shannon_entropy(data), "ciphertext": entropy, "histogram16": histogram},
            "timing_ms": {s["id"]: s["ms"] for s in stages} | {"trace": trace_ms},
            "equations": _equations(gcm["blocks"][0] if gcm["blocks"] else None, _fingerprint(key), nonce.hex(),
                                    aad.decode("utf-8"), tag.hex(), gcm["h"], gcm["rounds"], _fingerprint(shared_a)),
        }

    # ---------- decrypt ----------
    def decrypt(self, user, trace_id):
        crypto = _channel()
        record = self._get(user, trace_id)
        box = crypto.ChannelCrypto(record["key"], record["session_id"])
        t = time.perf_counter()
        error = None
        try:
            plaintext = box.decrypt(record["direction"], record["seq"], record["ciphertext"] + record["tag"])
        except crypto.CryptoError as exc:
            plaintext, error = None, "%s: %s" % (type(exc).__name__, exc)
        library_ms = _ms(t)
        t = time.perf_counter()
        traced_plain, trace = aes_trace.gcm_decrypt(record["key"], record["nonce"], record["ciphertext"], record["tag"],
                                                    record["aad"], trace_blocks=TRACE_BLOCKS)
        trace_ms = _ms(t)
        for block in trace["blocks"]:
            for rnd in block.get("inverse_check", {}).get("rounds", []):
                for stage in rnd["stages"]:
                    stage["matrix"] = _matrix(stage["state"])
        return {"trace_id": trace_id, "ok": plaintext is not None, "error": error,
                "plaintext": plaintext.decode("utf-8", "replace") if plaintext is not None else None,
                "matches_original": plaintext == record["plaintext"], "trace_matches_library": traced_plain == plaintext,
                "key_generation": record["generation"], "timing_ms": {"library": library_ms, "trace": trace_ms},
                "trace": trace,
                "equations": [{"id": "verify", "title": "Verify before decrypt",
                               "symbolic": r"T' = E_K(J_0) \oplus \mathrm{GHASH}_H(A, C),\quad \text{accept} \iff T' = T",
                               "numeric": r"T' = \mathtt{%s},\ T = \mathtt{%s}" % (trace["expected_tag"], trace["received_tag"])},
                              {"id": "ctr-inv", "title": "Counter mode is its own inverse",
                               "symbolic": r"P_i = C_i \oplus E_K(\mathrm{inc}_{32}^{\,i}(J_0))",
                               "numeric": r"\text{%d block(s) decrypted}" % len(trace["blocks"])}]}

    # ---------- tamper and avalanche ----------
    def tamper(self, user, trace_id, bits, target="ciphertext"):
        crypto = _channel()
        record = self._get(user, trace_id)
        if target not in ("ciphertext", "tag", "aad", "nonce"):
            raise ApiError("bad_request", "'target' must be ciphertext, tag, aad or nonce.", 400)
        original = {"ciphertext": record["ciphertext"], "tag": record["tag"], "aad": record["aad"], "nonce": record["nonce"]}[target]
        total_bits = len(original) * 8
        if not isinstance(bits, list) or not bits or len(bits) > 64:
            raise ApiError("bad_request", "'bits' must be a list of 1 to 64 bit positions.", 400)
        if any(isinstance(b, bool) or not isinstance(b, int) or b < 0 or b >= total_bits for b in bits):
            raise ApiError("bad_request", "Each bit position must be between 0 and %d." % (total_bits - 1), 400)
        mutated = bytearray(original)
        for b in set(bits):
            mutated[b // 8] ^= 0x80 >> (b % 8)
        mutated = bytes(mutated)
        ct = mutated if target == "ciphertext" else record["ciphertext"]
        tag = mutated if target == "tag" else record["tag"]
        aad = mutated if target == "aad" else record["aad"]
        nonce = mutated if target == "nonce" else record["nonce"]

        # 1. the real channel refuses it (ciphertext/tag edits go through ChannelCrypto unchanged; AAD and nonce are
        #    derived from session/direction/seq there, so those edits are checked with the same AESGCM primitive).
        library_error = None
        try:
            if target in ("ciphertext", "tag"):
                crypto.ChannelCrypto(record["key"], record["session_id"]).decrypt(record["direction"], record["seq"], ct + tag)
            else:
                from cryptography.hazmat.primitives.ciphers.aead import AESGCM
                AESGCM(record["key"]).decrypt(nonce, ct + tag, aad)
        except crypto.AuthenticationError as exc:
            library_error = "AuthenticationError: %s" % exc
        except Exception as exc:  # InvalidTag from the raw primitive
            library_error = "%s: message failed authentication" % type(exc).__name__
        _, trace = aes_trace.gcm_decrypt(record["key"], nonce, ct, tag, aad, trace_blocks=0)
        result = {"trace_id": trace_id, "target": target, "flipped": sorted(set(bits)),
                  "original": original.hex(), "tampered": mutated.hex(),
                  "difference": aes_trace.bit_diff(original, mutated),
                  "authenticated": library_error is None, "library_error": library_error,
                  "tag_check": {"expected": trace["expected_tag"], "received": trace["received_tag"],
                                "xor": trace["tag_xor"], "differing_bits": aes_trace.bit_diff(
                                    bytes.fromhex(trace["expected_tag"]), bytes.fromhex(trace["received_tag"]))["flipped_bits"]}}
        result["avalanche"] = self.avalanche(user, record, bits[0] % (len(record["plaintext"]) * 8))
        return result

    def avalanche(self, user, record, bit):
        """Honest diffusion numbers for the SAME key: what changes when one input bit changes.

        - plaintext bit -> GCM ciphertext: CTR mode is a stream cipher, so exactly one ciphertext bit changes;
        - plaintext bit -> GCM tag: the GHASH/E_K(J0) tag changes in about half its bits;
        - AES-256 block: one plaintext bit and one key bit change about half the output bits (strict avalanche).
        Nonce reuse below is analysis only; the channel never reuses a (key, nonce) pair.
        """
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM

        key, nonce, aad, pt = record["key"], record["nonce"], record["aad"], record["plaintext"]
        flipped = bytearray(pt)
        flipped[bit // 8] ^= 0x80 >> (bit % 8)
        a = AESGCM(key).encrypt(nonce, pt, aad)
        b = AESGCM(key).encrypt(nonce, bytes(flipped), aad)
        ct_diff = aes_trace.bit_diff(a[:-16], b[:-16])
        tag_diff = aes_trace.bit_diff(a[-16:], b[-16:])
        round_keys = aes_trace.expand_key(key)
        block = (pt + b"\x00" * 16)[:16]
        block2 = bytearray(block)
        block2[(bit % 128) // 8] ^= 0x80 >> (bit % 8)
        e1, _ = aes_trace.encrypt_block(round_keys, block)
        e2, rounds2 = aes_trace.encrypt_block(round_keys, bytes(block2), trace=True)
        _, rounds1 = aes_trace.encrypt_block(round_keys, block, trace=True)
        per_round = []
        for r1, r2 in zip(rounds1, rounds2):
            s1 = bytes.fromhex(r1["stages"][-1]["state"])
            s2 = bytes.fromhex(r2["stages"][-1]["state"])
            per_round.append({"round": r1["round"], "differing_bits": aes_trace.bit_diff(s1, s2)["flipped_bits"]})
        key2 = bytearray(key)
        key2[0] ^= 0x01
        e3, _ = aes_trace.encrypt_block(aes_trace.expand_key(bytes(key2)), block)
        block_diff = aes_trace.bit_diff(e1, e2)
        key_diff = aes_trace.bit_diff(e1, e3)
        out = {"bit": bit,
               "gcm_ciphertext": {"flipped_bits": ct_diff["flipped_bits"], "total_bits": ct_diff["total_bits"], "percent": ct_diff["percent"]},
               "gcm_tag": {"flipped_bits": tag_diff["flipped_bits"], "total_bits": 128, "percent": tag_diff["percent"], "bits": tag_diff["bits"]},
               "aes_block_plaintext_bit": {"flipped_bits": block_diff["flipped_bits"], "total_bits": 128, "percent": block_diff["percent"], "bits": block_diff["bits"]},
               "aes_block_key_bit": {"flipped_bits": key_diff["flipped_bits"], "total_bits": 128, "percent": key_diff["percent"]},
               "per_round_diffusion": per_round,
               "note": "Analysis only: the same nonce is reused here to isolate diffusion; the channel never does this."}
        bucket = self._result_bucket(user)
        bucket["avalanche"].append({"trace_id": record["trace_id"], "bit": bit, "gcm_ciphertext_pct": ct_diff["percent"],
                                    "gcm_tag_pct": tag_diff["percent"], "aes_block_pct": block_diff["percent"],
                                    "aes_key_pct": key_diff["percent"]})
        del bucket["avalanche"][:-200]
        return out

    # ---------- key rotation ----------
    def rotate(self, user, trace_id):
        crypto = _channel()
        record = self._get(user, trace_id)
        old_key = record["key"]
        generation = record["generation"] + 1
        t = time.perf_counter()
        a_priv, a_pub = _keypair(record["seed"], "attacker", generation)
        b_priv, b_pub = _keypair(record["seed"], "target", generation)
        new_key = crypto.derive_session_key(a_priv, b_pub, record["session_id"])
        rotate_ms = _ms(t)
        stale_error = None
        try:  # the old ciphertext under the NEW key must fail authentication
            crypto.ChannelCrypto(new_key, record["session_id"]).decrypt(record["direction"], record["seq"], record["ciphertext"] + record["tag"])
        except crypto.AuthenticationError as exc:
            stale_error = "AuthenticationError: %s" % exc
        box = crypto.ChannelCrypto(new_key, record["session_id"])
        seq, sealed = box.encrypt(record["direction"], record["plaintext"])
        with self._lock:
            record.update(key=new_key, generation=generation, seq=seq, nonce=crypto._nonce(record["direction"], seq),
                          aad=crypto.associated_data(record["session_id"], record["direction"], seq),
                          ciphertext=sealed[:-16], tag=sealed[-16:], priv=(a_priv, b_priv))
        return {"trace_id": trace_id, "generation": generation, "old_fingerprint": _fingerprint(old_key),
                "new_fingerprint": _fingerprint(new_key), "attacker_public": a_pub.hex(), "target_public": b_pub.hex(),
                "key_bits_changed": aes_trace.bit_diff(old_key, new_key)["flipped_bits"],
                "old_ciphertext_under_new_key": {"authenticated": stale_error is None, "error": stale_error},
                "reencrypted": {"ciphertext": sealed[:-16].hex(), "tag": sealed[-16:].hex(), "seq": seq},
                "timing_ms": {"rotate": rotate_ms}}

    # ---------- benchmark ----------
    def benchmark(self, user, sizes=None, runs=50):
        crypto = _channel()
        sizes = list(sizes) if sizes is not None else list(BENCH_SIZES)
        if not sizes or len(sizes) > 12 or any(isinstance(s, bool) or not isinstance(s, int) or s < 1 or s > MAX_BENCH_SIZE for s in sizes):
            raise ApiError("bad_request", "'sizes' must be 1-12 whole numbers between 1 and %d bytes." % MAX_BENCH_SIZE, 400)
        if isinstance(runs, bool) or not isinstance(runs, int) or runs < 3 or runs > MAX_BENCH_RUNS:
            raise ApiError("bad_request", "'runs' must be between 3 and %d." % MAX_BENCH_RUNS, 400)
        rows = []
        import os

        handshake = []
        for _ in range(min(runs, 50)):
            t = time.perf_counter_ns()
            a_priv, a_pub = crypto.generate_keypair()
            b_priv, b_pub = crypto.generate_keypair()
            crypto.derive_session_key(a_priv, b_pub, "bench")
            handshake.append((time.perf_counter_ns() - t) / 1e6)
        key = os.urandom(32)
        for size in sorted(set(sizes)):
            data = os.urandom(size)
            box = crypto.ChannelCrypto(key, "bench-%d" % size)
            enc, dec = [], []
            box.encrypt(crypto.DIR_A2T, data)  # warm-up
            reader = crypto.ChannelCrypto(key, "bench-%d" % size)
            last = None
            for _ in range(runs):
                t = time.perf_counter_ns()
                seq, sealed = box.encrypt(crypto.DIR_A2T, data)
                enc.append((time.perf_counter_ns() - t) / 1e6)
                t = time.perf_counter_ns()
                reader.decrypt(crypto.DIR_A2T, seq, sealed)
                dec.append((time.perf_counter_ns() - t) / 1e6)
                last = sealed
            mean = statistics.fmean(enc)
            rows.append({"bytes": size, "runs": runs,
                         "encrypt_ms": {"mean": round(mean, 5), "std": round(statistics.pstdev(enc), 5), "min": round(min(enc), 5),
                                        "max": round(max(enc), 5), "median": round(statistics.median(enc), 5)},
                         "decrypt_ms": {"mean": round(statistics.fmean(dec), 5), "std": round(statistics.pstdev(dec), 5),
                                        "min": round(min(dec), 5), "max": round(max(dec), 5)},
                         "throughput_mb_s": round(size / (mean / 1000.0) / 1e6, 3) if mean > 0 else None,
                         "ciphertext_entropy": shannon_entropy(last[:-16])})
        result = {"algorithm": "AES-256-GCM via graph_channel.crypto.ChannelCrypto", "runs": runs, "rows": rows,
                  "handshake_ms": {"what": "2x X25519 keygen + exchange + HKDF", "mean": round(statistics.fmean(handshake), 5),
                                   "std": round(statistics.pstdev(handshake), 5), "min": round(min(handshake), 5),
                                   "max": round(max(handshake), 5), "runs": len(handshake)},
                  "measured_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
        bucket = self._result_bucket(user)
        bucket["benchmarks"].append(result)
        del bucket["benchmarks"][:-10]
        return result
