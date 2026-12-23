"""JPEG-safe hiding: a message that survives compression, cropping, resizing and small colour changes.

The lowest-bit methods write into the part of a picture that JPEG throws away first. This one writes into the part
JPEG keeps: the low frequencies of each 8x8 block of the brightness channel.

How a picture is written
    1. The message (length, bytes, CRC-32) is protected with a convolutional code (rate 1/2, constraint length 7).
    2. The coded bits fill a square tile of blocks; the tile repeats over the whole picture, so any piece of the
       picture that is as large as one tile holds the whole message.
    3. Each bit nudges one frequency value to the nearest point of one of two interleaved grids (quantisation index
       modulation with a keyed offset). Two values per block carry known patterns instead: the pilots.
How it is read
    1. The first pilot (the same small pattern for every message size) is searched for at every pixel position, and at
       other brightness gains and picture sizes if needed. That gives the block grid and the scale. The second pilot
       then gives the message size and the position in the tile. Nothing about the original picture is needed.
    2. All repeats are added up as soft values and decoded with the Viterbi algorithm; the CRC says whether it worked.

With a password the pattern and offsets depend on it: without the password nothing can be read. That something repeats
every 128 pixels can still be noticed (`repetition`), so this method is robust rather than secret.
"""
from __future__ import annotations

import functools
import hashlib
import math
import zlib

import numpy as np
from scipy.fft import dctn, fft2, idctn, ifft2
from scipy.ndimage import correlate1d

BLOCK = 8
STEP = 27.0  # distance between two grid points of the same bit, in units of the 8x8 DCT; about twice JPEG's own step at quality 50
GRID_PILOT, TILE_PILOT = (1, 1), (2, 2)
GRID_SIDE = 16  # blocks along one side of the grid pilot, which repeats every 128 pixels
DATA = ((0, 1), (1, 0), (0, 2), (2, 0), (1, 2), (2, 1))
FRAMES = (24, 48, 96, 192, 384, 768, 1536, 3072)  # bytes per message frame: length (2) + message + CRC (4)
OVERHEAD = 6
FOUND = 7.5  # pilot score (standard deviations above chance) that counts as found
WINDOW = 384  # pixels of the middle of the picture used to search for its size


def _side(frame):
    """Blocks along one side of the tile that holds one coded frame."""
    return math.ceil(math.sqrt(2 * (8 * frame + 6) / len(DATA)))


def frame_for(length, height, width):
    """The smallest frame for `length` message bytes, or None when the picture is too small for it."""
    room = min(height, width) // BLOCK
    return next((f for f in FRAMES if f - OVERHEAD >= length and _side(f) <= room), None)


def capacity(height, width):
    room = min(height, width) // BLOCK
    return max([f - OVERHEAD for f in FRAMES if _side(f) <= room], default=0)


def _angle(side, seed):
    """A pilot: a random point on the circle for every block. A value's place between two grid points is such an angle."""
    rng = np.random.default_rng(np.frombuffer(hashlib.sha256(seed).digest(), dtype=np.uint32))
    return 2 * np.pi * rng.random((side, side))


@functools.lru_cache(maxsize=8)
def _grid_pilot(secret):
    angle = _angle(GRID_SIDE, b"precog-robust-v1|grid|" + secret)
    return angle, np.conj(fft2(np.exp(1j * angle).astype(np.complex64)))


@functools.lru_cache(maxsize=32)
def _pattern(frame, secret):
    """Everything both sides derive from the frame size and the secret: the tile pilot, offsets and bit positions."""
    side = _side(frame)
    seed = hashlib.sha256(b"precog-robust-v1|%d|" % frame + secret).digest()
    rng = np.random.default_rng(np.frombuffer(seed, dtype=np.uint32))
    pilot = _angle(side, seed)
    offsets = rng.random((side, side, len(DATA)))
    coded = 2 * (8 * frame + 6)
    slots = side * side * len(DATA)
    where = rng.permutation(slots) % coded  # which coded bit each slot of the tile carries
    return {"side": side, "pilot": pilot, "search": np.conj(fft2(np.exp(1j * pilot))), "offsets": offsets, "where": where, "coded": coded}


