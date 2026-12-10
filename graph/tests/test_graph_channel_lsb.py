"""LSB steganography (graph_channel.lsb)."""
import io
import random

import pytest
from PIL import Image

from graph_channel import lsb


def make_png(size=(64, 64), mode="RGB", seed=1):
    rng = random.Random(seed)
    img = Image.new(mode, size)
    channels = len(mode)
    img.putdata([tuple(rng.randrange(256) for _ in range(channels)) for _ in range(size[0] * size[1])])
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.mark.parametrize("mode", ["RGB", "RGBA"])
def test_round_trip(mode):
    cover = make_png(mode=mode)
    out = lsb.embed(cover, b"payroll secret \x00\xff")
    assert lsb.extract(out) == b"payroll secret \x00\xff"
    assert lsb.has_payload(out)


def test_empty_payload_round_trips():
    assert lsb.extract(lsb.embed(make_png(), b"")) == b""


def test_dimensions_and_format_are_preserved_and_alpha_untouched():
    cover = make_png(size=(40, 30), mode="RGBA")
    out = lsb.embed(cover, b"hello")
    a, b = Image.open(io.BytesIO(cover)), Image.open(io.BytesIO(out))
    assert b.format == "PNG" and b.size == (40, 30) and b.mode == "RGBA"
    assert list(a.getchannel("A").getdata()) == list(b.getchannel("A").getdata())
    diffs = [abs(x - y) for p, q in zip(a.getdata(), b.getdata()) for x, y in zip(p[:3], q[:3])]
    assert max(diffs) <= 1


def test_deterministic():
    cover = make_png()
    assert lsb.embed(cover, b"same") == lsb.embed(cover, b"same")


def test_capacity_is_exact_and_oversized_payload_is_rejected():
    cover = make_png(size=(16, 16))
    room = lsb.capacity(cover)
    assert room == 16 * 16 * 3 // 8 - lsb.HEADER_LEN
    assert lsb.extract(lsb.embed(cover, b"x" * room)) == b"x" * room
    with pytest.raises(lsb.CapacityError):
        lsb.embed(cover, b"x" * (room + 1))


def test_clean_image_has_no_payload():
    with pytest.raises(lsb.PayloadNotFoundError):
        lsb.extract(make_png())
    assert lsb.has_payload(make_png()) is False


@pytest.mark.parametrize("bad", [b"", b"not a png", b"\x89PNG\r\n\x1a\n garbage"])
def test_invalid_images_are_handled_safely(bad):
    with pytest.raises(lsb.InvalidImageError):
        lsb.extract(bad)
    with pytest.raises(lsb.InvalidImageError):
        lsb.embed(bad, b"x")
    assert lsb.has_payload(bad) is False


def test_jpeg_input_is_refused():
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), (10, 20, 30)).save(buf, format="JPEG")
    with pytest.raises(lsb.InvalidImageError):
        lsb.embed(buf.getvalue(), b"x")


def test_wrong_types_are_refused():
    with pytest.raises(lsb.InvalidImageError):
        lsb.extract(12345)
    with pytest.raises(TypeError):
        lsb.embed(make_png(), "text")


def test_malformed_length_header_is_not_a_payload():
    cover = make_png(size=(16, 16))
    forged = lsb.embed(cover, b"abc")
    img = Image.open(io.BytesIO(forged)).convert("RGB")
    raw = bytearray(img.tobytes())
    for i in range(len(lsb.MAGIC) * 8, (len(lsb.MAGIC) + 4) * 8):  # set the length to 0xFFFFFFFF
        raw[i] |= 1
    buf = io.BytesIO()
    Image.frombytes("RGB", img.size, bytes(raw)).save(buf, format="PNG")
    with pytest.raises(lsb.PayloadNotFoundError):
        lsb.extract(buf.getvalue())


def test_accepts_pil_image_and_file_object():
    cover = make_png()
    out = lsb.embed(Image.open(io.BytesIO(cover)), b"pil")
    assert lsb.extract(io.BytesIO(out)) == b"pil"
