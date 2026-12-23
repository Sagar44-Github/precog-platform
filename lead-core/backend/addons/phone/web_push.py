"""Notifications for the installed phone app: the standard Web Push of Chrome, Firefox and Safari.

No account and no key from anyone is needed. The browser gives the app a private address at its maker's push service; the
server posts an encrypted message there (RFC 8291) and signs it with its own key (RFC 8292). That key is made from
SECRET_KEY, so it stays the same after a restart and the phones stay subscribed. The push service cannot read the text.

What is announced, and in which words, is decided in mobile_news.py. This module only delivers what a phone has not had.
"""
import json
import logging
import os
import struct
import threading
import time
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from ..errors import ApiError
from .passkeys import b64, derive, unb64

log = logging.getLogger("precog.phone")

# The server posts to an address a browser sent in, so only the known push services are accepted.
SERVICES = ("fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
MOST_PHONES = 10          # per account
MOST_AT_ONCE = 3          # after a pause, only the newest few are worth a buzz
KEEP_SECONDS = 300        # a warning older than this is no longer worth showing
EVERY_SECONDS = 3


def _hmac(key, data):
    h = hmac.HMAC(key, hashes.SHA256())
    h.update(data)
    return h.finalize()


def _point(public_key):
    return public_key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def encrypt(plain, phone_key, auth_secret, own=None, salt=None):
    """RFC 8291: only the phone that owns phone_key and auth_secret can read it. own and salt are given by the test only."""
    own, salt = own or ec.generate_private_key(ec.SECP256R1()), salt or os.urandom(16)
    phone, mine = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), phone_key), _point(own.public_key())
    secret = _hmac(_hmac(auth_secret, own.exchange(ec.ECDH(), phone)), b"WebPush: info\x00" + phone_key + mine + b"\x01")
    base = _hmac(salt, secret)
    key = _hmac(base, b"Content-Encoding: aes128gcm\x00\x01")[:16]
    nonce = _hmac(base, b"Content-Encoding: nonce\x00\x01")[:12]
    return salt + struct.pack(">IB", 4096, len(mine)) + mine + AESGCM(key).encrypt(nonce, plain + b"\x02", None)


def check_address(endpoint):
    if not isinstance(endpoint, str) or len(endpoint) > 1024:
        raise ApiError("bad_request", "'endpoint' must be the browser's push address.", 400)
    parts = urlsplit(endpoint)
    host = (parts.hostname or "").lower()
    known = any(host == s or (s.startswith(".") and host.endswith(s)) for s in SERVICES)
    if parts.scheme != "https" or parts.username or parts.netloc.lower() != host or not known:
        raise ApiError("bad_request", "This browser's push service is not known.", 400)
    return endpoint


class WebPush:
    """subscribe() keeps a phone; the watcher then sends it each piece of news once. news(username) -> list of items."""

    def __init__(self, secret, news, post=None, clock=time.time):
        number = int.from_bytes(derive(secret, "precog web push key v1", 48), "big") % (P256_ORDER - 1) + 1
        self._key = ec.derive_private_key(number, ec.SECP256R1())
        self.public_key = b64(_point(self._key.public_key()))
        self._news, self._clock, self._post = news, clock, post
        self._phones = {}  # username -> {endpoint: {"key", "auth", "seen"}}
        self._lock = threading.Lock()
        self._thread = None

    # ---------- phones ----------
    def subscribe(self, username, endpoint, phone_key, auth_secret):
        """Keeps this phone and sends a first message to it. Returns whether the push service took it."""
        check_address(endpoint)
        key, auth = unb64(phone_key, "p256dh"), unb64(auth_secret, "auth")
        try:
            ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), key)
        except ValueError:
            key = b""
        if len(key) != 65 or len(auth) != 16:
            raise ApiError("bad_request", "The browser's push keys are not valid.", 400)
        seen = {item["id"] for item in self._news(username)}  # what already happened is not announced
        with self._lock:
            phones = self._phones.setdefault(username, {})
            known = endpoint in phones
            if known:
                return True
            while len(phones) >= MOST_PHONES:
                phones.pop(next(iter(phones)))
            phones[endpoint] = {"key": key, "auth": auth, "seen": seen}
        return self._send(username, endpoint, {"title": "Notifications are on", "body": "Precog tells you here when a computer falls, and what is probably next. Everything is a simulation.",
                                               "event_id": "precog-hello", "url": "/app/mobile"})

    def unsubscribe(self, username, endpoint):
        with self._lock:
            return self._phones.get(username, {}).pop(endpoint, None) is not None

    def count(self, username):
        with self._lock:
            return len(self._phones.get(username, {}))

    # ---------- sending ----------
    def _signed(self, endpoint):
        parts = urlsplit(endpoint)
        claims = {"aud": "%s://%s" % (parts.scheme, parts.netloc), "exp": int(self._clock()) + 12 * 3600,
                  "sub": os.environ.get("PUSH_CONTACT", "").strip() or "mailto:push@example.com"}
        body = ".".join(b64(json.dumps(p, separators=(",", ":")).encode()) for p in ({"typ": "JWT", "alg": "ES256"}, claims))
        r, s = decode_dss_signature(self._key.sign(body.encode("ascii"), ec.ECDSA(hashes.SHA256())))
        return "vapid t=%s.%s, k=%s" % (body, b64(r.to_bytes(32, "big") + s.to_bytes(32, "big")), self.public_key)

    def _send(self, username, endpoint, message):
        with self._lock:
            phone = self._phones.get(username, {}).get(endpoint)
        if phone is None:
            return False
        post = self._post
        if post is None:
            import requests

            post = requests.post
        try:
            reply = post(endpoint, data=encrypt(json.dumps(message).encode("utf-8"), phone["key"], phone["auth"]), timeout=10, allow_redirects=False,
                         headers={"Authorization": self._signed(endpoint), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
                                  "TTL": str(KEEP_SECONDS), "Urgency": "high"})
        except Exception as exc:  # no connection must never stop the watcher
            log.warning("The push service could not be reached (%s)", type(exc).__name__)
            return False
        if reply.status_code in (404, 410):  # the person turned them off, or removed the app
            self.unsubscribe(username, endpoint)
        elif not 200 <= reply.status_code < 300:
            log.warning("The push service refused a message (HTTP %s)", reply.status_code)
        return 200 <= reply.status_code < 300

    def poll_once(self):
        """Sends every phone the news it has not had. Returns how many messages were taken."""
        with self._lock:
            waiting = [(user, endpoint) for user, phones in self._phones.items() for endpoint in phones]
        news, taken = {}, 0
        for username, endpoint in waiting:
            if username not in news:
                news[username] = self._news(username)
            with self._lock:
                phone = self._phones.get(username, {}).get(endpoint)
                if phone is None:
                    continue
                fresh = [item for item in news[username] if item["id"] not in phone["seen"]]
                phone["seen"] = {item["id"] for item in news[username]}  # gone from the news means over: a new run may use the id again
            for item in fresh[-MOST_AT_ONCE:]:
                taken += self._send(username, endpoint, {"title": item["title"], "body": item["text"], "event_id": item["id"], "url": item["page"]})
        return taken

    def watch(self):
        """Starts the watcher with the first phone, inside the process that answers requests (gunicorn copies itself)."""
        with self._lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._thread = threading.Thread(target=self._loop, name="phone-push", daemon=True)
            self._thread.start()

    def _loop(self):
        while True:
            time.sleep(EVERY_SECONDS)
            try:
                self.poll_once()
            except Exception:
                log.exception("The phone watcher hit an error and carries on")
