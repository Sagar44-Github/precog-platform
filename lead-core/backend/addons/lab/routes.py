"""Routes for the Crypto Lab, Stego Lab, cyber-range engine and results export (all under /api/x).

Everything is a labelled simulation. Lab state is per signed-in user and kept in memory.
"""
from __future__ import annotations

import csv
import io
import json

from flask import Response, current_app, jsonify, request
from flask_login import current_user

from .. import auth, mobile_news
from ..errors import ApiError
from ..routes import bp, check_owner
from . import netgen
from .crypto_lab import CryptoLab
from .range_engine import RangeManager
from .stego_lab import StegoLab


def labs():
    found = current_app.extensions.get("precog_labs")
    if found is None:
        def audit_hook(kind, ref_id, summary):
            events = current_app.extensions["precog"]["hooks"].get("events")
            recorder = getattr(events, "audit_record", None) if events is not None else None
            if recorder is not None:
                recorder(kind, ref_id, summary)

        found = {"crypto": CryptoLab(), "stego": StegoLab(), "range": RangeManager(audit_hook=audit_hook)}
        current_app.extensions["precog_labs"] = found
    return found


def _user():
    return current_user.username


def _json():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("bad_request", "Send a JSON object in the request body.", 400)
    return data


def _int(data, key, default, low, high):
    value = data.get(key, default)
    if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
        raise ApiError("bad_request", "'%s' must be a whole number between %d and %d." % (key, low, high), 400)
    return value


# ---------- Crypto Lab ----------
@bp.post("/lab/crypto/encrypt")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_crypto_encrypt():
    data = _json()
    return jsonify(labs()["crypto"].encrypt(_user(), data.get("plaintext"), data.get("session_id"), data.get("direction"), data.get("seed")))


@bp.post("/lab/crypto/decrypt")
@auth.json_login_required
def lab_crypto_decrypt():
    return jsonify(labs()["crypto"].decrypt(_user(), _json().get("trace_id")))


@bp.post("/lab/crypto/tamper")
@auth.json_login_required
def lab_crypto_tamper():
    data = _json()
    return jsonify(labs()["crypto"].tamper(_user(), data.get("trace_id"), data.get("bits"), data.get("target", "ciphertext")))


@bp.post("/lab/crypto/rotate")
@auth.json_login_required
def lab_crypto_rotate():
    return jsonify(labs()["crypto"].rotate(_user(), _json().get("trace_id")))


@bp.post("/lab/crypto/benchmark")
@auth.json_login_required
@auth.rate_limit(max_requests=6, window_seconds=60)
def lab_crypto_benchmark():
    data = _json()
    return jsonify(labs()["crypto"].benchmark(_user(), data.get("sizes"), data.get("runs", 50)))


# ---------- Stego Lab ----------
@bp.get("/lab/stego/covers")
@auth.json_login_required
def lab_stego_covers():
    from .stego_lab import COVERS, SIZES

    size = request.args.get("size", "128")
    if not size.isdigit():
        raise ApiError("bad_request", "'size' must be a whole number.", 400)
    return jsonify({"covers": [labs()["stego"].cover(kind, int(size)) for kind in COVERS], "sizes": list(SIZES)})


@bp.post("/lab/stego/embed")
@auth.json_login_required
@auth.rate_limit(max_requests=60, window_seconds=60)
def lab_stego_embed():
    return jsonify(labs()["stego"].embed(_user(), _json()))


@bp.post("/lab/stego/embed-upload")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def lab_stego_embed_upload():
    file = request.files.get("cover")
    if file is None:
        raise ApiError("bad_request", "Attach the PNG as the 'cover' form field.", 400)
    data = {"message": request.form.get("message"), "mode": request.form.get("mode", "plain"), "passphrase": request.form.get("passphrase")}
    return jsonify(labs()["stego"].embed(_user(), data, upload=file.read(512 * 1024 + 1)))


@bp.post("/lab/stego/extract")
@auth.json_login_required
def lab_stego_extract():
    return jsonify(labs()["stego"].extract(_user(), _json()))


