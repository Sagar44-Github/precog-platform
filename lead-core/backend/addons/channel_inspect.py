"""Look inside the deception channel's real cryptography (simulation only, loopback only).

Three read-only views, all computed from the real code and the real captured bytes:
- packet_trace: the steps of one channel message (key, nonce, AAD, AES-256-GCM, tap decrypt).
- tamper: flip one bit of the captured wire frame and show AES-GCM rejecting it, with a bit-difference map.
- honeytoken_trace: pull the signed session id out of a PNG's pixels and verify its HMAC.

Raw keys never leave this module: a key is shown only as its fingerprint, the first 8 bytes of SHA-256(key).
Tap fields come from GRAPH's tap.py exactly as recorded; a field missing from an event comes back as null, never as a
made-up value.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import math

from .errors import ApiError

# Display-safe fields GRAPH's tap.py adds to channel events. Wire frames (command, reply, exfil) carry the frame
# fields; the "opened" event carries the cipher suite and the session key's fingerprint. A wire frame's key fingerprint
# is read from its session's "opened" event. "shadowed" and "cut" are system events with no tap fields.
TAP_FIELDS = ("cipher_suite", "key_fingerprint", "nonce_hex", "aad", "cipher_preview", "ciphertext_length")
WIRE_KINDS = ("command", "reply", "exfil")
FIELDS_BY_KIND = {"opened": ("cipher_suite", "key_fingerprint")}
FIELDS_BY_KIND.update({kind: TAP_FIELDS for kind in WIRE_KINDS})
CIPHER_SUITE = "X25519 + HKDF-SHA256 + AES-256-GCM"
ENTROPY_MIN_BYTES = 1024
PREVIEW_BYTES = 64
TAG_BYTES = 16
MAX_DIFF_BYTES = 4096
NOT_RECORDED = "Not recorded on this event: %s."
TAMPER_RESULTS = []   # {"event_id", "rejected", "in_tag"} for the results export (this process only)


def _crypto():
    from graph_channel import crypto  # put on sys.path by the add-on loader
    return crypto


def fingerprint(key):
    """First 8 bytes of SHA-256(key), as 16 hex characters. The only way a key is ever shown."""
    return hashlib.sha256(bytes(key)).digest()[:8].hex() if key else None


def entropy_view(data):
    """Shannon entropy in bits per byte, only for at least 1 KB. Shorter data gets its length and the ceiling."""
    n = len(data)
    if n >= ENTROPY_MIN_BYTES:
        counts = [0] * 256
        for byte in data:
            counts[byte] += 1
        h = -sum(c / n * math.log2(c / n) for c in counts if c)
        return {"length": n, "bits_per_byte": round(h, 4), "max_bits_per_byte": 8.0, "note": None}
    ceiling = round(min(8.0, math.log2(n)), 4) if n > 1 else 0.0
    return {"length": n, "bits_per_byte": None, "max_bits_per_byte": ceiling,
            "note": "Entropy is only reported for at least %d bytes. %d bytes can show at most log2(%d) = %s bits/byte, "
                    "so data this short can never reach 7.8 bits/byte." % (ENTROPY_MIN_BYTES, n, n, ceiling)}


def _find_event(world, event_id):
    events, _ = world.channel_events(0)
    for event in events:
        if event["event_id"] == event_id:
            return event
    raise ApiError("not_found", "There is no channel event %s." % event_id, 404)


def _live(hook, event):
    """(session key, captured frame) for an event of the current session, or (None, None)."""
    if hook is None or not hasattr(hook, "wire_frame"):
        return None, None
    router = hook.router()
    if router is None or router.session_id != event["session_id"]:
        return None, None
    return router.session_key(), hook.wire_frame(event["direction"], event["seq"])


def _plaintext_view(plaintext):
    """The decrypted JSON message, with any file data replaced by its size."""
    try:
        message = json.loads(plaintext.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        return {"raw_length": len(plaintext)}
    if isinstance(message, dict) and message.get("data"):
        message = dict(message, data="<%d base64 characters of file data>" % len(message["data"]))
    return message


def _opened_event(world, session_id):
    for event in world.channel_events(0)[0]:
        if event["kind"] == "opened" and event["session_id"] == session_id:
            return event
    return None


def tap_view(world, event):
    """The tap fields that belong to this kind of event, exactly as tap.py recorded them (null when absent)."""
    expected = FIELDS_BY_KIND.get(event["kind"], ())
    tap = {name: event.get(name) for name in expected}
    if "ciphertext_length" in tap and tap["ciphertext_length"] is None:
        tap["ciphertext_length"] = event.get("ciphertext_len")   # the older field name, same value
    if "key_fingerprint" in tap and tap["key_fingerprint"] is None and event["kind"] in WIRE_KINDS:
        opened = _opened_event(world, event["session_id"])
        tap["key_fingerprint"] = opened.get("key_fingerprint") if opened else None
    missing = [name for name in expected if tap[name] is None]
    tap["route"] = event["route"]
    return tap, list(expected), missing


def packet_trace(world, hook, event_id):
    event = _find_event(world, event_id)
    tap, expected, missing = tap_view(world, event)
    result = {"event_id": event_id, "kind": event["kind"], "session_id": event["session_id"],
              "direction": event["direction"], "seq": event["seq"], "route": event["route"], "text": event["text"],
              "tap": tap, "tap_fields": expected, "tap_missing": missing,
              "tap_note": NOT_RECORDED % ", ".join(missing) if missing else None,
              "wire": None, "steps": [], "simulation": True}
    if event["kind"] in ("opened", "shadowed", "cut"):
        result["wire_note"] = "A system event: nothing was sent on the wire."
        return result
    key, frame = _live(hook, event)
    if frame is None or key is None:
        result["wire_note"] = "The wire frame is no longer held (it is kept only for the current session)."
        return result
    crypto = _crypto()
    ciphertext = frame["ciphertext"]
    nonce = crypto._nonce(event["direction"], event["seq"])
    aad = crypto.associated_data(event["session_id"], event["direction"], event["seq"])
    plaintext = crypto.ChannelCrypto(key, event["session_id"]).decrypt(
        event["direction"], event["seq"], ciphertext, enforce_order=False)
    result["wire"] = {
        "source": "captured wire frame (this session)",
        "cipher_suite": event.get("cipher_suite") or CIPHER_SUITE,   # as tap.py recorded it
        "key_fingerprint": fingerprint(key),
        "nonce_hex": nonce.hex(),
        "aad": aad.decode("utf-8"),
        "ciphertext_length": len(ciphertext),
        "ciphertext_preview_hex": ciphertext[:PREVIEW_BYTES].hex(),
        "tag_hex": ciphertext[-TAG_BYTES:].hex(),
        "route": frame["route"],
        "entropy": entropy_view(ciphertext),
        "plaintext": _plaintext_view(plaintext),
        "plaintext_entropy": entropy_view(plaintext),
    }
    result["steps"] = [
        {"step": "Key exchange", "detail": "X25519 between the attacker client and the router; the tap holds the session key "
                                           "recovered from the compromised host.", "value": "key " + fingerprint(key)},
        {"step": "Key derivation", "detail": "HKDF-SHA256, salt = session id, info = precog-channel-v1, 32 bytes.",
         "value": event["session_id"]},
        {"step": "Nonce", "detail": "direction id (4 bytes) || seq (8 bytes), never reused.", "value": nonce.hex()},
        {"step": "Associated data", "detail": "session_id|direction|seq, authenticated but not encrypted.",
         "value": aad.decode("utf-8")},
        {"step": "AES-256-GCM encrypt", "detail": "ciphertext plus a 16-byte tag.",
         "value": "%d bytes, tag %s" % (len(ciphertext), ciphertext[-TAG_BYTES:].hex())},
        {"step": "Tap decrypt", "detail": "the monitoring tap decrypts with the same key; the tag verified.",
         "value": "%d bytes of plaintext" % len(plaintext)},
    ]
    return result


def tamper(world, hook, event_id, bit=None):
    event = _find_event(world, event_id)
    key, frame = _live(hook, event)
    if frame is None or key is None:
        raise ApiError("no_frame", "There is no captured wire frame for %s. Open a channel and send a command first." % event_id, 409)
    crypto = _crypto()
    original = frame["ciphertext"]
    total_bits = len(original) * 8
    if bit is None:
        bit = (len(original) - TAG_BYTES) // 2 * 8 + 3   # a bit in the middle of the ciphertext body
    if not isinstance(bit, int) or isinstance(bit, bool) or not 0 <= bit < total_bits:
        raise ApiError("bad_request", "'bit' must be a whole number from 0 to %d." % (total_bits - 1), 400)
    changed = bytearray(original)
    changed[bit // 8] ^= 0x80 >> (bit % 8)
    changed = bytes(changed)
    reader = crypto.ChannelCrypto(key, event["session_id"])
    reader.decrypt(event["direction"], event["seq"], original, enforce_order=False)   # the untouched frame is accepted
    try:
        reader.decrypt(event["direction"], event["seq"], changed, enforce_order=False)
        rejected, error = False, None
    except crypto.AuthenticationError as exc:
        rejected, error = True, "%s: %s" % (type(exc).__name__, exc)
    TAMPER_RESULTS.append({"event_id": event_id, "rejected": rejected, "in_tag": bit // 8 >= len(original) - TAG_BYTES})
    del TAMPER_RESULTS[:-200]
    diff = [bin(a ^ b).count("1") for a, b in zip(original[:MAX_DIFF_BYTES], changed[:MAX_DIFF_BYTES])]
    return {"event_id": event_id, "flipped_bit": bit, "byte_index": bit // 8,
            "in_tag": bit // 8 >= len(original) - TAG_BYTES, "ciphertext_length": len(original),
            "original_accepted": True, "tampered_rejected": rejected, "error": error,
            "bits_changed": sum(diff), "diff_map": diff, "diff_truncated": len(original) > MAX_DIFF_BYTES,
            "key_fingerprint": fingerprint(key), "simulation": True}


def _detect_stego():
    from detect_events import stego  # put on sys.path by the add-on loader
    return stego


def honeytoken_trace(png, name, signer):
    """Recover the signed tag from the PNG's pixel LSBs, check its HMAC, and measure the image against its cover."""
    from graph_channel import honeytoken, lsb
    from .lab import stego_lab

    result = {"file": name, "bytes": len(png), "found": False, "session_id": None, "hmac_valid": False,
              "mac_prefix_hex": None, "reason": None, "metrics": None, "simulation": True}
    try:
        data = lsb.extract(png)
    except lsb.LsbError as exc:
        result["reason"] = "No hidden payload in the pixel data (%s)." % exc
        return result
    magic = honeytoken.TAG_MAGIC
    if len(data) < len(magic) + 1 + honeytoken.MAC_LEN or not data.startswith(magic):
        result["reason"] = "The hidden payload is not a honeytoken tag."
        return result
    length = data[len(magic)]
    body = data[len(magic) + 1:]
    if length == 0 or len(body) != length + honeytoken.MAC_LEN:
        result["reason"] = "The tag is malformed."
        return result
    raw, mac = body[:length], body[length:]
    result["found"] = True
    result["session_id"] = raw.decode("utf-8", "replace")
    result["mac_prefix_hex"] = mac[:8].hex()
    expected = signer.make_tag(result["session_id"])[-honeytoken.MAC_LEN:]
    result["hmac_valid"] = hmac.compare_digest(mac, expected)
    if not result["hmac_valid"]:
        result["reason"] = "The HMAC does not match: the tag was changed or signed with another key."
    cover = honeytoken.cover_image(name)
    a, b = stego_lab.from_png(cover), stego_lab.from_png(png)
    if a.shape == b.shape:
        detect = _detect_stego()
        result["metrics"] = {
            "mse": stego_lab.mse(a, b), "psnr_db": stego_lab.psnr(a, b), "ssim": stego_lab.ssim(a, b),
            "chi_square_cover": detect.detect_lsb_chi_square(cover),
            "chi_square_stego": detect.detect_lsb_chi_square(png),
            "cover": "honeytoken.cover_image(%r), the same deterministic cover the decoy used" % name,
            "chi_square_direction": "LSB embedding evens out each pair of values (2k, 2k+1), so chi-square falls and "
                                    "p rises: a high p (at least 0.5) is suspicious, a low p looks natural.",
        }
    return result


def exfil_png(world, hook, event_id=None, name=None):
    """The PNG bytes the attacker actually downloaded on this session, by exfil event or file name."""
    if event_id:
        event = _find_event(world, event_id)
        if event["kind"] != "exfil" or not event.get("file"):
            raise ApiError("bad_request", "%s is not a file exfiltration event." % event_id, 400)
        name = event["file"]
    if not name:
        raise ApiError("bad_request", "Give an exfil 'event_id' or a 'file' name.", 400)
    data = hook.taken_file(name) if hook is not None and hasattr(hook, "taken_file") else None
    if data is None:
        raise ApiError("no_file", "%s was not downloaded on the current channel session." % name, 409)
    if not data.startswith(b"\x89PNG"):
        raise ApiError("bad_request", "%s is not a PNG image." % name, 400)
    return data, name.rsplit("/", 1)[-1]
