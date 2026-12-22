"""Crypto Lab workshop: cipher comparison, real attacks, locked files, password cost, signatures and speed."""
import base64
import io
import json
import re

import pytest

KEYISH = re.compile(r"\b(private|secret|round)_?key\b", re.I)


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield


def _post(client, path, status=200, **body):
    reply = client.post("/api/x/lab/crypto/" + path, json=body)
    assert reply.status_code == status, reply.get_data(as_text=True)
    return reply.get_json()


def _send(client, path, data, name="notes.txt", password="correct horse", field="file"):
    return client.post("/api/x/lab/crypto/" + path, data={field: (io.BytesIO(data), name), "password": password}, content_type="multipart/form-data")


@pytest.mark.parametrize("method,path", [("post", "compare"), ("post", "attacks/tamper"), ("post", "passwords"), ("post", "sign"), ("post", "verify"),
                                         ("get", "signatures"), ("get", "speed")])
def test_workshop_routes_need_login(client, method, path):
    assert getattr(client, method)("/api/x/lab/crypto/" + path, **({"json": {}} if method == "post" else {})).status_code == 401


def test_sample_pictures_are_listed_credited_and_served(logged_in):
    listed = logged_in.get("/api/x/lab/pictures").get_json()["pictures"]
    assert {p["id"] for p in listed} >= {"tower", "flower", "badge"}
    assert all("CC BY 2.0" in p["credit"] for p in listed if p["photo"])
    for item in listed:
        reply = logged_in.get("/api/x/lab/pictures/%s?side=200" % item["id"])
        assert reply.status_code == 200 and reply.data[:4] == b"\x89PNG"
    assert logged_in.get("/api/x/lab/pictures/nope").status_code == 400
    assert logged_in.get("/api/x/lab/pictures/badge?side=9999").status_code == 400


def test_ecb_leaks_the_picture_and_the_others_do_not(logged_in):
    data = _post(logged_in, "compare", picture="badge")
    rows = {m["id"]: m for m in data["modes"]}
    assert set(rows) == {"ecb", "cbc", "gcm", "chacha"}
    assert rows["ecb"]["repeated_blocks"] == data["original"]["repeated_blocks"] > 10000
    assert rows["ecb"]["same_twice_percent"] == 100
    for name in ("cbc", "gcm", "chacha"):
        assert rows[name]["repeated_blocks"] == 0 and abs(rows[name]["neighbour_correlation"]) < 0.03
        assert rows[name]["entropy"] > 7.99 and rows[name]["same_twice_percent"] < 1
    assert [rows[n]["one_bit_changed"]["accepted"] for n in ("ecb", "cbc", "gcm", "chacha")] == [True, True, False, False]
    assert all(base64.b64decode(m["png"])[:4] == b"\x89PNG" for m in data["modes"])
    assert len(data["key_fingerprint"]) == 16


def test_compare_accepts_an_uploaded_jpeg_and_rejects_other_files(logged_in):
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (900, 500), (10, 200, 90)).save(buffer, "JPEG")
    reply = _send(logged_in, "compare-upload", buffer.getvalue(), "wall.jpg", field="picture")
    assert reply.status_code == 200 and reply.get_json()["width"] == 320
    assert _send(logged_in, "compare-upload", b"not a picture", "x.jpg", field="picture").status_code == 400


def test_nonce_reuse_reads_the_second_message_and_forges_a_third(logged_in):
    data = _post(logged_in, "attacks/nonce-reuse", first="Hello Bob, all good here today.", second="The pin is 9912, keep it safe.", forged="Give Mallory the pin")
    broken, safe = data["unprotected"], data["protected"]
    assert broken["recovered"] == "The pin is 9912, keep it safe."
    assert broken["forgery_accepted"] is True and broken["receiver_reads"] == "Give Mallory the pin"
    assert "would reuse a nonce" in safe["error"] and safe["recovered"] != broken["recovered"]