@bp.post("/lab/stego/extract-upload")
@auth.json_login_required
@auth.rate_limit(max_requests=20, window_seconds=60)
def lab_stego_extract_upload():
    file = request.files.get("image")
    if file is None:
        raise ApiError("bad_request", "Attach the PNG as the 'image' form field.", 400)
    data = {"mode": request.form.get("mode", "plain"), "passphrase": request.form.get("passphrase")}
    return jsonify(labs()["stego"].extract(_user(), data, upload=file.read(512 * 1024 + 1)))


@bp.post("/lab/stego/sweep")
@auth.json_login_required
@auth.rate_limit(max_requests=10, window_seconds=60)
def lab_stego_sweep():
    return jsonify(labs()["stego"].sweep(_user(), _json()))


# ---------- cyber range ----------
@bp.get("/range/presets")
@auth.json_login_required
def range_presets():
    out = []
    for preset in netgen.PRESET_ORDER:
        network = netgen.generate(preset, 1337)
        out.append({"id": preset, "name": network["name"], "counts": network["counts"], "zones": network["zones"]})
    return jsonify({"presets": out, "modes": [
        {"id": "sandbox", "name": "Sandbox", "you": "both sides", "text": "Drive the attacker and the defender yourself."},
        {"id": "red", "name": "Red team", "you": "attacker", "text": "Reach the crown-jewel host while a defender AI reacts to Precog."},
        {"id": "blue", "name": "Blue team", "you": "defender", "text": "Stop a scripted adversary following the most likely attack path."},
        {"id": "auto", "name": "Auto-adversary", "you": "defender", "text": "Defend against an attacker that weighs how easy and how valuable each host is, and learns from its failures."}]})


@bp.get("/range/generate")
@auth.json_login_required
def range_generate():
    preset = request.args.get("preset", "office-40")
    seed_text = request.args.get("seed", "1337")
    if not seed_text.isdigit():
        raise ApiError("bad_request", "'seed' must be a whole number.", 400)
    try:
        return jsonify(netgen.public_view(netgen.generate(preset, int(seed_text))))
    except ValueError as exc:
        raise ApiError("bad_request", str(exc), 400) from None


@bp.post("/range/session")
@auth.role_required("analyst")
def range_create():
    data = _json()
    preset = data.get("preset", "office-40")
    if preset not in netgen.PRESET_ORDER:
        raise ApiError("bad_request", "'preset' must be one of %s." % ", ".join(netgen.PRESET_ORDER), 400)
    seed = _int(data, "seed", 1337, 0, 2 ** 31)
    session = labs()["range"].create(_user(), preset, seed, data.get("mode", "sandbox"))
    return jsonify(session.view(include_network=True))


@bp.get("/range/session")
@auth.json_login_required
def range_view():
    since = request.args.get("since", "0")
    if not since.isdigit():
        raise ApiError("bad_request", "'since' must be a whole number.", 400)
    # optional=1 asks "is there a session?": no session is then a normal answer, not a 404.
    if request.args.get("optional") == "1" and labs()["range"].peek(_user()) is None:
        return jsonify({"active": False})
    session = labs()["range"].get(_user())
    with session.lock:
        return jsonify(session.view(int(since), include_network=request.args.get("network") == "1"))


@bp.post("/range/action")
@auth.role_required("analyst")
@auth.rate_limit(max_requests=240, window_seconds=60)
def range_action():
    data = _json()
    side = data.get("side")
    action = data.get("action")
    if not isinstance(action, str):
        raise ApiError("bad_request", "'action' must be text.", 400)
    params = data.get("params")
    params = {} if params is None else params
    if not isinstance(params, dict):
        raise ApiError("bad_request", "'params' must be an object.", 400)
    manager = labs()["range"]
    session = manager.get(_user())
    before = len(session.events)
    result = manager.act(_user(), side, action, data.get("target"), data.get("source"), params)
    if isinstance(result, dict) and result.get("needs_confirmation"):
        return jsonify(result)
    with session.lock:
        return jsonify({"event": result, "events": session.events[before:], "state": session.view(before)})


