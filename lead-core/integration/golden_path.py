"""Rehearse Shadow then Cut against a running Precog backend over HTTP.

    python lead-core/integration/golden_path.py --base http://127.0.0.1:5000 --repeat 5

Set ADMIN_PASSWORD in the environment. Output never includes passwords or confirmation tokens.
"""
import argparse
import http.cookiejar
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener

REPO_ROOT = Path(__file__).resolve().parents[2]
for import_path in (REPO_ROOT / "graph", REPO_ROOT / "lead-core" / "backend"):
    if str(import_path) not in sys.path:
        sys.path.insert(0, str(import_path))


class Api:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.opener = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def request(self, method, path, body=None):
        data = None if body is None else json.dumps(body).encode("utf-8")
        headers = {"Accept": "application/json"}
        if data is not None:
            headers["Content-Type"] = "application/json"
            headers["X-Precog-Request"] = "1"
        request = Request(self.base + path, data=data, headers=headers, method=method)
        try:
            response = self.opener.open(request, timeout=8)
            status, raw = response.status, response.read()
        except HTTPError as exc:
            status, raw = exc.code, exc.read()
        except (OSError, URLError, TimeoutError):
            return 0, None
        try:
            return status, json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return status, None

    def get(self, path):
        return self.request("GET", path)

    def post(self, path, body=None):
        return self.request("POST", path, body or {})