@pytest.mark.parametrize("first,second", [("abc", "abcdefgh" * 8), ("x" * 64, "y"), ("same text", "same text")])
def test_nonce_reuse_handles_any_lengths(logged_in, first, second):
    data = _post(logged_in, "attacks/nonce-reuse", first=first, second=second)
    assert data["unprotected"]["recovered"] == second[:len(first)]


def test_tampering_works_on_unchecked_ciphers_only(logged_in):
    data = _post(logged_in, "attacks/tamper", message="PAY 0100 TO ALICE", wanted="PAY 9900 TO MALLY")
    rows = {r["id"]: r for r in data["rows"]}
    assert rows["ctr"]["received"] == "PAY 9900 TO MALLY" and rows["ctr"]["as_wanted"] is True
    assert rows["cbc"]["accepted"] is True
    for name in ("gcm", "chacha", "cbc-hmac"):
        assert rows[name]["accepted"] is False and rows[name]["received"] is None and rows[name]["error"]


def test_replay_is_stopped_by_the_message_counter(logged_in):
    data = _post(logged_in, "attacks/replay", message="Open door 4", times=3)
    assert [d["accepted"] for d in data["unprotected"]["deliveries"]] == [True] * 4
    assert [d["accepted"] for d in data["protected"]["deliveries"]] == [True, False, False, False]
    assert data["protected"]["deliveries"][-1]["carried_out"] == 1


def test_man_in_the_middle_is_caught_by_signatures(logged_in):
    data = _post(logged_in, "attacks/mitm", message="north gate", altered="south gate")
    broken, safe = data["unprotected"], data["protected"]
    assert broken["mallory_reads"] == "north gate" and broken["bob_reads"] == "south gate"
    assert broken["alice_key"] == broken["mallory_keys"]["with_alice"] != broken["bob_key"] == broken["mallory_keys"]["with_bob"]
    assert broken["safety_numbers"]["alice"] != broken["safety_numbers"]["bob"]
    assert safe["real_key_accepted"] is True and safe["swapped_key_accepted"] is False
    assert safe["safety_numbers"]["alice"] == safe["safety_numbers"]["bob"] and safe["same_on_both_sides"] is True


@pytest.mark.parametrize("message", ["a", "exactly sixteen!", "Admin password reset link: /r/8841"])
def test_padding_oracle_reads_the_message_without_the_key(logged_in, message):
    data = _post(logged_in, "attacks/padding-oracle", message=message)
    assert data["unprotected"]["recovered"] == message
    assert data["unprotected"]["questions"] == sum(s["questions"] for s in data["unprotected"]["steps"])
    assert data["protected"]["answers"] == ["refused"]


@pytest.mark.parametrize("path,body,status", [
    ("attacks/unknown", {}, 404), ("attacks/tamper", {"message": ""}, 400), ("attacks/tamper", {"message": "x" * 65}, 413),
    ("attacks/replay", {"times": 0}, 400), ("attacks/replay", {"times": 99}, 400), ("attacks/padding-oracle", {"message": "x" * 48}, 413),
    ("compare", {"picture": "../secret"}, 400), ("passwords", {"password": ""}, 400), ("passwords", {"password": "x" * 73}, 400),
    ("sign", {"message": ""}, 400), ("verify", {"message": "x", "signature": "zz", "public_key": "00"}, 400),
])
def test_workshop_rejects_bad_input(logged_in, path, body, status):
    _post(logged_in, path, status, **body)