@bp.post("/range/confirm")
@auth.role_required("analyst")
def range_confirm():
    manager = labs()["range"]
    session = manager.get(_user())
    before = len(session.events)
    data = _json()
    if isinstance(data.get("confirm_token"), str):
        check_owner(data["confirm_token"], data)
    result = manager.confirm(_user(), data.get("confirm_token"))
    with session.lock:
        return jsonify({"event": result, "events": session.events[before:], "state": session.view(before)})


@bp.post("/range/cancel")
@auth.role_required("analyst")
def range_cancel():
    return jsonify(labs()["range"].cancel(_user(), _json().get("confirm_token")))


@bp.post("/range/tick")
@auth.role_required("analyst")
@auth.rate_limit(max_requests=240, window_seconds=60)
def range_tick():
    data = _json()
    manager = labs()["range"]
    session = manager.get(_user())
    before = len(session.events)
    manager.tick(_user(), _int(data, "steps", 1, 1, 10))
    with session.lock:
        return jsonify({"events": session.events[before:], "state": session.view(before)})


@bp.post("/range/reset")
@auth.role_required("analyst")
def range_reset():
    session = labs()["range"].reset(_user())
    return jsonify(session.view(include_network=True))


@bp.get("/range/export")
@auth.json_login_required
def range_export():
    return jsonify(labs()["range"].export(_user()))


@bp.post("/range/import")
@auth.role_required("analyst")
def range_import():
    session, matches = labs()["range"].import_session(_user(), _json())
    view = session.view(include_network=True)
    view["import"] = {"entries": len(session.log), "state_digest_matches": matches}
    return jsonify(view)


@bp.get("/range/forecasts")
@auth.json_login_required
def range_forecasts():
    session = labs()["range"].get(_user())
    with session.lock:
        return jsonify({"forecasts": session.forecasts, "metrics": session.metrics()})


@bp.get("/range/audit/verify")
@auth.json_login_required
def range_audit_verify():
    session = labs()["range"].get(_user())
    with session.lock:
        return jsonify(session.verify_audit())


# ---------- the phone app ----------
def news_for(username):
    """What this account's phone should be told: by the Android app's question, and by phone/web_push.py."""
    session = labs()["range"].peek(username)
    items = mobile_news.from_replay(current_app.extensions["precog"]["world"].snapshot())
    if session is not None:
        with session.lock:
            items += mobile_news.from_console(session)
    return items


@bp.get("/mobile/news")
@auth.json_login_required
def phone_news():
    # Asked every few seconds by the Android app while it is closed (android/, WatchService).
    return jsonify({"news": news_for(_user())})


