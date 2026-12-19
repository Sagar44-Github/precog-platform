"""A traced, pure-Python AES (FIPS-197) and GCM (NIST SP 800-38D) used ONLY to expose intermediate values.

The production channel (graph/graph_channel/crypto.py) encrypts with the `cryptography` package's AESGCM. That library
is a black box, so this module re-computes the same AES-256-GCM operation step by step and records every
intermediate state. Every trace is cross-checked: the ciphertext and tag produced here must equal the library's
output byte for byte (see crypto_lab.verify_against_library). If they ever differ the API refuses to answer.

Nothing in here is used to protect data. It exists so the Crypto Lab can show the real rounds.
"""
from __future__ import annotations

import hashlib as _hashlib


def fingerprint(data) -> str:
    """First 8 bytes of SHA-256, as 16 hex characters: how a key or key-derived value is shown (never raw)."""
    return _hashlib.sha256(bytes(data)).digest()[:8].hex()

# ---------- the AES S-box, computed (not pasted) from the GF(2^8) inverse and the affine map ----------


def _xtime(a: int) -> int:
    a <<= 1
    return (a ^ 0x11B) & 0xFF if a & 0x100 else a


def gf_mul(a: int, b: int) -> int:
    """Multiply two bytes in GF(2^8) modulo x^8 + x^4 + x^3 + x + 1."""
    result = 0
    while b:
        if b & 1:
            result ^= a
        a = _xtime(a)
        b >>= 1
    return result


def _build_sbox():
    inverse = [0] * 256
    for x in range(1, 256):
        for y in range(1, 256):
            if gf_mul(x, y) == 1:
                inverse[x] = y
                break
    sbox = [0] * 256
    for x in range(256):
        b = inverse[x]
        s = b
        for shift in range(1, 5):
            s ^= ((b << shift) | (b >> (8 - shift))) & 0xFF
        sbox[x] = s ^ 0x63
    inv = [0] * 256
    for i, v in enumerate(sbox):
        inv[v] = i
    return sbox, inv


SBOX, INV_SBOX = _build_sbox()
RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1B, 0x36]
ROUNDS = {16: 10, 24: 12, 32: 14}


def hexs(data) -> str:
    return bytes(data).hex()


def state_matrix(block) -> list[list[int]]:
    """AES state as a 4x4 matrix in column-major order (state[r][c] = block[r + 4c])."""
    return [[block[r + 4 * c] for c in range(4)] for r in range(4)]