class Rehearsal:
    def __init__(self, api, speed):
        self.api = api
        self.speed = speed
        self.passed = True
        self._last_step = time.perf_counter()
        self.latencies = {}

    def check(self, name, condition, detail=""):
        now = time.perf_counter()
        elapsed_ms = (now - self._last_step) * 1000
        self._last_step = now
        ok = bool(condition)
        self.passed = self.passed and ok
        suffix = " | " + detail if detail else ""
        print("%s | %s | %.1f ms%s" % ("PASS" if ok else "FAIL", name, elapsed_ms, suffix))
        return ok

    def wait(self, read, condition, timeout=30.0, interval=0.05):
        deadline = time.monotonic() + timeout
        last = None
        while time.monotonic() < deadline:
            status, last = read()
            if status == 200:
                try:
                    if condition(last):
                        return last
                except (AttributeError, KeyError, TypeError):
                    pass
            time.sleep(interval)
        return None

    @staticmethod
    def _host_states(state):
        return {item["host_id"]: item["state"] for item in state.get("graph", {}).get("hosts", [])}

    def _measure(self, label, start, end):
        elapsed_ms = round((end - start) * 1000, 1)
        self.latencies[label] = elapsed_ms
        self.check("latency: " + label, elapsed_ms <= 3000, "%.1f ms (budget 3000 ms)" % elapsed_ms)

    def execute(self, password, shadow=True):
        status, _ = self.api.post("/api/x/login", {"username": "admin", "password": password})
        if not self.check("login", status == 200, "HTTP %d" % status):
            return False

        feed_status, feed_before = self.api.get("/api/x/channel/feed?since=0")
        channel_event_start = feed_before.get("last_id") if feed_status == 200 and isinstance(feed_before, dict) else None
        if isinstance(channel_event_start, bool) or not isinstance(channel_event_start, int) or channel_event_start < 0:
            channel_event_start = None

        scenario_id = "golden-path-shadow" if shadow else "golden-path"
        event_started = time.perf_counter()
        status, _ = self.api.post("/api/x/replay/start", {"scenario_id": scenario_id, "speed": self.speed})
        if not self.check("start " + scenario_id, status == 200, "HTTP %d" % status):
            return False

        visible_at = None
        compromise_at = None
        forecast_at = None
        first = None
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            state_status, state = self.api.get("/api/x/state")
            if state_status == 200 and isinstance(state, dict):
                now = time.perf_counter()
                states = self._host_states(state)
                if states.get("host-a") == "compromised" and compromise_at is None:
                    compromise_at = now
                if state.get("alerts") and visible_at is None:
                    visible_at = now
                if state.get("forecast") is not None and forecast_at is None:
                    forecast_at = now
                if state.get("replay", {}).get("state") == "waiting_for_decision" and state.get("forecast"):
                    first = state
                    break
            time.sleep(0.05)
        self.check("wait for first decision and forecast", first is not None)
        if first is None:
            return False
        if visible_at is not None:
            self._measure("event-to-visible", event_started, visible_at)
        else:
            self.check("event-to-visible latency available", False)
        if compromise_at is not None and forecast_at is not None:
            self._measure("compromise-to-forecast", compromise_at, forecast_at)
        else:
            self.check("compromise-to-forecast latency available", False)

        forecast = first["forecast"]
        targets = forecast.get("targets") or []
        target = targets[0].get("host_id") if targets else None
        self.check("rank-1 forecast target available", bool(target))
        if not target:
            return False
        mode = "shadow" if shadow else "contain"
        status, action = self.api.post("/api/x/containment/propose", {
            "target_host": target, "forecast_id": forecast.get("forecast_id"), "requested_by": "console", "mode": mode,
        })
        if not self.check("propose " + mode, status == 200 and isinstance(action, dict), "HTTP %d" % status):
            return False
        action_id, token = action.get("action_id"), action.get("confirm_token")
        self.check("propose returned confirmation token", bool(action_id and token))

        missing_status, _ = self.api.post("/api/x/containment/confirm", {"action_id": action_id})
        self.check("confirm without token is rejected", missing_status == 400, "HTTP %d" % missing_status)

        confirm_started = time.perf_counter()
        confirm_status, confirmed = self.api.post("/api/x/containment/confirm", {"action_id": action_id, "confirm_token": token})
        if not self.check("confirm " + mode, confirm_status == 200 and isinstance(confirmed, dict), "HTTP %d" % confirm_status):
            return False
        replay_status, _ = self.api.post("/api/x/containment/confirm", {"action_id": action_id, "confirm_token": token})
        self.check("confirmation replay is rejected", replay_status == 401, "HTTP %d" % replay_status)

        if shadow:
            changed = self.wait(
                lambda: self.api.get("/api/x/state"),
                lambda state: self._host_states(state).get(target) in ("shadowed", "contained"),
                timeout=5,
            )
            channel_status, channel = self.api.get("/api/x/channel/status")
            self._measure("confirm-to-state-change", confirm_started, time.perf_counter())
            host_state = self._host_states(changed).get(target) if changed is not None else None
            shadow_ok = host_state == "shadowed"
            detail = "VIZ contained the host before GRAPH could apply Shadow" if host_state == "contained" else "state=%s" % host_state
            self.check("host is shadowed", shadow_ok, detail)
            channel_ok = channel_status == 200 and channel.get("state") == "shadowed" and channel.get("route") == "decoy"
            self.check("channel remains open on decoy route", channel_ok, "HTTP %d; state=%s; route=%s" % (
                channel_status, channel.get("state") if isinstance(channel, dict) else None,
                channel.get("route") if isinstance(channel, dict) else None,
            ))
            if not shadow_ok or not channel_ok:
                return False
            feed = self.wait(
                lambda: self.api.get("/api/x/channel/feed?" + urlencode({"since": 0})),
                lambda body: any(e.get("kind") == "reply" and e.get("route") == "decoy" and e.get("text") for e in body.get("events", [])),
                timeout=5,
            )
            has_reply = feed is not None
            self.check("decoy reply is visible in channel feed", has_reply)

            second = self.wait(lambda: self.api.get("/api/x/state"), lambda state: (
                state.get("replay", {}).get("state") == "waiting_for_decision"
                and state.get("replay", {}).get("position", 0) >= 8
            ), timeout=30)
            self.check("wait for Cut decision", second is not None)
            if second is None:
                return False
            cut_status, cut_action = self.api.post("/api/x/containment/propose", {
                "target_host": target, "forecast_id": forecast.get("forecast_id"), "requested_by": "console", "mode": "cut",
            })
            if not self.check("propose cut", cut_status == 200 and isinstance(cut_action, dict), "HTTP %d" % cut_status):
                return False
            cut_id, cut_token = cut_action.get("action_id"), cut_action.get("confirm_token")
            missing_cut, _ = self.api.post("/api/x/containment/confirm", {"action_id": cut_id})
            self.check("cut confirm without token is rejected", missing_cut == 400, "HTTP %d" % missing_cut)
            cut_started = time.perf_counter()
            cut_confirm, _ = self.api.post("/api/x/containment/confirm", {"action_id": cut_id, "confirm_token": cut_token})
            self.check("confirm cut", cut_confirm == 200, "HTTP %d" % cut_confirm)
            cut_replay, _ = self.api.post("/api/x/containment/confirm", {"action_id": cut_id, "confirm_token": cut_token})
            self.check("cut token replay is rejected", cut_replay == 401, "HTTP %d" % cut_replay)
            cut_state = self.wait(lambda: self.api.get("/api/x/channel/status"), lambda body: body.get("state") == "cut")
            self._measure("confirm-to-state-change-cut", cut_started, time.perf_counter())
            self.check("channel is cut", cut_state is not None)
            if cut_state is not None:
                feed_status, feed = self.api.get("/api/x/channel/feed?" + urlencode({"since": 0}))
                events = feed.get("events", []) if feed_status == 200 and isinstance(feed, dict) else []
                self.check("final event records cut", bool(events and events[-1].get("kind") == "cut"))
        else:
            changed = self.wait(
                lambda: self.api.get("/api/x/state"),
                lambda state: self._host_states(state).get(target) == "contained",
            )
            self._measure("confirm-to-state-change", confirm_started, time.perf_counter())
            self.check("host is contained", changed is not None)

        final = self.wait(lambda: self.api.get("/api/x/state"), lambda state: state.get("replay", {}).get("state") == "finished", timeout=30)
        self.check("replay finishes", final is not None)
        if final is None:
            return False
        if not shadow:
            self.check("host is contained", self._host_states(final).get(target) == "contained")
            self.check("next attempt is blocked", any("was blocked" in a.get("explanation", "") for a in final.get("alerts", [])))
        else:
            current_channel_event_ids = set()
            feed_detail = "HTTP unavailable before replay"
            if channel_event_start is not None:
                # Starting a replay resets the world: the feed and the alerts are cleared and channel event IDs restart at
                # ch-000001, so a cursor taken before the start would hide this run's events from run 2 on. Read the whole
                # feed and keep the events of this run's channel session instead.
                feed_status, current_feed = self.api.get("/api/x/channel/feed?" + urlencode({"since": 0}))
                feed_events = current_feed.get("events") if feed_status == 200 and isinstance(current_feed, dict) else None
                session_id = (final.get("channel") or {}).get("session_id")
                if isinstance(feed_events, list) and session_id:
                    feed_events = [event for event in feed_events if isinstance(event, dict) and event.get("session_id") == session_id]
                valid_ids = (
                    isinstance(feed_events, list)
                    and bool(feed_events)
                    and all(
                        isinstance(event, dict)
                        and isinstance(event.get("event_id"), str)
                        and re.fullmatch(r"ch-[0-9]{6,}", event["event_id"])
                        for event in feed_events
                    )
                    and len({event["event_id"] for event in feed_events}) == len(feed_events)
                )
                if valid_ids:
                    current_channel_event_ids = {event["event_id"] for event in feed_events}
                    feed_detail = "%d current-run channel event IDs" % len(current_channel_event_ids)
                else:
                    feed_detail = "HTTP %d; current-run channel event IDs are missing or incomplete" % feed_status
            else:
                feed_detail = "HTTP %d; pre-replay channel event cursor is missing or invalid" % feed_status

            alerts_status, persisted_alerts = self.api.get("/api/x/alerts?limit=50")
            alerts = persisted_alerts if alerts_status == 200 and isinstance(persisted_alerts, list) else []
            def alert_references_current_event(alert, technique_id):
                if not isinstance(alert, dict) or alert.get("technique_id") != technique_id:
                    return False
                explanation = alert.get("explanation")
                return (
                    alert.get("source") == "nids_detector"
                    and isinstance(explanation, str)
                    and any(
                        re.search(r"channel event " + re.escape(event_id) + r"(?![0-9])", explanation)
                        for event_id in current_channel_event_ids
                    )
                )

            self.check(
                "persisted T1027.003 detector alert",
                any(alert_references_current_event(alert, "T1027.003") for alert in alerts),
                "HTTP %d; %s" % (alerts_status, feed_detail),
            )
            self.check(
                "persisted T1048 detector alert",
                any(alert_references_current_event(alert, "T1048") for alert in alerts),
                "HTTP %d; %s" % (alerts_status, feed_detail),
            )
            self.check("channel feed ends with cut", cut_state is not None and cut_state.get("state") == "cut")
            self.check("host is contained after Cut", self._host_states(final).get(target) == "contained")
            self.check("next attempt is blocked", any("was blocked" in a.get("explanation", "") for a in final.get("alerts", [])))
            session_status, sessions = self.api.get("/api/x/sessions")
            engagement = sessions[0].get("engagement") if session_status == 200 and sessions else None
            self.check("engagement telemetry is saved", bool(engagement and engagement.get("commands_after_shadow", 0) >= 1 and engagement.get("engagement_seconds", 0) >= 0))
            forecast_status, forecasts = self.api.get("/api/x/forecasts")
            shadow_hit = forecast_status == 200 and any(f.get("outcome", {}).get("shadowed") for f in forecasts)
            self.check("a forecast resolved as a shadowed hit", shadow_hit)
        audit_status, audit = self.api.get("/api/x/audit/verify")
        self.check("audit chain verifies", audit_status == 200 and audit.get("ok") is True)
        mode_status, _ = self.api.post("/api/x/containment/propose", {"target_host": target, "requested_by": "console", "mode": "unknown"})
        self.check("unknown mode is rejected", mode_status == 400, "HTTP %d" % mode_status)
        if shadow:
            already_status, _ = self.api.post("/api/x/containment/propose", {"target_host": target, "requested_by": "console", "mode": "shadow"})
            self.check("contained host cannot be shadowed", already_status in (400, 409), "HTTP %d" % already_status)
        self.check("tampered channel ciphertext is rejected", _tampered_ciphertext_fails())
        return self.passed


