"""Five attacks on badly used encryption, each run for real, next to the same attack on a protected message.

Nothing here attacks a system: every key, message and "server" is created inside the function and thrown away. The
protected side uses the project's own channel code (graph/graph_channel/crypto.py) where it has the matching defence.
"""
from __future__ import annotations

import hashlib
import os
import secrets
import time

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives import hashes, hmac as crypto_hmac, padding
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM, ChaCha20Poly1305

from ..errors import ApiError
from . import aes_trace

MAX_TEXT = 64


def _channel():
    from graph_channel import crypto  # imported lazily: graph/ is put on sys.path by the add-on loader

    return crypto


def _text(value, name, limit=MAX_TEXT, default=None):
    if value is None and default is not None:
        value = default
    if not isinstance(value, str) or not value.strip():
        raise ApiError("bad_request", "'%s' must be text." % name, 400)
    data = value.encode("utf-8")
    if len(data) > limit:
        raise ApiError("too_large", "'%s' is limited to %d bytes here." % (name, limit), 413)
    return data


def _show(data):
    """Bytes as text for people. Bytes that are not real text show as ASCII with a dot for everything unreadable."""
    data = bytes(data)
    try:
        return "".join(ch if ch.isprintable() else "\u00b7" for ch in data.decode("utf-8"))
    except UnicodeDecodeError:
        return "".join(chr(b) if 32 <= b < 127 else "\u00b7" for b in data)


def _xor(a, b):
    return bytes(x ^ y for x, y in zip(a, b))


# ---------- 1. the same nonce twice ----------
ONE = 1 << 127  # the number 1 in GHASH's bit order


def _gf_inverse(a):
    result, power = ONE, a  # a^(2^128 - 2)
    for _ in range(127):
        power = aes_trace.gf128_mul(power, power)
        result = aes_trace.gf128_mul(result, power)
    return result


def _trim(p):
    while p and p[-1] == 0:
        p.pop()
    return p


def _monic(p):
    p = _trim(list(p))
    if not p or p[-1] == ONE:
        return p
    inverse = _gf_inverse(p[-1])
    return [aes_trace.gf128_mul(c, inverse) for c in p]


def _poly_mod(a, m):
    """a mod m for a monic m; coefficients from the lowest power up."""
    a = _trim(list(a))
    while len(a) >= len(m):
        lead, shift = a[-1], len(a) - len(m)
        for i, c in enumerate(m[:-1]):
            if c:
                a[shift + i] ^= aes_trace.gf128_mul(lead, c)
        a.pop()
        _trim(a)
    return a


def _poly_square(a, m):
    out = [0] * (2 * len(a) - 1) if a else []
    for i, c in enumerate(a):
        out[2 * i] = aes_trace.gf128_mul(c, c)
    return _poly_mod(out, m)


def _poly_gcd(a, b):
    a, b = _monic(a), _monic(b)
    while b:
        a, b = b, _monic(_poly_mod(a, b))
    return a


def _poly_add(a, b):
    size = max(len(a), len(b))
    return _trim([(a[i] if i < len(a) else 0) ^ (b[i] if i < len(b) else 0) for i in range(size)])


def _roots(p):
    """All roots of a polynomial over GF(2^128) (Cantor and Zassenhaus)."""
    p = _monic(p)
    power = _poly_mod([0, ONE], p)
    for _ in range(128):
        power = _poly_square(power, p)
    found, queue = [], [_poly_gcd(p, _poly_add(power, [0, ONE]))]
    while queue:
        g = queue.pop()
        if len(g) < 2:
            continue
        if len(g) == 2:
            found.append(g[0])
            continue
        for _ in range(64):
            term = _poly_mod([0, secrets.randbits(128) or ONE], g)
            trace = list(term)
            for _ in range(127):
                term = _poly_square(term, g)
                trace = _poly_add(trace, term)
            part = _poly_gcd(g, trace)
            if 1 < len(part) < len(g):
                queue.append(part)
                rest, quotient = list(g), [0] * (len(g) - len(part) + 1)
                while len(rest) >= len(part):
                    shift, lead = len(rest) - len(part), rest[-1]
                    quotient[shift] = lead
                    for i, c in enumerate(part):
                        rest[shift + i] ^= aes_trace.gf128_mul(lead, c)
                    rest.pop()
                queue.append(quotient)
                break
    return found


