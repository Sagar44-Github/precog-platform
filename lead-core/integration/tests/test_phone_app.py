"""The installed phone app: the fingerprint check (addons/phone/passkeys.py) and the notifications (web_push.py)."""
import hashlib
import json
import os
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]  # set by conftest.py
HOST, ORIGIN = "localhost", "http://localhost"


@pytest.fixture(autouse=True)
def _fresh(flask_app):
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    flask_app.extensions.pop("precog_web_push", None)
    yield


def _b64(raw):
    from addons.phone.passkeys import b64

    return b64(raw)


class Phone:
    """A phone's secure chip, in Python: makes a key and signs what the browser would hand it."""

    def __init__(self, origin=ORIGIN, host=HOST, flags=0x05):
        self.key, self.key_id = ec.generate_private_key(ec.SECP256R1()), b"\x07" * 32
        self.origin, self.host, self.flags = origin, host, flags
        self.receipt = None

    def _client(self, kind, challenge):
        return json.dumps({"type": kind, "challenge": challenge, "origin": self.origin, "crossOrigin": False}).encode()

    def _device(self, extra=b"", flags=0):
        return hashlib.sha256(self.host.encode()).digest() + bytes([self.flags | flags]) + bytes(4) + extra

    def make(self, challenge):
        public = self.key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        extra = bytes(16) + len(self.key_id).to_bytes(2, "big") + self.key_id + b"cose"
        return {"id": _b64(self.key_id), "client_data": _b64(self._client("webauthn.create", challenge)), "auth_data": _b64(self._device(extra, 0x40)),
                "public_key": _b64(public), "alg": -7}

    def sign(self, challenge):
        client, device = self._client("webauthn.get", challenge), self._device()
        signature = self.key.sign(device + hashlib.sha256(client).digest(), ec.ECDSA(hashes.SHA256()))
        return {"receipt": self.receipt, "id": _b64(self.key_id), "client_data": _b64(client), "auth_data": _b64(device), "signature": _b64(signature)}

    def sign_action(self, reference):
        from addons.phone.passkeys import confirm_challenge

        return self.sign(_b64(confirm_challenge(reference)))


def _ask(client, purpose):
    reply = client.post("/api/x/phone/passkey/options", json={"purpose": purpose})
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return reply.get_json()


def _set_up(client, phone):
    reply = client.post("/api/x/phone/passkey/register", json=phone.make(_ask(client, "register")["challenge"]))
    assert reply.status_code == 200, reply.get_data(as_text=True)
    phone.receipt = reply.get_json()["receipt"]
    return phone


def _code(reply):
    return reply.status_code, reply.get_json()["error"]["code"]


def _held_host(client):
    client.post("/api/x/range/session", json={"preset": "demo-6", "mode": "sandbox"})
    entry = client.get("/api/x/range/session?network=1").get_json()["network"]["entry_points"][0]
    for _ in range(12):
        reply = client.post("/api/x/range/action", json={"side": "attacker", "action": "initial_access", "target": entry}).get_json()
        if reply["event"]["result"] == "success":
            return entry
    raise AssertionError("no break-in")


def _contain(client, host):
    return client.post("/api/x/range/action", json={"side": "defender", "action": "contain", "target": host}).get_json()["confirm_token"]


# ---------- the fingerprint ----------
def test_signing_in_with_the_fingerprint(flask_app, logged_in):
    phone = _set_up(logged_in, Phone())
    other = flask_app.test_client()  # the same phone after its session ended
    assert _ask(other, "login")["host"] == HOST
    answer = phone.sign(_ask(other, "login")["challenge"])
    reply = other.post("/api/x/phone/passkey/login", json=answer)
    assert reply.status_code == 200 and reply.get_json()["username"] == "admin"
    assert other.get("/api/x/state").status_code == 200
    assert _code(flask_app.test_client().post("/api/x/phone/passkey/login", json=answer)) == (401, "fingerprint_refused"), "a used answer worked again"


def test_a_receipt_survives_a_restart_but_not_a_new_secret():
    from addons.errors import ApiError
    from addons.phone.passkeys import Passkeys, confirm_challenge

    phone, before = Phone(), Passkeys("one secret")
    phone.receipt = before.register("admin", phone.make(before.challenge("register", "admin")), HOST, ORIGIN)
    proof = phone.sign(_b64(confirm_challenge("t1")))
    Passkeys("one secret").confirm("admin", "t1", proof, HOST, ORIGIN)
    with pytest.raises(ApiError):
        Passkeys("another secret").confirm("admin", "t1", proof, HOST, ORIGIN)
    late = Passkeys("one secret", clock=lambda: __import__("time").time() + 91 * 86400)
    with pytest.raises(ApiError, match="90 days"):
        late.confirm("admin", "t1", proof, HOST, ORIGIN)