# ---------- error correction ----------
def _parity(v):
    v = v.copy()
    for s in (8, 4, 2, 1):
        v ^= v >> s
    return v & 1


_STATES = np.arange(64)
_FROM = np.stack([(_STATES << 1) & 63, ((_STATES << 1) & 63) | 1])  # the two states before each state
_INPUT = _STATES >> 5
_REGISTER = (_INPUT << 6) | _FROM
_OUT = np.stack([_parity(_REGISTER & 0o133), _parity(_REGISTER & 0o171)]) * 2.0 - 1.0  # expected signs, (2, 2, 64)


def _encode(bits):
    padded = np.concatenate([bits.astype(np.int64), np.zeros(6, dtype=np.int64)])
    register = np.zeros(padded.size, dtype=np.int64)
    history = np.concatenate([np.zeros(6, dtype=np.int64), padded])
    for k in range(7):
        register |= history[6 - k:history.size - k] << (6 - k)
    return np.stack([_parity(register & 0o133), _parity(register & 0o171)], axis=1).reshape(-1)


def _decode(soft):
    """Viterbi over soft values (positive means 1); returns the message bits without the tail."""
    pairs = soft.reshape(-1, 2)
    score = np.full(64, -1e18)
    score[0] = 0.0
    choices = np.empty((pairs.shape[0], 64), dtype=np.int8)
    for i, (a, b) in enumerate(pairs):
        candidates = score[_FROM] + a * _OUT[0] + b * _OUT[1]
        pick = candidates[1] > candidates[0]
        choices[i] = pick
        score = np.where(pick, candidates[1], candidates[0])
    state = 0
    bits = np.empty(pairs.shape[0], dtype=np.uint8)
    for i in range(pairs.shape[0] - 1, -1, -1):
        bits[i] = state >> 5
        state = _FROM[choices[i, state], state]
    return bits[:-6]


# ---------- picture <-> block frequencies ----------
def luma(rgb):
    rgb = rgb.astype(np.float32)
    return 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]


def _blocks(y):
    h, w = y.shape[0] // BLOCK, y.shape[1] // BLOCK
    return y[:h * BLOCK, :w * BLOCK].reshape(h, BLOCK, w, BLOCK).transpose(0, 2, 1, 3)


def _tiled(array, h, w):
    side = array.shape[0]
    return array[np.ix_(np.arange(h) % side, np.arange(w) % side)]


def _snap(values, offsets, bits, step):
    """Nearest point of the grid that means `bits`."""
    base = (offsets + bits * 0.5) * step
    return np.round((values - base) / step) * step + base


def embed(rgb, message, secret=b"", step=STEP):
    """Returns a changed copy of the RGB picture. Raises ValueError when the message does not fit."""
    height, width = rgb.shape[:2]
    frame = frame_for(len(message), height, width)
    if frame is None:
        raise ValueError("the message is %d bytes, this picture holds at most %d" % (len(message), capacity(height, width)))
    p = _pattern(frame, secret)
    body = len(message).to_bytes(2, "big") + message + bytes(frame - OVERHEAD - len(message))
    coded = _encode(np.unpackbits(np.frombuffer(body + zlib.crc32(body).to_bytes(4, "big"), dtype=np.uint8)))
    h, w = height // BLOCK, width // BLOCK
    side = p["side"]
    bits = _tiled(coded[p["where"]].reshape(side, side, len(DATA)), h, w)
    offsets = _tiled(p["offsets"], h, w)
    pilots = [(GRID_PILOT, _tiled(_grid_pilot(secret)[0], h, w) / (2 * np.pi)), (TILE_PILOT, _tiled(p["pilot"], h, w) / (2 * np.pi))]
    result = rgb.copy()
    for top in range(0, h, 64):  # in bands of 64 rows of blocks, so that large pictures need little memory
        rows = np.s_[top:top + 64]
        band = np.s_[top * BLOCK:min(h, top + 64) * BLOCK, :w * BLOCK]
        result[band] = _write(rgb[band], [(at, place[rows]) for at, place in pilots], offsets[rows], bits[rows], step)
    return result