def _tampered_ciphertext_fails():
    try:
        from graph_channel.crypto import AuthenticationError, ChannelCrypto, DIR_A2T

        key = bytes(range(32))
        sender = ChannelCrypto(key, "rehearsal")
        receiver = ChannelCrypto(key, "rehearsal")
        sequence, ciphertext = sender.encrypt(DIR_A2T, b"ls /srv/share")
        damaged = bytearray(ciphertext)
        damaged[0] ^= 1
        try:
            receiver.decrypt(DIR_A2T, sequence, bytes(damaged))
        except AuthenticationError:
            return True
        return False
    except (ImportError, ValueError):
        return False


def positive_int(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("must be a positive whole number")
    return number


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", default="http://127.0.0.1:5000", help="running backend base URL")
    parser.add_argument("--password-env", default="ADMIN_PASSWORD", help="environment variable containing the admin password")
    parser.add_argument("--repeat", "--runs", dest="repeat", type=positive_int, default=1, help="number of consecutive rehearsals")
    parser.add_argument("--speed", type=float, default=40.0, help="replay speed multiplier")
    parser.add_argument("--no-shadow", action="store_true", help="rehearse the legacy direct-contain flow")
    args = parser.parse_args(argv)
    password = os.environ.get(args.password_env, "")
    if not password:
        print("FAIL | password environment variable is missing | 0.0 ms")
        return 2

    streak = 0
    for run_number in range(1, args.repeat + 1):
        print("Run %d of %d" % (run_number, args.repeat))
        run = Rehearsal(Api(args.base), args.speed)
        try:
            ok = run.execute(password, shadow=not args.no_shadow)
        except (AttributeError, KeyError, TypeError, ValueError):
            run.check("unexpected response shape", False)
            ok = False
        streak = streak + 1 if ok else 0
        print("Run %d: %s; latencies=%s" % (run_number, "PASS" if ok else "FAIL", run.latencies))
    print("consecutive successes: %d of %d" % (streak, args.repeat))
    return 0 if streak == args.repeat else 1


if __name__ == "__main__":
    sys.exit(main())
