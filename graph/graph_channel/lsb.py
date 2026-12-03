"""Least-significant-bit (LSB) data hiding in PNG images, using Pillow only.

DETECT depends on this module (to look for hidden payloads in exfiltrated images), and GRAPH uses it for the
simulated steganographic exfiltration and for honeytoken tags. Everything here is deterministic: the same image and
payload always give the same output bytes.

Layout of a hidden message (written into the lowest bit of the R, G and B channels, row by row, left to right; the
alpha channel is never touched):

    MAGIC (4 bytes, b"PCL1") | payload length (4 bytes, big-endian unsigned) | payload bytes

Public functions
    capacity(image) -> int                      payload bytes the image can carry
    embed(image, payload: bytes) -> bytes       a PNG (same width and height) that carries payload
    extract(image) -> bytes                     the hidden payload; raises PayloadNotFoundError when there is none
    has_payload(image) -> bool                  True when a well-formed payload is present
`image` may be PNG bytes, a binary file object or a PIL.Image.Image.

Errors (all subclasses of LsbError, itself a ValueError)
    InvalidImageError      not a readable image, not PNG input, or too large
    CapacityError          the payload does not fit
    PayloadNotFoundError   no magic marker, or a length that cannot be right (malformed / truncated payload)
"""
import io

from PIL import Image, UnidentifiedImageError

MAGIC = b"PCL1"
HEADER_LEN = len(MAGIC) + 4
MAX_PIXELS = 16_000_000  # refuse decompression-bomb sized images outright
_CHANNELS_PER_PIXEL = 3  # R, G, B


class LsbError(ValueError):
    """Base class for every error raised by this module."""


class InvalidImageError(LsbError):
    """The input is not a usable PNG image."""


class CapacityError(LsbError):
    """The payload is larger than the image can carry."""


class PayloadNotFoundError(LsbError):
    """The image carries no well-formed hidden payload."""


# ---------- loading ----------
def _open(image):
    """Return a loaded RGB or RGBA copy of the input, refusing anything that is not a PNG."""
    if isinstance(image, Image.Image):
        source = image
        fmt = image.format or "PNG"  # an in-memory image is accepted as-is and always written back as PNG
    else:
        if isinstance(image, (bytes, bytearray, memoryview)):
            stream = io.BytesIO(bytes(image))
        elif hasattr(image, "read"):
            stream = image
        else:
            raise InvalidImageError("image must be PNG bytes, a binary file object or a PIL image")
        try:
            source = Image.open(stream)
            source.load()
        except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError) as exc:
            raise InvalidImageError("not a readable image: %s" % exc) from None
        fmt = source.format
    if fmt != "PNG":
        raise InvalidImageError("only PNG images are supported (got %s); lossy formats destroy LSB data" % fmt)
    width, height = source.size
    if width < 1 or height < 1 or width * height > MAX_PIXELS:
        raise InvalidImageError("image size %dx%d is outside the supported range" % (width, height))
    has_alpha = source.mode in ("RGBA", "LA", "PA") or (source.mode == "P" and "transparency" in source.info)
    return source.convert("RGBA" if has_alpha else "RGB")


def _carrier_indices(img):
    """Byte positions (in img.tobytes()) of the R, G and B samples, in embedding order."""
    total = img.size[0] * img.size[1] * _CHANNELS_PER_PIXEL
    if img.mode == "RGB":
        return range(total)
    return (pixel * 4 + channel for pixel in range(total // 3) for channel in range(3))


def _capacity_bits(img):
    return img.size[0] * img.size[1] * _CHANNELS_PER_PIXEL


# ---------- public API ----------
def capacity(image):
    """How many payload bytes `image` can carry (after the 8-byte header)."""
    return max(0, _capacity_bits(_open(image)) // 8 - HEADER_LEN)


def embed(image, payload):
    """Hide `payload` (bytes) in `image` and return the result as PNG bytes of the same width and height."""
    if not isinstance(payload, (bytes, bytearray, memoryview)):
        raise TypeError("payload must be bytes")
    payload = bytes(payload)
    img = _open(image)
    room = _capacity_bits(img) // 8 - HEADER_LEN
    if len(payload) > room:
        raise CapacityError("payload is %d bytes but this %dx%d image can carry at most %d" % (len(payload), img.size[0], img.size[1], max(room, 0)))
    message = MAGIC + len(payload).to_bytes(4, "big") + payload
    raw = bytearray(img.tobytes())
    positions = iter(_carrier_indices(img))
    for byte in message:
        for shift in range(7, -1, -1):
            position = next(positions)
            raw[position] = (raw[position] & 0xFE) | ((byte >> shift) & 1)
    out = Image.frombytes(img.mode, img.size, bytes(raw))
    buffer = io.BytesIO()
    out.save(buffer, format="PNG", optimize=False)  # PNG is lossless, so every bit survives
    return buffer.getvalue()


def _read_bytes(raw, positions, count):
    out = bytearray()
    for _ in range(count):
        value = 0
        for _ in range(8):
            value = (value << 1) | (raw[next(positions)] & 1)
        out.append(value)
    return bytes(out)


def extract(image):
    """Return the payload hidden in `image`. Raises PayloadNotFoundError when there is no well-formed payload."""
    img = _open(image)
    bits = _capacity_bits(img)
    if bits < HEADER_LEN * 8:
        raise PayloadNotFoundError("image is too small to carry a payload")
    raw = img.tobytes()
    positions = iter(_carrier_indices(img))
    if _read_bytes(raw, positions, len(MAGIC)) != MAGIC:
        raise PayloadNotFoundError("no hidden payload marker found")
    length = int.from_bytes(_read_bytes(raw, positions, 4), "big")
    if length > bits // 8 - HEADER_LEN:
        raise PayloadNotFoundError("hidden payload length %d does not fit the image (malformed or truncated)" % length)
    return _read_bytes(raw, positions, length)


def has_payload(image):
    """True when `image` is a PNG carrying a well-formed payload; False otherwise (never raises for bad input)."""
    try:
        extract(image)
        return True
    except LsbError:
        return False