def _ghash_blocks(aad, ciphertext):
    data = aes_trace._pad16(aad) + aes_trace._pad16(ciphertext) + (len(aad) * 8).to_bytes(8, "big") + (len(ciphertext) * 8).to_bytes(8, "big")
    return [int.from_bytes(data[i:i + 16], "big") for i in range(0, len(data), 16)]


def nonce_reuse(first=None, second=None, forged=None):
    """One nonce for two AES-GCM messages: the second can be read, and a third can be forged, without the key."""
    crypto = _channel()
    first = _text(first, "first", default="Good morning, the weekly report is ready.")
    second = _text(second, "second", default="Vault code is 4417, delete this message.")
    forged = _text(forged, "forged", default="Send the vault code to Mallory.")
    key, nonce, aad = os.urandom(32), os.urandom(12), b"precog-demo"
    box = AESGCM(key)
    a, b = box.encrypt(nonce, first, aad), box.encrypt(nonce, second, aad)
    ct_a, tag_a, ct_b, tag_b = a[:-16], a[-16:], b[:-16], b[-16:]

    start = time.perf_counter()
    keystream = _xor(ct_a, first)          # the attacker knows, or guesses, the first message
    recovered = _xor(ct_b, keystream)
    # The two tags give a polynomial whose root is the secret authentication key H.
    blocks_a, blocks_b = _ghash_blocks(aad, ct_a), _ghash_blocks(aad, ct_b)
    size = max(len(blocks_a), len(blocks_b))
    poly = [int.from_bytes(tag_a, "big") ^ int.from_bytes(tag_b, "big")]
    for i in range(1, size + 1):
        poly.append((blocks_a[-i] if i <= len(blocks_a) else 0) ^ (blocks_b[-i] if i <= len(blocks_b) else 0))
    attempts, accepted = 0, None
    message = forged[:len(keystream)]
    fake_ct = _xor(message, keystream)
    for h in (_roots(poly) if any(poly[1:]) else []):
        attempts += 1
        mask = int.from_bytes(tag_a, "big") ^ aes_trace.ghash(h, aad, ct_a)
        fake = fake_ct + (mask ^ aes_trace.ghash(h, aad, fake_ct)).to_bytes(16, "big")
        try:
            accepted = box.decrypt(nonce, fake, aad)  # the real library, with the real key
            break
        except InvalidTag:
            continue
    ms = round((time.perf_counter() - start) * 1000, 1)

    channel = crypto.ChannelCrypto(key, "demo")
    seq, sealed_a = channel.encrypt(crypto.DIR_A2T, first)
    try:
        channel.encrypt(crypto.DIR_A2T, second, seq=seq)
        refused = None
    except crypto.NonceReuseError as error:
        refused = str(error)
    _, sealed_b = channel.encrypt(crypto.DIR_A2T, second)
    garbage = _xor(sealed_b[:-16], _xor(sealed_a[:-16], first))
    return {
        "attack": "nonce-reuse", "simulation": True,
        "messages": [{"text": first.decode(), "ciphertext": ct_a.hex(), "tag": tag_a.hex()},
                     {"text": second.decode(), "ciphertext": ct_b.hex(), "tag": tag_b.hex()}],
        "nonce": nonce.hex(), "key_fingerprint": aes_trace.fingerprint(key),
        "unprotected": {"success": True, "recovered": _show(recovered), "recovered_bytes": len(recovered), "message_bytes": len(second),
                        "forged": _show(message), "forgery_accepted": accepted is not None,
                        "receiver_reads": _show(accepted) if accepted is not None else None, "forgery_attempts": attempts, "ms": ms},
        "protected": {"success": False, "how": "The channel counts its messages and refuses to use a number twice.",
                      "error": refused, "recovered": _show(garbage)},
    }


