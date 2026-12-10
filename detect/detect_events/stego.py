"""Heuristic steganography and payload-entropy indicators for DETECT.

The functions here provide statistical indicators (chi-square Pairs-of-Values LSB
analysis and Shannon byte entropy). They are heuristic triage signals rather than
cryptographic or forensic proof of steganography or exfiltration.
"""
from __future__ import annotations

import io
import math
from collections import Counter
from pathlib import Path
from typing import Any, Union

from PIL import Image, UnidentifiedImageError

InputData = Union[bytes, bytearray, memoryview, str, Path]

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MAX_PIXELS = 16_000_000
DEFAULT_CHI_SQUARE_THRESHOLD = 0.5
DEFAULT_MIN_PAIRS = 4
_PREFIX_FRACTIONS = (0.10, 0.25, 0.50, 1.0)


def _chi2_sf(chi_square: float, df: int) -> float:
    """Upper-tail survival function P(X >= chi_square) for a chi-square(df) distribution."""
    if df <= 0:
        return 0.0
    if chi_square <= 0.0:
        return 1.0
    a = 0.5 * df
    x = 0.5 * chi_square
    if x < a + 1.0:
        # Series representation of lower incomplete gamma P(a, x), then Q = 1 - P.
        ap = a
        term = 1.0 / a
        total = term
        for _ in range(500):
            ap += 1.0
            term *= x / ap
            total += term
            if abs(term) <= abs(total) * 1e-14:
                break
        log_prefactor = -x + a * math.log(x) - math.lgamma(a)
        if log_prefactor < -745.0:
            p_lower = 0.0
        else:
            p_lower = total * math.exp(log_prefactor)
        return max(0.0, min(1.0, 1.0 - p_lower))

    # Continued-fraction representation (modified Lentz method) for Q(a, x).
    tiny = 1e-300
    b = x + 1.0 - a
    c = 1.0 / tiny
    d = 1.0 / b if abs(b) > tiny else 1.0 / tiny
    h = d
    for i in range(1, 500):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < tiny:
            d = tiny
        c = b + an / c
        if abs(c) < tiny:
            c = tiny
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-14:
            break
    log_prefactor = -x + a * math.log(x) - math.lgamma(a)
    if log_prefactor < -745.0:
        return 0.0
    return max(0.0, min(1.0, math.exp(log_prefactor) * h))


