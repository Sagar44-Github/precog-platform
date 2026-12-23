"""Ways to hide bytes in a picture or a sound, and to find them again.

    row      The lowest bit of every colour value, row by row. Byte for byte what graph/graph_channel/lsb.py writes
             (header "PCL1" + 4-byte length), only faster: lsb.py works bit by bit in plain Python.
    scatter  The same bits, but encrypted and spread over the whole picture in an order only the password gives.
    gentle   Like scatter, but a value that must change goes up or down by one at random instead of having its last bit
             overwritten. That leaves none of the traces the statistical detectors look for.
    robust   Survives JPEG, cropping and resizing (stego_robust.py).

Pictures are RGB arrays, sounds are arrays of 16-bit samples; row, scatter and gentle work on both.
"""
from __future__ import annotations

import hashlib
import hmac
import math
import os

import numpy as np
from cryptography.exceptions import InvalidTag, UnsupportedAlgorithm
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import stego_robust

MARKER = b"PCL1"  # the header of graph_channel.lsb; a test compares both
HEADER = 8
BOX = b"PBX1"  # our own envelope: used when there is a password or a file name to carry
SEALED, NAMED, SCRYPT = 1, 2, 4
SCATTER_SALT = b"precog-scatter-1"
MIN_PASSWORD = 4

METHODS = {
    "row": {"name": "Row by row", "password": "optional", "text": "Overwrites the last bit of every colour value, starting at the top left. Simple, large, and the easiest to catch."},
    "scatter": {"name": "Scattered", "password": "required", "text": "Encrypts the message and spreads its bits over the whole picture. Only the password gives the order."},
    "gentle": {"name": "Scattered and disguised", "password": "required", "text": "Like scattered, but values go up or down by one instead of having a bit overwritten. The statistical tests do not see it; a photo's JPEG past can still give it away."},
    "robust": {"name": "JPEG-safe", "password": "optional", "text": "Hides in the part of the picture that compression keeps. Survives JPEG, cropping and resizing, but holds little."},
}


class TooLong(ValueError):
    """The message does not fit; `room` is the largest payload in bytes."""

    def __init__(self, needed, room):
        super().__init__("%d bytes do not fit, there is room for %d" % (needed, room))
        self.needed, self.room = needed, room


class Locked(ValueError):
    """Hidden data was found, but not opened: `reason` is 'password' (none given) or 'wrong' (wrong one, or damaged)."""

    def __init__(self, reason, method):
        super().__init__(reason)
        self.reason, self.method = reason, method


# ---------- the envelope ----------
def _key(password, salt, scrypt=False):
    from .crypto_tools import _argon2id

    if not scrypt:
        return _argon2id(password.encode("utf-8"), salt)
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2 ** 15, r=8, p=1, maxmem=2 ** 26, dklen=32)


def _strong_key(password, salt):
    """(key, flag). Argon2id where the installed OpenSSL has it, scrypt otherwise."""
    try:
        return _key(password, salt), 0
    except (UnsupportedAlgorithm, ImportError):
        return _key(password, salt, scrypt=True), SCRYPT


def pack(data, name=None, password=None):
    """Plain text stays as it is, so the simple method writes exactly what the simulated attacker writes."""
    if name is None and not password:
        return data
    title = (name or "").encode("utf-8")[:120].decode("utf-8", "ignore").encode("utf-8")
    body = bytes([len(title)]) + title + data
    flags = NAMED if name is not None else 0
    if password:
        salt, nonce = os.urandom(16), os.urandom(12)
        key, kind = _strong_key(password, salt)
        flags |= SEALED | kind
        body = salt + nonce + AESGCM(key).encrypt(nonce, body, BOX + bytes([flags]))
    return BOX + bytes([flags]) + body


def packed_size(length, name=None, password=None):
    if name is None and not password:
        return length
    return len(BOX) + 2 + len((name or "").encode("utf-8")[:120]) + length + (44 if password else 0)


def unpack(blob, password, method):
    """{"data", "name", "sealed"}; raises Locked when a password is missing or wrong."""
    if blob[:4] != BOX or len(blob) < 6:
        return {"data": blob, "name": None, "sealed": False}
    flags, body = blob[4], blob[5:]
    if flags & SEALED:
        if not password:
            raise Locked("password", method)
        try:
            body = AESGCM(_key(password, body[:16], bool(flags & SCRYPT))).decrypt(body[16:28], body[28:], blob[:5])
        except (InvalidTag, ValueError):
            raise Locked("wrong", method) from None
    title = body[1:1 + body[0]].decode("utf-8", "replace") if body else ""
    return {"data": body[1 + body[0]:] if body else b"", "name": title if flags & NAMED else None, "sealed": bool(flags & SEALED)}