# ---------- results export ----------
def _collect_results():
    user = _user()
    lab = labs()
    crypto = lab["crypto"].results.get(user, {})
    stego = lab["stego"].results.get(user, {})
    session = lab["range"].peek(user)
    world = current_app.extensions["precog"]["world"]
    detection = world.detection_report()
    rows = []

    def add(group, metric, value, unit="", source=""):
        if value is None:
            return
        rows.append({"group": group, "metric": metric, "value": value, "unit": unit, "source": source})

    for bench in crypto.get("benchmarks", [])[-1:]:
        add("crypto", "handshake (X25519 + HKDF) mean", bench["handshake_ms"]["mean"], "ms", "lab/crypto/benchmark")
        for row in bench["rows"]:
            add("crypto", "AES-256-GCM encrypt %d B mean" % row["bytes"], row["encrypt_ms"]["mean"], "ms", "lab/crypto/benchmark")
            add("crypto", "AES-256-GCM encrypt %d B std" % row["bytes"], row["encrypt_ms"]["std"], "ms", "lab/crypto/benchmark")
            add("crypto", "AES-256-GCM throughput %d B" % row["bytes"], row["throughput_mb_s"], "MB/s", "lab/crypto/benchmark")
            add("crypto", "ciphertext entropy %d B" % row["bytes"], row["ciphertext_entropy"], "bits/byte", "lab/crypto/benchmark")
    avalanche = crypto.get("avalanche", [])
    if avalanche:
        n = len(avalanche)
        add("crypto", "avalanche AES block (1 plaintext bit)", round(sum(a["aes_block_pct"] for a in avalanche) / n, 3), "% bits", "lab/crypto/tamper (n=%d)" % n)
        add("crypto", "avalanche AES block (1 key bit)", round(sum(a["aes_key_pct"] for a in avalanche) / n, 3), "% bits", "lab/crypto/tamper (n=%d)" % n)
        add("crypto", "GCM tag change (1 plaintext bit)", round(sum(a["gcm_tag_pct"] for a in avalanche) / n, 3), "% bits", "lab/crypto/tamper (n=%d)" % n)
        add("crypto", "GCM ciphertext change (1 plaintext bit)", round(sum(a["gcm_ciphertext_pct"] for a in avalanche) / n, 3), "% bits", "lab/crypto/tamper (n=%d)" % n)
    entropy = crypto.get("entropy", [])
    if entropy:
        add("crypto", "ciphertext entropy (lab traces, mean)", round(sum(e["ciphertext_entropy"] for e in entropy) / len(entropy), 4), "bits/byte", "lab/crypto/encrypt (n=%d)" % len(entropy))
    embeds = stego.get("embeds", [])
    if embeds:
        last = embeds[-1]
        add("stego", "PSNR (last embed, %s %s B)" % (last["cover"], last["payload_bytes"]), last["psnr_db"], "dB", "lab/stego/embed")
        add("stego", "SSIM (last embed)", last["ssim"], "", "lab/stego/embed")
        add("stego", "MSE (last embed)", last["mse"], "", "lab/stego/embed")
        add("stego", "chi-square p (cover)", last["chi_p_cover"], "", "detect_lsb_chi_square")
        add("stego", "chi-square p (stego)", last["chi_p_stego"], "", "detect_lsb_chi_square")
        add("stego", "embeds flagged by DETECT", sum(1 for e in embeds if e["suspicious"]), "of %d" % len(embeds), "detect_lsb_chi_square")
    for sweep in stego.get("sweeps", [])[-1:]:
        for row in sweep["rows"]:
            add("stego", "sweep %d%% capacity PSNR" % round(row["utilisation"] * 100), row["psnr_db"], "dB", "lab/stego/sweep")
            add("stego", "sweep %d%% capacity chi-square p" % round(row["utilisation"] * 100), row["chi_p"], "", "lab/stego/sweep")
    if detection:
        for key in ("precision", "recall", "f1", "accuracy"):
            if isinstance(detection.get(key), (int, float)):
                add("detection", key, detection[key], "", "metrics/detection")
    if session is not None:
        with session.lock:
            m = session.metrics()
            add("precog", "forecasts resolved", m["forecasts_resolved"], "", "range session %s" % session.session_id)
            add("precog", "precision@1", m["precision_at_1"], "", "range")
            add("precog", "precision@3", m["precision_at_3"], "", "range")
            add("precog", "uniform-chance baseline @1", m["uniform_baseline_p1"], "", "range")
            add("precog", "expected calibration error", m["ece"], "", "range")
            add("precog", "containment success rate", m["containment_success_rate"], "", "range")
            for b in m["calibration_bins"]:
                add("precog", "calibration %.1f-%.1f (n=%d)" % (b["bin_low"], b["bin_high"], b["count"]), b["observed_rate"], "observed", "range")
            add("game", "mode", session.mode, "", "range")
            add("game", "preset", session.preset, "", "range")
            add("game", "ticks", session.tick, "", "range")
            add("game", "attacker score", session.score["attacker"], "pts", "range")
            add("game", "defender score", session.score["defender"], "pts", "range")
            add("game", "status", session.status, "", "range")
            if session.stego_runs:
                add("stego", "range image exfiltrations flagged", sum(1 for r in session.stego_runs if r["suspicious"]), "of %d" % len(session.stego_runs), "range hide_in_image")
            packets = [p for p in session.packets]
            if packets:
                add("crypto", "range C2 packets tampered", sum(1 for p in packets if p["tampered"]), "of %d" % len(packets), "range send_encrypted")
    world_metrics = world.metrics()
    if world_metrics.get("forecasts_resolved"):
        add("precog", "replay precision@1", world_metrics.get("precision_at_1"), "", "world_state (replay)")
        add("precog", "replay precision@3", world_metrics.get("precision_at_3"), "", "world_state (replay)")
        for b in world_metrics.get("calibration_bins") or []:
            add("precog", "replay calibration %.1f-%.1f (n=%d)" % (b["bin_low"], b["bin_high"], b["count"]), b["observed_rate"],
                "observed", "world_state (replay)")
    actions = [a for a in world.actions() if a.get("status") == "executed"]
    for mode in ("shadow", "cut", "contain"):
        done = [a for a in actions if a.get("mode", "contain") == mode]
        if done:
            add("containment", "%s actions executed" % mode, len(done), "", "world_state (replay)")
    add("containment", "replay containment success rate", world_metrics.get("containment_success_rate"), "", "world_state (replay)")
    containment = current_app.extensions["precog"]["hooks"].get("containment")
    reader = getattr(containment, "reeval_results", None)
    if callable(reader):
        reevals = reader()
        if reevals:
            add("containment", "re-evaluations: chain ended early", sum(1 for r in reevals if r.get("chain_ended_early")),
                "of %d" % len(reevals), "containment/reevaluations")
    from .. import channel_inspect, security_checks
    if channel_inspect.TAMPER_RESULTS:
        t = channel_inspect.TAMPER_RESULTS
        add("crypto", "channel frames tampered: rejected by AES-GCM", sum(1 for r in t if r["rejected"]), "of %d" % len(t), "channel/tamper")
    for name, label in (("replay", "used confirmation refused with 401"), ("audit", "edited audit copy caught at the edited line")):
        runs = security_checks.RESULTS[name]
        if runs:
            add("security", label, sum(1 for ok in runs if ok), "of %d" % len(runs), "security/%s-check" % ("replay" if name == "replay" else "audit-tamper"))
    return rows


