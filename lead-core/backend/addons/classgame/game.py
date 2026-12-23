"""The class game: one attack on a simulated 40-computer office, and the whole class defends it.

In each round the attacker holds one computer and will try one of four others next. Everybody votes for the one to
protect. The computer with the most votes is really cut off in the simulation (lab/range_engine.py), then the attacker
makes its move: it is blocked, or it takes the next computer. Precog's forecast model answers the same question with the
same four choices, so its score can be compared with everybody else's.

The attacker follows the rule of the simulated attacks Precog learned from (ease and value of a target, with some luck)
and draws its move when the round opens, before the first vote. It sees neither the votes nor the forecast.

Players have no account: a room code, a nickname and a secret token. Everything is in memory and ends with the room.
Time is only looked at when somebody asks, so no thread runs in the background.
"""
import random
import re
import secrets
import threading
import time
import unicodedata

from ..errors import ApiError
from ..lab import netgen
from ..lab.range_engine import RangeSession

NETWORK = "office-40"
LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no I, L, O, 0, 1: easy to read aloud
CODE_LENGTH = 5
MAX_ROOMS = 20
MAX_PLAYERS = 60
ROOM_SECONDS = 3 * 3600
ROUNDS = (3, 6, 10)
SECONDS = (15, 25, 40)
CHOICES = 4
GRACE = 0.7  # seconds a vote may be late, for the way over the network


def clean_name(value):
    name = "".join(c for c in unicodedata.normalize("NFKC", value) if unicodedata.category(c)[0] != "C") if isinstance(value, str) else ""
    name = re.sub(r"\s+", " ", name).strip()
    if not 1 <= len(name) <= 16:
        raise ApiError("bad_name", "Choose a name of 1 to 16 characters.", 400)
    return name


def ease_word(probability):
    return "easy" if probability >= 0.7 else "medium" if probability >= 0.45 else "hard"


class Attack:
    """One break-in into one network, until the attacker is stuck or holds the most valuable computer."""

    def __init__(self, seed):
        self.rng = random.Random("class-game|%d" % seed)
        self.world = RangeSession("class", NETWORK, seed, "sandbox")
        entry = self.rng.choice(self.world.network["entry_points"])
        self.world.attempt("initial_access", "internet", entry, "Phishing")

    def _weight(self, here, there):
        return self.world.edges[here][there]["probability"] ** 1.4 * self.world.hosts[there]["criticality"] ** 1.3

    def question(self):
        """(where the attacker stands, the four computers in the order shown, the one it will try), or None when it is stuck."""
        world = self.world
        held = [world.attacker["position"]] + world.attacker["foothold"][::-1]
        for enough in (3, 2):
            here = next((h for h in held if h and len(world.feasible_targets(h)) >= enough), None)
            if here:
                break
        if here is None or world.state[world.network["crown_jewel"]]["state"] == "compromised":
            return None
        pool, options = sorted(world.feasible_targets(here)), []
        while pool and len(options) < CHOICES:
            options.append(self.rng.choices(pool, [self._weight(here, c) for c in pool])[0])
            pool.remove(options[-1])
        options.sort(key=lambda c: world.name(c))
        move = self.rng.choices(options, [self._weight(here, c) * self.rng.uniform(0.6, 1.4) for c in options])[0]
        return here, options, move

    def forecast(self, here, options):
        """Precog's answer to the same question, in the console's own format."""
        model, stage = self.world.model, max(len(self.world.attacker["path"]) - 1, 0)
        reasons = model.reasons(here, options, stage=stage)
        ranked = model.top(here, options, len(options), stage=stage)
        return {"from_host": here, "status": "pending", "candidates": len(options),
                "targets": [{"rank": i + 1, "host_id": h, "confidence": round(p, 4), "reasons": reasons[h]} for i, (h, p) in enumerate(ranked)]}

    def host(self, host_id, here=None):
        h = self.world.hosts[host_id]
        about = {"id": host_id, "name": h["name"], "type": h["type"], "value": h["criticality"], "goal": bool(h.get("crown_jewel"))}
        if here:
            about["ease"] = ease_word(self.world.edges[here][host_id]["probability"])
        return about

    def map(self):
        """What the 2D plan draws: the state of every computer and cable, never a forecast."""
        world = self.world
        return {"hosts": {h: {"state": s["state"]} for h, s in world.state.items()}, "links": {i: {"state": l["state"]} for i, l in world.links.items()},
                "isolated_zones": [], "path": list(world.attacker["path"])}


