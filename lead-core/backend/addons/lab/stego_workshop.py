"""The Stego Lab page's back end: hide, read back, inspect, damage and measure.

Results stay in memory only: the last few per user, within a fixed budget of bytes. Nothing is written to disk.
Uploaded pictures of any common format are accepted as a carrier; the result is always a PNG (or WAV), because saving it
in a lossy format would destroy most hidden messages.
"""
from __future__ import annotations

import base64
import functools
import io
import math
import os
import re
import secrets
import threading
import time
import wave
from collections import OrderedDict

import numpy as np

from ..errors import ApiError
from . import pictures, stego_codec, stego_detect, stego_robust
from .stego_codec import METHODS, MIN_PASSWORD, Locked, TooLong
from .stego_lab import mse, paint_cover, ssim

HOSTED = bool(os.environ.get("RENDER"))
MAX_PIXELS = 2_000_000 if HOSTED else 16_000_000
MAX_UPLOAD_BYTES = (12 if HOSTED else 60) * 1024 * 1024
MAX_SOUND_SAMPLES = 4_000_000 if HOSTED else 30_000_000
BUDGET = (72 if HOSTED else 400) * 1024 * 1024  # bytes of pixels and samples kept over all users
KEEP = 12  # results per user; the lab page itself shows up to six at once
TRIAL_SIDE = 960  # the survival test works on a copy of at most this size
PIECE = 420  # measurements use a piece of at most this size from the middle of the picture


def limits():
    return {"max_pixels": MAX_PIXELS, "max_upload_bytes": MAX_UPLOAD_BYTES, "max_sound_samples": MAX_SOUND_SAMPLES, "min_password": MIN_PASSWORD,
            "methods": [{"id": key, **about} for key, about in METHODS.items()]}


# ---------- what comes in ----------
def _too_large(what, limit):
    return ApiError("too_large", "%s here are limited to %s." % (what, limit), 413)


def clean_name(name, fallback):
    """The last part of an uploaded file's name, short enough to show."""
    return os.path.basename(str(name or "").replace("\\", "/")).strip()[:120] or fallback


