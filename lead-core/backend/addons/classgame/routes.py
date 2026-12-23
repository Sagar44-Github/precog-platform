"""Routes of the class game. The host is signed in; players only have the room code and their own token.

A whole class often shares one internet address, so the limits for players are wide: 60 phones asking every two seconds
are 1,800 requests a minute. The token travels in a header or in the body, never in an address.
"""
from flask import current_app, jsonify, request
from flask_login import current_user

from .. import auth
from ..errors import ApiError
from ..routes import _body, bp
from .game import Rooms


def _rooms():
    return current_app.extensions.setdefault("precog_class_rooms", Rooms())


def _mine():
    room = _rooms().of(current_user.username)
    if room is None:
        raise ApiError("no_room", "You have no open game.", 404)
    return room


@bp.get("/class/room")
@auth.json_login_required
def class_room():
    room = _rooms().of(current_user.username)
    return jsonify(room.for_host() if room else {"phase": "none"})


@bp.post("/class/room")
@auth.json_login_required
@auth.rate_limit(max_requests=10, window_seconds=60)
def class_room_open():
    data = _body()
    return jsonify(_rooms().create(current_user.username, data.get("rounds", 6), data.get("seconds", 25)).for_host())


@bp.get("/class/room/network")
@auth.json_login_required
def class_room_network():
    return jsonify(_mine().network())


@bp.post("/class/room/<step>")
@auth.json_login_required
@auth.rate_limit(max_requests=120, window_seconds=60)
def class_room_step(step):
    if step == "end":
        _rooms().end(current_user.username)
        return jsonify({"phase": "none"})
    room = _mine()
    if step == "next":
        room.next()
    elif step == "close":
        room.close()
    elif step == "again":
        room.again()
    elif step == "remove":
        room.remove(_body().get("player"))
    else:
        raise ApiError("not_found", "Unknown step.", 404)
    return jsonify(room.for_host())


@bp.post("/class/join")
@auth.rate_limit(max_requests=150, window_seconds=60)
def class_join():
    data = _body()
    room = _rooms().by_code(data.get("code"))
    token = room.join(data.get("name"))
    return jsonify(dict(room.for_player(token), token=token))


@bp.get("/class/play/<code>")
@auth.rate_limit(max_requests=2400, window_seconds=60)
def class_play(code):
    return jsonify(_rooms().by_code(code).for_player(request.headers.get("X-Precog-Player")))


@bp.post("/class/vote")
@auth.rate_limit(max_requests=600, window_seconds=60)
def class_vote():
    data = _body()
    room = _rooms().by_code(data.get("code"))
    room.vote(data.get("token"), data.get("choice"))
    return jsonify(room.for_player(data.get("token")))
