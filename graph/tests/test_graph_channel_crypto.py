"""Channel cryptography (graph_channel.crypto)."""
import pytest

from graph_channel import crypto
from graph_channel.crypto import DIR_A2T, DIR_T2A, AuthenticationError, ChannelCrypto, CryptoError, NonceReuseError

SID = "ses-000001"


def pair():
    a_priv, a_pub = crypto.generate_keypair()
    b_priv, b_pub = crypto.generate_keypair()
    ka = crypto.derive_session_key(a_priv, b_pub, SID)
    kb = crypto.derive_session_key(b_priv, a_pub, SID)
    return ka, kb


def test_both_sides_derive_the_same_key():
    ka, kb = pair()
    assert ka == kb and len(ka) == 32


def test_key_depends_on_session_and_peer():
    a_priv, a_pub = crypto.generate_keypair()
    b_priv, b_pub = crypto.generate_keypair()
    _, c_pub = crypto.generate_keypair()
    base = crypto.derive_session_key(a_priv, b_pub, SID)
    assert crypto.derive_session_key(a_priv, b_pub, "ses-000002") != base
    assert crypto.derive_session_key(a_priv, c_pub, SID) != base


def test_bad_key_material_is_refused():
    priv, _ = crypto.generate_keypair()
    with pytest.raises(CryptoError):
        crypto.derive_session_key(priv, b"short", SID)
    with pytest.raises(CryptoError):
        crypto.derive_session_key(priv, bytes(32), SID)  # all-zero point gives an all-zero secret
    with pytest.raises(CryptoError):
        crypto.derive_session_key(priv, priv, "")


def test_encrypt_decrypt_round_trip_between_two_endpoints():
    ka, kb = pair()
    attacker, target = ChannelCrypto(ka, SID), ChannelCrypto(kb, SID)
    seq, ct = attacker.encrypt(DIR_A2T, b"ls /srv")
    assert ct != b"ls /srv" and seq == 1
    assert target.decrypt(DIR_A2T, seq, ct) == b"ls /srv"
    seq, ct = target.encrypt(DIR_T2A, b"payroll.png")
    assert attacker.decrypt(DIR_T2A, seq, ct) == b"payroll.png"


def test_tampered_ciphertext_fails():
    ka, kb = pair()
    sender, receiver = ChannelCrypto(ka, SID), ChannelCrypto(kb, SID)
    seq, ct = sender.encrypt(DIR_A2T, b"cat file")
    bad = bytes([ct[0] ^ 1]) + ct[1:]
    with pytest.raises(AuthenticationError):
        receiver.decrypt(DIR_A2T, seq, bad)
    with pytest.raises(AuthenticationError):
        receiver.decrypt(DIR_A2T, seq, ct[:-1])
    assert receiver.decrypt(DIR_A2T, seq, ct) == b"cat file"  # a failed attempt does not burn the sequence number


@pytest.mark.parametrize("session,direction,seq", [("ses-999999", DIR_A2T, 1), ("ses-000001", DIR_T2A, 1), ("ses-000001", DIR_A2T, 2)])
def test_invalid_associated_data_fails(session, direction, seq):
    ka, kb = pair()
    seq_ok, ct = ChannelCrypto(ka, SID).encrypt(DIR_A2T, b"x")
    other = ChannelCrypto(kb, session)
    with pytest.raises(AuthenticationError):
        other.decrypt(direction, seq, ct)


def test_wrong_key_fails():
    ka, _ = pair()
    _, kc = pair()
    seq, ct = ChannelCrypto(ka, SID).encrypt(DIR_A2T, b"x")
    with pytest.raises(AuthenticationError):
        ChannelCrypto(kc, SID).decrypt(DIR_A2T, seq, ct)


def test_associated_data_format():
    assert crypto.associated_data("ses-000001", DIR_A2T, 7) == b"ses-000001|attacker_to_target|7"


def test_nonces_are_never_reused():
    ka, _ = pair()
    box = ChannelCrypto(ka, SID)
    seen = set()
    for _ in range(200):
        for direction in (DIR_A2T, DIR_T2A):
            seq, _ct = box.encrypt(direction, b"m")
            nonce = crypto._nonce(direction, seq)
            assert nonce not in seen
            seen.add(nonce)
    assert len(seen) == 400
    with pytest.raises(NonceReuseError):
        box.encrypt(DIR_A2T, b"m", seq=200)  # the last used value
    with pytest.raises(NonceReuseError):
        box.encrypt(DIR_A2T, b"m", seq=5)


def test_counters_are_per_direction():
    ka, _ = pair()
    box = ChannelCrypto(ka, SID)
    assert box.encrypt(DIR_A2T, b"a")[0] == 1 and box.encrypt(DIR_A2T, b"b")[0] == 2 and box.encrypt(DIR_T2A, b"c")[0] == 1


def test_replayed_message_is_refused():
    ka, kb = pair()
    seq, ct = ChannelCrypto(ka, SID).encrypt(DIR_A2T, b"x")
    receiver = ChannelCrypto(kb, SID)
    receiver.decrypt(DIR_A2T, seq, ct)
    with pytest.raises(NonceReuseError):
        receiver.decrypt(DIR_A2T, seq, ct)
    assert receiver.decrypt(DIR_A2T, seq, ct, enforce_order=False) == b"x"


def test_bad_arguments():
    ka, _ = pair()
    with pytest.raises(CryptoError):
        ChannelCrypto(b"short", SID)
    box = ChannelCrypto(ka, SID)
    with pytest.raises(CryptoError):
        box.encrypt("sideways", b"x")
    with pytest.raises(TypeError):
        box.encrypt(DIR_A2T, "text")
    with pytest.raises(AuthenticationError):
        box.decrypt(DIR_A2T, 0, b"x" * 20)
