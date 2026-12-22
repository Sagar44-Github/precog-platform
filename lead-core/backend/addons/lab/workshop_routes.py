"""Routes behind the full-page Crypto Lab and Stego Lab (under /api/x/lab). See docs/LAB_API.md."""
from __future__ import annotations

import json

from flask import Response, current_app, jsonify, request, stream_with_context
from flask_login import current_user

from .. import auth
from ..errors import ApiError
from ..routes import bp
from . import crypto_attacks, crypto_tools, pictures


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
    side = request.args.get("side", "640")
    if not side.isdigit() or not 32 <= int(side) <= 1024:
        raise ApiError("bad_request", "'side' must be between 32 and 1024.", 400)
    data = pictures.to_png(pictures.fit(pictures.picture(name), int(side)))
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