# ---------- 2. tampering ----------
def _cbc(key, iv, data, encrypt):
    cipher = Cipher(algorithms.AES(key), modes.CBC(iv))
    run = cipher.encryptor() if encrypt else cipher.decryptor()
    return run.update(data) + run.finalize()


def tamper(message=None, wanted=None):
    """Change an encrypted message without the key: works on CTR and CBC, refused by GCM, ChaCha20-Poly1305 and HMAC."""
    message = _text(message, "message", default="PAY 0100 EUR TO ALICE")
    wanted = _text(wanted, "wanted", default="PAY 9900 EUR TO MALLY")
    size = max(len(message), len(wanted))
    message, wanted = message.ljust(size), wanted.ljust(size)  # flipping bits cannot change the length
    change = _xor(message, wanted)
    key = os.urandom(32)
    rows = []

    def row(scheme, name, sent, altered, reader, protected):
        try:
            received, error = reader(altered), None
        except (InvalidTag, InvalidSignature, ValueError) as exc:
            received, error = None, type(exc).__name__
        rows.append({"id": scheme, "name": name, "protected": protected, "accepted": received is not None, "error": error,
                     "sent": sent.hex(), "altered": altered.hex(), "bits_changed": sum(bin(x ^ y).count("1") for x, y in zip(sent, altered)),
                     "received": _show(received.rstrip()) if received is not None else None,
                     "as_wanted": received == wanted})

    counter = os.urandom(16)
    stream = Cipher(algorithms.AES(key), modes.CTR(counter)).encryptor()
    ct = stream.update(message) + stream.finalize()
    row("ctr", "AES-CTR, no check", ct, _xor(ct, change), lambda data: Cipher(algorithms.AES(key), modes.CTR(counter)).decryptor().update(data), False)

    iv = os.urandom(16)
    pad = padding.PKCS7(128).padder()
    padded = pad.update(message) + pad.finalize()
    blob = iv + _cbc(key, iv, padded, True)
    altered = bytearray(blob)
    for i, delta in enumerate(change):  # a block of plaintext follows the ciphertext block before it
        altered[i] ^= delta

    def read_cbc(data):
        plain = _cbc(key, bytes(data[:16]), bytes(data[16:]), False)
        unpad = padding.PKCS7(128).unpadder()
        return unpad.update(plain) + unpad.finalize()

    row("cbc", "AES-CBC, no check", blob, bytes(altered), read_cbc, False)

    mac_key = os.urandom(32)

    def mac(data):
        h = crypto_hmac.HMAC(mac_key, hashes.SHA256())
        h.update(bytes(data))
        return h

    sealed = blob + mac(blob).finalize()

    def read_mac(data):
        mac(data[:-32]).verify(bytes(data[-32:]))
        return read_cbc(data[:-32])

    row("cbc-hmac", "AES-CBC + HMAC", sealed, bytes(altered) + sealed[-32:], read_mac, True)

    for scheme, name, box in (("gcm", "AES-GCM", AESGCM(key)), ("chacha", "ChaCha20-Poly1305", ChaCha20Poly1305(key))):
        nonce = os.urandom(12)
        sealed = box.encrypt(nonce, message, None)
        row(scheme, name, sealed, _xor(sealed, change.ljust(len(sealed), b"\0")), lambda data, box=box, nonce=nonce: box.decrypt(nonce, data, None), True)
    return {"attack": "tamper", "simulation": True, "message": message.decode().rstrip(), "wanted": wanted.decode().rstrip(), "rows": rows}


