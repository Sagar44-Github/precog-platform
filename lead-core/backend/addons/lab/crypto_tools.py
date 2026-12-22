"""Crypto Lab tools: compare ciphers on a picture, lock whole files with a password, weigh password hashes, sign
messages and measure speed. All of it is real cryptography from the `cryptography` package; nothing is simulated.

Keys never leave this module: responses carry fingerprints only.
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import math
import os
import threading
import time

import numpy as np
from cryptography.exceptions import InvalidSignature, InvalidTag, UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, hmac as crypto_hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding as rsa_padding, rsa
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM, ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

from ..errors import ApiError
from . import aes_trace, pictures

PICTURE_SIDE = 320
MAX_PICTURE_BYTES = 12 * 1024 * 1024
MAX_PICTURE_PIXELS = 40_000_000


def _b64(data):
    return base64.b64encode(data).decode("ascii")


def _argon2id(password, salt, length=32, memory=19456, iterations=2, lanes=1):
    from cryptography.hazmat.primitives.kdf.argon2 import Argon2id  # needs OpenSSL 3.2 or newer

    return Argon2id(salt=salt, length=length, iterations=iterations, lanes=lanes, memory_cost=memory).derive(password)


def open_picture(data):
    """An uploaded picture of any common format as RGB pixels."""
    from PIL import Image

    if not data:
        raise ApiError("bad_request", "The picture is empty.", 400)
    if len(data) > MAX_PICTURE_BYTES:
        raise ApiError("too_large", "Pictures are limited to %d MB here." % (MAX_PICTURE_BYTES >> 20), 413)
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > MAX_PICTURE_PIXELS:
                raise ApiError("too_large", "Pictures are limited to %d million pixels here." % (MAX_PICTURE_PIXELS // 1_000_000), 413)
            image.draft("RGB", (PICTURE_SIDE * 2, PICTURE_SIDE * 2))
            return np.asarray(image.convert("RGB"), dtype=np.uint8)
    except ApiError:
        raise
    except Exception:  # Pillow raises many types for broken files
        raise ApiError("bad_request", "That file is not a picture this lab can read.", 400) from None


# ---------- 1. ciphers side by side ----------
def _cipher_run(mode, key, iv, data, encrypt):
    cipher = Cipher(algorithms.AES(key), mode(iv) if iv is not None else mode())
    run = cipher.encryptor() if encrypt else cipher.decryptor()
    return run.update(data) + run.finalize()


def _repeated(data):
    blocks = np.frombuffer(data[: len(data) // 16 * 16], dtype=np.dtype((np.void, 16)))
    return int(blocks.size - np.unique(blocks).size), int(blocks.size)


def _neighbours(array):
    a, b = array[:, :-1].astype(np.float64).ravel(), array[:, 1:].astype(np.float64).ravel()
    if a.std() < 1e-9 or b.std() < 1e-9:
        return 1.0
    return round(float(np.corrcoef(a, b)[0, 1]), 4)


def compare(array):
    """Encrypt the same picture with four ciphers. Pixel bytes only, so the result can still be drawn."""
    from .crypto_lab import shannon_entropy

    array = np.ascontiguousarray(pictures.fit(array, PICTURE_SIDE))
    data = array.tobytes()
    padded = data + b"\0" * (-len(data) % 16)
    key = os.urandom(32)
    ivs = [os.urandom(16), os.urandom(16)]
    specs = [
        ("ecb", "AES-ECB", False, lambda d, iv: _cipher_run(modes.ECB, key, None, d, True), lambda d, iv: _cipher_run(modes.ECB, key, None, d, False)),
        ("cbc", "AES-CBC", False, lambda d, iv: _cipher_run(modes.CBC, key, iv, d, True), lambda d, iv: _cipher_run(modes.CBC, key, iv, d, False)),
        ("gcm", "AES-GCM", True, lambda d, iv: AESGCM(key).encrypt(iv[:12], d, None), lambda d, iv: AESGCM(key).decrypt(iv[:12], d, None)),
        ("chacha", "ChaCha20-Poly1305", True, lambda d, iv: ChaCha20Poly1305(key).encrypt(iv[:12], d, None), lambda d, iv: ChaCha20Poly1305(key).decrypt(iv[:12], d, None)),
    ]
    rows = []
    for mode_id, name, checked, seal, unseal in specs:
        start = time.perf_counter()
        sealed = seal(padded, ivs[0])
        ms = (time.perf_counter() - start) * 1000
        shown = np.frombuffer(sealed[: len(data)], dtype=np.uint8).reshape(array.shape)
        repeated, blocks = _repeated(sealed[: len(padded)])
        again = np.frombuffer(seal(padded, ivs[1])[: len(data)], dtype=np.uint8)
        damaged = bytearray(sealed)
        damaged[len(data) // 2] ^= 0x40
        try:
            opened = np.frombuffer(unseal(bytes(damaged), ivs[0])[: len(data)], dtype=np.uint8).reshape(array.shape)
            wrong = int(np.any(opened != array, axis=2).sum())
            accepted = True
        except InvalidTag:
            wrong, accepted = 0, False
        rows.append({"id": mode_id, "name": name, "authenticated": checked, "png": _b64(pictures.to_png(shown, fast=True)), "ms": round(ms, 3),
                     "repeated_blocks": repeated, "blocks": blocks, "neighbour_correlation": _neighbours(shown),
                     "entropy": shannon_entropy(sealed[: len(data)]), "same_twice_percent": round(float((again == shown.ravel()).mean()) * 100, 2),
                     "one_bit_changed": {"accepted": accepted, "wrong_pixels": wrong}})
    repeated, blocks = _repeated(padded)
    return {"simulation": True, "width": int(array.shape[1]), "height": int(array.shape[0]), "bytes": len(data), "key_fingerprint": aes_trace.fingerprint(key),
            "original": {"png": _b64(pictures.to_png(array)), "repeated_blocks": repeated, "blocks": blocks,
                         "neighbour_correlation": _neighbours(array), "entropy": shannon_entropy(data)},
            "modes": rows}


# ---------- 2. whole files ----------
FILE_MAGIC = b"PCF1"
FILE_CHUNK = 1 << 20
MAX_FILE_BYTES = 256 * 1024 * 1024
HEADER_BYTES = 4 + 1 + 4 + 4 + 4 + 16 + 7
KDF_ARGON2ID, KDF_SCRYPT = 1, 2


def _file_password(text):
    if not isinstance(text, str) or len(text) < 4:
        raise ApiError("bad_request", "Give a password of at least 4 characters.", 400)
    data = text.encode("utf-8")
    if len(data) > 256:
        raise ApiError("bad_request", "The password is too long.", 400)
    return data


def _file_key(kdf, password, salt, memory, iterations):
    try:
        if kdf == KDF_ARGON2ID and 8 <= memory <= 1 << 20 and 1 <= iterations <= 16:
            return _argon2id(password, salt, memory=memory, iterations=iterations)
        if kdf == KDF_SCRYPT and memory == 131072 and iterations == 8:
            return Scrypt(salt=salt, length=32, n=memory, r=iterations, p=1).derive(password)
    except UnsupportedAlgorithm:
        raise ApiError("unavailable", "This server cannot run Argon2id, so it cannot open the file.", 503) from None
    raise ApiError("bad_request", "This is not a file locked by this lab, or its start was changed.", 422)


def _size(stream):
    stream.seek(0, io.SEEK_END)
    size = stream.tell()
    stream.seek(0)
    return size


class SealedFile:
    """Password, Argon2id and AES-256-GCM in 1 MB blocks.

    Every block has its own nonce: 7 random bytes, the block number, and a flag on the last block. So a changed,
    moved or missing block is noticed, and a cut-off file does not open. The name and size are inside block 0.
    """

    @staticmethod
    def seal(stream, name, password):
        """Returns (info, generator of encrypted bytes)."""
        password = _file_password(password)
        size = _size(stream)
        if size > MAX_FILE_BYTES:
            raise ApiError("too_large", "Files are limited to %d MB here." % (MAX_FILE_BYTES >> 20), 413)
        salt, prefix = os.urandom(16), os.urandom(7)
        start = time.perf_counter()
        kdf, memory, iterations = KDF_ARGON2ID, 19456, 2
        try:
            key = _argon2id(password, salt, memory=memory, iterations=iterations)
        except (UnsupportedAlgorithm, ImportError):
            kdf, memory, iterations = KDF_SCRYPT, 131072, 8
            key = _file_key(kdf, password, salt, memory, iterations)
        key_ms = round((time.perf_counter() - start) * 1000, 1)
        header = FILE_MAGIC + bytes([kdf]) + memory.to_bytes(4, "big") + iterations.to_bytes(4, "big") + FILE_CHUNK.to_bytes(4, "big") + salt + prefix
        box = AESGCM(key)
        meta = json.dumps({"name": os.path.basename(str(name or "file"))[:180], "size": size}, separators=(",", ":")).encode("utf-8")
        blocks = max(1, math.ceil(size / FILE_CHUNK))

        def nonce(n, last):
            return prefix + n.to_bytes(4, "big") + (b"\1" if last else b"\0")

        def run():
            first = box.encrypt(nonce(0, False), meta, header)
            yield header + len(first).to_bytes(4, "big") + first
            for n in range(1, blocks + 1):
                yield box.encrypt(nonce(n, n == blocks), stream.read(FILE_CHUNK), header)

        info = {"blocks": blocks, "block_bytes": FILE_CHUNK, "size": size, "sealed_size": HEADER_BYTES + 4 + len(meta) + 16 + size + 16 * blocks,
                "kdf": "Argon2id, 19 MiB, 2 passes" if kdf == KDF_ARGON2ID else "scrypt, 128 MiB", "key_ms": key_ms,
                "key_fingerprint": aes_trace.fingerprint(key), "cipher": "AES-256-GCM"}
        return info, run()

    @staticmethod
    def open(stream, password):
        """Checks every block first. Only when all of them pass does it return (info, generator of plain bytes)."""
        password = _file_password(password)
        size = _size(stream)
        head = stream.read(HEADER_BYTES + 4)
        if len(head) < HEADER_BYTES + 4 or head[:4] != FILE_MAGIC:
            raise ApiError("bad_request", "This is not a file locked by this lab.", 422)
        header, first_len = head[:HEADER_BYTES], int.from_bytes(head[HEADER_BYTES:], "big")
        kdf, memory, iterations, chunk = header[4], *(int.from_bytes(header[i:i + 4], "big") for i in (5, 9, 13))
        salt, prefix = header[17:33], header[33:40]
        if chunk != FILE_CHUNK or first_len > 4096:
            raise ApiError("bad_request", "This is not a file locked by this lab, or its start was changed.", 422)
        start = time.perf_counter()
        key = _file_key(kdf, password, salt, memory, iterations)
        key_ms = round((time.perf_counter() - start) * 1000, 1)
        box = AESGCM(key)
        try:
            meta = json.loads(box.decrypt(prefix + b"\0\0\0\0\0", stream.read(first_len), header))
        except (InvalidTag, ValueError):
            raise ApiError("wrong_password", "Wrong password, or the start of the file was changed.", 422, {"block": 0}) from None
        body = HEADER_BYTES + 4 + first_len
        blocks = max(1, math.ceil((size - body) / (chunk + 16)))

        def block(n, last, data=None):
            return box.decrypt(prefix + n.to_bytes(4, "big") + (b"\1" if last else b"\0"), data if data is not None else stream.read(chunk + 16), header)

        start = time.perf_counter()
        for n in range(1, blocks + 1):
            data = stream.read(chunk + 16)
            try:
                block(n, n == blocks, data)
            except InvalidTag:
                reason = "changed"
                if n == blocks:
                    try:
                        block(n, False, data)
                        reason = "cut_off"
                    except InvalidTag:
                        pass
                text = ("The end of the file is missing." if reason == "cut_off" else "Block %d of %d was changed or moved." % (n, blocks)) + " Nothing was unlocked."
                raise ApiError("damaged_file", text, 422, {"block": n, "blocks": blocks, "reason": reason}) from None
        check_ms = round((time.perf_counter() - start) * 1000, 1)
        stream.seek(body)

        def run():
            for n in range(1, blocks + 1):
                yield block(n, n == blocks)

        return {"name": meta.get("name", "file"), "size": meta.get("size"), "blocks": blocks, "key_ms": key_ms, "check_ms": check_ms,
                "key_fingerprint": aes_trace.fingerprint(key)}, run()


# ---------- 3. password hashes ----------
# Speeds of one graphics card, hashcat 6.2.6 on a single RTX 4090 at stock clocks:
# https://gist.github.com/Chick3nman/32e662a5bb63bc4f51b847bb422222fd (SHA2-256, bcrypt with 32 rounds, scrypt N=16384).
GPU = {"name": "one RTX 4090", "source": "https://gist.github.com/Chick3nman/32e662a5bb63bc4f51b847bb422222fd"}
GPU_SHA256, GPU_BCRYPT_5, GPU_SCRYPT_14 = 21_975_500_000, 184_000, 7_126
OWASP = "https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html"
COMMON = ("123456 123456789 12345678 password qwerty 12345 qwerty123 1q2w3e 111111 1234567890 1234567 abc123 password1 000000 iloveyou 1234 qwertyuiop 123123 "
          "monkey dragon letmein football baseball welcome admin login princess sunshine master shadow superman batman trustno1 hello freedom whatever ninja "
          "michael jordan starwars passw0rd p@ssw0rd password123 admin123 welcome1 zaq12wsx asdfghjkl 654321 666666 888888 121212 aaaaaa changeme secret "
          "computer internet summer winter cricket india123 pakistan killer pepper ginger cheese cookie banana orange purple flower lovely charlie jessica "
          "ashley daniel thomas robert soccer hockey hunter hunter2 tigger buster access mustang maggie silver golden matrix pokemon samsung google").split()


def _alphabet(password):
    groups = (("lower-case letters", 26, str.islower), ("capital letters", 26, str.isupper), ("digits", 10, str.isdigit))
    size, names = 0, []
    for name, count, test in groups:
        if any(test(ch) and ch.isascii() for ch in password):
            size += count
            names.append(name)
    if any(not (ch.isascii() and ch.isalnum()) for ch in password):
        size += 33
        names.append("symbols")
    return size, names


def _measure(function, budget=0.12, least=1):
    """Seconds per call, from as many calls as fit the budget."""
    runs, start = 0, time.perf_counter()
    while runs < least or time.perf_counter() - start < budget:
        function()
        runs += 1
        if runs >= 4000:
            break
    return (time.perf_counter() - start) / runs, runs


def passwords(password):
    """Time one guess with each way of storing a password, on this computer, and compare with a graphics card."""
    import bcrypt

    if not isinstance(password, str) or not password:
        raise ApiError("bad_request", "'password' must be text.", 400)
    raw = password.encode("utf-8")
    if len(raw) > 72:
        raise ApiError("bad_request", "Use a password of at most 72 bytes.", 400)
    salt, bsalt = os.urandom(16), bcrypt.gensalt(rounds=12)

    def fast():
        for _ in range(1000):
            hashlib.sha256(raw).digest()

    schemes = [
        ("sha256", "SHA-256", "one fast hash, no salt", fast, 1000, GPU_SHA256, "published", 0, False),
        ("pbkdf2", "PBKDF2", "600,000 rounds of SHA-256", lambda: PBKDF2HMAC(hashes.SHA256(), 32, salt, 600_000).derive(raw), 1,
         GPU_SHA256 / 1_200_000, "worked out from the SHA-256 speed", 0, True),
        ("bcrypt", "bcrypt", "cost 12", lambda: bcrypt.hashpw(raw, bsalt), 1, GPU_BCRYPT_5 / 2 ** 7, "published for cost 5, scaled", 4 / 1024, True),
        ("scrypt", "scrypt", "N=2^17, r=8, 128 MiB", lambda: Scrypt(salt, 32, 2 ** 17, 8, 1).derive(raw), 1, GPU_SCRYPT_14 / 8, "published for N=2^14, scaled", 128, True),
        ("argon2id", "Argon2id", "19 MiB, 2 passes", lambda: _argon2id(raw, salt), 1, None, None, 19, True),
    ]
    size, names = _alphabet(password)
    space = size ** len(password) if size else 0
    rank = COMMON.index(password.lower()) + 1 if password.lower() in COMMON else None
    rows = []
    for scheme, name, setting, function, per_call, gpu_rate, gpu_note, memory, salted in schemes:
        try:
            seconds, runs = _measure(function)
        except (UnsupportedAlgorithm, ImportError, MemoryError, ValueError):
            rows.append({"id": scheme, "name": name, "setting": setting, "available": False})
            continue
        seconds /= per_call
        rows.append({"id": scheme, "name": name, "setting": setting, "available": True, "salted": salted, "memory_mib": memory, "measured_runs": runs * per_call,
                     "ms": round(seconds * 1000, 6), "guesses_per_second": round(1 / seconds, 1),
                     "gpu_guesses_per_second": round(gpu_rate, 1) if gpu_rate else None, "gpu_note": gpu_note,
                     # half the possibilities on average; a common password falls at its place in the list
                     "seconds_here": float((rank or space / 2) * seconds), "seconds_gpu": float((rank or space / 2) / gpu_rate) if gpu_rate else None})
    plain = hashlib.sha256(raw).hexdigest()
    salted = [hashlib.sha256(os.urandom(16) + raw).hexdigest() for _ in range(2)]
    return {"simulation": True, "length": len(password), "alphabet": size, "alphabet_names": names, "possibilities_log10": round(math.log10(space), 1) if space else 0,
            "common_rank": rank, "common_list": len(COMMON), "rows": rows, "gpu": GPU, "settings_source": OWASP,
            "salt": {"without": [plain[:16], plain[:16]], "with": [salted[0][:16], salted[1][:16]]}}


# ---------- 4. signatures ----------
class Signatures:
    """One Ed25519 key pair per signed-in user, kept in memory."""

    def __init__(self):
        self._keys, self._lock = {}, threading.Lock()

    def _key(self, user, fresh=False):
        with self._lock:
            if fresh or user not in self._keys:
                self._keys[user] = Ed25519PrivateKey.generate()
            return self._keys[user]

    @staticmethod
    def _message(value):
        if not isinstance(value, str) or not value:
            raise ApiError("bad_request", "'message' must be text.", 400)
        data = value.encode("utf-8")
        if len(data) > 65536:
            raise ApiError("too_large", "'message' is limited to 64 KB.", 413)
        return data

    def sign(self, user, message, fresh=False):
        data = self._message(message)
        key = self._key(user, fresh)
        start = time.perf_counter()
        signature = key.sign(data)
        ms = (time.perf_counter() - start) * 1000
        public = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        return {"simulation": True, "algorithm": "Ed25519", "signature": signature.hex(), "public_key": public.hex(), "message_bytes": len(data),
                "sha512": hashlib.sha512(data).hexdigest(), "sign_ms": round(ms, 4),
                "used_in": "Precog signs every confirmed containment order the same way (addons/signing.py)."}

    def verify(self, message, signature, public_key):
        data = self._message(message)
        try:
            sig, pub = bytes.fromhex(signature), bytes.fromhex(public_key)
            if len(sig) != 64 or len(pub) != 32:
                raise ValueError
        except (TypeError, ValueError):
            raise ApiError("bad_request", "'signature' must be 64 bytes and 'public_key' 32 bytes, as hexadecimal.", 400) from None
        start = time.perf_counter()
        try:
            Ed25519PublicKey.from_public_bytes(pub).verify(sig, data)
            valid = True
        except (InvalidSignature, ValueError):
            valid = False
        return {"valid": valid, "verify_ms": round((time.perf_counter() - start) * 1000, 4), "sha512": hashlib.sha512(data).hexdigest()}

    @staticmethod
    def compare():
        """Sizes and measured speed of three signature schemes."""
        data, rows = b"containment order 17: isolate host-a", []
        pss = rsa_padding.PSS(rsa_padding.MGF1(hashes.SHA256()), rsa_padding.PSS.DIGEST_LENGTH)
        ecdsa = ec.ECDSA(hashes.SHA256())
        raw = (serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        point = (serialization.Encoding.X962, serialization.PublicFormat.CompressedPoint)
        der = (serialization.Encoding.DER, serialization.PublicFormat.PKCS1)
        for name, make, sign, verify, form, bits in (
            ("Ed25519", Ed25519PrivateKey.generate, lambda k: k.sign(data), lambda k, s: k.verify(s, data), raw, 128),
            ("ECDSA P-256", lambda: ec.generate_private_key(ec.SECP256R1()), lambda k: k.sign(data, ecdsa), lambda k, s: k.verify(s, data, ecdsa), point, 128),
            ("RSA-3072", lambda: rsa.generate_private_key(65537, 3072), lambda k: k.sign(data, pss, hashes.SHA256()),
             lambda k, s: k.verify(s, data, pss, hashes.SHA256()), der, 128),
        ):
            key_s, _ = _measure(make, budget=0.05)
            key = make()
            public, signature = key.public_key(), sign(key)
            sign_s, _ = _measure(lambda key=key, sign=sign: sign(key), budget=0.05)
            verify_s, _ = _measure(lambda public=public, signature=signature, verify=verify: verify(public, signature), budget=0.05)
            rows.append({"name": name, "security_bits": bits, "public_key_bytes": len(public.public_bytes(*form)), "signature_bytes": len(signature),
                         "make_key_ms": round(key_s * 1000, 4), "sign_ms": round(sign_s * 1000, 4), "verify_ms": round(verify_s * 1000, 4)})
        return {"rows": rows}


# ---------- 5. speed ----------
SPEED_SIZES = (64, 1024, 16384, 262144, 4194304)


def speed():
    """Megabytes per second for each cipher and message size, measured now on this computer."""
    key, iv, nonce = os.urandom(32), os.urandom(16), os.urandom(12)
    gcm, chacha = AESGCM(key), ChaCha20Poly1305(key)

    def cbc_hmac(data):
        sealed = _cipher_run(modes.CBC, key, iv, data, True)
        mac = crypto_hmac.HMAC(key, hashes.SHA256())
        mac.update(sealed)
        return sealed + mac.finalize()

    schemes = (("gcm", "AES-256-GCM", True, lambda d: gcm.encrypt(nonce, d, None)), ("chacha", "ChaCha20-Poly1305", True, lambda d: chacha.encrypt(nonce, d, None)),
               ("cbc-hmac", "AES-CBC + HMAC", True, cbc_hmac), ("ctr", "AES-CTR", False, lambda d: _cipher_run(modes.CTR, key, iv, d, True)),
               ("ecb", "AES-ECB", False, lambda d: _cipher_run(modes.ECB, key, None, d, True)))
    rows = []
    for size in SPEED_SIZES:
        data = os.urandom(size)
        row = {"bytes": size}
        for scheme, _, _, function in schemes:
            function(data)
            best = min(_measure(lambda function=function, data=data: function(data), budget=0.012, least=2)[0] for _ in range(3))
            row[scheme] = round(size / best / 1e6, 1)
        rows.append(row)
    return {"unit": "MB/s", "schemes": [{"id": s, "name": n, "authenticated": a} for s, n, a, _ in schemes], "rows": rows,
            "measured_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