def read_picture(data, name="picture"):
    """(an uploaded picture as RGB pixels, upright; whether its format loses detail)."""
    from PIL import Image, ImageOps

    if len(data) > MAX_UPLOAD_BYTES:
        raise _too_large("Uploads", "%d MB" % (MAX_UPLOAD_BYTES >> 20))
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.width * image.height > MAX_PIXELS:
                raise _too_large("Pictures", "%d million pixels" % (MAX_PIXELS // 1_000_000))
            if min(image.width, image.height) < 16:
                raise ApiError("invalid_image", "This picture is too small. It needs at least 16 by 16 pixels.", 400)
            lossy = image.format in ("JPEG", "WEBP", "MPO")
            if image.format != "PNG":
                image = ImageOps.exif_transpose(image)
            return np.array(image.convert("RGB"), dtype=np.uint8), lossy
    except ApiError:
        raise
    except Exception:  # Pillow raises many kinds of errors for broken files
        raise ApiError("invalid_image", "\u201c%s\u201d could not be read as a picture." % name, 400) from None


def read_sound(data, name="sound"):
    """(samples as an (n, channels) array of 16-bit values, samples per second) of an uncompressed WAV file."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise _too_large("Uploads", "%d MB" % (MAX_UPLOAD_BYTES >> 20))
    try:
        with wave.open(io.BytesIO(data)) as sound:
            channels, width, rate, count = sound.getnchannels(), sound.getsampwidth(), sound.getframerate(), sound.getnframes()
            if width != 2:
                raise ApiError("invalid_sound", "Only 16-bit WAV files work here; this one has %d bits per sample." % (8 * width), 400)
            if count * channels > MAX_SOUND_SAMPLES:
                raise _too_large("Sounds", "%d million samples" % (MAX_SOUND_SAMPLES // 1_000_000))
            samples = np.frombuffer(sound.readframes(count), dtype="<i2")
    except ApiError:
        raise
    except (wave.Error, EOFError, ValueError):
        raise ApiError("invalid_sound", "\u201c%s\u201d could not be read. Use an uncompressed 16-bit WAV file; MP3 would lose the hidden bits." % name, 400) from None
    if samples.size < 1024:
        raise ApiError("invalid_sound", "This sound is too short.", 400)
    return samples.astype(np.int16).reshape(-1, channels), rate


def is_sound(data):
    return data[:4] == b"RIFF" and data[8:12] == b"WAVE"


def wav_bytes(samples, rate):
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as sound:
        sound.setnchannels(samples.shape[1])
        sound.setsampwidth(2)
        sound.setframerate(rate)
        sound.writeframes(samples.astype("<i2").tobytes())
    return buffer.getvalue()


def check_password(password, method=None):
    password = password or None
    if password is not None and (not isinstance(password, str) or not MIN_PASSWORD <= len(password) <= 128):
        raise ApiError("bad_request", "The password needs %d to 128 characters." % MIN_PASSWORD, 400)
    if method and METHODS[method]["password"] == "required" and not password:
        raise ApiError("bad_request", "%s needs a password: it decides where the bits go." % METHODS[method]["name"], 400)
    return password


def check_method(method, sound=False):
    if method not in METHODS:
        raise ApiError("bad_request", "'method' must be one of %s." % ", ".join(METHODS), 400)
    if sound and method == "robust":
        raise ApiError("bad_request", "The JPEG-safe method is for pictures.", 400)
    return method


# ---------- measurements ----------
def quality(before, after):
    """How far the result is from the original. Works in bands, so a 16-megapixel picture does not need gigabytes."""
    squares = changed = touched = largest = 0
    rng, examples, width = np.random.default_rng(1), [], before.shape[1]
    per_band = max(6, 36 // (-(-before.shape[0] // 512)))
    for top in range(0, before.shape[0], 512):
        d = after[top:top + 512].astype(np.int16) - before[top:top + 512]
        squares += int(np.square(d, dtype=np.int64).sum())
        changed += int(np.count_nonzero(d))
        places = np.flatnonzero(d.any(axis=-1))
        touched += places.size
        largest = max(largest, int(np.abs(d).max()))
        some = np.concatenate([places[:1], rng.choice(places, min(per_band, places.size), replace=False)]) if places.size else places
        examples += [[int(p % width), top + int(p // width)] for p in np.unique(some)]
    error = squares / before.size
    top, left = max(0, (before.shape[0] - 1024) // 2), max(0, (before.shape[1] - 1024) // 2)
    part = np.s_[top:top + 1024, left:left + 1024]
    return {"mse": round(error, 6), "psnr_db": round(10 * math.log10(255 ** 2 / error), 2) if error else None,
            "ssim": round(ssim(before[part], after[part]), 6), "changed_values": changed, "changed_share": round(changed / before.size, 5),
            "changed_pixels": touched, "largest_change": largest, "examples": examples}


def _peaks(samples, buckets=720):
    """Lowest and highest sample in each of `buckets` stretches, as shares of full volume."""
    mono = samples[:, 0]
    edges = np.linspace(0, mono.size, buckets + 1).astype(int)[:-1]
    return [np.round(np.minimum.reduceat(mono, edges) / 32768, 3).tolist(), np.round(np.maximum.reduceat(mono, edges) / 32768, 3).tolist()]


def sound_quality(before, after):
    d = after.astype(np.int32) - before
    noise = float(np.square(d, dtype=np.float64).sum())
    signal = float(np.square(before, dtype=np.float64).sum())
    return {"noise_db": round(10 * math.log10(noise / signal), 1) if noise and signal else None, "changed_values": int(np.count_nonzero(d)),
            "changed_share": round(float(np.count_nonzero(d)) / d.size, 5), "largest_change": int(np.abs(d).max())}


# ---------- damage ----------
def _save_as(image, **how):
    from PIL import Image

    buffer = io.BytesIO()
    image.save(buffer, **how)
    buffer.seek(0)
    return Image.open(buffer).convert("RGB")


def _cut(image, share):
    w, h = image.size
    return image.crop((round(w * share), round(h * share), round(w * (1 - share)), round(h * (1 - share))))


def _size(image, factor):
    from PIL import Image

    return image.resize((max(16, round(image.width * factor)), max(16, round(image.height * factor))), Image.LANCZOS if factor < 1 else Image.BICUBIC)


def _grain(image):
    from PIL import Image

    pixels = np.asarray(image, dtype=np.float32)
    return Image.fromarray(np.clip(np.rint(pixels + np.random.default_rng(5).normal(0, 6, pixels.shape)), 0, 255).astype(np.uint8), "RGB")


def _enhance(kind, factor):
    def run(image):
        from PIL import ImageEnhance

        return getattr(ImageEnhance, kind)(image).enhance(factor)
    return run


def _blur(image):
    from PIL import ImageFilter

    return image.filter(ImageFilter.GaussianBlur(1))


TESTS = OrderedDict([
    ("png", ("Saved again as PNG", "Save", lambda i: i.copy())),
    ("jpeg90", ("JPEG, quality 90", "Compress", lambda i: _save_as(i, format="JPEG", quality=90))),
    ("jpeg75", ("JPEG, quality 75", "Compress", lambda i: _save_as(i, format="JPEG", quality=75))),
    ("jpeg50", ("JPEG, quality 50", "Compress", lambda i: _save_as(i, format="JPEG", quality=50))),
    ("jpeg25", ("JPEG, quality 25", "Compress", lambda i: _save_as(i, format="JPEG", quality=25))),
    ("webp80", ("WebP, quality 80", "Compress", lambda i: _save_as(i, format="WEBP", quality=80))),
    ("crop10", ("Edges cut off, 10% each", "Cut and resize", lambda i: _cut(i, 0.1))),
    ("crop25", ("Only the middle left", "Cut and resize", lambda i: _cut(i, 0.25))),
    ("size75", ("Shrunk to 75%", "Cut and resize", lambda i: _size(i, 0.75))),
    ("size50", ("Shrunk to half", "Cut and resize", lambda i: _size(i, 0.5))),
    ("size150", ("Enlarged to 150%", "Cut and resize", lambda i: _size(i, 1.5))),
    ("bright", ("15% brighter", "Edit", _enhance("Brightness", 1.15))),
    ("contrast", ("20% more contrast", "Edit", _enhance("Contrast", 1.2))),
    ("blur", ("Slightly blurred", "Edit", _blur)),
    ("grain", ("Grain added", "Edit", _grain)),
    ("chat", ("Sent through a chat app: 80% size, JPEG 70", "Combined", lambda i: _save_as(_size(i, 0.8), format="JPEG", quality=70))),
    ("turn", ("Turned by 5 degrees", "Combined", lambda i: i.rotate(5))),
])


# ---------- sample pictures for the detector test ----------
@functools.lru_cache(maxsize=1)
def _clean_set():
    """Twelve pictures without anything hidden: pieces of two photos, the photos made smaller and saved as JPEG, and generated ones."""
    from PIL import Image

    out = []
    for name in ("tower", "flower"):
        whole = pictures.picture(name)
        out += [whole[y:y + 213, x:x + 320] for y, x in ((0, 0), (208, 0), (208, 320))]
        small = Image.fromarray(pictures.fit(whole, 320), "RGB")
        out.append(np.asarray(_save_as(small, format="JPEG", quality=85)))
    return tuple(out + [paint_cover(kind, 256, seed) for kind, seed in (("terrain", 1), ("terrain", 2), ("city", 1), ("city", 2))])


_PROSE = ("The night shift saw nothing unusual until ten past two. Then a laptop in the sales office began to talk to a server it had never "
          "spoken to before, and asked for a file it had no reason to read. Nobody noticed, because every single request looked normal. ").encode("ascii")


def _filler(size, text, rng):
    """Bytes to hide in a measurement: plain English, or bytes that look random, as compressed and encrypted data does."""
    if text:
        start = int(rng.integers(0, len(_PROSE)))
        return (_PROSE * (size // len(_PROSE) + 2))[start:start + size]
    return rng.integers(0, 256, size, dtype=np.uint8).tobytes()


FILLS = (0.03, 0.1, 0.5)
PARTS = OrderedDict([("clean", None), ("text", "row"), ("row", "row"), ("scatter", "scatter"), ("gentle", "gentle"), ("robust", "robust")])


@functools.lru_cache(maxsize=8)
def scoreboard(part):
    """How often each detector is right, over the same twelve pictures and the same bytes every time.

    "clean" has nothing hidden, "text" is plain text row by row, the others hide bytes that look random.
    """
    if part not in PARTS:
        raise ApiError("bad_request", "'part' must be one of %s." % ", ".join(PARTS), 400)
    method = PARTS[part]
    rng = np.random.default_rng(23)
    rows = []
    for fill in (0.0,) if part == "clean" else (None,) if part == "robust" else FILLS:
        hits = {name: {"found": 0, "unsure": 0, "none": 0} for name, _ in stego_detect.CHECKS}
        for picture in _clean_set():
            if method:
                size = 30 if part == "robust" else int((stego_codec.room(picture.shape, method) - 60) * fill)
                picture = stego_codec.hide(picture, method, _filler(size, part == "text", rng), password=None if method in ("row", "robust") else "scoreboard")
            for name, answer in stego_detect.inspect(picture).items():
                if answer["level"] in hits[name]:
                    hits[name][answer["level"]] += 1
        rows.append({"fill": fill, "pictures": len(_clean_set()), "checks": hits})
    return {"part": part, "rows": rows}


def _pair_counts(before, after, show=8):
    """For the explanation of the pairs test: how often both values of a pair occur, for the most uneven common pairs."""
    old, new = (np.bincount(p.reshape(-1), minlength=256).reshape(128, 2) for p in (before, after))
    common = old.sum(axis=1) >= 0.002 * before.size
    uneven = np.where(common, np.abs(old[:, 0] - old[:, 1]) / np.maximum(1, old.sum(axis=1)), -1)
    return [{"values": [int(2 * k), int(2 * k + 1)], "before": old[k].tolist(), "after": new[k].tolist()} for k in sorted(np.argsort(-uneven)[:show]) if uneven[k] >= 0]


def measure(name, method, text=False, upload=None):
    """The same picture with more and more hidden in it: how good it still looks and what the detectors say."""
    check_method(method)
    picture = upload if upload is not None else pictures.picture(name)
    top, left = ((side - PIECE) // 16 * 8 if side > PIECE else 0 for side in picture.shape[:2])  # cut, not resized, and on the 8-pixel grid of a JPEG
    picture = np.ascontiguousarray(picture[top:top + PIECE, left:left + PIECE])
    rng = np.random.default_rng(3)
    if method == "robust":
        fills = [f - stego_robust.OVERHEAD for f in stego_robust.FRAMES if f - stego_robust.OVERHEAD <= stego_codec.room(picture.shape, method)]
    else:
        most = stego_codec.room(picture.shape, method) - (60 if method != "row" else 0)
        fills = [int(most * f) for f in (0.01, 0.03, 0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0)]
    rows = []
    for size in [0, *fills]:
        after = picture if not size else stego_codec.hide(picture, method, _filler(size, text, rng), password=None if method in ("row", "robust") else "measure")
        q = quality(picture, after)
        rows.append({"bytes": size, "share": round(size * 8 / picture.size, 4), "psnr_db": q["psnr_db"], "ssim": q["ssim"], "mse": q["mse"], "changed_share": q["changed_share"],
                     "pairs": stego_detect.pairs(after)["score"], **{k: getattr(stego_detect, k)(after)["filled"] for k in ("rs", "sample", "past")}})
    full = np.frombuffer(_filler(20000, text, rng), dtype=np.uint8)
    return {"picture": name if upload is None else "upload", "width": int(picture.shape[1]), "height": int(picture.shape[0]), "method": method, "content": "text" if text else "random", "rows": rows,
            "pair_counts": _pair_counts(picture, after), "ones_share": round(float(np.unpackbits(full).mean()), 3)}


# ---------- results kept in memory ----------
class Bench:
    def __init__(self):
        self._lock = threading.Lock()
        self._items = OrderedDict()  # (user, id) -> item

    def _keep(self, user, item):
        item["id"] = "st-" + secrets.token_hex(8)
        with self._lock:
            self._items[(user, item["id"])] = item
            mine = [key for key in self._items if key[0] == user]
            for key in mine[:-KEEP]:
                del self._items[key]
            while len(self._items) > 1 and sum(i["bytes"] for i in self._items.values()) > BUDGET:
                self._items.popitem(last=False)
        return item

    def get(self, user, item_id, kind=None):
        with self._lock:
            item = self._items.get((user, item_id))
            if item is not None:
                self._items.move_to_end((user, item_id))
        if item is None or (kind and item["kind"] not in kind):
            raise ApiError("not_found", "This result is no longer in memory. Hide the message again.", 404)
        return item

    def holds(self, user, item_id):
        with self._lock:
            return (user, item_id) in self._items

    def receive(self, user, upload, upload_name):
        """Keeps a picture as it is, with nothing hidden in it."""
        picture, _ = read_picture(upload, upload_name)
        item = self._keep(user, {"kind": "picture", "before": picture, "after": picture, "rate": None, "method": None, "bytes": picture.nbytes,
                                 "name": upload_name, "quality": quality(picture, picture)})
        return {"id": item["id"], "width": int(picture.shape[1]), "height": int(picture.shape[0])}

    # ---------- hide ----------
    def hide(self, user, sample, upload, upload_name, text, secret, secret_name, method, password):
        started = time.perf_counter()
        sound = is_sound(upload) if upload else sample == "tune"
        check_method(method, sound)
        password = check_password(password, method)
        rate, lossy = None, False
        if upload and sound:
            before, rate = read_sound(upload, upload_name)
        elif upload:
            before, lossy = read_picture(upload, upload_name)
        elif sound:
            samples, rate = pictures.tune()
            before = samples.reshape(-1, 1)
        else:
            before, lossy = pictures.picture(sample), sample in pictures.PHOTOS
        if secret is not None:
            data, title = secret, (secret_name or "file")[:120]
        else:
            data, title = (text or "").encode("utf-8"), None
        if not data:
            raise ApiError("bad_request", "Write a message or choose a file to hide.", 400)
        try:
            after = stego_codec.hide(before, method, data, title, password)
        except TooLong as exc:
            raise ApiError("too_long", "This does not fit: %s bytes are needed, and there is room for %s." % (format(exc.needed, ","), format(exc.room, ",")), 422,
                           details={"needed": exc.needed, "room": exc.room}) from None
        hidden_ms = (time.perf_counter() - started) * 1000
        got, _ = stego_codec.find(after, password, search=False)
        if got is None or got["data"] != data:  # never hand out something that cannot be read back
            raise ApiError("not_readable", "This picture does not hold the message reliably. Try a shorter message or another picture.", 422)
        item = {"kind": "sound" if sound else "picture", "before": before, "after": after, "rate": rate, "method": method, "bytes": before.nbytes + after.nbytes,
                "name": upload_name if upload else sample}
        room = stego_codec.room(before.shape, method)
        size = stego_codec.packed_size(len(data), title, password)
        result = {
            "simulation": True, "kind": item["kind"], "method": method, "carrier": {"name": item["name"], "sample": not upload, "was_lossy": lossy},
            "secret": {"kind": "file" if title is not None else "text", "name": title, "bytes": len(data)}, "locked": bool(password),
            "packed_bytes": size, "room": room, "used_share": round(size / room, 5) if room else None,
            "rooms": {key: stego_codec.room(before.shape, key) for key in METHODS if not (sound and key == "robust")},
            "ms": {"hide": round(hidden_ms, 1), "total": 0},
        }
        if sound:
            result.update(samples=int(before.shape[0]), channels=int(before.shape[1]), rate=rate, seconds=round(before.shape[0] / rate, 2),
                          quality=sound_quality(before, after), waves={"before": _peaks(before), "after": _peaks(after)})
        else:
            result.update(width=int(before.shape[1]), height=int(before.shape[0]), quality=quality(before, after),
                          old_test={"before": stego_detect.pairs(before), "after": stego_detect.pairs(after)})
            if method == "robust":
                frame = stego_robust.frame_for(size, *before.shape[:2])
                side = stego_robust._side(frame) * stego_robust.BLOCK
                result["tile"] = {"pixels": side, "repeats": round((before.shape[0] / side) * (before.shape[1] / side), 1)}
        item["quality"] = result["quality"]
        self._keep(user, item)
        result["id"] = item["id"]
        result["ms"]["total"] = round((time.perf_counter() - started) * 1000, 1)
        return result

    # ---------- look at a result ----------
    def view(self, user, item_id, name, side):
        """One picture of a result as PNG: before, after, changes, or plane-<0 to 7>-before and -after."""
        item = self.get(user, item_id, ("picture",))
        before, after = item["before"], item["after"]
        if name in ("before", "after"):
            return pictures.to_png(pictures.fit(item[name], side), fast=True)
        step = max(1, math.ceil(max(before.shape[:2]) / side))
        if name == "changes":  # white, as opaque as the largest change in each cell, so the page can lay it over the picture
            from scipy.ndimage import maximum_filter

            rows = []
            for top in range(0, before.shape[0], step * 128):
                d = np.abs(after[top:top + step * 128].astype(np.int16) - before[top:top + step * 128]).max(axis=-1)
                d = np.pad(d, ((0, -d.shape[0] % step), (0, -d.shape[1] % step)))
                rows.append(d.reshape(d.shape[0] // step, step, -1, step).max(axis=1).max(axis=2))
            strength = (np.concatenate(rows) * (255 // max(1, item["quality"]["largest_change"]))).clip(0, 255).astype(np.uint8)
            if item["quality"]["changed_share"] < 0.03:  # few and far between: drawn three times as large, or nobody would see them
                strength = maximum_filter(strength, size=3)
            return pictures.to_png(np.stack([np.full_like(strength, 255), strength], axis=-1), fast=True)
        plane = re.fullmatch(r"plane-([0-7])-(before|after)", name)
        if plane:
            return pictures.to_png(np.ascontiguousarray(((item[plane[2]][::step, ::step] >> int(plane[1])) & 1) * 255), fast=True)
        raise ApiError("bad_request", "Unknown view.", 400)

    def pixels(self, user, item_id, x, y, size):
        """A small square of exact pixel values, before and after."""
        item = self.get(user, item_id, ("picture",))
        height, width = item["before"].shape[:2]
        size = min(size, height, width)
        x, y = max(0, min(width - size, x)), max(0, min(height - size, y))
        cut = np.s_[y:y + size, x:x + size]
        return {"x": x, "y": y, "size": size, "before": item["before"][cut].reshape(-1).tolist(), "after": item["after"][cut].reshape(-1).tolist()}

    def file(self, user, item_id, name="after"):
        """(bytes, media type, file name) of the whole result."""
        item = self.get(user, item_id, ("picture", "sound"))
        stem = re.sub(r"[^A-Za-z0-9._-]+", "-", os.path.splitext(str(item["name"]))[0])[:60].strip("-.") or "result"
        if item["kind"] == "sound":
            samples = item["after"] if name == "after" else item["before"]
            if name == "changes":  # loud enough to hear: one step of 65,536 becomes a quarter of full volume
                samples = np.clip((item["after"].astype(np.int32) - item["before"]) * 8192, -32768, 32767).astype(np.int16)
            return wav_bytes(samples, item["rate"]), "audio/wav", stem + "-with-message.wav"
        array = item["before" if name == "before" else "after"]
        return pictures.to_png(array, fast=array.size > 6_000_000), "image/png", stem + "-with-message.png"

    # ---------- read back and inspect ----------
    def _source(self, user, item_id, side, upload, upload_name):
        if upload:
            if is_sound(upload):
                return read_sound(upload, upload_name)[0], True
            return read_picture(upload, upload_name)[0], False
        item = self.get(user, item_id, ("picture", "sound"))
        return item["before" if side == "before" else "after"], item["kind"] == "sound"

    def reveal(self, user, item_id, side, upload, upload_name, password):
        """(info, data) of what is hidden, trying every method."""
        started = time.perf_counter()
        source, sound = self._source(user, item_id, side, upload, upload_name)
        password = password or None
        try:
            got, facts = stego_codec.find(source, password)
        except Locked as exc:
            if exc.reason == "password":
                raise ApiError("locked", "There is something in here, hidden with the method \u201c%s\u201d. It needs its password." % METHODS[exc.method]["name"], 422, details={"method": exc.method}) from None
            raise ApiError("wrong_password", "There is something in here, but this password does not open it.", 422, details={"method": exc.method}) from None
        ms = round((time.perf_counter() - started) * 1000)
        if got is None:
            damaged = bool(facts.get("robust", {}).get("damaged"))
            message = "The JPEG-safe pattern is there, but too damaged to read." if damaged else \
                "Nothing readable was found with this password." if password else "Nothing readable was found. If a password was used, enter it: without it even the place stays hidden."
            raise ApiError("nothing_found", message, 422, details={"tried": facts["tried"], "damaged": damaged, "ms": ms})
        text = None
        if got["name"] is None:  # a file always carries its name, so this was typed text, unless another tool wrote it
            try:
                text = got["data"].decode("utf-8")
            except UnicodeDecodeError:
                text = None
        info = {"method": got["method"], "locked": got["sealed"], "kind": "text" if text is not None else "file", "name": got["name"] or ("message.txt" if text is not None else "hidden.bin"),
                "bytes": len(got["data"]), "ms": ms, "sound": sound}
        if got["method"] == "robust":
            info["robust"] = facts["robust"]
        return info, got["data"]

    def inspect(self, user, item_id, side, upload, upload_name):
        source, sound = self._source(user, item_id, side, upload, upload_name)
        if sound:
            raise ApiError("bad_request", "The detectors work on pictures. For a sound, try to read it back instead.", 400)
        checks = stego_detect.inspect(source)
        strong = [k for k in ("past", "reading", "pattern") if checks[k]["level"] == "found"]
        weak = [k for k in ("pairs", "rs", "sample") if checks[k]["level"] == "found"]
        unsure = any(c["level"] == "unsure" for c in checks.values())
        shares = [checks[k]["filled"] for k in ("rs", "sample", "past") if checks[k].get("filled") is not None]
        level = "found" if strong or len(weak) >= 2 else "unsure" if weak or unsure else "clear"
        estimate = None
        if checks["reading"].get("bytes"):  # it was read, so its size is known
            size = checks["reading"]["bytes"]
            estimate = {"bytes": size, "share": round(size * 8 / source.size, 6), "exact": True}
        elif shares and level == "found" and "pattern" not in strong:
            share = float(np.median(shares))
            estimate = {"bytes": int(share * source.size / 8), "share": round(share, 4), "exact": False}
        return {"width": int(source.shape[1]), "height": int(source.shape[0]), "level": level, "found_by": strong + weak, "checks": checks,
                "estimate": estimate, "where": stego_detect.where(source)}

    # ---------- survival ----------
    def trial(self, user, sample, upload, upload_name, text):
        """The same message hidden with all four methods, ready to be damaged."""
        picture = read_picture(upload, upload_name)[0] if upload else pictures.picture(sample)
        picture = np.array(pictures.fit(picture, TRIAL_SIDE))
        data = (text or "").encode("utf-8")
        if not 1 <= len(data) <= 300:
            raise ApiError("bad_request", "The survival test takes a message of 1 to 300 bytes.", 400)
        password = secrets.token_hex(8)
        made, methods = {}, []
        for method in METHODS:
            row = {"id": method, "name": METHODS[method]["name"], "room": stego_codec.room(picture.shape, method)}
            try:
                made[method] = stego_codec.hide(picture, method, data, password=None if method in ("row", "robust") else password)
                row["quality"] = quality(picture, made[method])
            except TooLong as exc:
                row["too_long"] = {"needed": exc.needed, "room": exc.room}
            methods.append(row)
        item = self._keep(user, {"kind": "trial", "made": made, "data": data, "password": password, "bytes": picture.nbytes * (1 + len(made)), "name": sample})
        return {"id": item["id"], "width": int(picture.shape[1]), "height": int(picture.shape[0]), "bytes": len(data), "methods": methods,
                "tests": [{"id": key, "name": name, "group": group} for key, (name, group, _) in TESTS.items()]}

    def survive(self, user, trial_id, test):
        """One kind of damage, done to all four pictures, and what can still be read."""
        from PIL import Image

        item = self.get(user, trial_id, ("trial",))
        if test not in TESTS:
            raise ApiError("bad_request", "Unknown test.", 400)
        name, group, damage = TESTS[test]
        results, preview, size = {}, None, None
        for method, picture in item["made"].items():
            started = time.perf_counter()
            damaged = damage(Image.fromarray(picture, "RGB"))
            pixels = np.array(damaged.convert("RGB"), dtype=np.uint8)
            if method == "robust" or preview is None:
                size = [damaged.width, damaged.height]
                buffer = io.BytesIO()
                damaged.resize((max(1, round(damaged.width * 220 / max(damaged.size))), max(1, round(damaged.height * 220 / max(damaged.size))))).save(buffer, "JPEG", quality=80)
                preview = base64.b64encode(buffer.getvalue()).decode("ascii")
            password = None if method in ("row", "robust") else item["password"]
            try:
                got, facts = stego_codec.find(pixels, password, only=method)
            except Locked:
                got, facts = None, {}
            row = {"read": got is not None and got["data"] == item["data"], "ms": round((time.perf_counter() - started) * 1000)}
            if method == "robust":
                row.update({k: v for k, v in facts.get("robust", {}).items() if k in ("corrected_bits_pct", "size_factor", "gain", "score")})
            elif pixels.shape == picture.shape:
                bits = np.unpackbits(np.frombuffer(stego_codec.MARKER + len(item["data"]).to_bytes(4, "big") + item["data"], dtype=np.uint8)).size if method == "row" else pixels.size
                row["bits_kept"] = round(float(np.mean((pixels.reshape(-1)[:bits] & 1) == (picture.reshape(-1)[:bits] & 1))), 3)
            results[method] = row
        return {"test": test, "name": name, "group": group, "size": size, "preview": preview, "results": results}
