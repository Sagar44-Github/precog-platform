"""Stego Lab workshop: hiding methods, detectors, survival, sound, and the limits around them."""
import io
import json
import sys
import wave
import zlib
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

for _folder in ("graph", "detect"):  # the add-on loader does the same when the app starts
    sys.path.append(str(Path(__file__).resolve().parents[3] / _folder))

from addons.lab import pictures, stego_codec, stego_detect, stego_robust, stego_workshop
from detect_events import stego as detect_stego
from graph_channel import lsb

PASSWORD = "open sesame"


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield


@pytest.fixture(scope="module")
def photo():
    return pictures.picture("tower")[60:300, 100:420]


def _as_file(array, kind="PNG", **options):
    out = io.BytesIO()
    Image.fromarray(array).save(out, kind, **options)
    return out.getvalue()


def _post(client, path, status=200, files=None, **fields):
    data = {k: str(v) for k, v in fields.items() if v is not None}
    data.update({k: (io.BytesIO(content), name) for k, (content, name) in (files or {}).items()})
    reply = client.post("/api/x/lab/stego/" + path, data=data or {"empty": "1"}, content_type="multipart/form-data")
    assert reply.status_code == status, reply.get_data(as_text=True)[:400]
    return reply


def _hide(client, status=200, **fields):
    return _post(client, "hide", status, **{"sample": "tower", "text": "Meet me at nine.", "method": "row", **fields}).get_json()


# ---------- methods ----------
def test_row_by_row_writes_exactly_what_the_simulated_attacker_writes(photo):
    small = photo[:48, :64]
    message = b"Meet me at the old lighthouse at nine."
    ours = stego_codec.hide(small, "row", message)
    theirs = lsb.embed(_as_file(small), message)
    assert np.array_equal(ours, np.asarray(Image.open(io.BytesIO(theirs)).convert("RGB")))
    assert stego_codec.MARKER == lsb.MAGIC and stego_codec.HEADER == lsb.HEADER_LEN
    assert stego_codec.find(ours)[0]["data"] == message == lsb.extract(_as_file(ours))


@pytest.mark.parametrize("method", list(stego_codec.METHODS))
@pytest.mark.parametrize("name", [None, "plan \u00fc.pdf"])
def test_every_method_gives_back_exactly_what_went_in(photo, method, name):
    data = bytes(range(100, 200))
    changed = stego_codec.hide(photo, method, data, name, PASSWORD)
    assert changed.shape == photo.shape and changed.dtype == np.uint8 and not np.array_equal(changed, photo)
    found, _ = stego_codec.find(changed, PASSWORD)
    assert found["data"] == data and found["name"] == name and found["sealed"]
    # Row by row, everybody sees that something is there; the other methods do not even show that much.
    assert _opened(changed) == ("password" if method == "row" else None)
    assert _opened(changed, "wrong password") == ("wrong" if method == "row" else None)


def _opened(picture, password=None):
    try:
        return stego_codec.find(picture, password)[0]
    except stego_codec.Locked as locked:
        return locked.reason


def test_a_full_picture_still_round_trips_and_one_more_byte_is_refused(photo):
    for method, password in (("row", None), ("scatter", PASSWORD), ("gentle", PASSWORD), ("robust", None)):
        room = stego_codec.room(photo.shape, method)
        extra = stego_codec.packed_size(0, None, password)
        data = np.random.default_rng(1).integers(0, 256, room - extra, dtype=np.uint8).tobytes()
        assert stego_codec.find(stego_codec.hide(photo, method, data, password=password), password)[0]["data"] == data
        with pytest.raises(stego_codec.TooLong) as refused:
            stego_codec.hide(photo, method, data + b"!", password=password)
        assert refused.value.room == room and refused.value.needed == room + 1


def test_the_secret_order_visits_every_place_exactly_once():
    for size in (1, 7, 1000, 4097):
        order = stego_codec.Order(size, b"k" * 32)
        assert sorted(order.take(0, size)) == list(range(size))
        if size > 100:
            assert np.array_equal(np.concatenate([order.take(0, 60), order.take(60, 40)]), order.take(0, 100))
            assert not np.array_equal(order.take(0, 100), stego_codec.Order(size, b"j" * 32).take(0, 100))


