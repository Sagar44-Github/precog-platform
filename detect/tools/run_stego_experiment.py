"""Offline steganography calibration experiment using GRAPH's LSB module.

Generates 200 reproducible synthetic PNG cover images, embeds pseudo-random
payloads at 10%, 25%, 50%, and 100% of each cover's capacity via
``graph.graph_channel.lsb.embed()``, evaluates DETECT's chi-square LSB
detector, and writes measured results to ``results/stego_report.json``.

Note: Cover images and payloads here are controlled synthetic data, distinct
from real-world network traffic or photographic datasets.
"""
from __future__ import annotations

import argparse
import io
import json
import math
import random
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageDraw

REPO_ROOT = Path(__file__).resolve().parents[2]
DETECT_DIR = REPO_ROOT / "detect"
GRAPH_DIR = REPO_ROOT / "graph"
DEFAULT_OUTPUT = REPO_ROOT / "results" / "stego_report.json"

for path in (str(DETECT_DIR), str(GRAPH_DIR)):
    if path not in sys.path:
        sys.path.insert(0, path)

from detect_events.stego import (  # noqa: E402
    DEFAULT_CHI_SQUARE_THRESHOLD,
    DEFAULT_MIN_PAIRS,
    _PREFIX_FRACTIONS,
    detect_lsb_chi_square,
)
from graph_channel import lsb  # noqa: E402

EMBEDDING_RATES = (0.10, 0.25, 0.50, 1.00)


