"""The fingerprint check of the installed phone app (WebAuthn, https://www.w3.org/TR/webauthn-2/).

The phone makes a key pair that only opens with the fingerprint or the screen lock. This module checks its signatures, so
the server decides, not the phone's word. Two uses: signing in without the password, and confirming a defence.

Nothing is stored here. At registration the phone gets a receipt: its public key, sealed with a key made from SECRET_KEY.
The phone sends it back with each signature, so passkeys keep working after the hosted server slept and lost its files.
Changing SECRET_KEY ends them all; each one ends by itself after RECEIPT_DAYS.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.serialization import load_der_public_key

from ..errors import ApiError

ES256, RS256 = -7, -257  # phones use the first, Windows Hello may use the second
RECEIPT_DAYS = 90
CHALLENGE_SECONDS = 180
MOST_CHALLENGES = 500
PURPOSES = ("register", "login", "off")
PRESENT, VERIFIED, HAS_KEY = 0x01, 0x04, 0x40
_TEXT = re.compile(r"^[A-Za-z0-9_-]+$")


def b64(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def unb64(text, name="value", most=8192):
    if not isinstance(text, str) or len(text) > most or not _TEXT.fullmatch(text):
        raise ApiError("bad_request", "'%s' is not valid base64url text." % name, 400)
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def derive(secret, label, length=32):
    """A separate key for each use, made from the server's SECRET_KEY."""
    secret = secret.encode("utf-8") if isinstance(secret, str) else secret
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=None, info=label.encode("ascii")).derive(secret)


def _refuse(message="The fingerprint check did not match. Try again."):
    raise ApiError("fingerprint_refused", message, 401)


def confirm_challenge(reference):
    """What the phone signs to confirm one action: the action's own one-time reference, so it fits no other action."""
    return hashlib.sha256(b"precog-confirm:" + reference.encode("utf-8")).digest()


class Passkeys:
    def __init__(self, secret, clock=time.time):
        self._seal = derive(secret, "precog passkey receipt v1")
        self._clock = clock
        self._waiting = {}  # challenge -> (purpose, username, expiry)
        self._lock = threading.Lock()

    # ---------- challenges ----------
    def challenge(self, purpose, username=None):
        value, now = secrets.token_bytes(32), self._clock()
        with self._lock:
            self._waiting = {c: w for c, w in self._waiting.items() if w[2] > now}
            if len(self._waiting) >= MOST_CHALLENGES:
                raise ApiError("rate_limited", "Too many fingerprint checks are open. Try again in a moment.", 429)
            self._waiting[value] = (purpose, username, now + CHALLENGE_SECONDS)
        return b64(value)

    def _spend(self, value, purpose, username=None):
        with self._lock:
            found = self._waiting.pop(value, None)
        if not found or found[:2] != (purpose, username) or found[2] <= self._clock():
            _refuse("This fingerprint check ran out. Try again.")

    # ---------- receipts ----------
    def _receipt(self, username, key_id, public_key, alg):
        body = b64(json.dumps({"u": username, "id": key_id, "k": b64(public_key), "a": alg, "t": int(self._clock())}, sort_keys=True).encode("utf-8"))
        return "%s.%s" % (body, b64(hmac.new(self._seal, body.encode("ascii"), hashlib.sha256).digest()))

    def _open(self, receipt):
        body, _, seal = receipt.partition(".") if isinstance(receipt, str) and len(receipt) < 4096 else ("", "", "")
        if not hmac.compare_digest(b64(hmac.new(self._seal, body.encode("utf-8"), hashlib.sha256).digest()).encode(), seal.encode("utf-8")):
            _refuse("This phone's fingerprint is no longer known here. Sign in with the password and set it up again.")
        held = json.loads(unb64(body, "receipt"))
        if held["t"] + RECEIPT_DAYS * 86400 < self._clock():
            _refuse("This phone's fingerprint sign-in is older than %d days. Set it up again." % RECEIPT_DAYS)
        return held

    # ---------- the phone's two answers ----------
    @staticmethod
    def _client(raw, kind, origin):
        """The challenge out of the browser's own statement, after checking what was done and on which site."""
        try:
            said = json.loads(raw)
            challenge = unb64(said["challenge"], "challenge")
        except (ValueError, KeyError, TypeError):
            _refuse()
        if said.get("type") != kind or said.get("origin") != origin or said.get("crossOrigin") is True:
            _refuse("This fingerprint check was made for another site.")
        return challenge

    @staticmethod
    def _device(raw, host):
        if len(raw) < 37 or raw[:32] != hashlib.sha256(host.encode("idna")).digest():
            _refuse("This fingerprint check was made for another site.")
        if not raw[32] & PRESENT or not raw[32] & VERIFIED:
            _refuse("The phone did not check who is holding it.")
        return raw[32]

    @staticmethod
    def _load(public_key, alg):
        try:
            key = load_der_public_key(public_key)
        except Exception:
            key = None
        if alg == ES256 and isinstance(key, ec.EllipticCurvePublicKey) and isinstance(key.curve, ec.SECP256R1):
            return key
        if alg == RS256 and isinstance(key, rsa.RSAPublicKey) and key.key_size >= 2048:
            return key
        raise ApiError("bad_request", "This kind of passkey is not supported.", 400)

    def register(self, username, data, host, origin):
        """Checks a new passkey and returns the receipt the phone keeps."""
        self._spend(self._client(unb64(data.get("client_data"), "client_data"), "webauthn.create", origin), "register", username)
        device = unb64(data.get("auth_data"), "auth_data")
        flags, key_id = self._device(device, host), unb64(data.get("id"), "id", 1400)
        length = int.from_bytes(device[53:55], "big")
        if not flags & HAS_KEY or device[55:55 + length] != key_id or not key_id:
            _refuse()
        public_key, alg = unb64(data.get("public_key"), "public_key"), data.get("alg")
        self._load(public_key, alg)
        return self._receipt(username, b64(key_id), public_key, alg)

    def _verify(self, data, host, origin):
        """(username, challenge) of a genuine signature."""
        if not isinstance(data, dict):
            _refuse()
        held = self._open(data.get("receipt"))
        if data.get("id") != held["id"]:
            _refuse()
        client, device = unb64(data.get("client_data"), "client_data"), unb64(data.get("auth_data"), "auth_data")
        challenge = self._client(client, "webauthn.get", origin)
        self._device(device, host)
        signature, signed = unb64(data.get("signature"), "signature"), device + hashlib.sha256(client).digest()
        key = self._load(unb64(held["k"]), held["a"])
        try:
            if held["a"] == ES256:
                key.verify(signature, signed, ec.ECDSA(hashes.SHA256()))
            else:
                key.verify(signature, signed, padding.PKCS1v15(), hashes.SHA256())
        except InvalidSignature:
            _refuse()
        return held["u"], challenge

    def login(self, data, host, origin):
        username, challenge = self._verify(data, host, origin)
        self._spend(challenge, "login")
        return username

    def switch_off(self, username, data, host, origin):
        owner, challenge = self._verify(data, host, origin)
        self._spend(challenge, "off", username)
        if owner != username:
            _refuse()

    def confirm(self, username, reference, data, host, origin):
        """The signature must be this account's, and made for exactly this action."""
        owner, challenge = self._verify(data, host, origin)
        if owner != username or not hmac.compare_digest(challenge, confirm_challenge(reference)):
            _refuse("This fingerprint was given for something else.")


def from_app(app):
    found = app.extensions.get("precog_passkeys")
    if found is None:
        found = app.extensions["precog_passkeys"] = Passkeys(app.secret_key or os.urandom(32))
    return found