# ---------- key expansion ----------
def expand_key(key: bytes, trace: list | None = None) -> list[bytes]:
    """FIPS-197 KeyExpansion. Returns the round keys (16 bytes each). Optionally records every word."""
    nk = len(key) // 4
    if len(key) not in ROUNDS:
        raise ValueError("AES key must be 16, 24 or 32 bytes")
    nr = ROUNDS[len(key)]
    words = [list(key[4 * i:4 * i + 4]) for i in range(nk)]
    if trace is not None:
        for i, w in enumerate(words):
            trace.append({"i": i, "word": hexs(w), "source": "key"})
    for i in range(nk, 4 * (nr + 1)):
        temp = list(words[i - 1])
        step = {"i": i, "prev": hexs(temp)}
        if i % nk == 0:
            rot = temp[1:] + temp[:1]
            sub = [SBOX[b] for b in rot]
            rcon = RCON[i // nk - 1]
            temp = [sub[0] ^ rcon] + sub[1:]
            step.update(rot_word=hexs(rot), sub_word=hexs(sub), rcon=f"{rcon:02x}")
        elif nk > 6 and i % nk == 4:
            sub = [SBOX[b] for b in temp]
            temp = sub
            step.update(sub_word=hexs(sub))
        word = [a ^ b for a, b in zip(words[i - nk], temp)]
        words.append(word)
        if trace is not None:
            step.update(word=hexs(word), xor_with=hexs(words[i - nk]), source="schedule")
            trace.append(step)
    return [bytes(sum(words[4 * r:4 * r + 4], [])) for r in range(nr + 1)]


# ---------- round transformations ----------
def sub_bytes(s):
    return [SBOX[b] for b in s]


def inv_sub_bytes(s):
    return [INV_SBOX[b] for b in s]


def shift_rows(s):
    out = list(s)
    for r in range(1, 4):
        row = [s[r + 4 * c] for c in range(4)]
        row = row[r:] + row[:r]
        for c in range(4):
            out[r + 4 * c] = row[c]
    return out


def inv_shift_rows(s):
    out = list(s)
    for r in range(1, 4):
        row = [s[r + 4 * c] for c in range(4)]
        row = row[-r:] + row[:-r]
        for c in range(4):
            out[r + 4 * c] = row[c]
    return out


def mix_columns(s):
    out = list(s)
    for c in range(4):
        a = s[4 * c:4 * c + 4]
        out[4 * c + 0] = gf_mul(a[0], 2) ^ gf_mul(a[1], 3) ^ a[2] ^ a[3]
        out[4 * c + 1] = a[0] ^ gf_mul(a[1], 2) ^ gf_mul(a[2], 3) ^ a[3]
        out[4 * c + 2] = a[0] ^ a[1] ^ gf_mul(a[2], 2) ^ gf_mul(a[3], 3)
        out[4 * c + 3] = gf_mul(a[0], 3) ^ a[1] ^ a[2] ^ gf_mul(a[3], 2)
    return out


def inv_mix_columns(s):
    out = list(s)
    for c in range(4):
        a = s[4 * c:4 * c + 4]
        out[4 * c + 0] = gf_mul(a[0], 14) ^ gf_mul(a[1], 11) ^ gf_mul(a[2], 13) ^ gf_mul(a[3], 9)
        out[4 * c + 1] = gf_mul(a[0], 9) ^ gf_mul(a[1], 14) ^ gf_mul(a[2], 11) ^ gf_mul(a[3], 13)
        out[4 * c + 2] = gf_mul(a[0], 13) ^ gf_mul(a[1], 9) ^ gf_mul(a[2], 14) ^ gf_mul(a[3], 11)
        out[4 * c + 3] = gf_mul(a[0], 11) ^ gf_mul(a[1], 13) ^ gf_mul(a[2], 9) ^ gf_mul(a[3], 14)
    return out


def add_round_key(s, k):
    return [a ^ b for a, b in zip(s, k)]


# ---------- block cipher with full trace ----------
def encrypt_block(round_keys: list[bytes], block: bytes, trace: bool = False):
    """AES forward cipher. Returns (output, rounds) where rounds lists every stage when trace=True."""
    nr = len(round_keys) - 1
    s = list(block)
    rounds = []
    s = add_round_key(s, round_keys[0])
    if trace:
        rounds.append({"round": 0, "stages": [{"op": "AddRoundKey", "state": hexs(s), "round_key_fingerprint": fingerprint(round_keys[0])}],
                       "input": hexs(block)})
    for r in range(1, nr + 1):
        stages = []
        s = sub_bytes(s)
        if trace:
            stages.append({"op": "SubBytes", "state": hexs(s)})
        s = shift_rows(s)
        if trace:
            stages.append({"op": "ShiftRows", "state": hexs(s)})
        if r != nr:
            s = mix_columns(s)
            if trace:
                stages.append({"op": "MixColumns", "state": hexs(s)})
        s = add_round_key(s, round_keys[r])
        if trace:
            stages.append({"op": "AddRoundKey", "state": hexs(s), "round_key_fingerprint": fingerprint(round_keys[r])})
            rounds.append({"round": r, "stages": stages})
    return bytes(s), rounds


def decrypt_block(round_keys: list[bytes], block: bytes, trace: bool = False):
    """AES inverse cipher (FIPS-197 section 5.3) with the same tracing."""
    nr = len(round_keys) - 1
    s = add_round_key(list(block), round_keys[nr])
    rounds = []
    if trace:
        rounds.append({"round": nr, "stages": [{"op": "AddRoundKey", "state": hexs(s), "round_key_fingerprint": fingerprint(round_keys[nr])}],
                       "input": hexs(block)})
    for r in range(nr - 1, -1, -1):
        stages = []
        s = inv_shift_rows(s)
        if trace:
            stages.append({"op": "InvShiftRows", "state": hexs(s)})
        s = inv_sub_bytes(s)
        if trace:
            stages.append({"op": "InvSubBytes", "state": hexs(s)})
        s = add_round_key(s, round_keys[r])
        if trace:
            stages.append({"op": "AddRoundKey", "state": hexs(s), "round_key_fingerprint": fingerprint(round_keys[r])})
        if r != 0:
            s = inv_mix_columns(s)
            if trace:
                stages.append({"op": "InvMixColumns", "state": hexs(s)})
        if trace:
            rounds.append({"round": r, "stages": stages})
    return bytes(s), rounds


# ---------- GCM ----------
R_POLY = 0xE1000000000000000000000000000000


def gf128_mul(x: int, y: int) -> int:
    """Multiplication in GF(2^128) as defined for GHASH (bit-reflected, NIST SP 800-38D Algorithm 1)."""
    z, v = 0, y
    for i in range(127, -1, -1):
        if (x >> i) & 1:
            z ^= v
        v = (v >> 1) ^ R_POLY if v & 1 else v >> 1
    return z


def _blocks(data: bytes):
    return [data[i:i + 16] for i in range(0, len(data), 16)]


def _pad16(data: bytes) -> bytes:
    return data + b"\x00" * ((16 - len(data) % 16) % 16)


def ghash(h: int, aad: bytes, ciphertext: bytes, trace: list | None = None) -> int:
    x = 0
    stream = _pad16(aad) + _pad16(ciphertext) + (len(aad) * 8).to_bytes(8, "big") + (len(ciphertext) * 8).to_bytes(8, "big")
    n_aad = len(_pad16(aad)) // 16
    n_ct = len(_pad16(ciphertext)) // 16
    for index, block in enumerate(_blocks(stream)):
        value = int.from_bytes(block, "big")
        x = gf128_mul(x ^ value, h)
        if trace is not None:
            kind = "aad" if index < n_aad else ("ciphertext" if index < n_aad + n_ct else "lengths")
            trace.append({"i": index + 1, "kind": kind, "block": block.hex(), "x": f"{x:032x}"})
    return x


def gcm_encrypt(key: bytes, nonce: bytes, plaintext: bytes, aad: bytes, trace_blocks: int = 4):
    """AES-GCM with a 96-bit nonce. Returns (ciphertext, tag, trace dict)."""
    if len(nonce) != 12:
        raise ValueError("this trace supports the 96-bit nonce the channel uses")
    schedule: list = []
    round_keys = expand_key(key, schedule)
    h_block, h_rounds = encrypt_block(round_keys, b"\x00" * 16, trace=True)
    h = int.from_bytes(h_block, "big")
    j0 = nonce + b"\x00\x00\x00\x01"
    counter = int.from_bytes(j0, "big")
    ciphertext = bytearray()
    blocks = []
    for index, block in enumerate(_blocks(plaintext)):
        counter_block = ((counter & ~0xFFFFFFFF) | ((counter + index + 1) & 0xFFFFFFFF)).to_bytes(16, "big")
        keystream, rounds = encrypt_block(round_keys, counter_block, trace=index < trace_blocks)
        out = bytes(a ^ b for a, b in zip(block, keystream))
        ciphertext += out
        entry = {"index": index, "counter_block": counter_block.hex(), "keystream": keystream[:len(block)].hex(),
                 "plaintext": block.hex(), "ciphertext": out.hex()}
        if index < trace_blocks:
            entry["rounds"] = rounds
        blocks.append(entry)
    ghash_steps: list = []
    s = ghash(h, aad, bytes(ciphertext), ghash_steps)
    ek_j0, _ = encrypt_block(round_keys, j0)
    tag = (int.from_bytes(ek_j0, "big") ^ s).to_bytes(16, "big")
    return bytes(ciphertext), tag, {
        # Round keys and schedule words are the key itself (AES-256: round keys 0 and 1 are its 32 bytes), so only
        # their fingerprints and the schedule's structure leave this module.
        "round_key_fingerprints": [fingerprint(rk) for rk in round_keys],
        "key_schedule": [{k: v for k, v in step.items() if k in ("i", "source", "rcon")} for step in schedule],
        "h": h_block.hex(),
        "h_rounds": h_rounds,
        "j0": j0.hex(),
        "ek_j0": ek_j0.hex(),
        "blocks": blocks,
        "ghash": ghash_steps,
        "s": f"{s:032x}",
        "tag": tag.hex(),
        "rounds": len(round_keys) - 1,
    }


def gcm_decrypt(key: bytes, nonce: bytes, ciphertext: bytes, tag: bytes, aad: bytes, trace_blocks: int = 4):
    """Verify-then-decrypt as GCM specifies. Returns (plaintext or None, trace)."""
    round_keys = expand_key(key)
    h_block, _ = encrypt_block(round_keys, b"\x00" * 16)
    h = int.from_bytes(h_block, "big")
    j0 = nonce + b"\x00\x00\x00\x01"
    ghash_steps: list = []
    s = ghash(h, aad, ciphertext, ghash_steps)
    ek_j0, _ = encrypt_block(round_keys, j0)
    expected = (int.from_bytes(ek_j0, "big") ^ s).to_bytes(16, "big")
    diff = bytes(a ^ b for a, b in zip(expected, tag))
    ok = len(tag) == 16 and not any(diff)
    trace = {"h": h_block.hex(), "j0": j0.hex(), "ghash": ghash_steps, "expected_tag": expected.hex(),
             "received_tag": tag.hex(), "tag_xor": diff.hex(), "tag_ok": ok, "blocks": []}
    if not ok:
        return None, trace
    counter = int.from_bytes(j0, "big")
    plaintext = bytearray()
    for index, block in enumerate(_blocks(ciphertext)):
        counter_block = ((counter & ~0xFFFFFFFF) | ((counter + index + 1) & 0xFFFFFFFF)).to_bytes(16, "big")
        keystream, _ = encrypt_block(round_keys, counter_block)
        out = bytes(a ^ b for a, b in zip(block, keystream))
        plaintext += out
        entry = {"index": index, "counter_block": counter_block.hex(), "keystream": keystream[:len(block)].hex(),
                 "ciphertext": block.hex(), "plaintext": out.hex()}
        if index < trace_blocks:
            # GCM decryption runs the FORWARD cipher on the counter. To also show the inverse cipher at work we
            # invert the keystream block back to its counter block and report the inverse rounds.
            inv_out, inv_rounds = decrypt_block(round_keys, keystream, trace=True)
            entry["inverse_check"] = {"recovered_counter_block": inv_out.hex(), "matches": inv_out == counter_block,
                                      "rounds": inv_rounds}
        trace["blocks"].append(entry)
    return bytes(plaintext), trace


# ---------- HKDF-SHA256 (RFC 5869) with intermediate values ----------
def hkdf_sha256_trace(ikm: bytes, salt: bytes, info: bytes, length: int):
    import hashlib
    import hmac

    prk = hmac.new(salt or b"\x00" * 32, ikm, hashlib.sha256).digest()
    okm, previous, blocks = b"", b"", []
    counter = 1
    while len(okm) < length:
        previous = hmac.new(prk, previous + info + bytes([counter]), hashlib.sha256).digest()
        blocks.append({"i": counter, "t": previous.hex()})
        okm += previous
        counter += 1
    return okm[:length], {"prk": prk.hex(), "blocks": blocks}


# ---------- bit helpers ----------
def bit_diff(a: bytes, b: bytes):
    """Per-bit XOR map and the share of differing bits."""
    n = min(len(a), len(b))
    xor = bytes(x ^ y for x, y in zip(a[:n], b[:n]))
    flipped = sum(bin(v).count("1") for v in xor)
    total = n * 8
    return {"xor": xor.hex(), "flipped_bits": flipped, "total_bits": total,
            "percent": round(100.0 * flipped / total, 3) if total else 0.0,
            "bits": [((v >> (7 - k)) & 1) for v in xor for k in range(8)]}
