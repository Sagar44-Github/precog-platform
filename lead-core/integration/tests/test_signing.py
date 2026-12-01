"""Ed25519 confirmation tokens are bound to one action and can be used once."""
import base64
import json

import pytest

from addons.errors import ApiError
from addons.signing import ActionSigner


def verify_error(signer, token, action_id="act-1", host="server-b", mode="contain"):
    with pytest.raises(ApiError) as caught:
        signer.verify(token, action_id, host, mode)
    assert caught.value.status == 401
    assert caught.value.code == "bad_signature"
    return caught.value.message


def test_token_round_trip_and_public_key():
    signer = ActionSigner()
    token = signer.issue("act-1", "server-b", "shadow")
    assert signer.verify(token, "act-1", "server-b", "shadow") is True
    assert len(signer.public_key_hex()) == 64


def test_tampered_payload_is_rejected():
    signer = ActionSigner()
    payload, signature = signer.issue("act-1", "server-b", "contain").split(".")
    payload_bytes = base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
    data = json.loads(payload_bytes)
    data["target_host"] = "host-b"
    changed = base64.urlsafe_b64encode(json.dumps(data, separators=(",", ":"), sort_keys=True).encode()).rstrip(b"=").decode()
    assert verify_error(signer, changed + "." + signature) == "This confirmation is invalid."


@pytest.mark.parametrize("action_id,host,mode", [
    ("act-other", "server-b", "contain"),
    ("act-1", "host-b", "contain"),
    ("act-1", "server-b", "cut"),
])
def test_token_must_match_action_host_and_mode(action_id, host, mode):
    signer = ActionSigner()
    token = signer.issue("act-1", "server-b", "contain")
    assert verify_error(signer, token, action_id, host, mode) == "This confirmation is invalid."


def test_expired_token_has_specific_message():
    now = [100.0]
    signer = ActionSigner(ttl_seconds=1, clock=lambda: now[0])
    token = signer.issue("act-1", "server-b", "contain")
    now[0] = 102.0
    assert verify_error(signer, token) == "This request expired. Try again."


def test_nonce_cannot_be_replayed():
    signer = ActionSigner()
    token = signer.issue("act-1", "server-b", "contain")
    assert signer.verify(token, "act-1", "server-b", "contain")
    assert verify_error(signer, token) == "This confirmation was already used."
