"""Short-lived, single-use confirmation tokens backed by Ed25519."""
import base64
import json
import math
import re
import secrets
import threading
import time

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from .errors import ApiError


_B64URL = re.compile(r"^[A-Za-z0-9_-]+$")
_HEX_NONCE = re.compile(r"^[0-9a-f]{32}$")


def _encode(value):
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _decode(value):
    if not isinstance(value, str) or not _B64URL.fullmatch(value):
        raise ValueError("invalid base64url")
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


class ActionSigner:
    def __init__(self, private_key_hex=None, ttl_seconds=60, clock=time.time):
        if private_key_hex is None:
            self._private_key = Ed25519PrivateKey.generate()
        else:
            try:
                key_bytes = bytes.fromhex(private_key_hex)
            except (TypeError, ValueError) as exc:
                raise ValueError("SIGNING_KEY must be hexadecimal") from exc
            if len(key_bytes) != 32:
                raise ValueError("SIGNING_KEY must contain 32 bytes")
            self._private_key = Ed25519PrivateKey.from_private_bytes(key_bytes)
        self._public_key = self._private_key.public_key()
        self._ttl_seconds = ttl_seconds
        self._clock = clock
        self._used_nonces = {}
        self._lock = threading.Lock()

    @property
    def ttl_seconds(self):
        return self._ttl_seconds

    def issue(self, action_id, target_host, mode, expires=None):
        """Sign a one-time confirmation. expires (epoch seconds) caps the lifetime at the action's own expiry."""
        exp = self._clock() + self._ttl_seconds
        if isinstance(expires, (int, float)) and not isinstance(expires, bool) and math.isfinite(expires):
            exp = min(exp, float(expires))
        payload = {
            "action_id": action_id,
            "target_host": target_host,
            "mode": mode,
            "nonce": secrets.token_hex(16),
            "exp": exp,
        }
        payload_bytes = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        return "%s.%s" % (_encode(payload_bytes), _encode(self._private_key.sign(payload_bytes)))

    def verify(self, token, action_id, target_host, mode):
        if not isinstance(token, str) or token.count(".") != 1:
            self._invalid()
        payload_part, signature_part = token.split(".")
        try:
            payload_bytes = _decode(payload_part)
            signature = _decode(signature_part)
            self._public_key.verify(signature, payload_bytes)
            payload = json.loads(payload_bytes.decode("utf-8"))
        except Exception:
            self._invalid()

        if not isinstance(payload, dict) or set(payload) != {"action_id", "target_host", "mode", "nonce", "exp"}:
            self._invalid()
        nonce, expiry = payload.get("nonce"), payload.get("exp")
        if not isinstance(nonce, str) or not _HEX_NONCE.fullmatch(nonce):
            self._invalid()
        if isinstance(expiry, bool) or not isinstance(expiry, (int, float)) or not math.isfinite(expiry):
            self._invalid()
        if (payload.get("action_id"), payload.get("target_host"), payload.get("mode")) != (action_id, target_host, mode):
            self._invalid()

        now = self._clock()
        with self._lock:
            self._used_nonces = {used: exp for used, exp in self._used_nonces.items() if exp > now}
        if now >= expiry:
            raise ApiError("bad_signature", "This request expired. Try again.", 401)
        with self._lock:
            if nonce in self._used_nonces:
                raise ApiError("bad_signature", "This confirmation was already used.", 401)
            self._used_nonces[nonce] = expiry
        return True

    def public_key_hex(self):
        raw = self._public_key.public_bytes(encoding=serialization.Encoding.Raw, format=serialization.PublicFormat.Raw)
        return raw.hex()

    @staticmethod
    def _invalid():
        raise ApiError("bad_signature", "This confirmation is invalid.", 401)
