"""Routes behind the full-page Crypto Lab and Stego Lab (under /api/x/lab). See docs/LAB_API.md."""
from __future__ import annotations

import json

from flask import Response, current_app, jsonify, request, stream_with_context
from flask_login import current_user

from .. import auth
from ..errors import ApiError
from ..routes import bp
from . import crypto_attacks, crypto_tools, pictures, stego_workshop


def _json():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("bad_request", "Send a JSON object in the request body.", 400)
    return data


def _upload(field, label):
    file = request.files.get(field)
    if file is None:
        raise ApiError("bad_request", "Attach %s as the '%s' form field." % (label, field), 400)
    return file


def _file(field):
    """(bytes, name) of an optional upload, or (None, None). One byte over the limit is enough to know it is too large."""
    file = request.files.get(field)
    if file is None:
        return None, None
    return file.read(stego_workshop.MAX_UPLOAD_BYTES + 1), stego_workshop.clean_name(file.filename, field)


def _number(name, default, low, high):
    raw = request.args.get(name, str(default))
    if not raw.isdigit() or not low <= int(raw) <= high:
        raise ApiError("bad_request", "'%s' must be between %d and %d." % (name, low, high), 400)
    return int(raw)


def _signatures():
    return current_app.extensions.setdefault("precog_lab_signatures", crypto_tools.Signatures())


def _binary(info, chunks, length, filename="result.bin"):
    """A streamed file. What the page needs to explain it travels in the X-Lab-Info header (ASCII JSON)."""
    response = Response(stream_with_context(chunks), mimetype="application/octet-stream")
    response.headers["X-Lab-Info"] = json.dumps(info)
    response.headers["Content-Length"] = str(length)
    response.headers["Content-Disposition"] = 'attachment; filename="%s"' % filename
    response.headers["Cache-Control"] = "no-store"
    return response


# ---------- sample pictures ----------
@bp.get("/lab/pictures")
@auth.json_login_required
def lab_pictures():
    return jsonify({"pictures": pictures.describe()})


@bp.get("/lab/pictures/<name>")
@auth.json_login_required
def lab_picture(name):
    data = pictures.to_png(pictures.fit(pictures.picture(name), _number("side", 640, 32, 1024)))
    return Response(data, mimetype="image/png", headers={"Cache-Control": "private, max-age=86400"})


# ---------- Crypto Lab ----------
@bp.post("/lab/crypto/compare")
@auth.json_login_required
@auth.rate_limit(max_requests=30, window_seconds=60)
def lab_crypto_compare():
    return jsonify(crypto_tools.compare(pictures.picture(_json().get("picture", "badge"))))


@bp.post("/lab/crypto/compare-upload")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def lab_crypto_compare_upload():
    data = _upload("picture", "the picture").read(crypto_tools.MAX_PICTURE_BYTES + 1)
    return jsonify(crypto_tools.compare(crypto_tools.open_picture(data)))


@bp.post("/lab/crypto/attacks/<kind>")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_crypto_attack(kind):
    return jsonify(crypto_attacks.run(kind, _json()))


@bp.post("/lab/crypto/files/lock")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def lab_crypto_file_lock():
    file = _upload("file", "the file")
    info, chunks = crypto_tools.SealedFile.seal(file.stream, file.filename, request.form.get("password"))
    return _binary(info, chunks, info["sealed_size"], "locked.precog")


@bp.post("/lab/crypto/files/unlock")
@auth.json_login_required
@auth.rate_limit(max_requests=30, window_seconds=60)
def lab_crypto_file_unlock():
    info, chunks = crypto_tools.SealedFile.open(_upload("file", "the locked file").stream, request.form.get("password"))
    return _binary(info, chunks, info["size"])


@bp.post("/lab/crypto/passwords")
@auth.json_login_required
@auth.rate_limit(max_requests=12, window_seconds=60)
def lab_crypto_passwords():
    return jsonify(crypto_tools.passwords(_json().get("password")))


@bp.post("/lab/crypto/sign")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_crypto_sign():
    data = _json()
    return jsonify(_signatures().sign(current_user.username, data.get("message"), fresh=data.get("new_key") is True))


@bp.post("/lab/crypto/verify")
@auth.json_login_required
@auth.rate_limit(max_requests=120, window_seconds=60)
def lab_crypto_verify():
    data = _json()
    return jsonify(_signatures().verify(data.get("message"), data.get("signature"), data.get("public_key")))


