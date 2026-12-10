"""The router around a real local socket (graph_channel.router): routing, persistence across Shadow, reset on Cut."""
import threading

import pytest

from graph_channel import honeytoken
from graph_channel.decoy import Decoy
from graph_channel.honeytoken import HoneytokenSigner
from graph_channel.router import ChannelClient, ChannelClosed, ChannelRouter
from graph_channel.target import RealTarget

SID = "ses-000001"
SIGNER = HoneytokenSigner(b"r" * 32)


@pytest.fixture()
def rig():
    frames, exchanges = [], []
    router = ChannelRouter(SID, RealTarget(), lambda: Decoy(SID, signer=SIGNER),
                           on_frame=lambda *a: frames.append(a), on_exchange=lambda *a: exchanges.append(a))
    address = router.start()
    client = ChannelClient(address, SID)
    assert router.wait_connected()
    yield router, client, frames, exchanges
    client.close()
    router.cut()


def test_real_routing_before_shadow(rig):
    router, client, _, exchanges = rig
    assert router.mode == "real"
    assert "q3-report.txt" in client.send_command("ls /srv/share")["text"]
    assert client.send_command("ls /srv/share/hr")["ok"] is False  # the real host has no HR share
    assert [e[0] for e in exchanges] == ["real", "real"]


def test_the_listener_is_a_real_tcp_socket(rig):
    router, client, _, _ = rig
    host, port = router.address
    assert host == "127.0.0.1" and port > 0
    assert client.sock.getpeername() == (host, port)


def test_shadow_switches_to_decoy_and_the_socket_stays_open(rig):
    router, client, _, exchanges = rig
    fileno, local = client.sock.fileno(), client.sock.getsockname()
    assert client.send_command("ls /srv/share/hr")["ok"] is False
    router.shadow()
    assert router.mode == "decoy"
    assert router.socket_open() and client.sock.fileno() == fileno and client.sock.getsockname() == local
    reply = client.send_command("ls /srv/share/hr")  # SAME client object and connection, no reconnect
    assert reply["ok"] and "payroll.png" in reply["text"]
    assert exchanges[-1][0] == "decoy"


def test_decoy_serves_a_traceable_honeytoken_file_over_the_open_socket(rig):
    router, client, _, _ = rig
    router.shadow()
    reply = client.send_command("download payroll.png")
    assert reply["file"] == "payroll.png" and SIGNER.trace(reply["data"]) == SID
    assert router.decoy.honeytokens_taken() == ["payroll.png"]


def test_shadow_twice_keeps_the_same_decoy(rig):
    router, _, _, _ = rig
    assert router.shadow() is router.shadow()


def test_cut_resets_the_attackers_connection(rig):
    router, client, _, _ = rig
    router.shadow()
    client.send_command("ls")
    assert router.cut() is True
    assert router.mode == "closed" and router.socket_open() is False and router.decoy.active is False
    with pytest.raises(ChannelClosed) as info:
        client.send_command("ls")
    assert isinstance(info.value.__cause__, ConnectionResetError)  # a genuine TCP reset, not a polite close


def test_after_cut_nobody_can_reconnect_and_shadow_is_refused(rig):
    router, client, _, _ = rig
    address = router.address
    router.cut()
    with pytest.raises((ConnectionError, OSError)):
        ChannelClient(address, SID, timeout=1.0)
    with pytest.raises(ChannelClosed):
        router.shadow()
    assert router.cut() is False


def test_cut_without_shadow_also_resets(rig):
    router, client, _, _ = rig
    router.cut()
    with pytest.raises(ChannelClosed):
        client.send_command("ls")


def test_observer_sees_encrypted_frames_with_route_and_sequence(rig):
    router, client, frames, _ = rig
    client.send_command("ls")
    router.shadow()
    client.send_command("ls")
    assert [(f[0], f[1], f[2]) for f in frames] == [
        ("attacker_to_target", "real", 1), ("target_to_attacker", "real", 1),
        ("attacker_to_target", "decoy", 2), ("target_to_attacker", "decoy", 2)]
    assert all(isinstance(f[3], bytes) and len(f[3]) > 16 for f in frames)


def test_shadow_during_traffic_never_drops_the_connection():
    router = ChannelRouter(SID, RealTarget(), lambda: Decoy(SID, signer=SIGNER))
    client = ChannelClient(router.start(), SID)
    router.wait_connected()
    results = []

    def talk():
        for _ in range(60):
            results.append(client.send_command("ls /srv/share")["ok"] or client.send_command("ls")["ok"])

    thread = threading.Thread(target=talk)
    thread.start()
    router.shadow()
    thread.join(20)
    assert len(results) == 60 and router.socket_open()
    client.close()
    router.cut()


def test_unauthenticated_traffic_drops_the_connection_and_is_reported():
    import socket
    import time

    router = ChannelRouter(SID, RealTarget(), lambda: Decoy(SID, signer=SIGNER))
    address = router.start()
    raw = socket.create_connection(address, timeout=2)
    raw.sendall(b"\x01" * 32)
    raw.recv(32)
    raw.sendall(b"\x00\x00\x00\x40" + b"\x00" * 64)  # a frame that cannot authenticate
    try:
        assert raw.recv(10) == b""
    except ConnectionError:
        pass
    end = time.monotonic() + 3
    while router.error is None and time.monotonic() < end:
        time.sleep(0.01)
    assert router.error and "AuthenticationError" in router.error
    raw.close()
    router.cut()
