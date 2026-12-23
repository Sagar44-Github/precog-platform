"""Stego Lab: runs the REAL LSB method (graph/graph_channel/lsb.py) and DETECT's chi-square detector
(detect/detect_events/stego.py) on deterministic cover images, then measures what changed.

Two embedding modes:
    plain   payload = UTF-8 message, embedded with lsb.embed (MAGIC "PCL1" | length | payload, R/G/B LSBs, row-major)
    sealed  payload = nonce(12) || AES-256-GCM(key, message), key = HKDF-SHA256(passphrase, salt="precog-stego-v1"),
            then embedded with lsb.embed. lsb.py itself has no key; "sealed" is the lab's encrypt-then-embed mode,
            so a wrong passphrase extracts the bytes but fails authentication.

Metrics: MSE, PSNR, SSIM (Wang et al. 2004, Gaussian window sigma=1.5 on luma, K1=0.01, K2=0.03), changed-pixel mask,
per-plane bit statistics, per-channel histograms, chi-square Pairs-of-Values p-value (DETECT), capacity.
"""
from __future__ import annotations

import base64
import hashlib
import io
import math
import secrets
import threading
import time
from collections import OrderedDict

import numpy as np

from ..errors import ApiError

COVERS = ("terrain", "city", "gradient", "noise")
SIZES = (64, 96, 128, 160, 192)
MAX_UPLOAD_PIXELS = 256 * 256
MAX_UPLOAD_BYTES = 512 * 1024
MAX_MESSAGE_BYTES = 24 * 1024
SEAL_SALT = b"precog-stego-v1"
SEAL_AAD = b"precog-stego"
MAX_ITEMS_PER_USER = 16


def _lsb():
    from graph_channel import lsb  # put on sys.path by the add-on loader

    return lsb


def _detect():
    from detect_events import stego

    return stego


def _ms(start):
    return round((time.perf_counter() - start) * 1000.0, 3)


# ---------- deterministic cover images ----------
def _value_noise(rng, size, octaves=5):
    out = np.zeros((size, size), dtype=np.float64)
    amplitude, total = 1.0, 0.0
    for octave in range(octaves):
        cells = 2 ** (octave + 2)
        grid = rng.random((cells + 1, cells + 1))
        coords = np.linspace(0, cells, size, endpoint=False)
        i = coords.astype(int)
        f = coords - i
        f = f * f * (3 - 2 * f)  # smoothstep
        a = grid[np.ix_(i, i)]
        b = grid[np.ix_(i, i + 1)]
        c = grid[np.ix_(i + 1, i)]
        d = grid[np.ix_(i + 1, i + 1)]
        fx, fy = f[None, :], f[:, None]
        layer = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy
        out += amplitude * layer
        total += amplitude
        amplitude *= 0.5
    return out / total


def generate_cover(kind, size, seed=7):
    """Deterministic RGB uint8 cover image (same kind/size/seed -> same pixels)."""
    if kind not in COVERS:
        raise ApiError("bad_request", "'cover' must be one of %s." % ", ".join(COVERS), 400)
    if size not in SIZES:
        raise ApiError("bad_request", "'size' must be one of %s." % ", ".join(map(str, SIZES)), 400)
    return paint_cover(kind, size, seed)