def _generate_synthetic_cover(index: int, rng: random.Random, size: tuple[int, int] = (128, 128)) -> bytes:
    """Generate one deterministic synthetic PNG cover image (RGB or RGBA)."""
    width, height = size
    mode = "RGBA" if index % 5 == 0 else "RGB"
    img = Image.new(mode, size)

    # Smooth multi-frequency gradient + linear ramp, varied per image by seed.
    freq_x = rng.uniform(0.03, 0.14)
    freq_y = rng.uniform(0.03, 0.14)
    phase_r = rng.uniform(0.0, math.tau)
    phase_g = rng.uniform(0.0, math.tau)
    phase_b = rng.uniform(0.0, math.tau)
    base_r = rng.randint(40, 180)
    base_g = rng.randint(40, 180)
    base_b = rng.randint(40, 180)
    amp_r = rng.randint(25, 70)
    amp_g = rng.randint(25, 70)
    amp_b = rng.randint(25, 70)

    pixels = []
    for y in range(height):
        yn = y / max(1, height - 1)
        for x in range(width):
            xn = x / max(1, width - 1)
            r = int(max(0, min(255, base_r + amp_r * math.sin(x * freq_x + phase_r) + 35 * (xn - 0.5))))
            g = int(max(0, min(255, base_g + amp_g * math.cos(y * freq_y + phase_g) + 35 * (yn - 0.5))))
            b = int(max(0, min(255, base_b + amp_b * math.sin((x + y) * (freq_x + freq_y) * 0.5 + phase_b))))
            if mode == "RGBA":
                pixels.append((r, g, b, 255))
            else:
                pixels.append((r, g, b))
    img.putdata(pixels)

    # Overlay a few synthetic chart/UI-like geometric shapes for tonal diversity.
    draw = ImageDraw.Draw(img)
    for _ in range(rng.randint(2, 5)):
        x0 = rng.randint(0, width - 24)
        y0 = rng.randint(0, height - 24)
        x1 = rng.randint(x0 + 12, width - 1)
        y1 = rng.randint(y0 + 12, height - 1)
        color = (
            rng.randint(20, 235),
            rng.randint(20, 235),
            rng.randint(20, 235),
            255,
        ) if mode == "RGBA" else (
            rng.randint(20, 235),
            rng.randint(20, 235),
            rng.randint(20, 235),
        )
        if rng.random() < 0.5:
            draw.rectangle([x0, y0, x1, y1], fill=color)
        else:
            draw.ellipse([x0, y0, x1, y1], fill=color)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def run_experiment(
    num_images: int = 200,
    seed: int = 42,
    threshold: float = DEFAULT_CHI_SQUARE_THRESHOLD,
    image_size: tuple[int, int] = (128, 128),
) -> dict:
    """Run the offline LSB steganography experiment and return the report dict."""
    master_rng = random.Random(seed)
    covers: list[bytes] = []
    clean_scores: list[float] = []
    false_positives = 0

    for idx in range(num_images):
        cover_rng = random.Random(master_rng.randrange(1 << 30))
        cover_png = _generate_synthetic_cover(idx, cover_rng, size=image_size)
        if lsb.has_payload(cover_png):
            raise RuntimeError(f"Synthetic clean cover {idx} unexpectedly matched lsb.has_payload()")
        covers.append(cover_png)
        res = detect_lsb_chi_square(cover_png, threshold=threshold)
        clean_scores.append(res["score"])
        if res["suspicious"]:
            false_positives += 1

    rates_report = {}
    for rate in EMBEDDING_RATES:
        rate_key = f"{int(round(rate * 100))}%"
        detected = 0
        scores: list[float] = []
        payload_lengths: list[int] = []

        for idx, cover_png in enumerate(covers):
            cap = lsb.capacity(cover_png)
            payload_len = max(1, min(cap, round(cap * rate)))
            payload = master_rng.randbytes(payload_len)
            stego_png = lsb.embed(cover_png, payload)
            if idx == 0 and lsb.extract(stego_png) != payload:
                raise RuntimeError("GRAPH lsb.extract() round-trip check failed")
            res = detect_lsb_chi_square(stego_png, threshold=threshold)
            scores.append(res["score"])
            payload_lengths.append(payload_len)
            if res["suspicious"]:
                detected += 1

        rates_report[rate_key] = {
            "embedding_rate": rate,
            "stego_images": len(covers),
            "detected": detected,
            "detection_rate": round(detected / len(covers), 4),
            "mean_payload_bytes": round(statistics.mean(payload_lengths), 2),
            "mean_score": round(statistics.mean(scores), 6),
            "median_score": round(statistics.median(scores), 6),
        }

    fpr = round(false_positives / num_images, 4)
    return {
        "experiment": "offline_lsb_steganography_calibration",
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "data_origin": "synthetic_offline_experiment",
        "seed": seed,
        "image_size": list(image_size),
        "clean_images": num_images,
        "stego_images_per_rate": num_images,
        "total_samples_evaluated": num_images * (1 + len(EMBEDDING_RATES)),
        "false_positives": false_positives,
        "false_positive_rate": fpr,
        "clean_mean_score": round(statistics.mean(clean_scores), 6),
        "clean_median_score": round(statistics.median(clean_scores), 6),
        "embedding_rates": rates_report,
        "detection_rates": {k: v["detection_rate"] for k, v in rates_report.items()},
        "detector_config": {
            "detector": "detect_events.stego.detect_lsb_chi_square",
            "method": "Pairs-of-Values (PoV) chi-square over prefix windows of PNG RGB channels",
            "threshold": threshold,
            "min_pairs": DEFAULT_MIN_PAIRS,
            "prefix_fractions": list(_PREFIX_FRACTIONS),
            "lsb_embedder": "graph.graph_channel.lsb.embed",
        },
        "notes": (
            "Controlled offline experiment on synthetic gradient/geometric PNG cover images "
            "(80% RGB, 20% RGBA) with pseudo-random byte payloads embedded sequentially via "
            "GRAPH's graph.graph_channel.lsb.embed(). Results reflect synthetic lab covers "
            "rather than real-world photographic images or live network traffic; chi-square "
            "PoV statistics are heuristic triage indicators and not proof of steganography."
        ),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--num-images", type=int, default=200)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--threshold", type=float, default=DEFAULT_CHI_SQUARE_THRESHOLD)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args(argv)

    report = run_experiment(
        num_images=args.num_images,
        seed=args.seed,
        threshold=args.threshold,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote steganography report to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
