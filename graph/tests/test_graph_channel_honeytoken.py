"""Honeytokens (graph_channel.honeytoken)."""
import io

import pytest
from PIL import Image

from graph_channel import honeytoken, lsb
from graph_channel.honeytoken import HoneytokenSigner

KEY = b"k" * 32


def test_valid_token_returns_the_session_id():
    signer = HoneytokenSigner(KEY)
    png = signer.embed(honeytoken.cover_image("payroll.png"), "ses-000007")
    assert signer.trace(png) == "ses-000007"


def test_module_level_trace_uses_the_default_signer():
    png = honeytoken.embed_tag(honeytoken.cover_image("payroll.png"), "ses-000003")
    assert honeytoken.trace(png) == "ses-000003"


def test_missing_token_returns_nothing():
    assert HoneytokenSigner(KEY).trace(honeytoken.cover_image("clean.png")) is None


def test_non_image_returns_nothing():
    assert HoneytokenSigner(KEY).trace(b"garbage") is None


def test_token_from_another_key_returns_nothing():
    png = HoneytokenSigner(b"a" * 32).embed(honeytoken.cover_image("x.png"), "ses-000001")
    assert HoneytokenSigner(b"b" * 32).trace(png) is None


def test_modified_session_id_returns_nothing():
    signer = HoneytokenSigner(KEY)
    tag = bytearray(signer.make_tag("ses-000001"))
    tag[len(honeytoken.TAG_MAGIC) + 1 + 4] ^= 0x01  # flip a bit inside the session id
    forged = lsb.embed(honeytoken.cover_image("x.png"), bytes(tag))
    assert signer.trace(forged) is None


def test_modified_mac_returns_nothing():
    signer = HoneytokenSigner(KEY)
    tag = bytearray(signer.make_tag("ses-000001"))
    tag[-1] ^= 0x01
    assert signer.trace(lsb.embed(honeytoken.cover_image("x.png"), bytes(tag))) is None


def test_truncated_or_foreign_payloads_return_nothing():
    signer = HoneytokenSigner(KEY)
    cover = honeytoken.cover_image("x.png")
    assert signer.trace(lsb.embed(cover, b"hello")) is None
    assert signer.trace(lsb.embed(cover, signer.make_tag("ses-000001")[:-5])) is None
    assert signer.trace(lsb.embed(cover, honeytoken.TAG_MAGIC + b"\x00")) is None


def test_jpeg_recompression_loses_the_tag():
    signer = HoneytokenSigner(KEY)
    png = signer.embed(honeytoken.cover_image("payroll.png"), "ses-000001")
    buffer = io.BytesIO()
    Image.open(io.BytesIO(png)).convert("RGB").save(buffer, format="JPEG", quality=85)
    assert signer.trace(buffer.getvalue()) is None


def test_tag_is_deterministic_and_png_stays_usable():
    signer = HoneytokenSigner(KEY)
    cover = honeytoken.cover_image("payroll.png")
    a, b = signer.embed(cover, "ses-000001"), signer.embed(cover, "ses-000001")
    assert a == b and Image.open(io.BytesIO(a)).size == Image.open(io.BytesIO(cover)).size


def test_bad_arguments():
    with pytest.raises(ValueError):
        HoneytokenSigner(b"short")
    with pytest.raises(ValueError):
        HoneytokenSigner(KEY).make_tag("")
    with pytest.raises(ValueError):
        HoneytokenSigner(KEY).make_tag("s" * 300)
