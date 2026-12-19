"""GRAPH's deception channel: a simulated attacker channel that can be redirected to a decoy (Shadow) and then cut (Cut).

register(ctx) plugs it into the backend through the 'channel' hook:

    channel = ctx.hooks.get("channel")
    channel.open_session(host="server-b", session_id=None) -> {"session_id", "host", "address": [ip, port]}
    channel.send(command)                                  -> {"ok", "text", "file", "data"}   (ChannelClosed after a Cut)
    channel.shadow(host)    route real -> decoy, graph host 'shadowed'; the socket stays open
    channel.cut(host)       close the socket (TCP reset), stop the decoy, graph host 'contained', final 'cut' event
    channel.status()        -> {"state", "session_id", "route", "host"}
    channel.telemetry()     -> {"shadow_started_at", "commands_after_shadow", "engagement_seconds", "honeytokens_taken"}

Confirmation is NOT handled here: LEAD-CORE's signed confirm flow and VIZ's containment decide when shadow()/cut() are
called. Events are written through the world state (world.add_channel_event / world.set_channel). Everything is simulated
on 127.0.0.1; no real network or file is touched.

Needs: cryptography (X25519/HKDF/AES-GCM) and Pillow (PNG LSB). See graph/requirements.txt.
"""
import collections
import logging
import threading

from addons.errors import HookError

from . import crypto, honeytoken, lsb
from .decoy import Decoy
from .router import ROUTE_DECOY, ROUTE_REAL, ChannelClient, ChannelClosed, ChannelRouter
from .tap import Tap
from .target import RealTarget
from .telemetry import Telemetry

log = logging.getLogger("precog.channel")
MAX_FRAMES = 512
MAX_FILE_BYTES = 4 * 1024 * 1024

__all__ = ["register", "ChannelHook", "ChannelClosed", "lsb", "crypto", "honeytoken"]