def test_gentle_changes_values_by_one_in_both_directions_and_never_leaves_the_range():
    extremes = np.tile(np.array([0, 255, 1, 254], dtype=np.uint8), (40, 24, 1)).reshape(40, 32, 3)
    changed = stego_codec.hide(extremes, "gentle", bytes(300), password=PASSWORD)
    step = changed.astype(int) - extremes
    assert set(np.unique(step)) == {-1, 0, 1}
    assert (step[extremes == 0] >= 0).all() and (step[extremes == 255] <= 0).all()
    assert (step[extremes == 1] == 1).any() and (step[extremes == 1] == -1).any()  # overwriting the bit could only go one way


@pytest.mark.parametrize("damage", [
    lambda i: ("JPEG", {"quality": 50}, i), lambda i: ("PNG", {}, i.crop((37, 21, 611, 400))),
    lambda i: ("PNG", {}, i.resize((480, 320), Image.LANCZOS)), lambda i: ("JPEG", {"quality": 70}, i.resize((512, 342), Image.LANCZOS)),
])
def test_jpeg_safe_messages_survive_what_destroys_the_others(damage):
    message = "Meet me at the old lighthouse at nine.".encode()
    results = {}
    for method, password in (("row", None), ("scatter", PASSWORD), ("robust", PASSWORD)):
        picture = stego_codec.hide(pictures.picture("tower"), method, message, password=password)
        kind, options, image = damage(Image.fromarray(picture))
        with Image.open(io.BytesIO(_as_file(np.asarray(image), kind, **options))) as reopened:
            found, _ = stego_codec.find(np.asarray(reopened.convert("RGB")), password)
        results[method] = found is not None and found["data"] == message
    assert results == {"row": False, "scatter": False, "robust": True}


def test_jpeg_safe_reader_never_returns_damaged_bytes(photo):
    picture = stego_codec.hide(photo, "robust", b"Meet me at nine.")
    noisy = np.clip(picture + np.random.default_rng(2).normal(0, 45, picture.shape), 0, 255).astype(np.uint8)
    found, facts = stego_robust.extract(noisy, search=False)
    assert found is None and "score" in facts
    assert stego_robust.extract(photo)[0] is None


# ---------- detectors ----------
def test_pairs_gives_the_same_answer_as_the_detector_in_use(photo):
    for picture in (photo, stego_codec.hide(photo, "row", bytes(np.random.default_rng(3).integers(0, 256, 9000, dtype=np.uint8)))):
        theirs = detect_stego.detect_lsb_chi_square(_as_file(picture))
        assert stego_detect.pairs(picture)["score"] == pytest.approx(theirs["score"], abs=1e-6)


def test_text_that_fills_the_picture_escapes_the_old_test_but_not_the_new_ones():
    whole = pictures.picture("tower")
    text = stego_workshop._filler(stego_codec.room(whole.shape, "row"), True, np.random.default_rng(1))
    checks = stego_detect.inspect(stego_codec.hide(whole, "row", text))
    assert checks["pairs"]["level"] == "clear"
    assert all(checks[k]["level"] == "found" for k in ("rs", "sample", "past", "reading"))
    assert checks["reading"]["text"].strip()[:10].encode() in text
    clean = stego_detect.inspect(whole)
    assert all(c["level"] in ("clear", "none") for c in clean.values())


def test_estimates_follow_how_much_was_hidden():
    whole = pictures.picture("terrain")
    rng = np.random.default_rng(5)
    for share in (0.1, 0.25, 0.5):
        size = int(stego_codec.room(whole.shape, "scatter") * share)
        changed = stego_codec.hide(whole, "scatter", stego_workshop._filler(size, False, rng), password=PASSWORD)
        assert stego_detect.rs(changed)["filled"] == pytest.approx(share, abs=0.07)
        assert stego_detect.sample(changed)["filled"] == pytest.approx(share, abs=0.07)


