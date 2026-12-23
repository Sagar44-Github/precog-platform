"""Secret photos (addons/phone/secret_photo.py): the phone hides, the laptop's tests decide, then the truth."""
import io

import numpy as np
import pytest
from PIL import Image, ImageFilter

HEAD = {"X-Precog-Request": "1"}


@pytest.fixture(scope="module")
def photo():
    """A soft, slightly noisy scene, saved as a JPEG like a phone's photo."""
    rng = np.random.default_rng(5)
    y, x = np.mgrid[0:600, 0:800]
    base = np.stack([90 + 60 * np.sin(x / 90) + y / 8, 110 + 50 * np.cos(y / 70), 140 + 40 * np.sin((x + y) / 120)], axis=-1)
    image = Image.fromarray((base + rng.normal(0, 6, base.shape)).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    buffer = io.BytesIO()
    image.save(buffer, "JPEG", quality=90)
    return buffer.getvalue()


def send(client, photo, way, text=""):
    return client.post("/api/x/phone/photos", data={"photo": (io.BytesIO(photo), "photo.jpg"), "way": way, "text": text}, content_type="multipart/form-data", headers=HEAD)


def test_photos_need_login(client, photo):
    assert send(client, photo, "none").status_code == 401
    assert client.get("/api/x/phone/photos/arrived").status_code == 401


def test_an_easy_message_is_caught_and_the_laptop_learns_the_truth_only_afterwards(logged_in, photo):
    sent = send(logged_in, photo, "easy", "Meet me at nine \u2013 J\u00f6rg").get_json()
    assert sent["way"] == "easy" and sent["outcome"] is None
    arrived = logged_in.get("/api/x/phone/photos/arrived").get_json()["photos"]
    assert arrived[0]["id"] == sent["id"] and set(arrived[0]) == {"id", "sent_at", "width", "height", "level", "open"}
    early = logged_in.post("/api/x/phone/photos/%s/truth" % sent["id"], json={}, headers=HEAD)
    assert early.status_code == 409 and early.get_json()["error"]["code"] == "not_checked"
    report = logged_in.post("/api/x/phone/photos/%s/check" % sent["id"], json={}, headers=HEAD).get_json()
    assert report["level"] == "found" and "reading" in report["found_by"]
    truth = logged_in.post("/api/x/phone/photos/%s/truth" % sent["id"], json={}, headers=HEAD).get_json()
    assert truth["hidden"] and truth["text"] == "Meet me at nine \u2013 J\u00f6rg" and truth["outcome"] == "caught"
    assert logged_in.get("/api/x/phone/photos").get_json()["photos"][0]["outcome"] == "caught"
    assert logged_in.get("/api/x/lab/stego/results/%s/view/after?side=200" % sent["id"]).mimetype == "image/png"


@pytest.mark.parametrize("way,expected", [("none", "right"), ("tough", "caught"), ("disguised", "fooled")])
def test_the_other_ways(logged_in, photo, way, expected):
    sent = send(logged_in, photo, way, "Nine tonight").get_json()
    logged_in.post("/api/x/phone/photos/%s/check" % sent["id"], json={}, headers=HEAD)
    truth = logged_in.post("/api/x/phone/photos/%s/truth" % sent["id"], json={}, headers=HEAD).get_json()
    assert truth["outcome"] == expected
    assert truth["text"] == (None if way == "none" else "Nine tonight")


def test_wrong_input_and_the_limit_on_kept_photos(logged_in, photo):
    assert send(logged_in, photo, "easy", " ").status_code == 400
    assert send(logged_in, photo, "easy", "x" * 201).status_code == 400
    assert send(logged_in, photo, "magic").status_code == 400
    assert send(logged_in, b"not a picture", "none").get_json()["error"]["code"] == "invalid_image"
    assert logged_in.post("/api/x/phone/photos", json={"way": "none"}, headers=HEAD).status_code == 415
    for _ in range(5):
        assert send(logged_in, photo, "none").status_code == 200
    assert len(logged_in.get("/api/x/phone/photos").get_json()["photos"]) == 4
    assert logged_in.post("/api/x/phone/photos/st-missing/check", json={}, headers=HEAD).status_code == 404
