"""Stego Lab routes: real LSB embedding (graph_channel.lsb), real chi-square detection, real image metrics."""
import base64
import io

import pytest


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    """Lab routes are rate limited per user; each test starts with empty buckets."""
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield

MESSAGE = "The quarterly payroll export is attached. " * 12


@pytest.mark.parametrize("method,path", [("get", "/api/x/lab/stego/covers"), ("post", "/api/x/lab/stego/embed"),
                                         ("post", "/api/x/lab/stego/extract"), ("post", "/api/x/lab/stego/sweep")])
def test_stego_routes_need_login(client, method, path):
    assert getattr(client, method)(path).status_code == 401


def _embed(client, **body):
    body.setdefault("message", MESSAGE)
    body.setdefault("cover", "city")
    reply = client.post("/api/x/lab/stego/embed", json=body)
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return reply.get_json()


def test_covers_are_deterministic(logged_in):
    a = logged_in.get("/api/x/lab/stego/covers?size=64").get_json()
    b = logged_in.get("/api/x/lab/stego/covers?size=64").get_json()
    assert [c["cover"] for c in a["covers"]] == ["terrain", "city", "gradient", "noise"]
    assert a == b
    assert all(c["capacity_bytes"] == 64 * 64 * 3 // 8 - 8 for c in a["covers"])


def test_embed_measures_the_real_change(logged_in):
    out = _embed(logged_in)
    m = out["metrics"]
    assert m["max_abs_diff"] == 1 and m["psnr_db"] > 50 and m["ssim"] > 0.99 and m["mse"] > 0
    assert 0 < m["changed_pixels_pct"] < 100
    assert out["capacity"]["used_bytes"] == len(MESSAGE.encode()) + 8
    assert len(out["bit_planes"]) == 8 and out["bit_planes"][0]["changed_bits"] > 0
    assert all(p["changed_bits"] == 0 for p in out["bit_planes"][1:])
    assert len(out["histograms"]["cover"]) == 3 and len(out["histograms"]["cover"][0]) == 256
    assert out["detection"]["stego"]["p_value"] >= out["detection"]["cover"]["p_value"]
    assert {e["id"] for e in out["equations"]} == {"mse", "psnr", "ssim", "lsb", "chi"}
    png = base64.b64decode(out["stego_png"])
    assert png[:8] == b"\x89PNG\r\n\x1a\n"


def test_extract_returns_the_message(logged_in):
    out = _embed(logged_in)
    reply = logged_in.post("/api/x/lab/stego/extract", json={"stego_id": out["stego_id"]})
    data = reply.get_json()
    assert data["ok"] is True and data["message"] == MESSAGE and data["matches_original"] is True
    assert data["steps"][1]["ok"] is True and data["steps"][1]["found"] == b"PCL1".hex()


def test_sealed_mode_wrong_passphrase_fails_authentication(logged_in):
    out = _embed(logged_in, mode="sealed", passphrase="correct horse")
    good = logged_in.post("/api/x/lab/stego/extract", json={"stego_id": out["stego_id"], "passphrase": "correct horse"}).get_json()
    bad = logged_in.post("/api/x/lab/stego/extract", json={"stego_id": out["stego_id"], "passphrase": "battery staple"}).get_json()
    assert good["ok"] is True and good["message"] == MESSAGE
    assert bad["ok"] is False and bad["stage"] == "authenticate" and "InvalidTag" in bad["error"]


def test_plain_extract_on_a_clean_cover_fails_cleanly(logged_in):
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (32, 32), (120, 130, 140)).save(buffer, format="PNG")
    reply = logged_in.post("/api/x/lab/stego/extract-upload", data={"image": (io.BytesIO(buffer.getvalue()), "clean.png")},
                           content_type="multipart/form-data")
    data = reply.get_json()
    assert reply.status_code == 200 and data["ok"] is False and data["stage"] == "extract"


def test_over_capacity_returns_a_failure_trace(logged_in):
    reply = logged_in.post("/api/x/lab/stego/embed", json={"cover": "terrain", "size": 64, "message": "x" * 2000})
    assert reply.status_code == 422
    error = reply.get_json()["error"]
    assert error["code"] == "over_capacity"
    assert error["details"]["capacity_bytes"] == 64 * 64 * 3 // 8 - 8 and error["details"]["overflow_bytes"] > 0
    assert len(error["details"]["trace"]) == 3


@pytest.mark.parametrize("body,status", [
    ({"message": ""}, 400), ({"message": "x", "mode": "loud"}, 400), ({"message": "x", "mode": "sealed"}, 400),
    ({"message": "x", "cover": "moon"}, 400), ({"message": "x", "size": 100}, 400), ({"message": "x", "seed": -1}, 400),
])
def test_embed_rejects_bad_input(logged_in, body, status):
    assert logged_in.post("/api/x/lab/stego/embed", json=body).status_code == status


def test_extract_unknown_id(logged_in):
    assert logged_in.post("/api/x/lab/stego/extract", json={"stego_id": "sg-missing"}).status_code == 404


def test_upload_embed_accepts_png_and_rejects_other_input(logged_in):
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (48, 48), (10, 200, 90)).save(buffer, format="PNG")
    ok = logged_in.post("/api/x/lab/stego/embed-upload", data={"cover": (io.BytesIO(buffer.getvalue()), "c.png"), "message": "hi"},
                        content_type="multipart/form-data")
    assert ok.status_code == 200 and ok.get_json()["cover"]["cover"] == "upload"
    bad = logged_in.post("/api/x/lab/stego/embed-upload", data={"cover": (io.BytesIO(b"GIF89a....."), "c.gif"), "message": "hi"},
                         content_type="multipart/form-data")
    assert bad.status_code == 400
    assert logged_in.post("/api/x/lab/stego/embed-upload", json={"message": "hi"}).status_code == 415


def test_sweep_quality_falls_as_payload_grows(logged_in):
    reply = logged_in.post("/api/x/lab/stego/sweep", json={"cover": "city", "size": 64, "steps": 4})
    assert reply.status_code == 200
    rows = reply.get_json()["rows"]
    assert len(rows) == 5 and rows[0]["payload_bytes"] == 0 and rows[0]["psnr_db"] is None
    psnrs = [r["psnr_db"] for r in rows[1:]]
    assert psnrs == sorted(psnrs, reverse=True)
    assert rows[-1]["chi_p"] >= rows[0]["chi_p"]
    assert logged_in.post("/api/x/lab/stego/sweep", json={"steps": 99}).status_code == 400
