"""Containment and re-evaluation (simulated). Nothing real is ever changed: a host's state becomes 'shadowed' or 'contained' and a log entry is written.

The flow is two steps, so no client can skip the confirmation (TRD DD-10):
    propose(...)  -> an action in 'pending_confirmation'
    confirm(...)  -> applies 'shadow' (host -> 'shadowed', channel.shadow),
                     'cut' (host -> 'contained', channel.cut), or
                     'contain' (host -> 'contained', channel.cut if open/shadowed),
                     and the action becomes 'executed'
    cancel(...)   -> the action becomes 'cancelled'
A pending action that nobody answers becomes 'expired' after confirm_seconds (default 60). Each pending action carries
an absolute expires_at, so clients count down from the backend's own deadline, and a restored checkpoint keeps the
time an action had left instead of starting a fresh timer.
The replay (GRAPH) notices the decision and carries on; a contained host blocks movement,
while a shadowed host redirects the attacker onto the decoy channel.

Re-evaluation: after a containment or shadow action is executed, a small watcher waits until the forecast it was made for is resolved
(Precog does that when the attacker's next move is seen) and writes the result into the action's text, the audit log
and a reeval_result record.
"""
import logging
import threading
import time
from datetime import datetime, timezone

from addons.errors import HookError

log = logging.getLogger("precog.containment")