@bp.get("/lab/crypto/signatures")
@auth.json_login_required
@auth.rate_limit(max_requests=10, window_seconds=60)
def lab_crypto_signatures():
    return jsonify(crypto_tools.Signatures.compare())


@bp.get("/lab/crypto/speed")
@auth.json_login_required
@auth.rate_limit(max_requests=10, window_seconds=60)
def lab_crypto_speed():
    return jsonify(crypto_tools.speed())


# ---------- Stego Lab ----------
def _stego_lab():
    from .routes import labs

    return labs()["stego"]


def _bench():
    return current_app.extensions.setdefault("precog_lab_stego_bench", stego_workshop.Bench())


def _which():
    """The picture or sound a request is about: an upload, or one side of a result that is still in memory."""
    upload, name = _file("carrier")
    return request.form.get("result", ""), "before" if request.form.get("side") == "before" else "after", upload, name


@bp.get("/lab/stego/methods")
@auth.json_login_required
def lab_stego_methods():
    return jsonify(stego_workshop.limits())


@bp.post("/lab/stego/hide")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_stego_hide():
    form = request.form
    upload, name = _file("carrier")
    secret, secret_name = _file("secret")
    made = _bench().hide(current_user.username, form.get("sample", "tower"), upload, name, form.get("text", ""), secret, secret_name,
                         form.get("method", "row"), form.get("password"))
    if made["kind"] == "picture":
        q, old = made["quality"], made["old_test"]
        _stego_lab().note(current_user.username, embed={
            "cover": "upload" if upload else made["carrier"]["name"], "payload_bytes": made["packed_bytes"], "psnr_db": q["psnr_db"], "ssim": q["ssim"], "mse": q["mse"],
            "chi_p_cover": old["before"]["score"], "chi_p_stego": old["after"]["score"], "suspicious": old["after"]["level"] == "found"})
    return jsonify(made)


@bp.get("/lab/stego/results/<item_id>/view/<name>")
@auth.json_login_required
def lab_stego_view(item_id, name):
    data = _bench().view(current_user.username, item_id, name, _number("side", 1024, 32, 2048))
    return Response(data, mimetype="image/png", headers={"Cache-Control": "private, max-age=3600"})


@bp.get("/lab/stego/results/<item_id>/pixels")
@auth.json_login_required
def lab_stego_pixels(item_id):
    return jsonify(_bench().pixels(current_user.username, item_id, _number("x", 0, 0, 10 ** 6), _number("y", 0, 0, 10 ** 6), _number("size", 16, 4, 64)))


@bp.get("/lab/stego/results/<item_id>/file")
@auth.json_login_required
def lab_stego_file(item_id):
    data, kind, filename = _bench().file(current_user.username, item_id, request.args.get("name", "after"))
    return Response(data, mimetype=kind, headers={"Cache-Control": "private, max-age=3600", "Content-Disposition": 'attachment; filename="%s"' % filename})


@bp.post("/lab/stego/reveal")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_stego_reveal():
    info, data = _bench().reveal(current_user.username, *_which(), request.form.get("password"))
    return _binary(info, [data], len(data), "hidden.bin")


@bp.post("/lab/stego/inspect")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_stego_inspect():
    return jsonify(_bench().inspect(current_user.username, *_which()))


@bp.post("/lab/stego/survival")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def lab_stego_trial():
    upload, name = _file("carrier")
    return jsonify(_bench().trial(current_user.username, request.form.get("sample", "tower"), upload, name, request.form.get("text", "")))


@bp.get("/lab/stego/survival/<trial_id>/<test>")
@auth.json_login_required
@auth.rate_limit(max_requests=200, window_seconds=60)
def lab_stego_survive(trial_id, test):
    return jsonify(_bench().survive(current_user.username, trial_id, test))


@bp.get("/lab/stego/scoreboard/<part>")
@auth.json_login_required
@auth.rate_limit(max_requests=30, window_seconds=60)
def lab_stego_scoreboard(part):
    return jsonify(stego_workshop.scoreboard(part))


@bp.post("/lab/stego/measure")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def lab_stego_measure():
    upload, name = _file("carrier")
    picture = stego_workshop.read_picture(upload, name)[0] if upload else None
    result = stego_workshop.measure(request.form.get("sample", "tower"), request.form.get("method", "row"), request.form.get("content") == "text", picture)
    room = result["rows"][-1]["bytes"] or 1
    _stego_lab().note(current_user.username, sweep={"rows": [{"utilisation": row["bytes"] / room, "psnr_db": row["psnr_db"], "chi_p": row["pairs"]} for row in result["rows"]]})
    return jsonify(result)