def _latex(rows):
    def esc(text):
        return str(text).replace("\\", r"\textbackslash{}").replace("&", r"\&").replace("%", r"\%").replace("_", r"\_").replace("#", r"\#")

    lines = [r"\begin{table}[ht]", r"\centering", r"\small", r"\begin{tabular}{llrl}", r"\hline",
             r"\textbf{Group} & \textbf{Metric} & \textbf{Value} & \textbf{Unit} \\", r"\hline"]
    for row in rows:
        value = row["value"]
        value = ("%.4g" % value) if isinstance(value, float) else value
        lines.append("%s & %s & %s & %s \\\\" % (esc(row["group"]), esc(row["metric"]), esc(value), esc(row["unit"])))
    lines += [r"\hline", r"\end{tabular}", r"\caption{Precog SOC lab results (simulation; generated by /api/x/results).}",
              r"\label{tab:precog-results}", r"\end{table}"]
    return "\n".join(lines) + "\n"


@bp.get("/results")
@auth.json_login_required
def results():
    rows = _collect_results()
    fmt = request.args.get("format", "json")
    if fmt == "json":
        return jsonify({"simulation": True, "rows": rows, "count": len(rows)})
    if fmt == "csv":
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=["group", "metric", "value", "unit", "source"])
        writer.writeheader()
        writer.writerows(rows)
        return Response(buffer.getvalue(), mimetype="text/csv", headers={"Content-Disposition": "attachment; filename=precog-results.csv"})
    if fmt == "latex":
        return Response(_latex(rows), mimetype="text/plain", headers={"Content-Disposition": "attachment; filename=precog-results.tex"})
    raise ApiError("bad_request", "'format' must be json, csv or latex.", 400)