# ---------- 3. replay ----------
def replay(message=None, times=3):
    """Send a recorded message again. Uses the real channel with its counter check switched off, then on."""
    crypto = _channel()
    message = _text(message, "message", default="Pay 300 EUR to Mallory")
    if isinstance(times, bool) or not isinstance(times, int) or not 1 <= times <= 6:
        raise ApiError("bad_request", "'times' must be a whole number between 1 and 6.", 400)
    key = os.urandom(32)
    sender = crypto.ChannelCrypto(key, "bank")
    seq, sealed = sender.encrypt(crypto.DIR_A2T, message)

    def deliver(enforce):
        receiver, rows, done = crypto.ChannelCrypto(key, "bank"), [], 0
        for n in range(times + 1):
            try:
                receiver.decrypt(crypto.DIR_A2T, seq, sealed, enforce_order=enforce)
                done += 1
                rows.append({"n": n + 1, "replayed": n > 0, "accepted": True, "carried_out": done, "error": None})
            except crypto.CryptoError as error:
                rows.append({"n": n + 1, "replayed": n > 0, "accepted": False, "carried_out": done, "error": str(error)})
        return rows

    return {"attack": "replay", "simulation": True, "message": message.decode(), "seq": seq, "ciphertext": sealed.hex(),
            "key_fingerprint": aes_trace.fingerprint(key),
            "unprotected": {"success": True, "deliveries": deliver(False)},
            "protected": {"success": False, "how": "Each message carries a number and the receiver never accepts an old one.", "deliveries": deliver(True)}}