def test_a_phone_with_the_fingerprint_on_cannot_confirm_without_it(logged_in):
    entry = _held_host(logged_in)
    phone = _set_up(logged_in, Phone())
    token = _contain(logged_in, entry)
    assert _code(logged_in.post("/api/x/range/confirm", json={"confirm_token": token})) == (403, "fingerprint_needed")
    other = phone.sign_action("some other action")
    assert _code(logged_in.post("/api/x/range/confirm", json={"confirm_token": token, "passkey": other})) == (401, "fingerprint_refused")
    assert logged_in.get("/api/x/range/session").get_json()["hosts"][entry]["state"] == "compromised"
    reply = logged_in.post("/api/x/range/confirm", json={"confirm_token": token, "passkey": phone.sign_action(token)})
    assert reply.status_code == 200, reply.get_data(as_text=True)
    assert logged_in.get("/api/x/range/session").get_json()["hosts"][entry]["state"] == "contained"


def test_the_replays_confirm_asks_too(logged_in):
    phone = _set_up(logged_in, Phone())
    for path, body in (("/api/x/containment/governance/confirm", {"action_id": "act-000001"}),):
        assert _code(logged_in.post(path, json=body)) == (403, "fingerprint_needed")
        reply = logged_in.post(path, json=dict(body, passkey=phone.sign_action(body["action_id"])))
        assert reply.get_json()["error"]["code"] not in ("fingerprint_needed", "fingerprint_refused"), "a right fingerprint was refused"


def test_turning_it_off_needs_the_fingerprint(logged_in):
    phone = _set_up(logged_in, Phone())
    stranger = Phone()
    stranger.receipt = phone.receipt
    assert _code(logged_in.post("/api/x/phone/passkey/off", json=stranger.sign(_ask(logged_in, "off")["challenge"]))) == (401, "fingerprint_refused")
    entry = _held_host(logged_in)
    token = _contain(logged_in, entry)
    assert _code(logged_in.post("/api/x/range/confirm", json={"confirm_token": token})) == (403, "fingerprint_needed")
    assert logged_in.post("/api/x/phone/passkey/off", json=phone.sign(_ask(logged_in, "off")["challenge"])).status_code == 200
    assert logged_in.post("/api/x/range/confirm", json={"confirm_token": token}).status_code == 200


def test_signing_out_ends_it_for_the_next_account(logged_in):
    _set_up(logged_in, Phone())
    logged_in.post("/api/x/logout")
    logged_in.post("/api/x/login", json={"username": "admin", "password": ADMIN_PASSWORD})
    token = _contain(logged_in, _held_host(logged_in))
    assert logged_in.post("/api/x/range/confirm", json={"confirm_token": token}).status_code == 200


@pytest.mark.parametrize("phone", [Phone(origin="https://evil.example"), Phone(host="evil.example"), Phone(flags=0x01)],
                         ids=["another origin", "another site's key", "nobody was checked"])
def test_a_wrong_answer_is_refused(logged_in, phone):
    reply = logged_in.post("/api/x/phone/passkey/register", json=phone.make(_ask(logged_in, "register")["challenge"]))
    assert _code(reply) == (401, "fingerprint_refused")


def test_forged_receipts_and_nonsense(logged_in, flask_app):
    phone = _set_up(logged_in, Phone())
    body, seal = phone.receipt.split(".")
    held = json.loads(__import__("base64").urlsafe_b64decode(body + "=="))
    for receipt in ("%s.%s" % (_b64(json.dumps(dict(held, u="analyst")).encode()), seal), body, "", None, 7, "a.b", "é.é"):
        answer = dict(phone.sign(_ask(logged_in, "login")["challenge"]), receipt=receipt)
        assert flask_app.test_client().post("/api/x/phone/passkey/login", json=answer).status_code == 401, receipt
    for answer in ({}, {"receipt": phone.receipt}, dict(phone.sign("AAAA"), signature="???")):
        assert flask_app.test_client().post("/api/x/phone/passkey/login", json=answer).status_code in (400, 401)
    assert _code(logged_in.post("/api/x/phone/passkey/options", json={"purpose": "all"})) == (400, "bad_request")
    assert _code(flask_app.test_client().post("/api/x/phone/passkey/options", json={"purpose": "register"})) == (401, "not_logged_in")


# ---------- notifications ----------
RFC = {  # RFC 8291, section 5 and appendix A
    "own": "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "phone_private": "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
    "phone": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", "auth": "BTBZMqHH6r4Tts7J_aSIgg", "salt": "DGv6ra1nlYgDCS1FRnbzlw",
    "header": "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
    "sealed": "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ"}
PUSH_SITE = "https://fcm.googleapis.com/fcm/send/abc"


def _raw(name):
    from addons.phone.passkeys import unb64

    return unb64(RFC[name])


def test_the_encryption_is_the_standards_own_example():
    from addons.phone.web_push import encrypt

    own = ec.derive_private_key(int.from_bytes(_raw("own"), "big"), ec.SECP256R1())
    assert encrypt(b"When I grow up, I want to be a watermelon", _raw("phone"), _raw("auth"), own, _raw("salt")) == _raw("header") + _raw("sealed")