MODES = ("contain", "shadow", "cut")
SHADOW_ALLOWED_STATES = ("normal", "compromised")
CONTAIN_ALLOWED_STATES = ("normal", "compromised", "shadowed")


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def iso_ms(epoch_seconds):
    """Epoch seconds as ISO 8601 UTC with milliseconds, for example 2026-12-19T10:00:03.250Z."""
    return datetime.fromtimestamp(epoch_seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def parse_iso(text):
    """ISO 8601 UTC text (with or without milliseconds) as epoch seconds, or None."""
    if not isinstance(text, str) or not text:
        return None
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


class ContainmentService:
    def __init__(self, world, hooks, confirm_seconds=60.0, contracts=None, clock=utc_now, reeval_wait=180.0, poll=0.1, wall=time.time):
        self.world, self.hooks, self.contracts, self._clock, self._wall = world, hooks, contracts, clock, wall
        self.confirm_seconds = float(confirm_seconds)
        self.reeval_wait, self.poll = float(reeval_wait), float(poll)
        self._lock = threading.RLock()
        self._counter = 0
        self._pending = {}      # action_id -> {"timer": Timer, "deadline": epoch seconds}
        self._reeval = {}
        self._stopped = threading.Event()
        self._generation = 0

    def reset_for_replay(self):
        """Clear replay-local action ids and timers so repeated scenarios stay deterministic."""
        with self._lock:
            self._generation += 1
            for entry in self._pending.values():
                entry["timer"].cancel()
            self._pending.clear()
            self._counter = 0
            self._reeval = {}

    def checkpoint_state(self):
        with self._lock:
            now = self._wall()
            remaining = {action_id: max(0.0, entry["deadline"] - now) for action_id, entry in self._pending.items()}
            return {"counter": self._counter, "reeval": dict(self._reeval), "remaining": remaining}

    def restore_checkpoint(self, state):
        with self._lock:
            self._generation += 1
            for entry in self._pending.values():
                entry["timer"].cancel()
            self._pending.clear()
            self._counter = int(state.get("counter", 0))
            self._reeval = dict(state.get("reeval", {}))
            saved = state.get("remaining") or {}
            now = self._wall()
            for action in self.world.actions():
                if action.get("status") != "pending_confirmation":
                    continue
                # Keep the time the action had left when the checkpoint was taken; an older checkpoint without that
                # record falls back to the action's own deadline. Never a fresh full window.
                left = saved.get(action["action_id"])
                if left is None:
                    deadline = parse_iso(action.get("expires_at"))
                    if deadline is None:
                        proposed = parse_iso(action.get("proposed_at"))
                        deadline = (proposed + self.confirm_seconds) if proposed is not None else now
                    left = deadline - now
                left = max(0.0, min(float(left), self.confirm_seconds))
                action = dict(action)
                action["expires_at"] = iso_ms(now + left)
                self.world.upsert_action(action)
                self._arm(action["action_id"], now + left)

    # ---------- the hook interface ----------
    def propose(self, world, target_host, forecast_id, requested_by, mode=None):
        return self.propose_many(world, [target_host], forecast_id, requested_by, "host", mode=mode)

    def propose_many(self, world, target_hosts, forecast_id, requested_by, playbook, mode=None):
        """Propose one confirmed action that affects a bounded, explicit set of simulated hosts."""
        if mode is not None and mode not in MODES:
            raise HookError("bad_request", "'mode' must be 'contain', 'shadow', or 'cut'.", 400)
        graph = self._graph()
        targets = list(dict.fromkeys(target_hosts or []))
        if not targets:
            raise HookError("no_targets", "This playbook did not resolve to any hosts.", 409)
        with self._lock:
            self._prune()
            previous_states = []
            for host_id in targets:
                state = self._host_state(graph, host_id)
                if mode is not None:
                    self._check_transition(graph, host_id, state, mode)
                elif state == "contained":
                    raise HookError("already_contained", "%s is already contained." % self._name(graph, host_id), 409)
                elif state == "shadowed":
                    raise HookError("shadowed", "%s is shadowed to the decoy. Use Cut channel to end the engagement." % self._name(graph, host_id), 409)
                previous_states.append({"host_id": host_id, "state": state})
            return self._propose_action(graph, targets, forecast_id, requested_by, "contain", playbook, previous_states, mode=mode)

    def propose_release(self, world, containment_action_id, requested_by):
        """Propose a two-step release for a previously executed containment action."""
        graph = self._graph()
        with self._lock:
            self._prune()
            source = self._existing(containment_action_id)
            if source.get("operation", "contain") != "contain" or source["status"] != "executed":
                raise HookError("not_releasable", "Only an executed containment action can be released.", 409)
            for action in self.world.actions():
                if action.get("operation") == "release" and action.get("related_action_id") == containment_action_id and action["status"] in ("pending_confirmation", "executed"):
                    raise HookError("release_exists", "This containment already has a pending or completed release.", 409)

            targets = source.get("target_hosts") or [source["target_host"]]
            for host_id in targets:
                if self._host_state(graph, host_id) != "contained":
                    raise HookError("not_contained", "%s is no longer contained." % self._name(graph, host_id), 409)
            saved = {entry["host_id"]: entry["state"] for entry in source.get("previous_states", [])}
            path = set(graph.snapshot().get("compromised_path", []))
            previous_states = [
                {"host_id": host_id, "state": saved.get(host_id, "compromised" if host_id in path else "normal")}
                for host_id in targets
            ]
            return self._propose_action(graph, targets, None, requested_by, "release", "release", previous_states, containment_action_id)

    def _propose_action(self, graph, targets, forecast_id, requested_by, operation, playbook, previous_states, related_action_id=None, mode=None):
        for action_id in self._pending:
            existing = self._get(action_id)
            same_targets = existing and existing.get("operation", "contain") == operation and existing.get("target_hosts", [existing["target_host"]]) == targets
            same_mode = mode is None or existing.get("mode", "contain") == mode
            if same_targets and same_mode:
                return existing
            raise HookError("pending_exists", "Another response request is waiting for an answer. Confirm or cancel it first.", 409)
        self._counter += 1
        session = self.world.session()
        action = {
            "action_id": "act-%06d" % self._counter,
            "target_host": targets[0],
            "target_hosts": targets,
            "operation": operation,
            "playbook": playbook,
            "related_action_id": related_action_id,
            "session_id": session.get("session_id") if session else None,
            "previous_states": previous_states,
            "forecast_id": forecast_id,
            "requested_by": requested_by,
            "status": "pending_confirmation",
            "proposed_at": self._clock(),
            "confirmed_at": None,
            "result": None,
            "confirm_token": None,
        }
        # Only attach 'mode' when explicitly supplied so routes calling propose()
        # without mode can still apply _signed_action(..., mode) via setdefault().
        if mode is not None:
            action["mode"] = mode
        deadline = self._wall() + self.confirm_seconds
        action["expires_at"] = iso_ms(deadline)
        self._validate(dict(action))
        self.world.upsert_action(action)
        self._arm(action["action_id"], deadline)
        names = ", ".join(self._name(graph, host_id) for host_id in targets)
        if operation == "release":
            verb = "Release of"
        elif mode == "shadow":
            verb = "Shadow deception for"
        elif mode == "cut":
            verb = "Channel cut and containment of"
        else:
            verb = "Containment of"
        self._audit(action["action_id"], "%s %s proposed from the %s playbook by %s." % (verb, names, playbook, requested_by))
        return dict(action)

    def confirm(self, world, action_id):
        graph = self._graph()
        with self._lock:
            self._prune()
            action = self._existing(action_id)
            if action["status"] != "pending_confirmation":
                raise HookError("not_pending", "This request is already %s." % action["status"], 409)
            targets = action.get("target_hosts") or [action["target_host"]]
            operation = action.get("operation", "contain")
            mode = action.get("mode", "contain")
            if mode not in MODES:
                raise HookError("bad_request", "'mode' must be 'contain', 'shadow', or 'cut'.", 400)
            entry = self._pending.pop(action_id, None)
            if entry is not None:
                entry["timer"].cancel()
            baseline_resolved = (
                {f["forecast_id"] for f in self.world.forecasts() if f["status"] in ("hit", "miss")}
                if operation == "contain"
                else None
            )
            if operation == "release":
                for host_id in targets:
                    if self._host_state(graph, host_id) != "contained":
                        action.update(status="cancelled", result="Release cancelled because a target was no longer contained.")
                        self.world.upsert_action(action)
                        raise HookError("not_contained", "%s is no longer contained." % self._name(graph, host_id), 409)
                previous = {item["host_id"]: item["state"] for item in action.get("previous_states", [])}
                for host_id in targets:
                    graph.set_host_state(host_id, previous.get(host_id, "normal"))
                result = "Released %d host%s (simulated). Nothing on a real network changed." % (len(targets), "" if len(targets) == 1 else "s")
            else:
                prior_states = {}
                for host_id in targets:
                    state = self._host_state(graph, host_id)
                    try:
                        self._check_transition(graph, host_id, state, mode)
                    except HookError as exc:
                        action.update(status="cancelled", result="Containment cancelled: %s" % exc.message)
                        self.world.upsert_action(action)
                        raise
                    prior_states[host_id] = state

                channel = self.hooks.get("channel")
                active_world = world or self.world
                channel_state = active_world.channel().get("state") if hasattr(active_world, "channel") else None
                if mode == "shadow":
                    for host_id in targets:
                        graph.set_host_state(host_id, "shadowed")
                        if channel is not None:
                            channel.shadow(host_id)
                    result = "Shadowed %d host%s onto decoy (simulated). Nothing on a real network changed." % (len(targets), "" if len(targets) == 1 else "s")
                else:
                    for host_id in targets:
                        graph.set_host_state(host_id, "contained")
                        if channel is not None and (mode == "cut" or prior_states[host_id] == "shadowed" or channel_state in ("open", "shadowed")):
                            channel.cut(host_id)
                    if mode == "cut":
                        result = "Cut channel and contained %d host%s (simulated). Nothing on a real network changed." % (len(targets), "" if len(targets) == 1 else "s")
                    else:
                        result = "Contained %d host%s (simulated). Nothing on a real network changed." % (len(targets), "" if len(targets) == 1 else "s")
            if getattr(graph, "recorded_data", False):
                result += " This is a simulated what-if on recorded data: later destination events are blocked, contained sources are suppressed, and the pack is unchanged."
            action.update(mode=mode, status="executed", confirmed_at=self._clock(), result=result)
            self._validate(action)
            self.world.upsert_action(action)
            names = ", ".join(self._name(graph, host_id) for host_id in targets)
            if operation == "release":
                verb = "Release of"
            elif mode == "shadow":
                verb = "Shadow deception for"
            elif mode == "cut":
                verb = "Channel cut and containment of"
            else:
                verb = "Containment of"
            self._audit(action_id, "%s %s confirmed and executed (simulated)." % (verb, names))
            if operation == "contain":
                self._start_reeval(action_id, baseline_resolved=baseline_resolved)
            return dict(action)

    def cancel(self, world, action_id):
        with self._lock:
            self._prune()
            action = self._existing(action_id)
            if action["status"] != "pending_confirmation":
                raise HookError("not_pending", "This request is already %s." % action["status"], 409)
            entry = self._pending.pop(action_id, None)
            if entry is not None:
                entry["timer"].cancel()
            action.update(status="cancelled", result="Cancelled by the analyst.")
            self.world.upsert_action(action)
            self._audit(action_id, "Containment request cancelled by the analyst.")
            return dict(action)

    # ---------- extra (not part of the hook) ----------
    def reeval_results(self):
        with self._lock:
            return [dict(r) for r in self._reeval.values()]

    def shutdown(self):
        self._stopped.set()
        with self._lock:
            for entry in self._pending.values():
                entry["timer"].cancel()
            self._pending.clear()

    # ---------- internals ----------
    def _arm(self, action_id, deadline):
        """Start the expiry timer for a pending action so it fires at the absolute deadline (epoch seconds)."""
        timer = threading.Timer(max(0.0, deadline - self._wall()), self._expire, args=(action_id,))
        timer.daemon = True
        self._pending[action_id] = {"timer": timer, "deadline": deadline}
        timer.start()

    def _graph(self):
        graph = self.hooks.get("graph")
        if graph is None:
            raise HookError("not_built", "Containment needs the 'graph' part, which has not been built yet.", 501)
        return graph

    def _check_transition(self, graph, host_id, state, mode):
        if mode == "shadow":
            if state == "shadowed":
                raise HookError("already_shadowed", "%s is already shadowed." % self._name(graph, host_id), 409)
            if state == "contained":
                raise HookError("already_contained", "%s is already contained." % self._name(graph, host_id), 409)
            if state not in SHADOW_ALLOWED_STATES:
                raise HookError("invalid_state", "%s cannot be shadowed from state '%s'." % (self._name(graph, host_id), state), 409)
            return
        if state == "contained":
            raise HookError("already_contained", "%s is already contained." % self._name(graph, host_id), 409)
        if mode == "contain" and state == "shadowed":
            # A shadowed host's attacker is talking to the decoy; plain containment would skip the channel cut.
            raise HookError("shadowed", "%s is shadowed to the decoy. Use Cut channel to end the engagement." % self._name(graph, host_id), 409)
        if state not in CONTAIN_ALLOWED_STATES:
            raise HookError("invalid_state", "%s cannot be contained from state '%s'." % (self._name(graph, host_id), state), 409)

    def _host_state(self, graph, host_id):
        try:
            return graph.host_state(host_id)
        except ValueError as exc:
            raise HookError("unknown_host", str(exc), 404)

    def _name(self, graph, host_id):
        for host in graph.snapshot()["hosts"]:
            if host["host_id"] == host_id:
                return host["name"]
        return host_id

    def _get(self, action_id):
        for action in self.world.actions():
            if action["action_id"] == action_id:
                return action
        return None

    def _existing(self, action_id):
        action = self._get(action_id)
        if action is None:
            raise HookError("unknown_action", "There is no containment request '%s'." % action_id, 404)
        return action

    def _prune(self):
        """Forget pending requests that the world no longer has (for example after a replay restart)."""
        known = {a["action_id"] for a in self.world.actions()}
        for action_id in [a for a in self._pending if a not in known]:
            self._pending.pop(action_id)["timer"].cancel()

    def _validate(self, action):
        if self.contracts is not None:
            self.contracts.validate("containment_action", action)

    def _audit(self, ref_id, summary):
        events = self.hooks.get("events")
        if events is not None:
            try:
                events.audit_record("containment", ref_id, summary)
            except Exception:  # an audit problem must never block a containment
                log.exception("Could not write the audit entry")

    def _expire(self, action_id):
        with self._lock:
            if self._pending.pop(action_id, None) is None:
                return
            action = self._get(action_id)
            if action is not None and action["status"] == "pending_confirmation":
                action.update(status="expired", result="Expired without confirmation.")
                self.world.upsert_action(action)
                self._audit(action_id, "Containment request expired without an answer.")

    # ---------- re-evaluation ----------
    def _start_reeval(self, action_id, baseline_resolved=None):
        generation = self._generation
        if baseline_resolved is None:
            baseline_resolved = {f["forecast_id"] for f in self.world.forecasts() if f["status"] in ("hit", "miss")}
        thread = threading.Thread(
            target=self._reeval_loop, args=(action_id, generation, baseline_resolved),
            name="reeval-" + action_id, daemon=True,
        )
        thread.start()

    def _reeval_loop(self, action_id, generation=None, baseline_resolved=None):
        end = time.monotonic() + self.reeval_wait
        while time.monotonic() < end and not self._stopped.is_set():
            with self._lock:
                if generation is not None and generation != self._generation:
                    return
                action = self._get(action_id)
                if action is None:
                    return
                forecast = self._resolved_forecast(action, baseline_resolved)
                if forecast is not None:
                    self._write_reeval(action, forecast, generation)
                    return
            time.sleep(self.poll)

    def _resolved_forecast(self, action, baseline_resolved=None):
        for forecast in reversed(self.world.forecasts()):
            if forecast["status"] not in ("hit", "miss") or not forecast.get("outcome"):
                continue
            if action["forecast_id"] is not None:
                if forecast["forecast_id"] == action["forecast_id"]:
                    return forecast
            elif baseline_resolved is None or forecast["forecast_id"] not in baseline_resolved:
                return forecast
        return None

    def _write_reeval(self, action, forecast, generation=None):
        if generation is not None and generation != self._generation:
            return
        graph = self.hooks.get("graph")
        mode = action.get("mode", "contain")
        targets = set(action.get("target_hosts") or [action["target_host"]])
        outcome = forecast["outcome"]
        where = self._name(graph, outcome["attempted_host"]) if graph is not None else outcome["attempted_host"]
        redirected = mode == "shadow" and (
            bool(outcome.get("shadowed"))
            or (forecast["status"] == "hit" and not outcome.get("blocked") and outcome.get("attempted_host") in targets)
        )
        if redirected:
            progressed, ended = False, False
            summary = "The attacker tried to reach %s and was redirected to the decoy. The real host remained untouched." % where
        elif (forecast["status"] == "hit" or mode == "cut") and outcome["blocked"]:
            progressed, ended = False, True
            if mode == "cut":
                summary = "The channel to %s was cut and the move was blocked. The attack chain ended early." % where
            else:
                summary = "The attacker tried to reach %s and was blocked. The attack chain ended early." % where
        else:
            progressed, ended = True, False
            summary = "The attacker went on to %s. The attack progressed elsewhere, so Precog forecasts again." % where
        result = {"action_id": action["action_id"], "attack_progressed": progressed, "chain_ended_early": ended, "summary": summary, "mode": mode}
        if self.contracts is not None:
            self.contracts.validate("reeval_result", result)
        self._reeval[action["action_id"]] = result
        prefix = {
            "shadow": "Shadowed onto decoy (simulated). Re-evaluation: ",
            "cut": "Cut channel and contained (simulated). Re-evaluation: ",
        }.get(mode, "Contained (simulated). Re-evaluation: ")
        action["result"] = prefix + summary
        self.world.upsert_action(action)
        self._audit(action["action_id"], "Re-evaluation: " + summary)
