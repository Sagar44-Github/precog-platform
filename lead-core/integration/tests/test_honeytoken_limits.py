"""The honest limit stated in the paper: the honeytoken survives lossless PNG, not lossy JPEG recompression."""
import io

import pytest
from PIL import Image


@pytest.fixture
def stolen_png(flask_app):
    from graph_channel import honeytoken  # making the app puts the role folders on Python's search path
    signer = honeytoken.HoneytokenSigner()
    return signer, signer.embed(honeytoken.cover_image("payroll.png"), "ses-000001")


def test_the_honeytoken_survives_a_lossless_png_resave(stolen_png):
    signer, png = stolen_png
    assert signer.trace(png) == "ses-000001"
    resaved = io.BytesIO()
    Image.open(io.BytesIO(png)).save(resaved, "PNG", optimize=True)
    assert resaved.getvalue() != png
    assert signer.trace(resaved.getvalue()) == "ses-000001"


@pytest.mark.parametrize("quality", [95, 75])
def test_the_honeytoken_does_not_survive_jpeg_recompression(stolen_png, quality):
    signer, png = stolen_png
    jpeg = io.BytesIO()
    Image.open(io.BytesIO(png)).convert("RGB").save(jpeg, "JPEG", quality=quality)
    back = io.BytesIO()
    Image.open(io.BytesIO(jpeg.getvalue())).save(back, "PNG")
    assert signer.trace(back.getvalue()) is None
