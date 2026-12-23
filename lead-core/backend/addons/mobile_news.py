"""What the phone app announces while it is closed: forecasts, break-ins and high-risk alerts, newest last.

The app asks every few seconds and shows what it has not seen before (android/, WatchService). Which events matter and how
they are worded is decided here, once, for the replay and for the live console.
"""
MOST = 12
BREAK_INS = ("initial_access", "exploit", "lateral_move", "brute_force")


def _item(key, title, text, page):
    return {"id": key, "title": title, "text": text, "page": page}


def _forecast(prefix, forecast, name, page):
    if not forecast or forecast.get("status") != "pending" or not forecast.get("targets"):
        return []
    top = forecast["targets"][0]
    return [_item("%s:%s" % (prefix, forecast["forecast_id"]), "%s is probably next" % name(top["host_id"]),
                  "Precog gives it %d%%. Open to protect it first." % round(top["confidence"] * 100), page)]


def from_replay(state):
    """state: the world state the replay pages show."""
    names = {h["host_id"]: h["name"] for h in (state.get("graph") or {}).get("hosts", [])}
    items = [_item("alert:" + a["event_id"], "Attack on %s" % names.get(a["host"], a["host"]), a["explanation"], "/app/mobile/alerts/" + a["event_id"])
             for a in reversed(state.get("alerts") or []) if a["severity"] == "HIGH"]
    return items[-MOST:] + _forecast("replay", state.get("forecast"), lambda h: names.get(h, h), "/app/mobile/forecast")


def from_console(session):
    """session: this account's live console session (RangeSession), or None. Hold session.lock while calling."""
    if session is None or session.status != "active":
        return []
    items = []
    for event in session.events[-60:]:
        if event["actor"] != "attacker" or event["result"] != "success":
            continue
        key = "console:%s:%d" % (session.session_id, event["seq"])
        if event["action"] in BREAK_INS and event["target"] in session.hosts:
            items.append(_item(key, "%s was taken over" % session.name(event["target"]), event["summary"], "/app/mobile/defend"))
        elif event["action"] == "exfiltrate":
            items.append(_item(key, "Data is leaving %s" % session.name(event["source"] or event["target"]), event["summary"], "/app/mobile/defend"))
    return items[-MOST:] + _forecast("console:" + session.session_id, session.pending_forecast, session.name, "/app/mobile/defend")
