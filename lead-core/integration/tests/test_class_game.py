"""The class game (addons/classgame): rooms, votes, the simulation behind them, and Precog as a player."""
import pytest
from addons.classgame.game import MAX_PLAYERS, ROOM_SECONDS, Room, Rooms
from addons.errors import ApiError

HEAD = {"X-Precog-Request": "1"}


class Clock:
    now = 100.0

    def __call__(self):
        return self.now


@pytest.fixture
def clock():
    return Clock()


def room_with(clock, *names, rounds=3, seed=7):
    room = Room("ABCDE", rounds, 25, seed, clock)
    return room, [room.join(name) for name in names]


def refused(code, work, *args):
    with pytest.raises(ApiError) as found:
        work(*args)
    assert found.value.code == code


def test_a_right_vote_protects_the_computer_and_scores(clock):
    room, (ann, bob, cem) = room_with(clock, "Ann", "Bob", "Cem")
    room.next()
    r = room.round
    wrong = next(c for c in r["options"] if c != r["move"])
    assert 2 <= len(r["options"]) <= 4 and r["move"] in r["options"]
    clock.now += 4
    room.vote(ann, r["move"])
    clock.now += 2
    room.vote(bob, r["move"])
    assert room.phase == "vote"
    room.vote(cem, wrong)  # the last one: the vote closes by itself
    view = room.for_player(ann)
    assert view["phase"] == "result" and view["result"]["blocked"] and view["result"]["protected"] == r["move"]
    assert room.attack.world.state[r["move"]]["state"] == "contained"
    assert view["score"]["blocked"] == view["score"]["together"] == 1 and view["me"] == {"name": "Ann", "right": 1, "place": 1, "choice": r["move"]}
    assert [(p["name"], p["place"]) for p in room.for_host()["players"]] == [("Ann", 1), ("Bob", 2), ("Cem", 3)]


def test_a_wrong_vote_lets_the_attacker_through_and_the_next_round_starts_there(clock):
    room, (ann,) = room_with(clock, "Ann")
    room.next()
    r = room.round
    wrong = next(c for c in r["options"] if c != r["move"])
    room.vote(ann, wrong)
    world = room.attack.world
    assert world.state[r["move"]]["state"] == "compromised" and world.state[wrong]["state"] == "contained"
    assert room.taken == 1 and room.for_player(ann)["me"]["right"] == 0
    room.next()
    assert wrong not in room.round["options"] and r["move"] not in room.round["options"]


def test_nothing_leaks_before_the_vote_is_closed(clock):
    room, (ann, bob) = room_with(clock, "Ann", "Bob")
    room.next()
    room.vote(ann, room.round["options"][0])
    host, player = room.for_host(), room.for_player(bob)
    assert host["forecast"] is None and host["result"] is None and player["result"] is None and "votes" not in str(host.keys())
    assert host["voted"] == 1 and [p["voted"] for p in host["players"]] == [True, False]
    assert set(player["question"]["options"][0]) == {"id", "name", "type", "value", "goal", "ease"}
    move = room.round["move"]
    assert all(o["id"] != move or set(o) == {"id", "name", "type", "value", "goal", "ease"} for o in host["question"]["options"])


def test_the_clock_closes_the_vote_and_late_votes_do_not_count(clock):
    room, (ann, bob) = room_with(clock, "Ann", "Bob")
    room.next()
    move = room.round["move"]
    assert room.for_player(ann)["ends_in_ms"] == 25000
    room.vote(ann, move)
    refused("already_voted", room.vote, ann, move)
    refused("bad_request", room.vote, bob, "somewhere")
    clock.now += 26
    refused("too_late", room.vote, bob, move)
    assert room.for_player(bob)["phase"] == "result" and room.round["result"]["votes"][move] == 1
    refused("too_late", room.vote, bob, move)


def test_without_votes_nothing_is_protected(clock):
    room, _ = room_with(clock, "Ann")
    room.next()
    room.close()
    assert room.round["result"]["protected"] is None and room.taken == 1


def test_a_whole_game_ends_and_keeps_count(clock):
    room, (ann,) = room_with(clock, "Ann", rounds=10, seed=11)
    for number in range(1, 11):
        room.next()
        assert room.number == number and len(room.round["options"]) >= 2
        clock.now += 1
        room.vote(ann, room.round["forecast"]["targets"][0]["host_id"])  # Ann always follows Precog
    room.next()
    view = room.for_player(ann)
    assert view["phase"] == "end" and view["me"]["right"] == room.precog == room.together == room.blocked and room.blocked + room.taken == 10
    refused("game_over", room.next)
    refused("game_over", room.join, "Late")
    room.again()
    view = room.for_player(ann)
    assert view["phase"] == "lobby" and view["me"]["right"] == 0 and view["score"]["played"] == 0
    room.next()
    assert room.number == 1