@pytest.mark.parametrize("size", [0, 11, (1 << 20) - 1, 1 << 20, (2 << 20) + 5])
def test_locked_files_open_again_with_the_password(logged_in, size):
    data = bytes(i * 7 % 251 for i in range(256)) * (size // 256 + 1)
    data = data[:size]
    locked = _send(logged_in, "files/lock", data, "r\u00e9sum\u00e9.pdf")
    info = json.loads(locked.headers["X-Lab-Info"])
    assert locked.status_code == 200 and len(locked.data) == info["sealed_size"] == int(locked.headers["Content-Length"])
    assert info["blocks"] == max(1, -(-size // (1 << 20))) and len(info["key_fingerprint"]) == 16
    assert b"sum" not in locked.data[:200] and (size < 12 or data[:200] not in locked.data)
    opened = _send(logged_in, "files/unlock", locked.data, "locked.precog")
    assert opened.status_code == 200 and opened.data == data
    assert json.loads(opened.headers["X-Lab-Info"])["name"] == "r\u00e9sum\u00e9.pdf"


def test_locked_files_refuse_every_change(logged_in):
    block = (1 << 20) + 16
    locked = _send(logged_in, "files/lock", b"A" * (3 << 20), "a.bin").data
    start = len(locked) - 3 * block
    flipped = bytearray(locked)
    flipped[start + block + 1000] ^= 1
    swapped = locked[:start] + locked[start + block:start + 2 * block] + locked[start:start + block] + locked[start + 2 * block:]
    for data, password, code, reason, n in (
        (locked, "wrong horse", "wrong_password", None, 0), (bytes(flipped), "correct horse", "damaged_file", "changed", 2),
        (swapped, "correct horse", "damaged_file", "changed", 1), (locked[:start + 2 * block], "correct horse", "damaged_file", "cut_off", 2),
    ):
        reply = _send(logged_in, "files/unlock", data, password=password)
        error = reply.get_json()["error"]
        assert reply.status_code == 422 and error["code"] == code and error["details"]["block"] == n and error["details"].get("reason") == reason
    assert _send(logged_in, "files/unlock", b"hello").status_code == 422
    assert _send(logged_in, "files/lock", b"x", password="abc").status_code == 400
    assert logged_in.post("/api/x/lab/crypto/files/lock", json={}).status_code == 415


def test_password_costs_are_measured_and_the_common_list_is_checked(logged_in):
    data = _post(logged_in, "passwords", password="hunter2")
    rows = {r["id"]: r for r in data["rows"]}
    assert set(rows) == {"sha256", "pbkdf2", "bcrypt", "scrypt", "argon2id"}
    assert data["common_rank"] and data["alphabet"] == 36
    assert all(r["available"] for r in rows.values())
    assert rows["argon2id"]["ms"] > 100 * rows["sha256"]["ms"] and rows["bcrypt"]["ms"] > 1000 * rows["sha256"]["ms"]
    assert rows["argon2id"]["gpu_guesses_per_second"] is None  # no figure in the source: null, not a guess
    assert data["salt"]["without"][0] == data["salt"]["without"][1] and data["salt"]["with"][0] != data["salt"]["with"][1]
    assert "hunter2" not in json.dumps(data)


def test_signatures_verify_and_any_change_breaks_them(logged_in):
    signed = _post(logged_in, "sign", message="isolate host-a")
    args = {"signature": signed["signature"], "public_key": signed["public_key"]}
    assert _post(logged_in, "verify", message="isolate host-a", **args)["valid"] is True
    assert _post(logged_in, "verify", message="isolate host-b", **args)["valid"] is False
    other = _post(logged_in, "sign", message="isolate host-a", new_key=True)
    assert other["public_key"] != signed["public_key"]
    assert _post(logged_in, "verify", message="isolate host-a", signature=signed["signature"], public_key=other["public_key"])["valid"] is False
    table = logged_in.get("/api/x/lab/crypto/signatures").get_json()["rows"]
    assert [r["name"] for r in table] == ["Ed25519", "ECDSA P-256", "RSA-3072"] and table[0]["signature_bytes"] == 64


def test_speed_measures_every_cipher(logged_in):
    data = logged_in.get("/api/x/lab/crypto/speed").get_json()
    ids = [s["id"] for s in data["schemes"]]
    assert ids == ["gcm", "chacha", "cbc-hmac", "ctr", "ecb"]
    assert all(row[i] > 0 for row in data["rows"] for i in ids)


def test_no_workshop_answer_names_a_raw_key(logged_in):
    for path, body in (("compare", {}), ("attacks/nonce-reuse", {}), ("attacks/replay", {}), ("attacks/mitm", {}), ("sign", {"message": "x"})):
        data = _post(logged_in, path, **body)
        data.pop("used_in", None)
        assert not KEYISH.search(json.dumps(data)), path
