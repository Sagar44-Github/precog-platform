"""Routes of the installed phone app (all under /api/x/phone): the fingerprint, the notifications and the secret photo."""
import hashlib

from flask import current_app, jsonify, request, session as flask_session
from flask_login import current_user

from .. import auth
from ..errors import ApiError
from ..lab.stego_workshop import MAX_UPLOAD_BYTES
from ..routes import FINGERPRINT, _body, _ctx, _out, bp, site
from . import passkeys
from .secret_photo import PhotoBox
from .web_push import WebPush


def _keys():
    return passkeys.from_app(current_app)


# ---------- the fingerprint ----------
@bp.post("/phone/passkey/options")
@auth.rate_limit(max_requests=30, window_seconds=60)
def passkey_options():
    """The challenge for the next check, and what the browser needs to make or use a passkey here."""
    purpose = _body().get("purpose")
    if purpose not in passkeys.PURPOSES:
        raise ApiError("bad_request", "'purpose' must be one of %s." % ", ".join(passkeys.PURPOSES), 400)
    if purpose == "login":
        return jsonify({"challenge": _keys().challenge(purpose), "host": site()[0]})
    if not current_user.is_authenticated:
        raise ApiError("not_logged_in", "Please log in first.", 401)
    name = current_user.username
    handle = passkeys.b64(hashlib.sha256(b"precog-user:" + name.encode("utf-8")).digest()[:16])
    return jsonify({"challenge": _keys().challenge(purpose, name), "host": site()[0], "user": {"id": handle, "name": name},
                    "algorithms": [passkeys.ES256, passkeys.RS256]})


@bp.post("/phone/passkey/register")
@auth.json_login_required
@auth.rate_limit(max_requests=10, window_seconds=60)
def passkey_register():
    receipt = _keys().register(current_user.username, _body(), *site())
    flask_session[FINGERPRINT] = True  # from now on this browser cannot confirm a defence without it
    return jsonify({"status": "ok", "receipt": receipt, "days": passkeys.RECEIPT_DAYS})


@bp.post("/phone/passkey/login")
@auth.rate_limit(max_requests=20, window_seconds=60)
def passkey_login():
    nids = _ctx()["nids"]
    username = _keys().login(_body(), *site())
    session = nids.SessionLocal()
    try:
        user = session.query(nids.User).filter_by(username=username).first()
    finally:
        session.close()
    if user is None:
        raise ApiError("fingerprint_refused", "This account no longer exists.", 401)
    auth.do_login(user)
    flask_session[FINGERPRINT] = True
    return jsonify(_out("role_info", auth.info_for(user.username)))


@bp.post("/phone/passkey/off")
@auth.json_login_required
@auth.rate_limit(max_requests=10, window_seconds=60)
def passkey_off():
    """Turning the check off needs the fingerprint once more: someone who finds the phone unlocked cannot do it."""
    _keys().switch_off(current_user.username, _body(), *site())
    flask_session.pop(FINGERPRINT, None)
    return jsonify({"status": "ok"})


# ---------- notifications ----------
def _push():
    app = current_app._get_current_object()
    found = app.extensions.get("precog_web_push")
    if found is None:
        from ..lab.routes import news_for

        def news(username):
            with app.app_context():
                return news_for(username)

        found = app.extensions["precog_web_push"] = WebPush(app.secret_key, news)
    return found


@bp.get("/phone/push")
@auth.json_login_required
def push_status():
    push = _push()
    return jsonify({"public_key": push.public_key, "phones": push.count(current_user.username)})


@bp.post("/phone/push/subscribe")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def push_subscribe():
    data = _body()
    keys = data.get("keys") if isinstance(data.get("keys"), dict) else {}
    push = _push()
    delivered = push.subscribe(current_user.username, data.get("endpoint"), keys.get("p256dh"), keys.get("auth"))
    if not current_app.testing:
        push.watch()
    return jsonify({"status": "ok", "delivered": delivered})


@bp.post("/phone/push/unsubscribe")
@auth.json_login_required
def push_unsubscribe():
    return jsonify({"status": "ok", "removed": _push().unsubscribe(current_user.username, _body().get("endpoint"))})


# ---------- the secret photo ----------
def _photos():
    found = current_app.extensions.get("precog_phone_photos")
    if found is None:
        from ..lab.workshop_routes import _bench

        found = current_app.extensions["precog_phone_photos"] = PhotoBox(_bench())
    return found


@bp.post("/phone/photos")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def phone_photo_send():
    file = request.files.get("photo")
    data = file.read(MAX_UPLOAD_BYTES + 1) if file else None
    return jsonify(_photos().send(current_user.username, data, request.form.get("way", "none"), request.form.get("text", "")))


@bp.get("/phone/photos")
@auth.json_login_required
def phone_photos_sent():
    return jsonify({"photos": _photos().sent(current_user.username)})


@bp.get("/phone/photos/arrived")
@auth.json_login_required
def phone_photos_arrived():
    return jsonify({"photos": _photos().arrived(current_user.username)})


@bp.post("/phone/photos/<photo_id>/check")
@auth.json_login_required
@auth.rate_limit(max_requests=30, window_seconds=60)
def phone_photo_check(photo_id):
    return jsonify(_photos().check(current_user.username, photo_id))


@bp.post("/phone/photos/<photo_id>/truth")
@auth.json_login_required
@auth.rate_limit(max_requests=30, window_seconds=60)
def phone_photo_truth(photo_id):
    return jsonify(_photos().truth(current_user.username, photo_id))