# ---------- 4. man in the middle ----------
def _safety_number(a_public, b_public):
    digest = hashlib.sha256(b"precog-safety-number" + min(a_public, b_public) + max(a_public, b_public)).digest()
    number = int.from_bytes(digest[:16], "big")
    return " ".join("%05d" % (number // 100000 ** i % 100000) for i in range(4))


def mitm(message=None, altered=None):
    """Mallory swaps the public keys on the way. Without signatures nobody notices; with them the swap is refused."""
    crypto = _channel()
    message = _text(message, "message", default="Meet at the north gate at 9.")
    altered = _text(altered, "altered", default="Meet at the south gate at 7.")
    a_priv, a_pub = crypto.generate_keypair()
    b_priv, b_pub = crypto.generate_keypair()
    m_priv, m_pub = crypto.generate_keypair()
    session = "chat"
    alice_key = crypto.derive_session_key(a_priv, m_pub, session)  # Alice was handed Mallory's key instead of Bob's
    bob_key = crypto.derive_session_key(b_priv, m_pub, session)
    with_alice, with_bob = crypto.derive_session_key(m_priv, a_pub, session), crypto.derive_session_key(m_priv, b_pub, session)
    seq, sealed = crypto.ChannelCrypto(alice_key, session).encrypt(crypto.DIR_A2T, message)
    read = crypto.ChannelCrypto(with_alice, session).decrypt(crypto.DIR_A2T, seq, sealed)
    seq2, sealed2 = crypto.ChannelCrypto(with_bob, session).encrypt(crypto.DIR_A2T, altered)
    got = crypto.ChannelCrypto(bob_key, session).decrypt(crypto.DIR_A2T, seq2, sealed2)

    fp = aes_trace.fingerprint
    identities = {"alice": Ed25519PrivateKey.generate(), "bob": Ed25519PrivateKey.generate()}

    def signed(owner, public):
        """Whether `public` passes as `owner`'s key, given the owner's signature over their real key."""
        real = a_pub if owner == "alice" else b_pub
        signature = identities[owner].sign(real)
        try:
            identities[owner].public_key().verify(signature, public)
            return True
        except InvalidSignature:
            return False

    honest = crypto.derive_session_key(a_priv, b_pub, session)
    return {
        "attack": "mitm", "simulation": True, "message": message.decode(),
        "public_keys": {"alice": a_pub.hex(), "bob": b_pub.hex(), "mallory": m_pub.hex()},
        "unprotected": {"success": True, "alice_key": fp(alice_key), "bob_key": fp(bob_key),
                        "mallory_keys": {"with_alice": fp(with_alice), "with_bob": fp(with_bob)},
                        "mallory_reads": _show(read), "bob_reads": _show(got), "errors_shown": 0,
                        "safety_numbers": {"alice": _safety_number(a_pub, m_pub), "bob": _safety_number(b_pub, m_pub)}},
        "protected": {"success": False, "how": "Each side signs its public key with an Ed25519 identity key the other side already knows.",
                      "real_key_accepted": signed("bob", b_pub), "swapped_key_accepted": signed("bob", m_pub),
                      "error": "InvalidSignature: this public key was not signed by Bob",
                      "shared_key": fp(honest), "same_on_both_sides": honest == crypto.derive_session_key(b_priv, a_pub, session),
                      "safety_numbers": {"alice": _safety_number(a_pub, b_pub), "bob": _safety_number(b_pub, a_pub)}},
    }


# ---------- 5. padding oracle ----------
def padding_oracle(message=None):
    """Read a CBC message by only asking a server whether the padding of a changed message is valid."""
    message = _text(message, "message", limit=47, default="Admin password reset link: /r/8841")
    key, iv = os.urandom(32), os.urandom(16)
    pad = padding.PKCS7(128).padder()
    blob = iv + _cbc(key, iv, pad.update(message) + pad.finalize(), True)
    questions = 0

    def server_says_valid(previous, block):
        """All the attacker ever sees: yes or no."""
        nonlocal questions
        questions += 1
        plain = _cbc(key, bytes(previous), block, False)
        n = plain[-1]
        return 1 <= n <= 16 and plain.endswith(bytes([n]) * n)

    start = time.perf_counter()
    blocks = [blob[i:i + 16] for i in range(0, len(blob), 16)]
    plain, steps = bytearray(), []
    for index in range(len(blocks) - 1, 0, -1):
        known = bytearray(16)  # the block's value before CBC's final XOR
        for position in range(15, -1, -1):
            n = 16 - position
            probe = bytearray(16)
            for i in range(position + 1, 16):
                probe[i] = known[i] ^ n
            before = questions
            for guess in range(256):
                probe[position] = guess
                if server_says_valid(probe, blocks[index]):
                    if position == 15:  # rule out a longer padding that is valid by luck
                        probe[14] ^= 1
                        lucky = not server_says_valid(probe, blocks[index])
                        probe[14] ^= 1
                        if lucky:
                            continue
                    known[position] = guess ^ n
                    break
            steps.append({"at": (index - 1) * 16 + position, "char": _show(bytes([known[position] ^ blocks[index - 1][position]])), "questions": questions - before})
        plain[:0] = _xor(known, blocks[index - 1])
    ms = round((time.perf_counter() - start) * 1000, 1)
    recovered = bytes(plain[:-plain[-1]])

    box, nonce = AESGCM(key), os.urandom(12)
    sealed = box.encrypt(nonce, message, None)
    answers = set()
    for guess in range(256):
        probe = bytearray(sealed)
        probe[-17] ^= guess or 1
        try:
            box.decrypt(nonce, bytes(probe), None)
            answers.add("accepted")
        except InvalidTag:
            answers.add("refused")
    return {"attack": "padding-oracle", "simulation": True, "message": message.decode(), "ciphertext": blob.hex(),
            "unprotected": {"success": recovered == message, "recovered": _show(recovered), "questions": questions,
                            "per_byte": round(questions / max(1, len(steps)), 1), "steps": steps, "ms": ms},
            "protected": {"success": False, "how": "AES-GCM checks the tag first, so every changed message gets the same answer.",
                          "questions": 256, "answers": sorted(answers)}}


ATTACKS = {
    "nonce-reuse": (nonce_reuse, ("first", "second", "forged")),
    "tamper": (tamper, ("message", "wanted")),
    "replay": (replay, ("message", "times")),
    "mitm": (mitm, ("message", "altered")),
    "padding-oracle": (padding_oracle, ("message",)),
}


def run(kind, data):
    if kind not in ATTACKS:
        raise ApiError("not_found", "Unknown attack %s." % kind, 404)
    function, names = ATTACKS[kind]
    return function(**{name: data[name] for name in names if data.get(name) is not None})