def _write(rgb, pilots, offsets, bits, step):
    h, w = bits.shape[:2]
    out = rgb.astype(np.float32)
    for _ in range(3):  # rounding to whole colour values disturbs the grid a little, so it is corrected twice
        freq = dctn(_blocks(luma(out)), axes=(2, 3), norm="ortho")
        change = np.zeros_like(freq)
        for (u, v), place in pilots:
            change[..., u, v] = _snap(freq[..., u, v], place, 0, step) - freq[..., u, v]
        for k, (u, v) in enumerate(DATA):
            change[..., u, v] = _snap(freq[..., u, v], offsets[..., k], bits[..., k], step) - freq[..., u, v]
        delta = idctn(change, axes=(2, 3), norm="ortho").transpose(0, 2, 1, 3).reshape(h * BLOCK, w * BLOCK)
        out = out + delta[..., None]
        # Where a colour would leave 0..255, move that colour of the whole block: the average carries nothing.
        cells = out.reshape(h, BLOCK, w, BLOCK, 3)
        over = np.maximum(cells.max(axis=1).max(axis=2) - 255, 0)
        under = np.minimum(cells.min(axis=1).min(axis=2), 0)
        out = np.clip(np.rint((cells - (over + under)[:, None, :, None, :]).reshape(h * BLOCK, w * BLOCK, 3)), 0, 255)
    return out.astype(np.uint8)


def _basis(k):
    n = np.arange(BLOCK)
    return (np.sqrt((1 if k == 0 else 2) / BLOCK) * np.cos((2 * n + 1) * k * np.pi / (2 * BLOCK))).astype(np.float32)