def test_precog_answers_the_same_question(clock):
    room, _ = room_with(clock, "Ann")
    room.next()
    shown = room.round["forecast"]["targets"]
    assert {t["host_id"] for t in shown} == set(room.round["options"]) and sum(t["confidence"] for t in shown) == pytest.approx(1, abs=0.001)
    assert all(set(t["reasons"]) == {"ease", "value", "earlier"} for t in shown)
    room.close()
    assert room.for_host()["forecast"]["targets"] == shown and room.precog == (shown[0]["host_id"] == room.round["move"])


def test_names_and_removing_players(clock):
    room, (ann, _bob) = room_with(clock, "Ann", "  Bob\u0000  B ")
    assert [p["name"] for p in room.for_host()["players"]] == ["Ann", "Bob B"]
    for bad in ("", " ", "x" * 17, None, 5):
        refused("bad_name", room.join, bad)
    refused("name_taken", room.join, "ANN")
    refused("name_taken", room.join, "Precog")
    room.remove(room.for_host()["players"][0]["id"])
    refused("not_in_room", room.for_player, ann)
    for i in range(MAX_PLAYERS - 1):
        room.join("p%d" % i)
    refused("room_full", room.join, "one more")


def test_rooms_expire_and_one_host_has_one_room(clock):
    rooms = Rooms(clock)
    first = rooms.create("host", 3, 25, seed=1)
    second = rooms.create("host", 3, 25, seed=1)
    refused("no_room", rooms.by_code, first.code)
    assert rooms.by_code(" %s " % second.code.lower()) is second
    refused("bad_request", rooms.create, "host", 4, 25)
    clock.now += ROOM_SECONDS + 1
    assert rooms.of("host") is None


def test_over_http_players_need_no_account_and_the_host_does(logged_in):
    app = logged_in.application
    assert app.test_client().get("/api/x/class/room").status_code == 401
    assert logged_in.get("/api/x/class/room").get_json() == {"phase": "none"}
    code = logged_in.post("/api/x/class/room", json={"rounds": 3, "seconds": 15}, headers=HEAD).get_json()["code"]
    assert logged_in.post("/api/x/class/room/next", json={}, headers=HEAD).get_json()["error"]["code"] == "nobody_here"
    guest = app.test_client()
    joined = guest.post("/api/x/class/join", json={"code": code, "name": "Ann"}, headers=HEAD).get_json()
    token = joined["token"]
    assert joined["phase"] == "lobby" and len(token) >= 24
    host = logged_in.post("/api/x/class/room/next", json={}, headers=HEAD).get_json()
    assert host["phase"] == "vote" and token not in str(host)
    seen = guest.get("/api/x/class/play/" + code, headers={"X-Precog-Player": token}).get_json()
    done = guest.post("/api/x/class/vote", json={"code": code, "token": token, "choice": seen["question"]["options"][0]["id"]}, headers=HEAD).get_json()
    assert done["phase"] == "result" and done["me"]["choice"] == seen["question"]["options"][0]["id"]
    assert guest.get("/api/x/class/play/" + code).status_code == 404
    assert guest.get("/api/x/class/play/ZZZZZ", headers={"X-Precog-Player": token}).status_code == 404
    network = logged_in.get("/api/x/class/room/network").get_json()
    assert network["attack"] == 1 and len(network["network"]["hosts"]) == 40
    assert logged_in.post("/api/x/class/room/end", json={}, headers=HEAD).get_json() == {"phase": "none"}
    assert guest.get("/api/x/class/play/" + code, headers={"X-Precog-Player": token}).status_code == 404


def test_the_game_writes_nothing_into_the_real_audit_log(logged_in):
    app = logged_in.application
    before = len(logged_in.get("/api/x/audit").get_json().get("entries", []))
    code = logged_in.post("/api/x/class/room", json={}, headers=HEAD).get_json()["code"]
    app.test_client().post("/api/x/class/join", json={"code": code, "name": "Ann"}, headers=HEAD)
    logged_in.post("/api/x/class/room/next", json={}, headers=HEAD)
    logged_in.post("/api/x/class/room/close", json={}, headers=HEAD)
    assert len(logged_in.get("/api/x/audit").get_json().get("entries", [])) == before