def test_map_shows_where_the_message_sits():
    whole = pictures.picture("terrain")
    half = stego_codec.hide(whole, "row", stego_workshop._filler(stego_codec.room(whole.shape, "row") // 2, False, np.random.default_rng(5)))
    grid = np.array(stego_detect.where(half), dtype=float)
    rows = grid.shape[0]
    assert np.nanmean(grid[:rows // 2 - 1]) > 0.7 and np.nanmean(grid[rows // 2 + 1:]) < 0.1


def test_the_jpeg_safe_pattern_is_noticed_even_with_a_password():
    whole = pictures.picture("flower")
    assert stego_detect.pattern(whole)["level"] == "clear"
    for password in (None, PASSWORD):
        found = stego_detect.pattern(stego_codec.hide(whole, "robust", b"Meet me at nine.", password=password))
        assert found["level"] == "found" and found["readable"] is (password is None)


# ---------- routes ----------
@pytest.mark.parametrize("method,path", [("post", "hide"), ("post", "reveal"), ("post", "inspect"), ("post", "survival"), ("post", "measure"), ("get", "methods"),
                                         ("get", "scoreboard/clean"), ("get", "results/st-1/view/after"), ("get", "results/st-1/file"), ("get", "survival/st-1/png")])
def test_routes_need_login(client, method, path):
    assert getattr(client, method)("/api/x/lab/stego/" + path).status_code == 401


def test_hide_view_download_and_read_back(logged_in):
    made = _hide(logged_in, method="gentle", password=PASSWORD)
    assert made["width"] == 640 and made["locked"] and made["quality"]["largest_change"] == 1 and made["quality"]["psnr_db"] > 70
    assert PASSWORD not in json.dumps(made)
    base = "/api/x/lab/stego/results/%s/" % made["id"]
    for view, mode in (("before", "RGB"), ("after", "RGB"), ("changes", "LA"), ("plane-0-before", "RGB"), ("plane-7-after", "RGB")):
        shown = Image.open(io.BytesIO(logged_in.get(base + "view/%s?side=320" % view).data))
        assert max(shown.size) <= 320 and shown.mode == mode
    assert logged_in.get(base + "view/nonsense").status_code == 400
    pixels = logged_in.get(base + "pixels?x=630&y=5&size=16").get_json()
    assert pixels["x"] == 624 and len(pixels["before"]) == len(pixels["after"]) == 16 * 16 * 3
    file = logged_in.get(base + "file")
    assert file.mimetype == "image/png" and "tower-with-message.png" in file.headers["Content-Disposition"]
    exact = np.asarray(Image.open(io.BytesIO(file.data)))
    assert exact[5:21, 624:640].reshape(-1).tolist() == pixels["after"]
    for request in ({"result": made["id"]}, {"files": {"carrier": (file.data, "again.png")}}):
        reply = _post(logged_in, "reveal", password=PASSWORD, **request)
        assert reply.data == b"Meet me at nine."
        info = json.loads(reply.headers["X-Lab-Info"])
        assert info["kind"] == "text" and info["locked"] and info["method"] == "scatter"


def test_what_was_measured_appears_in_the_results_export(logged_in):
    _hide(logged_in, text="Meet me at nine. " * 30)
    _post(logged_in, "measure", sample="badge", method="robust")
    rows = {r["metric"]: r["value"] for r in logged_in.get("/api/x/results").get_json()["rows"] if r["group"] == "stego"}
    assert rows["PSNR (last embed, tower 510 B)"] > 60 and rows["chi-square p (stego)"] < 0.5
    assert "sweep 100% capacity PSNR" in rows


def test_wrong_and_missing_passwords_get_their_own_answers(logged_in):
    made = _hide(logged_in, password=PASSWORD)
    assert _post(logged_in, "reveal", 422, result=made["id"]).get_json()["error"]["code"] == "locked"
    assert _post(logged_in, "reveal", 422, result=made["id"], password="something else").get_json()["error"]["code"] == "wrong_password"
    error = _post(logged_in, "reveal", 422, result=made["id"], side="before", password=PASSWORD).get_json()["error"]
    assert error["code"] == "nothing_found" and "scatter" in error["details"]["tried"]


def test_any_file_can_be_hidden_with_its_name(logged_in):
    secret = zlib.compress(b"spreadsheet" * 400) + bytes(range(256))
    made = _post(logged_in, "hide", sample="flower", method="scatter", password=PASSWORD, files={"secret": (secret, "papers/budget 2026.xlsx")}).get_json()
    assert made["secret"] == {"kind": "file", "name": "budget 2026.xlsx", "bytes": len(secret)}
    reply = _post(logged_in, "reveal", result=made["id"], password=PASSWORD)
    assert reply.data == secret and json.loads(reply.headers["X-Lab-Info"])["name"] == "budget 2026.xlsx"
    assert reply.headers["Content-Disposition"].startswith("attachment")


def test_uploaded_photos_of_any_common_format_and_size_work(logged_in):
    wide = np.asarray(Image.fromarray(pictures.picture("tower")).resize((1920, 1281)))
    for kind, options in (("JPEG", {"quality": 90}), ("WEBP", {"quality": 90}), ("BMP", {})):
        made = _post(logged_in, "hide", text="Hello", method="row", files={"carrier": (_as_file(wide, kind, **options), "my photo.%s" % kind.lower())}).get_json()
        assert (made["width"], made["height"]) == (1920, 1281) and made["carrier"]["was_lossy"] is (kind != "BMP")
        assert _post(logged_in, "reveal", result=made["id"]).data == b"Hello"
        assert "my-photo-with-message.png" in logged_in.get("/api/x/lab/stego/results/%s/file" % made["id"]).headers["Content-Disposition"]


@pytest.mark.parametrize("fields,status,code", [
    ({"method": "nope"}, 400, "bad_request"), ({"method": "scatter"}, 400, "bad_request"), ({"password": "abc"}, 400, "bad_request"), ({"text": ""}, 400, "bad_request"),
    ({"sample": "nope"}, 400, "bad_request"), ({"text": "x" * 800, "method": "robust"}, 422, "too_long"), ({"sample": "tune", "method": "robust"}, 400, "bad_request"),
])
def test_bad_requests_say_what_is_wrong(logged_in, fields, status, code):
    error = _hide(logged_in, status, **fields)["error"]
    assert error["code"] == code and error["message"]


def test_broken_and_oversized_uploads_are_refused(logged_in, monkeypatch):
    assert _post(logged_in, "hide", 400, text="x", files={"carrier": (b"not a picture", "x.png")}).get_json()["error"]["code"] == "invalid_image"
    assert _post(logged_in, "inspect", 400, files={"carrier": (_as_file(np.zeros((8, 8, 3), np.uint8)), "tiny.png")}).get_json()["error"]["code"] == "invalid_image"
    monkeypatch.setattr(stego_workshop, "MAX_PIXELS", 10_000)
    assert _post(logged_in, "hide", 413, text="x", files={"carrier": (_as_file(np.zeros((101, 100, 3), np.uint8)), "big.png")}).get_json()["error"]["code"] == "too_large"


def test_results_belong_to_one_user_and_old_ones_make_room(monkeypatch):
    bench = stego_workshop.Bench()
    hide = lambda user: bench.hide(user, "badge", None, None, "hi", None, None, "row", None)["id"]
    mine = [hide("ana") for _ in range(stego_workshop.KEEP + 1)]
    with pytest.raises(stego_workshop.ApiError):
        bench.get("ana", mine[0])
    assert bench.get("ana", mine[-1])
    with pytest.raises(stego_workshop.ApiError):
        bench.get("ben", mine[-1])
    monkeypatch.setattr(stego_workshop, "BUDGET", 3 * bench.get("ana", mine[-1])["bytes"])
    hide("ben")
    assert len(bench._items) == 3 and bench.get("ana", mine[-1])


def test_inspect_tells_before_from_after(logged_in):
    made = _hide(logged_in, text="Meet me at the old lighthouse at nine, and bring the plans. " * 40)
    before, after = (_post(logged_in, "inspect", result=made["id"], side=side).get_json() for side in ("before", "after"))
    assert before["level"] == "clear" and before["found_by"] == [] and before["estimate"] is None
    assert after["level"] == "found" and "reading" in after["found_by"] and after["checks"]["reading"]["text"].startswith("Meet me at the old")
    assert after["estimate"]["exact"] and after["estimate"]["bytes"] == made["packed_bytes"], "it could be read, so the size is exact"
    assert len(after["where"]) >= 6 and set(after["checks"]) == {"pairs", "rs", "sample", "past", "reading", "pattern"}


def test_survival_runs_one_kind_of_damage_at_a_time(logged_in):
    trial = _post(logged_in, "survival", sample="tower", text="Meet me at nine.").get_json()
    assert [m["id"] for m in trial["methods"]] == list(stego_codec.METHODS) and len(trial["tests"]) >= 15
    assert {t["id"] for t in trial["tests"]} == set(stego_workshop.TESTS)
    read = {}
    for test in ("png", "jpeg75", "crop25"):
        answer = logged_in.get("/api/x/lab/stego/survival/%s/%s" % (trial["id"], test)).get_json()
        read[test] = [answer["results"][m]["read"] for m in ("row", "scatter", "gentle", "robust")]
        assert answer["preview"] and answer["name"]
    assert read == {"png": [True] * 4, "jpeg75": [False, False, False, True], "crop25": [False, False, False, True]}
    assert logged_in.get("/api/x/lab/stego/survival/%s/nope" % trial["id"]).status_code == 400
    assert logged_in.get("/api/x/lab/stego/survival/st-0/png").status_code == 404


def test_sound_carries_text_and_files(logged_in):
    made = _hide(logged_in, sample="tune", method="gentle", password=PASSWORD)
    assert made["kind"] == "sound" and made["quality"]["largest_change"] == 1 and made["quality"]["noise_db"] < -80
    assert len(made["waves"]["after"][0]) == len(made["waves"]["after"][1])
    file = logged_in.get("/api/x/lab/stego/results/%s/file" % made["id"])
    with wave.open(io.BytesIO(file.data)) as sound:
        assert sound.getsampwidth() == 2 and sound.getnframes() == made["samples"]
    assert _post(logged_in, "reveal", password=PASSWORD, files={"carrier": (file.data, "tune.wav")}).data == b"Meet me at nine."
    stereo = io.BytesIO()
    with wave.open(stereo, "wb") as sound:
        sound.setnchannels(2), sound.setsampwidth(2), sound.setframerate(44100)
        sound.writeframes(np.random.default_rng(1).integers(-9000, 9000, 40000, dtype="<i2").tobytes())
    made = _post(logged_in, "hide", text="Both ears", method="row", files={"carrier": (stereo.getvalue(), "mine.wav")}).get_json()
    assert made["channels"] == 2 and _post(logged_in, "reveal", result=made["id"]).data == b"Both ears"
    assert _post(logged_in, "inspect", 400, result=made["id"]).get_json()["error"]["code"] == "bad_request"
    eight = io.BytesIO()
    with wave.open(eight, "wb") as sound:
        sound.setnchannels(1), sound.setsampwidth(1), sound.setframerate(8000), sound.writeframes(bytes(5000))
    assert _post(logged_in, "hide", 400, text="x", method="row", files={"carrier": (eight.getvalue(), "old.wav")}).get_json()["error"]["code"] == "invalid_sound"


def test_scoreboard_and_measurements(logged_in):
    clean = logged_in.get("/api/x/lab/stego/scoreboard/clean").get_json()["rows"][0]
    assert clean["pictures"] == 12 and clean["checks"]["reading"]["found"] == clean["checks"]["past"]["found"] == clean["checks"]["pattern"]["found"] == 0
    assert logged_in.get("/api/x/lab/stego/scoreboard/robust").get_json()["rows"][0]["checks"]["pattern"]["found"] == 12
    assert logged_in.get("/api/x/lab/stego/scoreboard/nope").status_code == 400
    text = _post(logged_in, "measure", sample="terrain", method="row", content="text").get_json()
    rows = text["rows"]
    assert text["ones_share"] < 0.48, "why the old test misses text: its bits are not half ones"
    assert text["pair_counts"] and all(sum(p["before"]) == sum(p["after"]) for p in text["pair_counts"]), "values only move inside their pair"
    assert rows[0]["bytes"] == 0 and rows[0]["psnr_db"] is None
    assert [r["psnr_db"] for r in rows[1:]] == sorted((r["psnr_db"] for r in rows[1:]), reverse=True)
    assert rows[-1]["rs"] > 0.5 and rows[-1]["pairs"] < 0.5