def _everywhere(y, u, v):
    """The (u, v) frequency of the 8x8 block that starts at every pixel."""
    rows = correlate1d(y, _basis(u), axis=0, mode="constant", origin=-(BLOCK // 2))
    both = correlate1d(rows, _basis(v), axis=1, mode="constant", origin=-(BLOCK // 2))
    return both[:y.shape[0] - BLOCK + 1, :y.shape[1] - BLOCK + 1]


def _fold(values, gain=1.0, weight=1.0):
    """The measured angles summed over all repeats of the grid pilot: [row in block, column in block, block row, block column]."""
    period = GRID_SIDE * BLOCK
    phase = np.zeros((-(-values.shape[0] // period) * period, -(-values.shape[1] // period) * period), dtype=np.complex64)
    angle = values * np.float32(2 * np.pi / STEP * gain)
    phase.real[:values.shape[0], :values.shape[1]] = np.cos(angle) * weight
    phase.imag[:values.shape[0], :values.shape[1]] = np.sin(angle) * weight
    folded = phase.reshape(-1, period, phase.shape[1] // period, period).sum(axis=(0, 2))
    return folded.reshape(GRID_SIDE, BLOCK, GRID_SIDE, BLOCK).transpose(1, 3, 0, 2)


def repetition(rgb):
    """How much more alike than chance the picture is with itself every 128 pixels, at the frequency of the grid pilot.

    About 1 for a normal picture, about the number of repeats for a picture with the JPEG-safe pattern, whatever its
    password. Returns (score, repeats).
    """
    y = luma(rgb)[:1536, :1536]
    if min(y.shape) < 1.5 * GRID_SIDE * BLOCK:
        return 1.0, 0.0
    values = _everywhere(y, *GRID_PILOT)
    busy = np.abs(values) >= 1.5  # flat areas are all alike without any pattern
    folded, counts = _fold(values, weight=busy), _fold(np.zeros_like(values), weight=busy).real
    total = np.maximum(counts.sum(axis=(2, 3), keepdims=True), 1)
    mean = folded.sum(axis=(2, 3), keepdims=True) / total
    chance = np.maximum((counts * (1 - np.abs(mean) ** 2)).sum(axis=(2, 3)), 1)
    score = (np.abs(folded - counts * mean) ** 2).sum(axis=(2, 3)) / chance
    top = int(np.argmax(score))
    return float(score.flat[top]), float(total.reshape(-1)[top]) / GRID_SIDE ** 2


def _find_grid(values, secrets, gain=1.0):
    """Best match of the grid pilot: (score, secret, row, column) of the pixel where a block starts."""
    spectrum = fft2(_fold(values, gain), axes=(2, 3))
    chance = math.sqrt(values.size / (BLOCK * BLOCK) / 2)
    best = (0.0, b"", 0, 0)
    for secret in secrets:
        match = ifft2(spectrum * _grid_pilot(secret)[1], axes=(2, 3)).real
        top = int(np.argmax(match))
        if match.flat[top] / chance > best[0]:
            dy, dx, _, _ = np.unravel_index(top, match.shape)
            best = (float(match.flat[top]) / chance, secret, int(dy), int(dx))
    return best


def _find_tile(freq, secret, gain):
    """Which frame size, and where its tile starts, in blocks: a list of (score, frame, row, column), best first."""
    phase = np.exp(2j * np.pi * gain / STEP * freq[..., TILE_PILOT[0], TILE_PILOT[1]])
    found = []
    for frame in FRAMES:
        side = _side(frame)
        if min(phase.shape) < side // 2:
            continue
        rows, cols = -(-phase.shape[0] // side), -(-phase.shape[1] // side)
        padded = np.zeros((rows * side, cols * side), dtype=np.complex128)
        padded[:phase.shape[0], :phase.shape[1]] = phase
        match = ifft2(fft2(padded.reshape(rows, side, cols, side).sum(axis=(0, 2))) * _pattern(frame, secret)["search"]).real
        row, col = np.unravel_index(int(np.argmax(match)), match.shape)
        found.append((float(match[row, col]) / math.sqrt(phase.size / 2), frame, int(row), int(col)))
    return sorted(found, reverse=True)


def _read_at(freq, frame, secret, row, col, gain):
    """Soft values of the coded bits with a tile corner at block (row, col), then decode. None when the CRC is wrong."""
    p = _pattern(frame, secret)
    side = p["side"]
    h, w = freq.shape[:2]
    down, right = np.ix_((np.arange(h) - row) % side, (np.arange(w) - col) % side)
    soft = np.zeros((side, side, len(DATA)))
    gains = gain * np.linspace(0.9, 1.16, 27)
    for k, (u, v) in enumerate(DATA):
        values, offsets = freq[..., u, v], p["offsets"][down, right, k]
        # Blur, sharpening and resizing weaken each frequency differently: take the gain at which the values sit best on the grid.
        sharp = [abs(np.exp(4j * np.pi * (values * g / STEP - offsets)).mean()) for g in gains]
        at = int(np.argmax(sharp))
        g = gains[at] if sharp[at] > 1.15 * abs(np.exp(4j * np.pi * (values * gain / STEP - offsets)).mean()) else gain
        np.add.at(soft[..., k], (down, right), -np.cos(2 * np.pi * (values * g / STEP - offsets)) * max(sharp[at], 0.02))
    total = np.bincount(p["where"], weights=soft.reshape(-1), minlength=p["coded"])
    data = np.packbits(_decode(total)).tobytes()
    length = int.from_bytes(data[:2], "big")
    if zlib.crc32(data[:-4]).to_bytes(4, "big") != data[-4:] or length > frame - OVERHEAD:
        return None
    raw = np.sign(total[np.arange(p["coded"])])
    agree = float(np.mean(raw == np.where(_encode(np.unpackbits(np.frombuffer(data, dtype=np.uint8))) > 0, 1, -1)))
    return data[2:2 + length], {"frame_bytes": frame, "tile_pixels": side * BLOCK, "corrected_bits_pct": round(100 * (1 - agree), 2)}


def _scaled(y, factor, window=None):
    """The brightness channel resized by `factor`; with `window`, only that many pixels from the middle."""
    from PIL import Image

    if window:
        need_h, need_w = min(y.shape[0], math.ceil(window / factor)), min(y.shape[1], math.ceil(window / factor))
        top, left = (y.shape[0] - need_h) // 2, (y.shape[1] - need_w) // 2
        y = y[top:top + need_h, left:left + need_w]
    size = (max(16, round(y.shape[1] * factor)), max(16, round(y.shape[0] * factor)))
    return np.asarray(Image.fromarray(y, "F").resize(size, Image.BICUBIC), dtype=np.float32)


SIZES = sorted({1 / s for s in np.concatenate([np.arange(0.3, 0.6, 0.006), np.arange(0.6, 1.0, 0.01), np.arange(1.01, 2.06, 0.015)])}, key=lambda f: abs(math.log(f)))


def extract(rgb, secrets=(b"",), search=True):
    """The hidden message as (bytes, facts), or (None, facts). `search` also looks for a changed size."""
    y = luma(rgb)
    if min(y.shape) < 32:
        return None, {"reason": "The picture is too small to hold the pattern."}
    facts = {"score": 0.0}

    def attempt(image, factor, gain, found):
        score, secret, dy, dx = found
        facts["score"] = round(max(facts["score"], score), 1)
        if score < FOUND:
            return None
        freq = dctn(_blocks(image[dy:, dx:]), axes=(2, 3), norm="ortho")
        for tile_score, frame, row, col in _find_tile(freq, secret, gain)[:2]:
            got = _read_at(freq, frame, secret, row, col, gain) if tile_score > 4 else None
            if got:
                return got[0], {**got[1], "score": round(score, 1), "size_factor": round(1 / factor, 4), "gain": round(1 / gain, 3)}
        facts["damaged"] = True
        return None

    window = y if max(y.shape) <= 1536 else y[(y.shape[0] - min(1536, y.shape[0])) // 2 // BLOCK * BLOCK:, (y.shape[1] - min(1536, y.shape[1])) // 2 // BLOCK * BLOCK:][:1536, :1536]
    values = _everywhere(window, *GRID_PILOT)
    looks = [(_find_grid(values, secrets, g), g) for g in (1.0,)]
    if looks[0][0][0] < 2.5 * FOUND:
        small = values[:WINDOW * 2, :WINDOW * 2]
        looks += [(_find_grid(small, secrets, g), g) for g in np.concatenate([np.arange(0.76, 0.99, 0.02), np.arange(1.02, 1.4, 0.02)])]
    for found, gain in sorted(looks, key=lambda item: -item[0][0])[:3]:
        done = attempt(window, 1.0, gain, found)
        if done:
            return done
    if not search or facts["score"] > 2 * FOUND:  # the pattern is there at this size, only too damaged to read
        return None, facts
    coarse = []
    for factor in SIZES:
        middle = _scaled(y, factor, WINDOW)
        if min(middle.shape) >= 48:
            coarse.append((_find_grid(_everywhere(middle, *GRID_PILOT), secrets)[0], factor))
    for _, factor in sorted(coarse, reverse=True)[:3]:
        for spread in (0.004, 0.0012):  # come closer twice
            near = []
            for f in factor * (1 + np.arange(-3, 4) * spread / 1.5):
                near.append((_find_grid(_everywhere(_scaled(y, f, WINDOW * 1.5), *GRID_PILOT), secrets)[0], f))
            factor = max(near)[1]
        whole = _scaled(y, factor)
        whole = whole[:1536, :1536]
        found = _find_grid(_everywhere(whole, *GRID_PILOT), secrets)
        done = attempt(whole, factor, 1.0, found)
        if done:
            return done
    return None, facts
