"""The router: a proxy around a REAL local TCP socket that sends each command to the real target or to the decoy.

    attacker client  <== TCP 127.0.0.1 ==>  ChannelRouter  --real-->  RealTarget
                                                           --decoy--> Decoy

* Exactly one routing mode is active: "real" or "decoy" (or "closed" after a cut).
* shadow() only changes which responder answers the next command. The accepted client socket is the same object
  before and after, so the attacker's connection stays open and its next command is simply answered by the decoy.
* cut() stops the decoy and closes the client socket with SO_LINGER 0, so the attacker gets a genuine TCP reset
  (ConnectionResetError on its next read or write) and nothing can reconnect.

Wire format (simulation only)
    handshake    client sends its 32-byte X25519 public key, the router answers with its own; both derive the key
                 with crypto.derive_session_key (session id is the HKDF salt)
    frame        4-byte big-endian length | 8-byte big-endian seq | AES-GCM ciphertext   (limit MAX_FRAME bytes)
    plaintext    JSON.  command: {"type": "command", "text": "ls"}
                        reply:   {"type": "reply", "ok": bool, "text": str, "file": str|null, "data": base64|null}

ChannelClient at the bottom is the attacker's side of the same protocol (used by the replay and the tests).
"""
import base64
import json
import select
import socket
import struct
import threading

from . import crypto

MAX_FRAME = 4 * 1024 * 1024
POLL_SECONDS = 0.05

ROUTE_REAL, ROUTE_DECOY, ROUTE_CLOSED = "real", "decoy", "closed"


class ChannelClosed(ConnectionError):
    """The channel was cut (or never opened)."""


def _recv_exact(sock, count, should_stop=None):
    """Read exactly `count` bytes. Returns None on a clean end of stream or when should_stop() turns true."""
    chunks, remaining = [], count
    while remaining:
        if should_stop is not None:
            if should_stop():
                return None
            ready, _, _ = select.select([sock], [], [], POLL_SECONDS)
            if not ready:
                continue
        chunk = sock.recv(remaining)
        if not chunk:
            return None
        chunks.append(chunk)
        remaining -= len(chunk)
    return b"".join(chunks)


def _send_frame(sock, seq, ciphertext):
    body = struct.pack(">Q", seq) + ciphertext
    sock.sendall(struct.pack(">I", len(body)) + body)


def _read_frame(sock, should_stop=None):
    header = _recv_exact(sock, 4, should_stop)
    if header is None:
        return None
    (length,) = struct.unpack(">I", header)
    if length < 8 + 16 or length > MAX_FRAME:
        raise ValueError("bad frame length %d" % length)
    body = _recv_exact(sock, length, should_stop)
    if body is None:
        return None
    return struct.unpack(">Q", body[:8])[0], body[8:]