class ChannelHook:
    def __init__(self, world, hooks, signer=None):
        self.world, self.hooks, self._signer = world, hooks, signer
        self._lock = threading.RLock()
        self._telemetry = Telemetry()
        self._router = self._client = self._tap = None
        self._session_id = self._host = None
        self._state = "none"
        # LEAD-CORE inspection: the last wire frames and the files the attacker downloaded, exactly as sent.
        self._frames = collections.OrderedDict()   # (direction, seq) -> {"route", "ciphertext"}
        self._files = {}                           # file name -> bytes

    # ---------- helpers ----------
    def _graph(self):
        return self.hooks.get("graph")

    def _publish(self, state, route):
        self._state = state
        self.world.set_channel({"state": state, "session_id": self._session_id, "route": route})

    def _require_open(self, host):
        if self._router is None or self._state not in ("open", "shadowed"):
            raise HookError("no_channel", "There is no open channel.", 409)
        if host != self._host:
            raise HookError("wrong_host", "The open channel is to %s, not %s." % (self._host, host), 409)

    def _on_frame(self, direction, route, seq, ciphertext):
        self._frames[(direction, seq)] = {"route": route, "ciphertext": bytes(ciphertext)}
        while len(self._frames) > MAX_FRAMES:
            self._frames.popitem(last=False)
        try:
            self._tap.observe(direction, route, seq, ciphertext)
        except Exception:  # an observer must never break the channel
            log.exception("tap failed")

    def _on_exchange(self, route, command, reply):
        self._telemetry.record_command(route)
        if reply.is_file:
            self._telemetry.record_taken(reply.file_name, reply.honeytoken)
            if len(reply.file_data) <= MAX_FILE_BYTES:
                self._files[reply.file_name] = bytes(reply.file_data)

    # ---------- the hook interface ----------
    def open_session(self, host="server-b", session_id=None):
        """Open a channel from the (simulated) attacker to `host`, routed to the real target."""
        with self._lock:
            if self._state in ("open", "shadowed"):
                raise HookError("channel_busy", "A channel is already open. Cut it first.", 409)
            if self._client is not None:
                self._client.close()
                self._client = None
            self._telemetry.reset()
            self._frames.clear()
            self._files.clear()
            self._session_id = session_id or "ses-channel"
            self._host = host
            events = self.hooks.get("events")
            event_handler = getattr(events, "process_channel_event", None)
            self._tap = Tap(self.world, host, self._session_id,
                            lambda: self._router.session_key() if self._router else None,
                            event_handler=event_handler)
            self._router = ChannelRouter(self._session_id, RealTarget(host),
                                         lambda: Decoy(self._session_id, host, signer=self._signer),
                                         on_frame=self._on_frame, on_exchange=self._on_exchange)
            address = self._router.start()
            self._client = ChannelClient(address, self._session_id)
            self._router.wait_connected()
            self._publish("open", ROUTE_REAL)
            self._tap.record("opened", ROUTE_REAL, "Channel to %s opened (encrypted, routed to the real host)." % host)
            return {"session_id": self._session_id, "host": host, "address": list(address)}

    def send(self, command):
        """The attacker sends one command through the channel. Raises ChannelClosed once the channel was cut."""
        with self._lock:
            client = self._client
        if client is None:
            raise ChannelClosed("there is no open channel")
        return client.send_command(command)

    def shadow(self, host):
        """Redirect the attacker to the decoy without closing the connection, and mark the host shadowed."""
        with self._lock:
            self._require_open(host)
            if self._state == "shadowed":
                return self.status()
            graph = self._graph()
            if graph is not None:
                try:
                    graph.set_host_state(host, "shadowed")
                except ValueError as exc:
                    raise HookError("cannot_shadow", str(exc), 409)
            self._router.shadow()
            self._telemetry.start_shadow()
            self._publish("shadowed", ROUTE_DECOY)
            self._tap.record("shadowed", ROUTE_DECOY, "Shadow active: the attacker is now talking to a decoy of %s." % host)
            return self.status()

    def cut(self, host):
        """Close the socket, stop the decoy, contain the host, write the final cut event and stop the timer."""
        with self._lock:
            self._require_open(host)
            route = ROUTE_DECOY if self._state == "shadowed" else ROUTE_REAL
            self._router.cut()                                  # 1 + 2: socket closed with a reset, decoy stopped
            graph = self._graph()
            if graph is not None:
                graph.set_host_state(host, "contained")         # 3 (shadowed -> contained is allowed)
            self._telemetry.stop()                              # 5: stop timer first so final event and telemetry() agree
            totals = self._telemetry.snapshot()
            self._tap.record("cut", route, "Channel cut. commands_after_shadow=%d engagement_seconds=%.1f honeytokens_taken=%s" % (
                totals["commands_after_shadow"], totals["engagement_seconds"], ",".join(totals["honeytokens_taken"]) or "none"))  # 4
            self._publish("cut", None)
            return self.status()

    def status(self):
        with self._lock:
            live = self._router is not None and self._state in ("open", "shadowed")
            return {"state": self._state, "session_id": self._session_id, "route": self._router.mode if live else None,
                    "host": self._host}

    def telemetry(self):
        return self._telemetry.snapshot()

    # ---------- extra (not part of the hook) ----------
    def router(self):
        return self._router

    def wire_frame(self, direction, seq):
        """The encrypted frame captured for (direction, seq) on the current session, or None."""
        frame = self._frames.get((direction, seq))
        return dict(frame) if frame else None

    def taken_file(self, name):
        """The bytes of a file the attacker downloaded on the current session, or None."""
        return self._files.get(name)

    def close(self):
        """End the channel from the attacker's side without containing the host (used when a replay ends without a Cut).
        Does nothing when there is no open channel or it was already cut."""
        with self._lock:
            if self._router is None or self._state not in ("open", "shadowed"):
                return False
            route = ROUTE_DECOY if self._state == "shadowed" else ROUTE_REAL
            self._router.cut()
            self._telemetry.stop()
            self._tap.record("cut", route, "Channel closed without containment.")
            self._publish("cut", None)
            if self._client is not None:
                self._client.close()
            return True

    def reset(self):
        """Quietly drop any channel (a new replay is starting). Touches neither the graph nor the world."""
        with self._lock:
            if self._router is not None:
                self._router.cut()
            if self._client is not None:
                self._client.close()
            self._router = self._client = self._tap = None
            self._session_id = self._host = None
            self._state = "none"
            self._telemetry.reset()
            self._frames.clear()
            self._files.clear()


def register(ctx):
    hook = ChannelHook(ctx.world, ctx.hooks)
    ctx.hooks.register("channel", hook)
    log.info("Deception channel ready (hook 'channel')")