# ---------- where the bits go ----------
class Order:
    """A secret order of the numbers 0..size-1 that can be asked for one stretch at a time.

    A six-round Feistel network over a grid of about sqrt(size) x sqrt(size); its round functions are tables filled by
    AES. Numbers outside the range are sent round again. Nothing has to be shuffled or stored, so hiding a short text in
    a 16-megapixel picture stays quick.
    """

    ROUNDS = 6

    def __init__(self, size, key):
        self.size = size
        self.a = math.isqrt(size - 1) + 1
        self.b = -(-size // self.a)
        longest = max(self.a, self.b)
        blocks = np.zeros((self.ROUNDS * longest, 2), dtype=">u8")
        blocks[:, 0] = np.repeat(np.arange(self.ROUNDS), longest)
        blocks[:, 1] = np.tile(np.arange(longest), self.ROUNDS)
        box = Cipher(algorithms.AES(key), modes.ECB()).encryptor()
        noise = np.frombuffer(box.update(blocks.tobytes()) + box.finalize(), dtype=">u8")[::2].reshape(self.ROUNDS, longest)
        self.tables = [(noise[r] % np.uint64(self.a if r % 2 == 0 else self.b)).astype(np.int64) for r in range(self.ROUNDS)]

    def _step(self, numbers):
        left, right = np.divmod(numbers, self.b)
        for r, table in enumerate(self.tables):
            if r % 2 == 0:
                left = left + table[right]
                left -= self.a * (left >= self.a)
            else:
                right = right + table[left]
                right -= self.b * (right >= self.b)
        return left * self.b + right

    def take(self, start, count):
        out = self._step(np.arange(start, start + count, dtype=np.int64))
        outside = np.flatnonzero(out >= self.size)
        while outside.size:
            out[outside] = self._step(out[outside])
            outside = outside[out[outside] >= self.size]
        return out


def _secrets(password):
    """Three independent keys from one password: the order, the mask of the header, and the JPEG-safe pattern."""
    root = _strong_key(password, SCATTER_SALT)[0]
    return {use: hmac.new(root, use.encode(), hashlib.sha256).digest() for use in ("order", "mask", "robust")}


def _write_bits(flat, where, bits, gentle):
    values = flat[where]
    if not gentle:
        flat[where] = (values & ~np.ones(1, dtype=flat.dtype)) | bits.astype(flat.dtype)
        return
    wrong = np.flatnonzero((values & 1) != bits)
    old = values[wrong].astype(np.int64)
    limits = np.iinfo(flat.dtype)
    step = np.where(np.frombuffer(os.urandom(wrong.size), dtype=np.uint8) & 1, 1, -1)
    step = np.where(old == limits.min, 1, np.where(old == limits.max, -1, step))
    values[wrong] = (old + step).astype(flat.dtype)
    flat[where] = values


def _read_bytes(flat, where):
    return np.packbits((flat[where] & 1).astype(np.uint8)).tobytes()


def room(shape, method):
    """Bytes that fit, before the envelope."""
    if method == "robust":
        return stego_robust.capacity(*shape[:2])
    return max(0, int(np.prod(shape)) // 8 - HEADER)


def hide(carrier, method, data, name=None, password=None):
    """A changed copy of the carrier. Raises TooLong."""
    blob = pack(data, name, password)
    available = room(carrier.shape, method)
    if len(blob) > available:
        raise TooLong(len(blob), available)
    if method == "robust":
        return stego_robust.embed(carrier, blob, _secrets(password)["robust"] if password else b"")
    out = carrier.copy()
    flat = out.reshape(-1)
    head = MARKER + len(blob).to_bytes(4, "big")
    if method == "row":
        bits = np.unpackbits(np.frombuffer(head + blob, dtype=np.uint8))
        where = slice(0, bits.size)
    else:
        keys = _secrets(password)
        head = bytes(a ^ b for a, b in zip(head, keys["mask"]))  # without the password there is no marker to look for
        bits = np.unpackbits(np.frombuffer(head + blob, dtype=np.uint8))
        where = Order(flat.size, keys["order"]).take(0, bits.size)
    _write_bits(flat, where, bits, method == "gentle")
    return out


def find(carrier, password=None, search=True, only=None):
    """Tries every method and returns (found, facts). `found` is {"method", "data", "name", "sealed"}, or None.

    Raises Locked when something is there but the password is missing or wrong. "scatter" and "gentle" are read in the
    same way, so both come back as "scatter".
    """
    flat = carrier.reshape(-1)
    total = flat.size // 8 - HEADER
    facts = {"tried": []}
    if only in (None, "row"):
        facts["tried"].append("row")
        head = _read_bytes(flat, slice(0, HEADER * 8)) if total >= 0 else b""
        size = int.from_bytes(head[4:], "big")
        if head[:4] == MARKER and size <= total:
            return {"method": "row", **unpack(_read_bytes(flat, slice(HEADER * 8, (HEADER + size) * 8)), password, "row")}, facts
    keys = _secrets(password) if password else None
    if keys and only in (None, "scatter", "gentle"):
        facts["tried"].append("scatter")
        order = Order(flat.size, keys["order"])
        head = bytes(a ^ b for a, b in zip(_read_bytes(flat, order.take(0, HEADER * 8)), keys["mask"])) if total >= 0 else b""
        size = int.from_bytes(head[4:], "big")
        if head[:4] == MARKER and size <= total:
            return {"method": "scatter", **unpack(_read_bytes(flat, order.take(HEADER * 8, size * 8)), password, "scatter")}, facts
    if carrier.ndim == 3 and only in (None, "robust"):
        facts["tried"].append("robust")
        blob, more = stego_robust.extract(carrier, (b"", keys["robust"]) if keys else (b"",), search=search)
        facts["robust"] = more
        if blob is not None:
            return {"method": "robust", **unpack(blob, password, "robust")}, facts
    return None, facts
