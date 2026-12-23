"""Detectors for hidden data in the lowest bits of a picture.

    pairs    Pairs of values, chi-square: the test DETECT uses today (detect/detect_events/stego.py), computed with
             numpy so it stays quick on large pictures. A test checks that both give the same answer.
    rs       RS analysis (Fridrich, Goljan and Du, 2001): estimates how much of the picture is filled.
    sample   Sample pairs (Dumitrescu, Wu and Wang, 2003): the same question, answered from neighbouring pixels.
    past     Most photos were a JPEG once. JPEG leaves smooth blocks perfectly smooth; hidden bits disturb them, whatever
             order or trick was used. Says nothing about pictures that never were a JPEG.
    reading  Simply reads the lowest bits in the usual orders and looks for text, known file types and our own marker.
    pattern  Looks for the repeating pattern of the JPEG-safe method.

rs and sample see a little "hidden data" in every photo, up to 9%, because no photo is perfectly regular. So both also
look at a copy of the picture that was saved as a JPEG once more. Saving wipes the lowest bits but keeps everything else:
what the copy still shows is normal for this picture, and is taken off (`_beyond_normal`). That is called calibration.

Every answer has a `level`: "found", "unsure", "clear", or "none" when the picture gives this test nothing to measure
(flat drawings for rs and sample, pictures that never were a JPEG for past).
"""
from __future__ import annotations

import io
import math
import time

import numpy as np
from scipy.fft import dctn

from . import stego_robust
from .stego_codec import BOX, MARKER

UNSURE, FOUND = 0.03, 0.06  # estimated share of the picture that is filled, after calibration
PAST_UNSURE, PAST_FOUND = 0.03, 0.08
PAST_SMOOTH = 0.5  # more noise than this in the smoothest blocks is texture, not hidden bits
MIN_ALIKE, MIN_ALIKE_MAP = 0.08, 0.16  # sample pairs needs at least this share of neighbours that are equal or one step apart; more for small places
MAX_VALUES = 9_000_000  # rs and sample look at about this many colour values, in whole rows spread over the picture
FILE_TYPES = [(b"\x89PNG\r\n\x1a\n", "a PNG picture"), (b"PK\x03\x04", "a ZIP or Office file"), (b"%PDF-", "a PDF document"), (b"\xff\xd8\xff", "a JPEG picture"),
              (b"GIF8", "a GIF picture"), (b"\x1f\x8b\x08", "a GZIP archive"), (b"7z\xbc\xaf\x27\x1c", "a 7-Zip archive"), (b"RIFF", "a sound or video file"), (b"MZ\x90\x00", "a Windows program"), (b"\x7fELF", "a Linux program")]


def _detect():
    from detect_events import stego

    return stego


def pairs(rgb):
    """The same numbers as detect_lsb_chi_square for the same picture."""
    detect = _detect()
    flat = rgb.reshape(-1)
    sizes = sorted({int(flat.size * f) for f in detect._PREFIX_FRACTIONS if int(flat.size * f) >= 64}) or [flat.size]
    counts, at, best = np.zeros(256, dtype=np.int64), 0, (-1.0, 0.0, 0, flat.size)
    for size in sizes:
        counts += np.bincount(flat[at:size], minlength=256)
        at = size
        even, odd = counts[0::2], counts[1::2]
        both = even + odd
        used = both > 0
        chi = float(np.sum((even - odd)[used].astype(np.float64) ** 2 / (2.0 * both[used])))
        active = int(np.count_nonzero(used))
        p = detect._chi2_sf(chi, active - 1) if active >= detect.DEFAULT_MIN_PAIRS else 0.0
        if p > best[0]:
            best = (p, chi, max(0, active - 1), size)
    score = round(max(0.0, min(1.0, best[0])), 6)
    return {"level": "found" if score >= detect.DEFAULT_CHI_SQUARE_THRESHOLD else "clear", "score": score, "chi_square": round(best[1], 4), "degrees_of_freedom": best[2], "sample_size": best[3]}


