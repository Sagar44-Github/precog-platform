"""What the Android app announces while it is closed: /api/x/mobile/news."""
import pytest


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    from addons import auth

    with auth._RATE_LOCK:
        auth._RATE_BUCKETS.clear()
    yield


def _news(client):
    reply = client.get("/api/x/mobile/news")
    assert reply.status_code == 200, reply.get_data(as_text=True)
    return reply.get_json()["news"]


def test_it_needs_a_login(client):
    assert client.get("/api/x/mobile/news").status_code == 401


def test_a_break_in_in_the_live_console_is_told_once_with_the_forecast(logged_in):
    logged_in.post("/api/x/range/session", json={"preset": "demo-6", "mode": "sandbox"})
    assert not [n for n in _news(logged_in) if n["id"].startswith("console:")], "nothing has happened yet"
    entry = logged_in.get("/api/x/range/session?network=1").get_json()["network"]["entry_points"][0]
    for _ in range(12):  # an attempt can fail, and a failed one is no news
        reply = logged_in.post("/api/x/range/action", json={"side": "attacker", "action": "initial_access", "target": entry}).get_json()
        if reply["event"]["result"] == "success":
            break
        assert not [n for n in _news(logged_in) if n["id"].startswith("console:")]
    state = logged_in.get("/api/x/range/session?network=1").get_json()
    name = {h["id"]: h["name"] for h in state["network"]["hosts"]}
    console = [n for n in _news(logged_in) if n["id"].startswith("console:")]
    assert [n["title"] for n in console][:1] == ["%s was taken over" % name[entry]]
    assert all(n["page"] == "/app/mobile/defend" and n["text"] for n in console)
    top = state["forecast"]["targets"][0]
    assert console[-1]["title"] == "%s is probably next" % name[top["host_id"]]
    assert "%d%%" % round(top["confidence"] * 100) in console[-1]["text"]
    assert [n["id"] for n in console] == [n["id"] for n in _news(logged_in) if n["id"].startswith("console:")], "the same news keeps its id"


def test_only_this_accounts_console_and_only_a_running_game(logged_in):
    from addons import mobile_news

    class Ended:
        status = "red_won"
        events = [{"actor": "attacker"}]

    assert mobile_news.from_console(None) == [] and mobile_news.from_console(Ended()) == []


def test_the_replays_alerts_and_forecast():
    from addons import mobile_news

    state = {"graph": {"hosts": [{"host_id": "h1", "name": "Workstation A"}, {"host_id": "h2", "name": "File Server"}]},
             "alerts": [{"event_id": "e2", "host": "h1", "severity": "HIGH", "explanation": "Password guessing."},
                        {"event_id": "e1", "host": "h2", "severity": "LOW", "explanation": "Quiet."}],
             "forecast": {"forecast_id": "f1", "status": "pending", "targets": [{"host_id": "h2", "confidence": 0.391}]}}
    assert mobile_news.from_replay(state) == [
        {"id": "alert:e2", "title": "Attack on Workstation A", "text": "Password guessing.", "page": "/app/mobile/alerts/e2"},
        {"id": "replay:f1", "title": "File Server is probably next", "text": "Precog gives it 39%. Open to protect it first.", "page": "/app/mobile/forecast"}]
    assert mobile_news.from_replay({"graph": None, "alerts": [], "forecast": None}) == []