class Room:
    def __init__(self, code, rounds, seconds, seed, clock):
        self.code, self.rounds, self.seconds, self._seed, self._clock = code, rounds, seconds, seed, clock
        self.lock = threading.RLock()
        self.born = clock()
        self.phase = "lobby"      # lobby -> vote -> result -> vote ... -> end
        self.number = 0           # of the round
        self.players = {}         # token -> player
        self.precog = self.together = self.blocked = self.taken = 0
        self.attack, self.attacks = Attack(seed), 1
        self.round = None
        self.changed = 0          # grows with every change, so a page knows when to draw again

    # ---------- players ----------
    def join(self, name):
        name = clean_name(name)
        with self.lock:
            if self.phase == "end":
                raise ApiError("game_over", "This game is over.", 409)
            if len(self.players) >= MAX_PLAYERS:
                raise ApiError("room_full", "This room is full (%d players)." % MAX_PLAYERS, 409)
            if any(p["name"].casefold() == name.casefold() for p in self.players.values()) or name.casefold() == "precog":
                raise ApiError("name_taken", "This name is taken. Choose another one.", 409)
            token = secrets.token_urlsafe(18)
            self.players[token] = {"id": secrets.token_hex(4), "name": name, "right": 0, "seconds": 0.0, "answers": 0}
            self.changed += 1
            return token

    def _player(self, token):
        player = self.players.get(token) if isinstance(token, str) else None
        if player is None:
            raise ApiError("not_in_room", "You are not in this room any more. Join again.", 404)
        return player

    def remove(self, player_id):
        with self.lock:
            for token, player in list(self.players.items()):
                if player["id"] == player_id:
                    del self.players[token]
                    if self.round:
                        self.round["votes"].pop(token, None)
                    self.changed += 1
            self._look_at_the_clock()

    def vote(self, token, choice):
        with self.lock:
            player = self._player(token)
            if self.phase != "vote" or self._clock() > self.round["deadline"] + GRACE:
                self._look_at_the_clock()
                raise ApiError("too_late", "The vote is closed.", 409)
            if choice not in self.round["options"]:
                raise ApiError("bad_request", "This computer is not one of the choices.", 400)
            if token in self.round["votes"]:
                raise ApiError("already_voted", "You have voted in this round.", 409)
            self.round["votes"][token] = (choice, max(0.0, self._clock() - self.round["opened"]))
            player["answers"] += 1
            self.changed += 1
            self._look_at_the_clock()

    # ---------- the rounds ----------
    def next(self):
        with self.lock:
            self._look_at_the_clock()
            if self.phase == "vote":
                raise ApiError("vote_open", "The vote is still open.", 409)
            if self.phase == "end":
                raise ApiError("game_over", "This game is over. Start a new one.", 409)
            if not self.players:
                raise ApiError("nobody_here", "Wait until somebody has joined.", 409)
            if self.number >= self.rounds:
                self.phase = "end"
            else:
                self._open()
            self.changed += 1

    def _open(self):
        question = self.attack.question()
        while question is None:  # stuck, or at its goal: a new attack on another network
            self.attack, self.attacks = Attack(self._seed + self.attacks), self.attacks + 1
            question = self.attack.question()
        here, options, move = question
        self.number += 1
        now = self._clock()
        self.round = {"here": here, "options": options, "move": move, "votes": {}, "opened": now, "deadline": now + self.seconds,
                      "forecast": self.attack.forecast(here, options), "result": None}
        self.phase = "vote"

    def close(self):
        with self.lock:
            if self.phase == "vote":
                self._decide()

    def again(self):
        """The same class, a new attack, all scores at zero."""
        with self.lock:
            self._seed += 1000
            self.attack, self.attacks = Attack(self._seed), self.attacks + 1
            self.phase, self.number, self.round = "lobby", 0, None
            self.precog = self.together = self.blocked = self.taken = 0
            for player in self.players.values():
                player.update(right=0, seconds=0.0, answers=0)
            self.changed += 1

    def _look_at_the_clock(self):
        if self.phase == "vote" and (self._clock() > self.round["deadline"] + GRACE or (self.players and len(self.round["votes"]) >= len(self.players))):
            self._decide()

    def _decide(self):
        """The class protects its first choice, then the attacker moves."""
        r, world = self.round, self.attack.world
        count = {c: 0 for c in r["options"]}
        spent = {c: 0.0 for c in r["options"]}
        for choice, seconds in r["votes"].values():
            count[choice] += 1
            spent[choice] += seconds
        protected = max(r["options"], key=lambda c: (count[c], -spent[c])) if r["votes"] else None  # a tie goes to the faster group
        if protected:
            world.defender_action("contain", protected, confirmed=True)
        blocked = world.attempt("lateral_move", r["here"], r["move"], "Lateral movement from %s to" % world.name(r["here"]))["result"] == "blocked"
        for token, (choice, seconds) in r["votes"].items():
            if choice == r["move"]:
                self.players[token]["right"] += 1
                self.players[token]["seconds"] += seconds
        guess = r["forecast"]["targets"][0]["host_id"]
        self.precog += guess == r["move"]
        self.together += protected == r["move"]
        self.blocked += blocked
        self.taken += not blocked
        r["result"] = {"move": r["move"], "protected": protected, "blocked": blocked, "precog": guess, "votes": count,
                       "goal": not blocked and r["move"] == world.network["crown_jewel"]}
        self.phase = "result"
        self.changed += 1

    # ---------- what is shown ----------
    def _ranking(self):
        """Most right answers first; the faster one wins a tie. Same number and same time, same place."""
        rows = sorted(self.players.values(), key=lambda p: (-p["right"], p["seconds"], p["name"].casefold()))
        placed, place = [], 0
        for index, p in enumerate(rows):
            if index == 0 or (p["right"], p["seconds"]) != (rows[index - 1]["right"], rows[index - 1]["seconds"]):
                place = index + 1
            placed.append((place, p))
        return placed

    def _common(self):
        self._look_at_the_clock()
        view = {"simulation": True, "code": self.code, "phase": self.phase, "changed": self.changed, "round": self.number, "rounds": self.rounds, "seconds": self.seconds,
                "player_count": len(self.players), "voted": len(self.round["votes"]) if self.round else 0, "question": None, "result": None, "ends_in_ms": None,
                "score": {"precog": self.precog, "together": self.together, "blocked": self.blocked, "taken": self.taken, "played": self.number - (self.phase == "vote")}}
        if self.round and self.phase in ("vote", "result"):
            r = self.round
            view["question"] = {"here": self.attack.host(r["here"]), "options": [self.attack.host(c, r["here"]) for c in r["options"]]}
            view["result"] = r["result"]
            if self.phase == "vote":
                view["ends_in_ms"] = max(0, round((r["deadline"] - self._clock()) * 1000))
        return view

    def for_host(self):
        with self.lock:
            view = self._common()
            voted = self.round["votes"] if self.round and self.phase == "vote" else {}
            view["players"] = [{"id": p["id"], "name": p["name"], "right": p["right"], "place": place, "voted": any(self.players.get(t) is p for t in voted)}
                               for place, p in self._ranking()]
            view["attack"] = self.attacks
            view["map"] = self.attack.map()
            view["forecast"] = self.round["forecast"] if self.phase == "result" else None  # never before the vote is closed
            return view

    def for_player(self, token):
        with self.lock:
            player = self._player(token)
            view = self._common()
            ranking = self._ranking()
            choice = self.round["votes"].get(token, (None,))[0] if self.round and self.phase in ("vote", "result") else None
            view["me"] = {"name": player["name"], "right": player["right"], "place": next(place for place, p in ranking if p is player), "choice": choice}
            view["best"] = [{"name": p["name"], "right": p["right"], "place": place} for place, p in ranking[:3]] if self.phase in ("result", "end") else []
            return view

    def network(self):
        with self.lock:
            return {"attack": self.attacks, "network": netgen.public_view(self.attack.world.network)}