def _rgb_carrier_bytes(img: Image.Image) -> bytes:
    """Return R, G, B channel bytes in row-major order (alpha channel excluded)."""
    has_alpha = img.mode in ("RGBA", "LA", "PA") or (img.mode == "P" and "transparency" in img.info)
    converted = img.convert("RGBA" if has_alpha else "RGB")
    raw = converted.tobytes()
    if not has_alpha:
        return raw
    # Strip every 4th byte (alpha channel) so R, G, B bytes remain contiguous.
    out = bytearray((len(raw) // 4) * 3)
    out[0::3] = raw[0::4]
    out[1::3] = raw[1::4]
    out[2::3] = raw[2::4]
    return bytes(out)


def _load_png_rgb_bytes(raw: bytes) -> tuple[bytes, str]:
    try:
        img = Image.open(io.BytesIO(raw))
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return b"", "invalid"
    if img.format != "PNG":
        return b"", "invalid"
    width, height = img.size
    if width < 1 or height < 1 or width * height > MAX_PIXELS:
        return b"", "invalid"
    try:
        img.load()
    except (OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        return b"", "invalid"
    return _rgb_carrier_bytes(img), "png"


def _extract_lsb_input(data: InputData) -> tuple[bytes, str]:
    if isinstance(data, (bytes, bytearray, memoryview)):
        raw = bytes(data)
        if not raw:
            return b"", "empty"
        if raw.startswith(PNG_MAGIC):
            return _load_png_rgb_bytes(raw)
        return raw, "bytes"
    if isinstance(data, (str, Path)):
        text = str(data).strip()
        if not text:
            return b"", "empty"
        path = Path(data)
        if not path.is_file():
            return b"", "invalid"
        try:
            raw = path.read_bytes()
        except OSError:
            return b"", "invalid"
        if not raw:
            return b"", "empty"
        return _load_png_rgb_bytes(raw)
    return b"", "invalid"


def _pov_chi_square(sample: bytes, min_pairs: int) -> tuple[float, float, int]:
    """Compute Pairs-of-Values chi-square statistic, p-value, and degrees of freedom."""
    if len(sample) < 2:
        return 0.0, 0.0, 0
    counts = [0] * 256
    for byte in sample:
        counts[byte] += 1
    chi2 = 0.0
    active_pairs = 0
    for k in range(128):
        even_count = counts[2 * k]
        odd_count = counts[2 * k + 1]
        pair_total = even_count + odd_count
        if pair_total > 0:
            active_pairs += 1
            diff = even_count - odd_count
            chi2 += (diff * diff) / (2.0 * pair_total)
    if active_pairs < min_pairs:
        return chi2, 0.0, max(0, active_pairs - 1)
    df = active_pairs - 1
    return chi2, _chi2_sf(chi2, df), df


def detect_lsb_chi_square(
    data: InputData,
    threshold: float = DEFAULT_CHI_SQUARE_THRESHOLD,
    min_pairs: int = DEFAULT_MIN_PAIRS,
) -> dict[str, Any]:
    """Analyse PNG image or byte-payload data for Pairs-of-Values LSB equalization.

    This is a statistical heuristic indicator, not proof of steganography.
    Supports PNG bytes, raw byte payloads, or paths to PNG files. Empty or
    unreadable inputs safely return a non-suspicious zero-score result.
    """
    sample, input_kind = _extract_lsb_input(data)
    if not sample:
        return {
            "suspicious": False,
            "score": 0.0,
            "chi_square": 0.0,
            "p_value": 0.0,
            "degrees_of_freedom": 0,
            "sample_size": 0,
            "input_kind": input_kind,
            "threshold": float(threshold),
        }

    # Evaluate prefix windows (10%, 25%, 50%, 100%) so partial sequential LSB
    # payloads are not diluted by an unmodified image tail.
    window_sizes = []
    for fraction in _PREFIX_FRACTIONS:
        size = int(len(sample) * fraction)
        if size >= 64 and size not in window_sizes:
            window_sizes.append(size)
    if not window_sizes:
        window_sizes = [len(sample)]

    best_p = -1.0
    best_chi2 = 0.0
    best_df = 0
    best_size = len(sample)
    for size in window_sizes:
        chi2, p_val, df = _pov_chi_square(sample[:size], min_pairs=min_pairs)
        if p_val > best_p:
            best_p = p_val
            best_chi2 = chi2
            best_df = df
            best_size = size

    score = round(max(0.0, min(1.0, best_p if best_p >= 0.0 else 0.0)), 6)
    return {
        "suspicious": score >= threshold,
        "score": score,
        "chi_square": round(best_chi2, 4),
        "p_value": score,
        "degrees_of_freedom": best_df,
        "sample_size": best_size,
        "input_kind": input_kind,
        "threshold": float(threshold),
    }


def shannon_entropy(data: InputData) -> float:
    """Calculate Shannon entropy (bits per byte, 0.0 to 8.0) for bytes or a file path.

    Returns 0.0 safely for empty, missing, or invalid inputs.
    """
    raw: bytes
    if isinstance(data, (bytes, bytearray, memoryview)):
        raw = bytes(data)
    elif isinstance(data, (str, Path)):
        text = str(data).strip()
        if not text:
            return 0.0
        path = Path(data)
        if not path.is_file():
            return 0.0
        try:
            raw = path.read_bytes()
        except OSError:
            return 0.0
    else:
        return 0.0

    total = len(raw)
    if total == 0:
        return 0.0
    counts = Counter(raw)
    entropy = -sum((count / total) * math.log2(count / total) for count in counts.values())
    return round(max(0.0, min(8.0, entropy)), 4)