def paint_cover(kind, size, seed=7):
    """The pixels of a computed cover, at any size."""
    rng = np.random.default_rng(seed + COVERS.index(kind) * 1000 + size)
    y, x = np.mgrid[0:size, 0:size] / max(size - 1, 1)
    if kind == "terrain":
        h = _value_noise(rng, size)
        water = h < 0.42
        r = np.where(water, 20 + 40 * h, 70 + 120 * h)
        g = np.where(water, 60 + 80 * h, 90 + 110 * h)
        b = np.where(water, 120 + 100 * h, 40 + 60 * h)
        snow = h > 0.72
        r, g, b = np.where(snow, 225, r), np.where(snow, 228, g), np.where(snow, 235, b)
        img = np.stack([r, g, b], -1) + rng.normal(0, 2.0, (size, size, 3))
    elif kind == "city":
        sky = np.stack([10 + 30 * y, 14 + 26 * y, 40 + 50 * y], -1)
        img = sky.copy()
        col = 0
        while col < size:
            width = int(rng.integers(max(3, size // 24), max(5, size // 9)))
            height = int(rng.integers(size // 5, int(size * 0.85)))
            shade = rng.integers(18, 40)
            img[size - height:, col:col + width] = [shade, shade + 4, shade + 14]
            for wy in range(size - height + 2, size - 2, 4):
                for wx in range(col + 1, min(col + width - 1, size), 3):
                    if rng.random() < 0.35:
                        img[wy:wy + 2, wx:wx + 1] = [230, 200 + rng.integers(0, 40), 120]
            col += width + int(rng.integers(0, 3))
        img += rng.normal(0, 1.5, img.shape)
    elif kind == "gradient":
        img = np.stack([255 * x, 255 * (1 - y) * 0.8 + 30, 180 * (x * y) + 40], -1)
    else:  # noise
        img = rng.integers(0, 256, (size, size, 3)).astype(np.float64)
    return np.clip(np.rint(img), 0, 255).astype(np.uint8)


def to_png(array):
    from PIL import Image

    buffer = io.BytesIO()
    Image.fromarray(array, "RGB").save(buffer, format="PNG", optimize=False)
    return buffer.getvalue()


def from_png(data):
    from PIL import Image

    img = Image.open(io.BytesIO(data))
    img.load()
    return np.asarray(img.convert("RGB"), dtype=np.uint8)


def _b64(data):
    return base64.b64encode(data).decode("ascii")


# ---------- metrics ----------
def mse(a, b):
    return float(np.mean((a.astype(np.float64) - b.astype(np.float64)) ** 2))


def psnr(a, b):
    m = mse(a, b)
    return float("inf") if m == 0 else 10.0 * math.log10(255.0 ** 2 / m)


def _luma(img):
    img = img.astype(np.float64)
    return 0.299 * img[..., 0] + 0.587 * img[..., 1] + 0.114 * img[..., 2]


def ssim(a, b):
    """Mean SSIM on luma with an 11x11 Gaussian window (sigma 1.5), L=255, K1=0.01, K2=0.03."""
    from scipy.ndimage import gaussian_filter

    x, y = _luma(a), _luma(b)
    c1, c2 = (0.01 * 255) ** 2, (0.03 * 255) ** 2
    blur = lambda v: gaussian_filter(v, sigma=1.5, truncate=3.5)  # noqa: E731  (radius 5 -> 11x11)
    mu_x, mu_y = blur(x), blur(y)
    sxx = blur(x * x) - mu_x ** 2
    syy = blur(y * y) - mu_y ** 2
    sxy = blur(x * y) - mu_x * mu_y
    num = (2 * mu_x * mu_y + c1) * (2 * sxy + c2)
    den = (mu_x ** 2 + mu_y ** 2 + c1) * (sxx + syy + c2)
    return float(np.mean(num / den))


def bit_planes(cover, stego):
    out = []
    for plane in range(8):
        cb = (cover >> plane) & 1
        sb = (stego >> plane) & 1
        out.append({"plane": plane,
                    "cover_ones": [round(float(cb[..., c].mean()), 5) for c in range(3)],
                    "stego_ones": [round(float(sb[..., c].mean()), 5) for c in range(3)],
                    "changed_bits": int(np.count_nonzero(cb != sb))})
    return out


def histograms(img):
    return [np.bincount(img[..., c].ravel(), minlength=256).astype(int).tolist() for c in range(3)]


def _plane_png(img, plane):
    bits = ((img >> plane) & 1) * 255
    return to_png(bits.astype(np.uint8))


def _seal_key(passphrase):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    return HKDF(algorithm=hashes.SHA256(), length=32, salt=SEAL_SALT, info=b"precog-stego-seal").derive(passphrase.encode("utf-8"))


class StegoLab:
    def __init__(self):
        self._lock = threading.Lock()
        self._items = {}
        self.results = {}

    def _store(self, user, item):
        with self._lock:
            bucket = self._items.setdefault(user, OrderedDict())
            bucket[item["stego_id"]] = item
            while len(bucket) > MAX_ITEMS_PER_USER:
                bucket.popitem(last=False)

    def _get(self, user, stego_id):
        if not isinstance(stego_id, str) or not stego_id:
            raise ApiError("bad_request", "'stego_id' must be an id returned by /lab/stego/embed.", 400)
        with self._lock:
            item = self._items.get(user, {}).get(stego_id)
        if item is None:
            raise ApiError("not_found", "No stego image %s for this user (images are kept in memory)." % stego_id, 404)
        return item

    def _record(self, user, row):
        with self._lock:
            bucket = self.results.setdefault(user, {"embeds": [], "sweeps": []})
            bucket["embeds"].append(row)
            del bucket["embeds"][:-100]

    def note(self, user, embed=None, sweep=None):
        """Keeps numbers measured by the Stego Lab page, so that /results lists them with the ones measured here."""
        if embed:
            self._record(user, embed)
        if sweep:
            with self._lock:
                bucket = self.results.setdefault(user, {"embeds": [], "sweeps": []})
                bucket["sweeps"].append(sweep)
                del bucket["sweeps"][:-5]

    # ---------- covers ----------
    def cover(self, kind, size, seed=7):
        array = generate_cover(kind, size, seed)
        png = to_png(array)
        lsb = _lsb()
        return {"cover": kind, "size": size, "seed": seed, "png": _b64(png), "capacity_bytes": lsb.capacity(png),
                "chi_square": _detect().detect_lsb_chi_square(png)}

    def _cover_from_request(self, data, upload=None):
        if upload is not None:
            if len(upload) > MAX_UPLOAD_BYTES:
                raise ApiError("too_large", "Cover uploads are limited to %d KB." % (MAX_UPLOAD_BYTES // 1024), 413)
            lsb = _lsb()
            try:
                array = from_png(upload) if upload[:8] == b"\x89PNG\r\n\x1a\n" else None
            except Exception:
                array = None
            if array is None:
                raise ApiError("invalid_image", "Upload a PNG image (lossy formats destroy LSB data).", 400)
            if array.shape[0] * array.shape[1] > MAX_UPLOAD_PIXELS:
                raise ApiError("too_large", "Cover images are limited to 256 x 256 pixels in the lab.", 413)
            return array, {"cover": "upload", "size": [int(array.shape[1]), int(array.shape[0])], "seed": None}
        kind = data.get("cover", "terrain")
        size = data.get("size", 128)
        seed = data.get("seed", 7)
        if isinstance(size, bool) or not isinstance(size, int):
            raise ApiError("bad_request", "'size' must be a whole number.", 400)
        if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= 2 ** 31:
            raise ApiError("bad_request", "'seed' must be a whole number between 0 and 2^31.", 400)
        return generate_cover(kind, size, seed), {"cover": kind, "size": size, "seed": seed}

    # ---------- embed ----------
    def embed(self, user, data, upload=None):
        lsb = _lsb()
        detect = _detect()
        message = data.get("message")
        mode = data.get("mode", "plain")
        if not isinstance(message, str) or not message:
            raise ApiError("bad_request", "'message' must be non-empty text.", 400)
        if len(message.encode("utf-8")) > MAX_MESSAGE_BYTES:
            raise ApiError("too_large", "'message' is limited to %d bytes." % MAX_MESSAGE_BYTES, 413)
        if mode not in ("plain", "sealed"):
            raise ApiError("bad_request", "'mode' must be 'plain' or 'sealed'.", 400)
        passphrase = data.get("passphrase")
        if mode == "sealed" and (not isinstance(passphrase, str) or not 4 <= len(passphrase) <= 128):
            raise ApiError("bad_request", "Sealed mode needs a 'passphrase' of 4-128 characters.", 400)
        cover_array, meta = self._cover_from_request(data, upload)
        cover_png = to_png(cover_array)
        timings = {}
        t = time.perf_counter()
        if mode == "sealed":
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM

            nonce = hashlib.sha256(("%s|%s" % (passphrase, message)).encode()).digest()[:12] if data.get("deterministic") else secrets.token_bytes(12)
            payload = nonce + AESGCM(_seal_key(passphrase)).encrypt(nonce, message.encode("utf-8"), SEAL_AAD)
        else:
            payload = message.encode("utf-8")
        timings["seal"] = _ms(t)
        capacity = lsb.capacity(cover_png)
        t = time.perf_counter()
        try:
            stego_png = lsb.embed(cover_png, payload)
        except lsb.CapacityError as exc:
            needed_bits = (lsb.HEADER_LEN + len(payload)) * 8
            raise ApiError("over_capacity", str(exc), 422, details={
                "payload_bytes": len(payload), "capacity_bytes": capacity, "header_bytes": lsb.HEADER_LEN,
                "bits_needed": needed_bits, "bits_available": int(cover_array.size), "overflow_bytes": len(payload) - capacity,
                "trace": ["payload = %d bytes (+%d header)" % (len(payload), lsb.HEADER_LEN),
                          "carrier = %d x %d px x 3 channels x 1 bit = %d bits" % (cover_array.shape[1], cover_array.shape[0], cover_array.size),
                          "%d bits needed > %d bits available -> CapacityError" % (needed_bits, cover_array.size)]}) from None
        timings["embed"] = _ms(t)
        stego_array = from_png(stego_png)
        t = time.perf_counter()
        changed = np.any(cover_array != stego_array, axis=-1)
        diff = np.abs(cover_array.astype(np.int16) - stego_array.astype(np.int16))
        m = mse(cover_array, stego_array)
        p = psnr(cover_array, stego_array)
        s = ssim(cover_array, stego_array)
        timings["metrics"] = _ms(t)
        t = time.perf_counter()
        chi_cover = detect.detect_lsb_chi_square(cover_png)
        chi_stego = detect.detect_lsb_chi_square(stego_png)
        timings["detect"] = _ms(t)
        mask = (changed * 255).astype(np.uint8)
        mask_rgb = np.stack([mask, (mask * 0.25).astype(np.uint8), (mask * 0.85).astype(np.uint8)], -1)
        stego_id = "sg-" + secrets.token_hex(6)
        used = lsb.HEADER_LEN + len(payload)
        result = {
            "stego_id": stego_id, "simulation": True, "mode": mode,
            "method": "LSB-1 sequential, R/G/B channels, row-major (graph/graph_channel/lsb.py)",
            "cover": meta, "width": int(cover_array.shape[1]), "height": int(cover_array.shape[0]),
            "cover_png": _b64(cover_png), "stego_png": _b64(stego_png), "mask_png": _b64(to_png(mask_rgb)),
            "lsb_plane_png": {"cover": _b64(_plane_png(cover_array, 0)), "stego": _b64(_plane_png(stego_array, 0))},
            "payload_bytes": len(payload), "message_bytes": len(message.encode("utf-8")), "header": lsb.MAGIC.decode() + " + 4-byte length",
            "capacity": {"bytes": capacity, "used_bytes": used, "utilisation": round(used / (capacity + lsb.HEADER_LEN), 5),
                         "bits_total": int(cover_array.size), "bits_used": used * 8},
            "metrics": {"mse": round(m, 6), "psnr_db": round(p, 4) if math.isfinite(p) else None, "ssim": round(s, 6),
                        "changed_pixels": int(changed.sum()), "changed_pixels_pct": round(100.0 * float(changed.mean()), 4),
                        "changed_samples": int(np.count_nonzero(diff)), "max_abs_diff": int(diff.max())},
            "bit_planes": bit_planes(cover_array, stego_array),
            "histograms": {"cover": histograms(cover_array), "stego": histograms(stego_array)},
            "detection": {"cover": chi_cover, "stego": chi_stego, "detector": "Pairs-of-Values chi-square (detect/detect_events/stego.py)",
                          "payload_entropy": detect.shannon_entropy(payload)},
            "timing_ms": timings,
            "equations": [
                {"id": "mse", "title": "Mean squared error",
                 "symbolic": r"\mathrm{MSE} = \frac{1}{mnc}\sum_{i,j,k}\big(I_{ijk} - K_{ijk}\big)^2",
                 "numeric": r"\mathrm{MSE} = \frac{%d}{%d \cdot %d \cdot 3} = %.6f" % (int(np.sum(diff.astype(np.int64) ** 2)), cover_array.shape[0], cover_array.shape[1], m)},
                {"id": "psnr", "title": "Peak signal-to-noise ratio",
                 "symbolic": r"\mathrm{PSNR} = 10\log_{10}\frac{MAX_I^2}{\mathrm{MSE}}",
                 "numeric": (r"\mathrm{PSNR} = 10\log_{10}\frac{255^2}{%.6f} = %.3f\ \mathrm{dB}" % (m, p)) if math.isfinite(p) else r"\mathrm{MSE}=0 \Rightarrow \mathrm{PSNR}=\infty"},
                {"id": "ssim", "title": "Structural similarity",
                 "symbolic": r"\mathrm{SSIM}(x,y) = \frac{(2\mu_x\mu_y + C_1)(2\sigma_{xy} + C_2)}{(\mu_x^2 + \mu_y^2 + C_1)(\sigma_x^2 + \sigma_y^2 + C_2)}",
                 "numeric": r"\overline{\mathrm{SSIM}} = %.6f,\ C_1 = (0.01\cdot255)^2,\ C_2 = (0.03\cdot255)^2" % s},
                {"id": "lsb", "title": "LSB substitution",
                 "symbolic": r"K_{ijk} = (I_{ijk} \wedge \mathtt{0xFE}) \vee b_t",
                 "numeric": r"%d\ \text{bits written},\ %d\ \text{samples changed}\ (\approx 50\%%\ \text{expected})" % (used * 8, int(np.count_nonzero(diff)))},
                {"id": "chi", "title": "Pairs-of-Values chi-square",
                 "symbolic": r"\chi^2 = \sum_{k}\frac{(n_{2k} - n_{2k+1})^2}{2(n_{2k}+n_{2k+1})},\quad p = 1 - F_{\chi^2_{d}}(\chi^2)",
                 "numeric": r"\chi^2_{stego} = %.3f,\ d = %d,\ p = %.4f" % (chi_stego["chi_square"], chi_stego["degrees_of_freedom"], chi_stego["p_value"])},
            ],
        }
        self._store(user, {"stego_id": stego_id, "png": stego_png, "cover_png": cover_png, "mode": mode,
                           "message": message, "passphrase": passphrase, "meta": meta})
        self._record(user, {"stego_id": stego_id, "mode": mode, "cover": meta["cover"], "size": meta["size"],
                            "payload_bytes": len(payload), "capacity_bytes": capacity, "psnr_db": result["metrics"]["psnr_db"],
                            "ssim": result["metrics"]["ssim"], "mse": result["metrics"]["mse"],
                            "chi_p_cover": chi_cover["p_value"], "chi_p_stego": chi_stego["p_value"],
                            "suspicious": chi_stego["suspicious"], "changed_pixels_pct": result["metrics"]["changed_pixels_pct"]})
        return result

    # ---------- extract ----------
    def extract(self, user, data, upload=None):
        lsb = _lsb()
        if upload is not None:
            png, source = upload, "upload"
            item = None
        else:
            item = self._get(user, data.get("stego_id"))
            png, source = item["png"], item["stego_id"]
        mode = data.get("mode") or (item["mode"] if item else "plain")
        if mode not in ("plain", "sealed"):
            raise ApiError("bad_request", "'mode' must be 'plain' or 'sealed'.", 400)
        steps = []
        t = time.perf_counter()
        try:
            array = from_png(png)
        except Exception:
            raise ApiError("invalid_image", "The image could not be read as PNG.", 400) from None
        flat = array.reshape(-1)
        header_bits = (flat[: lsb.HEADER_LEN * 8] & 1).tolist()
        header = bytes(int("".join(map(str, header_bits[i:i + 8])), 2) for i in range(0, len(header_bits), 8))
        steps.append({"step": "read header bits", "bits": "".join(map(str, header_bits[:64])), "bytes": header.hex()})
        steps.append({"step": "magic", "expected": lsb.MAGIC.hex(), "found": header[:4].hex(), "ok": header[:4] == lsb.MAGIC})
        length = int.from_bytes(header[4:8], "big")
        steps.append({"step": "length", "value": length, "capacity": max(0, flat.size // 8 - lsb.HEADER_LEN),
                      "ok": length <= max(0, flat.size // 8 - lsb.HEADER_LEN)})
        try:
            payload = lsb.extract(png)
        except lsb.LsbError as exc:
            steps.append({"step": "extract", "ok": False, "error": "%s: %s" % (type(exc).__name__, exc)})
            return {"source": source, "ok": False, "stage": "extract", "error": "%s: %s" % (type(exc).__name__, exc),
                    "steps": steps, "timing_ms": {"extract": _ms(t)}}
        steps.append({"step": "extract", "ok": True, "payload_bytes": len(payload), "payload_prefix": payload[:32].hex()})
        if mode == "plain":
            text = payload.decode("utf-8", "replace")
            return {"source": source, "ok": True, "mode": mode, "message": text, "payload_bytes": len(payload),
                    "matches_original": (item is not None and text == item["message"]), "steps": steps,
                    "timing_ms": {"extract": _ms(t)}}
        passphrase = data.get("passphrase")
        if not isinstance(passphrase, str) or not passphrase:
            raise ApiError("bad_request", "Sealed extraction needs a 'passphrase'.", 400)
        from cryptography.exceptions import InvalidTag
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM

        nonce, sealed = payload[:12], payload[12:]
        steps.append({"step": "split", "nonce": nonce.hex(), "ciphertext_bytes": len(sealed)})
        key = _seal_key(passphrase)
        steps.append({"step": "derive key", "key_fingerprint": hashlib.sha256(key).hexdigest()[:16]})
        try:
            message = AESGCM(key).decrypt(nonce, sealed, SEAL_AAD).decode("utf-8", "replace")
        except InvalidTag:
            steps.append({"step": "authenticate", "ok": False, "error": "InvalidTag: wrong passphrase or modified image"})
            return {"source": source, "ok": False, "stage": "authenticate", "mode": mode,
                    "error": "InvalidTag: the hidden bytes were found, but they do not authenticate under this passphrase.",
                    "steps": steps, "timing_ms": {"extract": _ms(t)}}
        steps.append({"step": "authenticate", "ok": True})
        return {"source": source, "ok": True, "mode": mode, "message": message, "payload_bytes": len(payload),
                "matches_original": (item is not None and message == item["message"]), "steps": steps,
                "timing_ms": {"extract": _ms(t)}}

    # ---------- sweep ----------
    def sweep(self, user, data):
        lsb = _lsb()
        detect = _detect()
        steps = data.get("steps", 10)
        if isinstance(steps, bool) or not isinstance(steps, int) or not 3 <= steps <= 24:
            raise ApiError("bad_request", "'steps' must be between 3 and 24.", 400)
        cover_array, meta = self._cover_from_request(data)
        cover_png = to_png(cover_array)
        capacity = lsb.capacity(cover_png)
        rng = np.random.default_rng(meta.get("seed") or 0)
        rows = []
        t0 = time.perf_counter()
        for i in range(steps + 1):
            length = int(round(capacity * i / steps))
            payload = rng.integers(0, 256, length, dtype=np.uint8).tobytes()
            stego_png = lsb.embed(cover_png, payload) if length else cover_png
            stego = from_png(stego_png)
            m = mse(cover_array, stego)
            p = psnr(cover_array, stego)
            chi = detect.detect_lsb_chi_square(stego_png)
            rows.append({"payload_bytes": length, "utilisation": round(length / capacity, 4) if capacity else 0,
                         "mse": round(m, 6), "psnr_db": round(p, 4) if math.isfinite(p) else None,
                         "ssim": round(ssim(cover_array, stego), 6), "chi_p": chi["p_value"], "suspicious": chi["suspicious"],
                         "changed_pixels_pct": round(100.0 * float(np.any(cover_array != stego, axis=-1).mean()), 4)})
        result = {"cover": meta, "capacity_bytes": capacity, "rows": rows, "timing_ms": _ms(t0),
                  "payload": "seeded random bytes (models an encrypted payload)"}
        with self._lock:
            bucket = self.results.setdefault(user, {"embeds": [], "sweeps": []})
            bucket["sweeps"].append(result)
            del bucket["sweeps"][:-5]
        return result