class Rooms:
    """One room per host account. The oldest room goes when there are too many."""

    def __init__(self, clock=time.monotonic):
        self._lock, self._rooms, self._clock = threading.Lock(), {}, clock

    def _tidy(self):
        for host, room in list(self._rooms.items()):
            if self._clock() - room.born > ROOM_SECONDS:
                del self._rooms[host]

    def create(self, host, rounds, seconds, seed=None):
        if rounds not in ROUNDS or seconds not in SECONDS:
            raise ApiError("bad_request", "Choose %s rounds and %s seconds." % (" or ".join(map(str, ROUNDS)), " or ".join(map(str, SECONDS))), 400)
        seed = secrets.randbelow(900_000) if seed is None else seed
        code = "".join(secrets.choice(LETTERS) for _ in range(CODE_LENGTH))
        room = Room(code, rounds, seconds, seed, self._clock)
        with self._lock:
            self._tidy()
            self._rooms.pop(host, None)
            while len(self._rooms) >= MAX_ROOMS:
                del self._rooms[min(self._rooms, key=lambda h: self._rooms[h].born)]
            self._rooms[host] = room
        return room

    def of(self, host):
        with self._lock:
            self._tidy()
            return self._rooms.get(host)

    def by_code(self, code):
        code = code.strip().upper() if isinstance(code, str) else ""
        with self._lock:
            self._tidy()
            for room in self._rooms.values():
                if secrets.compare_digest(room.code.encode(), code.encode("utf-8")):
                    return room
        raise ApiError("no_room", "There is no game with this code. Check it on the big screen.", 404)

    def end(self, host):
        with self._lock:
            return self._rooms.pop(host, None) is not None