def _some_rows(rgb, groups=8):
    """Whole rows, in bands spread evenly over the picture, when it is very large."""
    if rgb.size <= MAX_VALUES:
        return rgb
    band = max(2, MAX_VALUES // (groups * rgb.shape[1] * 3))
    starts = np.linspace(0, rgb.shape[0] - band, groups).astype(int)
    return np.concatenate([rgb[s:s + band] for s in starts])


def _level(share, unsure=UNSURE, found=FOUND):
    return "found" if share >= found else "unsure" if share >= unsure else "clear"


def _smaller_root(a, b, c):
    """The root nearest to zero of ax^2 + bx + c. A completely filled picture can have no root; its turning point is close."""
    if abs(a) < 1e-12:
        return None if abs(b) < 1e-12 else -c / b
    inside = b * b - 4 * a * c
    if inside < 0:
        return -b / (2 * a)
    roots = ((-b + math.sqrt(inside)) / (2 * a), (-b - math.sqrt(inside)) / (2 * a))
    return min(roots, key=abs)


def _rs_counts(channel):
    """Regular minus singular groups, for the mask and for its negative, as shares of all groups."""
    width = channel.shape[1] // 4 * 4
    g = channel[:, :width].reshape(-1, 4).astype(np.int16)
    rough = np.abs(np.diff(g, axis=1)).sum(axis=1)
    out = []
    for negative in (False, True):
        f = g.copy()
        middle = f[:, 1:3]
        f[:, 1:3] = ((middle + 1) ^ 1) - 1 if negative else middle ^ 1
        flipped = np.abs(np.diff(f, axis=1)).sum(axis=1)
        out.append((np.count_nonzero(flipped > rough) - np.count_nonzero(flipped < rough)) / rough.size)
    return out


def _saved_again(rgb):
    from PIL import Image

    buffer = io.BytesIO()
    Image.fromarray(np.ascontiguousarray(rgb)).save(buffer, "JPEG", quality=95, subsampling=0)
    with Image.open(buffer) as image:
        return np.asarray(image.convert("RGB"))


def _beyond_normal(share, normal):
    """The share that is filled beyond what this picture shows anyway. Both are chances: 1 - share = (1 - ours)(1 - normal)."""
    if normal is None or normal > 0.9:
        return share
    return max(0.0, min(1.0, (share - normal) / (1 - normal)))


def _estimate(rgb, measure, copy):
    rows = _some_rows(rgb)
    copy = _saved_again(rows) if copy is None else copy
    shares = []
    for c in range(rows.shape[2]):
        share = measure(rows[..., c])
        if share is not None:
            shares.append(_beyond_normal(share, measure(copy[..., c])))
    if not shares:
        return {"level": "none", "filled": None}
    filled = float(np.mean(shares))
    return {"level": _level(filled), "filled": round(filled, 4), "channels": [round(s, 4) for s in shares]}


def _rs_share(channel):
    d0, n0 = _rs_counts(channel)
    d1, n1 = _rs_counts(channel ^ 1)
    x = _smaller_root(2 * (d1 + d0), n0 - n1 - d1 - 3 * d0, d0 - n0)
    if x is None or abs(x - 0.5) < 1e-6 or d0 + n0 <= 0.05:
        return None
    return max(0.0, min(1.0, x / (x - 0.5)))


def rs(rgb, copy=None):
    return _estimate(rgb, _rs_share, copy)


def _pair_counts(channel):
    """Sample pairs, for all neighbours next to and below each other: how many, X, Y, W and Z as in the paper."""
    out = np.zeros(5, dtype=np.int64)
    for u, v in ((channel[:, :-1], channel[:, 1:]), (channel[:-1], channel[1:])):
        lower, higher, even = u < v, u > v, (v & 1) == 0
        out += (u.size, np.count_nonzero(np.where(even, lower, higher)), np.count_nonzero(np.where(even, higher, lower)),
                np.count_nonzero((u ^ v) == 1), np.count_nonzero(u == v))
    return out


def _pair_share(counts, alike=MIN_ALIKE):
    """Estimated share of samples that carry a bit. None where that cannot be told: most of the area is flat colour, or it
    is so busy that hardly any neighbours are alike (hiding bits does not change how many are)."""
    total, x, y, w, z = (int(n) for n in counts)
    if not total or z > 0.5 * total or w + z < alike * total:
        return None
    p = _smaller_root(0.5 * (w + z), 2 * x - total, y - x)
    return None if p is None else max(0.0, min(1.0, p))


def sample(rgb, copy=None):
    return _estimate(rgb, lambda channel: _pair_share(_pair_counts(channel)), copy)


# ---------- the picture's JPEG past ----------
_HIGH = np.add.outer(np.arange(8), np.arange(8)) >= 7
_CHANGE = 0.299 ** 2 + 0.587 ** 2 + 0.114 ** 2  # what changing every colour value by one adds to the brightness noise


def _smoothest(y, dy=0, dx=0):
    """Noise in the smoothest quarter of the 8x8 blocks that are not perfectly flat."""
    high = dctn(stego_robust._blocks(y[dy:, dx:]), axes=(2, 3), norm="ortho")[..., _HIGH]
    energy = np.square(high, dtype=np.float64).mean(axis=-1).ravel()
    energy = energy[energy > 1e-4]
    return float(np.quantile(energy, 0.25)) if energy.size > 40 else None


def past(rgb):
    from PIL import Image

    height, width = rgb.shape[:2]
    top, left = max(0, (height - 768) // 2), max(0, (width - 768) // 2)
    piece = rgb[top:top + 768, left:left + 768]
    y = stego_robust.luma(piece)
    if min(y.shape) < 48:
        return {"level": "none", "filled": None}
    small = y[:392, :392]
    grid = {(dy, dx): _smoothest(small, dy, dx) for dy in range(8) for dx in range(8)}
    if any(v is None for v in grid.values()):
        return {"level": "none", "filled": None}
    at = min(grid, key=grid.get)
    usual = float(np.median(list(grid.values())))
    if grid[at] > 0.86 * usual:  # the same noise on every grid: never a JPEG, or resized since
        return {"level": "none", "filled": None, "grid_ratio": round(grid[at] / usual, 3)}
    dy, dx = at
    aligned = piece[dy:, dx:]
    buffer = io.BytesIO()  # compressing it once more removes what was added: that is how smooth it should be
    Image.fromarray(np.ascontiguousarray(aligned), "RGB").save(buffer, "JPEG", quality=92)
    with Image.open(buffer) as image:
        expected = _smoothest(stego_robust.luma(np.asarray(image.convert("RGB"))))
    measured = _smoothest(y, dy, dx)
    if not expected or not measured or measured > PAST_SMOOTH:
        return {"level": "none", "filled": None}
    filled = max(0.0, min(1.0, 2 * (measured - expected) / _CHANGE))
    return {"level": _level(filled, PAST_UNSURE, PAST_FOUND), "filled": round(filled, 4), "grid_ratio": round(grid[at] / usual, 3), "grid": [int((top + dy) % 8), int((left + dx) % 8)]}


def where(rgb, across=12):
    """Sample pairs for each tile of a grid, each measured together with the tiles around it: where in the picture the data
    sits. None for places that are flat or too busy to tell."""
    height, width = rgb.shape[:2]
    side = max(40, width // across)
    down, right = max(1, height // side), max(1, width // side)
    maps = []
    for picture in (rgb, _saved_again(rgb)):
        counts = np.zeros((down + 2, right + 2, 3, 5), dtype=np.int64)
        for r in range(down):
            for c in range(right):
                tile = picture[r * height // down:(r + 1) * height // down, c * width // right:(c + 1) * width // right]
                for k in range(3):
                    counts[r + 1, c + 1, k] = _pair_counts(tile[..., k])
        around = sum(counts[1 + r:down + 1 + r, 1 + c:right + 1 + c] for r in (-1, 0, 1) for c in (-1, 0, 1))
        maps.append([[[_pair_share(around[r, c, k], MIN_ALIKE_MAP) for k in range(3)] for c in range(right)] for r in range(down)])
    grid = []
    for ours, normal in zip(*maps):
        row = []
        for a, b in zip(ours, normal):
            shares = [_beyond_normal(x, y) for x, y in zip(a, b) if x is not None]
            row.append(round(float(np.mean(shares)), 3) if shares else None)
        grid.append(row)
    return grid


PRINTABLE = np.zeros(256, dtype=bool)
PRINTABLE[32:127] = True
PRINTABLE[[9, 10, 13]] = True


def _streams(rgb):
    """The lowest bits in the orders that hiding tools use."""
    limit = 1 << 24
    yield "row by row", rgb.reshape(-1)[:limit]
    yield "row by row, blue first", rgb[..., ::-1].reshape(-1)[:limit]
    yield "column by column", rgb.transpose(1, 0, 2).reshape(-1)[:limit]
    for c, name in enumerate(("red", "green", "blue")):
        yield "only the %s values" % name, rgb[..., c].reshape(-1)[:limit]


def _longest_text(data):
    """(start, length) of the longest run of printable characters."""
    ok = PRINTABLE[data]
    edges = np.flatnonzero(np.diff(np.concatenate([[False], ok, [False]]).astype(np.int8)))
    if not edges.size:
        return 0, 0
    starts, ends = edges[0::2], edges[1::2]
    top = int(np.argmax(ends - starts))
    return int(starts[top]), int(ends[top] - starts[top])


def reading(rgb):
    """What the lowest bits say when they are simply read out."""
    for order, values in _streams(rgb):
        bits = (values & 1).astype(np.uint8)
        for packing in ("big", "little"):
            data = np.packbits(bits[:bits.size // 8 * 8], bitorder=packing)
            head = data[:96].tobytes()
            if head[:4] == MARKER:
                size = int.from_bytes(head[4:8], "big")
                inside = head[8:12] == BOX
                locked = inside and head[12] & 1
                text = "" if inside else data[8:8 + min(size, 400)].tobytes().decode("utf-8", "replace")
                return {"level": "found", "kind": "marker", "order": order, "bytes": size, "locked": bool(locked), "text": text}
            for magic, name in FILE_TYPES:
                at = head.find(magic, 0, 24 + len(magic)) if len(magic) > 3 else (0 if head.startswith(magic) else -1)
                if at >= 0:
                    return {"level": "found", "kind": "file", "order": order, "what": name, "text": ""}
            start, length = _longest_text(data)
            if length >= 28 and np.unique(data[start:start + length]).size >= 8:
                return {"level": "found", "kind": "text", "order": order, "bytes": length, "text": data[start:start + min(length, 400)].tobytes().decode("latin-1")}
    return {"level": "clear", "text": ""}


def pattern(rgb):
    score, repeats = stego_robust.repetition(rgb)
    if score < max(2.0, 0.4 * repeats):
        return {"level": "clear", "score": round(score, 2)}
    blob, _ = stego_robust.extract(rgb, (b"",), search=False)
    return {"level": "found", "score": round(score, 2), "readable": blob is not None}


CHECKS = (("pairs", pairs), ("rs", rs), ("sample", sample), ("past", past), ("reading", reading), ("pattern", pattern))


def inspect(rgb):
    """All detectors on one picture, with the time each one took."""
    out, copy = {}, _saved_again(_some_rows(rgb))
    for name, check in CHECKS:
        started = time.perf_counter()
        answer = check(rgb, copy) if name in ("rs", "sample") else check(rgb)
        out[name] = {**answer, "ms": round((time.perf_counter() - started) * 1000, 1)}
    return out