def _read(sealed):
    """What the phone would show: decrypts with the phone's private key, written apart from encrypt()."""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    def hkdf(salt, secret, info, length):
        return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(secret)

    salt, theirs = sealed[:16], sealed[21:86]
    private = ec.derive_private_key(int.from_bytes(_raw("phone_private"), "big"), ec.SECP256R1())
    shared = private.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), theirs))
    secret = hkdf(_raw("auth"), shared, b"WebPush: info\0" + _raw("phone") + theirs, 32)
    plain = AESGCM(hkdf(salt, secret, b"Content-Encoding: aes128gcm\0", 16)).decrypt(hkdf(salt, secret, b"Content-Encoding: nonce\0", 12), sealed[86:], None)
    return json.loads(plain[:-1])


class Service:
    """The browser maker's push service."""

    def __init__(self, status=201):
        self.got, self.status = [], status

    def __call__(self, url, data, headers, timeout, allow_redirects):
        assert allow_redirects is False
        self.got.append((url, _read(data), headers))
        return SimpleNamespace(status_code=self.status)


def test_each_piece_of_news_is_sent_once_and_only_new_ones():
    from addons.phone.web_push import WebPush

    item = lambda n: {"id": "n%d" % n, "title": "T%d" % n, "text": "Text", "page": "/app/mobile/defend"}  # noqa: E731
    news, service = {"admin": [item(1)]}, Service()
    push = WebPush("secret", lambda user: news.get(user, []), post=service)
    assert push.subscribe("admin", PUSH_SITE, RFC["phone"], RFC["auth"]) is True
    assert [m["title"] for _, m, _ in service.got] == ["Notifications are on"], "old news is not announced"
    news["admin"] = [item(1), item(2)]
    news["viewer"] = [item(9)]
    assert push.poll_once() == 1 and push.poll_once() == 0
    assert service.got[-1][:2] == (PUSH_SITE, {"title": "T2", "body": "Text", "event_id": "n2", "url": "/app/mobile/defend"})
    news["admin"] = [item(n) for n in range(2, 12)]
    assert push.poll_once() == 3 and service.got[-1][1]["title"] == "T11", "after a pause only the newest three"
    assert push.subscribe("admin", PUSH_SITE, RFC["phone"], RFC["auth"]) is True and len(service.got) == 5, "the same phone again: no second hello"
    service.status = 410
    news["admin"].append(item(12))
    push.poll_once()
    assert push.count("admin") == 0, "a phone that is gone is forgotten"


def test_the_signature_is_the_servers_and_stays_the_same_after_a_restart():
    from addons.phone.passkeys import unb64
    from addons.phone.web_push import WebPush
    from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

    service = Service()
    push = WebPush("secret", lambda user: [], post=service)
    assert push.public_key == WebPush("secret", None).public_key != WebPush("other", None).public_key
    push.subscribe("admin", PUSH_SITE, RFC["phone"], RFC["auth"])
    scheme, rest = service.got[0][2]["Authorization"].split(" ", 1)
    token, key = (part.split("=", 1)[1] for part in rest.split(", "))
    head, claims, signature = token.split(".")
    raw = unb64(signature)
    assert scheme == "vapid" and key == push.public_key and json.loads(unb64(head)) == {"typ": "JWT", "alg": "ES256"}
    assert json.loads(unb64(claims))["aud"] == "https://fcm.googleapis.com"
    ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), unb64(key)).verify(
        encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")), ("%s.%s" % (head, claims)).encode(), ec.ECDSA(hashes.SHA256()))


@pytest.mark.parametrize("address", ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://fcm.googleapis.com.evil.example/x", "https://evil.example/fcm.googleapis.com",
                                     "https://fcm.googleapis.com:8080/x", "https://u:p@fcm.googleapis.com/x", "https://push.apple.com.evil.example/", "", None, 5])
def test_the_server_posts_only_to_known_push_services(logged_in, address):
    reply = logged_in.post("/api/x/phone/push/subscribe", json={"endpoint": address, "keys": {"p256dh": RFC["phone"], "auth": RFC["auth"]}})
    assert _code(reply) == (400, "bad_request")


def test_the_routes(client, logged_in, flask_app):
    assert flask_app.test_client().get("/api/x/phone/push").status_code == 401
    before = logged_in.get("/api/x/phone/push").get_json()
    assert before["phones"] == 0 and len(before["public_key"]) == 87
    service = flask_app.extensions["precog_web_push"]._post = Service()
    body = {"endpoint": "https://web.push.apple.com/abc", "keys": {"p256dh": RFC["phone"], "auth": RFC["auth"]}}
    assert logged_in.post("/api/x/phone/push/subscribe", json=body).get_json() == {"status": "ok", "delivered": True}
    _held_host(logged_in)
    assert flask_app.extensions["precog_web_push"].poll_once() >= 2
    titles = [m["title"] for _, m, _ in service.got]
    assert any("was taken over" in t for t in titles) and any("is probably next" in t for t in titles)
    assert logged_in.post("/api/x/phone/push/unsubscribe", json=body).get_json()["removed"] is True
    assert logged_in.get("/api/x/phone/push").get_json()["phones"] == 0
    for bad in ({"p256dh": "AAAA", "auth": RFC["auth"]}, {"p256dh": RFC["phone"], "auth": "AAAA"}, {}, "x"):
        assert logged_in.post("/api/x/phone/push/subscribe", json=dict(body, keys=bad)).status_code == 400
