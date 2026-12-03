"""Honeytokens: an HMAC-signed tag, tied to one session, hidden in a PNG with lsb.py.

A decoy file such as payroll.png carries the tag of the session that downloaded it. If that image ever turns up
again, trace(image) recovers the tag, checks the signature and returns the session id, so the leak is traced back
to the engagement. Anything that is not a valid, unmodified tag gives None. (Lossy re-compression such as JPEG
destroys the tag; that is accepted.)

Tag layout (the LSB payload):  b"PCHT1" | session id length (1 byte) | session id (UTF-8) | HMAC-SHA256 (32 bytes)
The HMAC covers  b"PCHT1|" + session id, so the session id is authenticated.

The signing key comes from the HONEYTOKEN_KEY environment variable (hex) or, if unset, is random for this process.
"""
import hashlib
import hmac
import io
import os
import secrets

from PIL import Image

from . import lsb

TAG_MAGIC = b"PCHT1"
MAC_LEN = 32
MAX_SESSION_ID = 255


def _env_key():
    value = os.environ.get("HONEYTOKEN_KEY", "").strip()
    if not value:
        return secrets.token_bytes(32)
    try:
        key = bytes.fromhex(value)
    except ValueError:
        raise ValueError("HONEYTOKEN_KEY must be hexadecimal") from None
    if len(key) < 16:
        raise ValueError("HONEYTOKEN_KEY must be at least 16 bytes")
    return key


def cover_image(name, size=(96, 64)):
    """A deterministic, plain-looking cover PNG for a decoy file name (a gradient with name-derived noise)."""
    seed = hashlib.sha256(name.encode("utf-8")).digest()
    width, height = size
    img = Image.new("RGB", size)
    pixels = []
    for y in range(height):
        for x in range(width):
            noise = seed[(x * 7 + y * 13) % len(seed)] & 0x1F
            pixels.append(((x * 255 // width + noise) % 256, (y * 255 // height + noise) % 256, (seed[0] + noise) % 256))
    img.putdata(pixels)
    buffer = io.BytesIO()
    img.save(buffer, format="PNG")
    return buffer.getvalue()


class HoneytokenSigner:
    def __init__(self, key=None):
        self._key = bytes(key) if key is not None else _env_key()
        if len(self._key) < 16:
            raise ValueError("honeytoken key must be at least 16 bytes")

    def _mac(self, session_id_bytes):
        return hmac.new(self._key, TAG_MAGIC + b"|" + session_id_bytes, hashlib.sha256).digest()

    def make_tag(self, session_id):
        """The signed tag bytes for a session."""
        if not isinstance(session_id, str) or not session_id:
            raise ValueError("session_id must be non-empty text")
        raw = session_id.encode("utf-8")
        if len(raw) > MAX_SESSION_ID:
            raise ValueError("session_id is too long")
        return TAG_MAGIC + bytes([len(raw)]) + raw + self._mac(raw)

    def embed(self, png, session_id):
        """PNG bytes carrying this session's tag."""
        return lsb.embed(png, self.make_tag(session_id))

    def trace(self, image):
        """The session id of a valid tag, or None for a missing, malformed or modified one. Never raises for bad input."""
        try:
            data = lsb.extract(image)
        except lsb.LsbError:
            return None
        if len(data) < len(TAG_MAGIC) + 1 + MAC_LEN or not data.startswith(TAG_MAGIC):
            return None
        length = data[len(TAG_MAGIC)]
        body = data[len(TAG_MAGIC) + 1:]
        if length == 0 or len(body) != length + MAC_LEN:
            return None
        raw, mac = body[:length], body[length:]
        if not hmac.compare_digest(mac, self._mac(raw)):
            return None
        try:
            return raw.decode("utf-8")
        except UnicodeDecodeError:
            return None


_default = None


def default_signer():
    global _default
    if _default is None:
        _default = HoneytokenSigner()
    return _default


def make_tag(session_id):
    return default_signer().make_tag(session_id)


def embed_tag(png, session_id):
    return default_signer().embed(png, session_id)


def trace(image):
    """Recover and validate the tag in `image` with the default signer. Returns the session id, or None."""
    return default_signer().trace(image)