class ChannelRouter:
    def __init__(self, session_id, real, decoy_factory, on_frame=None, on_exchange=None, host="127.0.0.1", port=0):
        """real: responder with handle(command)->Reply. decoy_factory: callable returning a decoy responder (made at shadow time).
        on_frame(direction, route, seq, ciphertext) sees every encrypted frame; on_exchange(route, command, reply) sees every
        command with its answer. Both callbacks must not raise."""
        self.session_id = session_id
        self._real, self._decoy_factory = real, decoy_factory
        self._decoy = None
        self._on_frame, self._on_exchange = on_frame, on_exchange
        self._host, self._port = host, port
        self._lock = threading.RLock()
        self._mode = ROUTE_REAL
        self._listener = None
        self._client = None
        self._thread = None
        self._crypto = None
        self._key = None
        self._connected = threading.Event()
        self.error = None

    def session_key(self):
        """The session key once the handshake is done (None before). The tap uses it to read the traffic."""
        return self._key

    # ---------- state ----------
    @property
    def mode(self):
        with self._lock:
            return self._mode

    @property
    def decoy(self):
        return self._decoy

    @property
    def address(self):
        return self._listener.getsockname() if self._listener is not None else None

    def socket_open(self):
        with self._lock:
            return self._client is not None and self._client.fileno() != -1

    # ---------- lifecycle ----------
    def start(self):
        with self._lock:
            if self._listener is not None:
                raise RuntimeError("router already started")
            listener = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            listener.bind((self._host, self._port))
            listener.listen(1)
            self._listener = listener
        self._thread = threading.Thread(target=self._serve, name="channel-router", daemon=True)
        self._thread.start()
        return self.address

    def wait_connected(self, timeout=5.0):
        return self._connected.wait(timeout)

    def shadow(self):
        """Switch from real to decoy. The client socket is NOT touched."""
        with self._lock:
            if self._mode == ROUTE_CLOSED:
                raise ChannelClosed("the channel is closed")
            if self._mode == ROUTE_DECOY:
                return self._decoy
            self._decoy = self._decoy_factory()
            self._mode = ROUTE_DECOY
            return self._decoy

    def cut(self):
        """Close the client socket with a TCP reset, stop the decoy and refuse everything afterwards."""
        with self._lock:
            if self._mode == ROUTE_CLOSED:
                return False
            self._mode = ROUTE_CLOSED
            decoy, thread, listener = self._decoy, self._thread, self._listener
        if decoy is not None:
            decoy.stop()
        if listener is not None:
            try:
                listener.close()
            except OSError:
                pass
        if thread is not None and thread is not threading.current_thread():
            thread.join(5.0)  # the serving loop notices the closed mode within POLL_SECONDS
        with self._lock:
            client, self._client = self._client, None
        if client is not None:
            try:
                client.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))  # close() now sends RST
            except OSError:
                pass
            try:
                client.close()
            except OSError:
                pass
        return True

    # ---------- serving ----------
    def _closed(self):
        return self._mode == ROUTE_CLOSED

    def _serve(self):
        listener = self._listener
        try:
            while not self._closed():
                ready, _, _ = select.select([listener], [], [], POLL_SECONDS)
                if not ready:
                    continue
                client, _addr = listener.accept()
                with self._lock:
                    if self._client is not None or self._closed():  # one attacker connection per session
                        client.close()
                        continue
                    self._client = client
                self._handle_client(client)
                return
        except (OSError, ValueError):
            return  # the listener was closed by cut()

    def _handshake(self, client):
        client.settimeout(5.0)
        peer_public = _recv_exact(client, 32, self._closed)
        if peer_public is None:
            return False
        private, public = crypto.generate_keypair()
        client.sendall(public)
        self._key = crypto.derive_session_key(private, peer_public, self.session_id)
        self._crypto = crypto.ChannelCrypto(self._key, self.session_id)
        client.settimeout(None)
        return True

    def _handle_client(self, client):
        try:
            if not self._handshake(client):
                return
            self._connected.set()
            while not self._closed():
                frame = _read_frame(client, self._closed)
                if frame is None:
                    return
                seq, ciphertext = frame
                with self._lock:  # one command at a time; shadow()/cut() wait for it, so the route is consistent per command
                    if self._closed():
                        return
                    route = self._mode
                    command = self._decode_command(seq, ciphertext)
                    self._emit_frame(crypto.DIR_A2T, route, seq, ciphertext)
                    responder = self._decoy if route == ROUTE_DECOY else self._real
                    reply = responder.handle(command)
                    payload = json.dumps({"type": "reply", "ok": reply.ok, "text": reply.text, "file": reply.file_name,
                                          "data": base64.b64encode(reply.file_data).decode("ascii") if reply.is_file else None}).encode("utf-8")
                    reply_seq, reply_ct = self._crypto.encrypt(crypto.DIR_T2A, payload)
                    self._emit_frame(crypto.DIR_T2A, route, reply_seq, reply_ct)  # observers first: telemetry is current
                    if self._on_exchange is not None:  # before the attacker sees the answer
                        self._on_exchange(route, command, reply)
                    _send_frame(client, reply_seq, reply_ct)
        except (crypto.CryptoError, ValueError, KeyError) as exc:  # bad frame or failed authentication: drop the connection
            self.error = "%s: %s" % (type(exc).__name__, exc)
            try:
                client.close()
            except OSError:
                pass
        except OSError:
            pass  # the attacker went away, or cut() closed the socket

    def _decode_command(self, seq, ciphertext):
        plain = self._crypto.decrypt(crypto.DIR_A2T, seq, ciphertext)
        message = json.loads(plain.decode("utf-8"))
        if message.get("type") != "command" or not isinstance(message.get("text"), str):
            raise ValueError("not a command frame")
        return message["text"]

    def _emit_frame(self, direction, route, seq, ciphertext):
        if self._on_frame is not None:
            self._on_frame(direction, route, seq, ciphertext)


class ChannelClient:
    """The attacker's end of the channel: connects over real TCP, does the key exchange, sends commands."""

    def __init__(self, address, session_id, timeout=5.0):
        self.session_id = session_id
        self.sock = socket.create_connection(address, timeout=timeout)
        private, public = crypto.generate_keypair()
        self.sock.sendall(public)
        peer = _recv_exact(self.sock, 32)
        if peer is None:
            raise ChannelClosed("the channel refused the connection")
        self._crypto = crypto.ChannelCrypto(crypto.derive_session_key(private, peer, session_id), session_id)

    def send_command(self, text):
        """Send one command and return {"ok", "text", "file", "data"(bytes|None)}. Raises ChannelClosed after a cut."""
        try:
            payload = json.dumps({"type": "command", "text": text}).encode("utf-8")
            seq, ciphertext = self._crypto.encrypt(crypto.DIR_A2T, payload)
            _send_frame(self.sock, seq, ciphertext)
            frame = _read_frame(self.sock)
        except (ConnectionError, OSError) as exc:  # includes ConnectionResetError: the genuine reset after a Cut
            raise ChannelClosed("connection lost: %s" % exc) from exc
        if frame is None:
            raise ChannelClosed("connection closed by the channel")
        message = json.loads(self._crypto.decrypt(crypto.DIR_T2A, *frame).decode("utf-8"))
        data = base64.b64decode(message["data"]) if message.get("data") else None
        return {"ok": message["ok"], "text": message["text"], "file": message.get("file"), "data": data}

    def close(self):
        try:
            self.sock.close()
        except OSError:
            pass
