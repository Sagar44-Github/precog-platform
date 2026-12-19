"""E6: LSB steganography, chi-square detection and honeytoken survival, on the repository modules.

Modules (unchanged): graph/graph_channel/lsb.py (embed/capacity), graph/graph_channel/honeytoken.py (HMAC tag, trace),
detect/detect_events/stego.py (detect_lsb_chi_square, threshold 0.5 on the PoV p-value),
lead-core/backend/addons/lab/stego_lab.py (mse, psnr, ssim, generate_cover).

Part A - detection and image quality over four cover classes (128x128 unless stated):
  lab-terrain, lab-city : stego_lab.generate_cover(kind, 128, seed) value-noise / skyline textures, 100 seeds each
  screenshot            : 128x128 crops of committed UI screenshots (docs/audit/**/*.png), 100 crops, seeded
  photo                 : 128x128 tiles of one photograph (matplotlib sample grace_hopper.jpg, decoded), 20 tiles
For each cover: clean detection, then a random payload of 10/25/50/100 % of lsb.capacity embedded with lsb.embed;
record suspicious, p-value score, MSE, PSNR, SSIM. AUC per rate = P(score_stego > score_clean) (Mann-Whitney).
(The synthetic-gradient experiment of detect/tools/run_stego_experiment.py is re-run separately.)

Part B - honeytoken survival: 50 sessions; tag embedded in the decoy cover (honeytoken.cover_image, 96x64).
Byte-exact copy, lossless PNG re-save (Pillow, optimize on/off), JPEG at quality 100/95/90/75/50 (then decoded and
re-saved as PNG, since trace() refuses non-PNG input), and the JPEG bytes themselves. Report trace success and the
bit error rate of the embedded tag bits.

Run:  .venv\\Scripts\\python.exe scripts\\paper\\e6_stego.py
Writes results/paper/e6_stego.json and results/paper/e6_stego_rates.csv
"""
import csv
import io
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from common import RESULTS, ROOT, environment, mean_sd, write_json

from detect_events.stego import detect_lsb_chi_square  # noqa: E402
from graph_channel import honeytoken, lsb  # noqa: E402
from addons.lab.stego_lab import from_png, generate_cover, mse, psnr, ssim, to_png  # noqa: E402

SEED = 7
RATES = (0.10, 0.25, 0.50, 1.00)
JPEG_QUALITIES = (100, 95, 90, 75, 50)
PHOTO = ROOT / "detect" / "offline_model" / ".venv" / "Lib" / "site-packages" / "matplotlib" / "mpl-data" / "sample_data" / "grace_hopper.jpg"


def covers(rng):
    out = {"lab-terrain": [to_png(generate_cover("terrain", 128, seed=s)) for s in range(100)],
           "lab-city": [to_png(generate_cover("city", 128, seed=s)) for s in range(100)]}
    shots = sorted(p for p in (ROOT / "docs" / "audit").rglob("*.png"))
    picks, crops = rng.sample(shots, min(400, len(shots))), []
    for path in picks:
        with Image.open(path) as im:
            im = im.convert("RGB")
            if im.width < 128 or im.height < 128:
                continue
            x, y = rng.randrange(im.width - 127), rng.randrange(im.height - 127)
            crops.append(to_png(np.asarray(im.crop((x, y, x + 128, y + 128)), dtype=np.uint8)))
        if len(crops) == 100:
            break
    out["screenshot"] = crops
    if PHOTO.is_file():
        with Image.open(PHOTO) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
        tiles = []
        for ty in range(0, arr.shape[0] - 127, 96):
            for tx in range(0, arr.shape[1] - 127, 96):
                tiles.append(to_png(np.ascontiguousarray(arr[ty:ty + 128, tx:tx + 128])))
        out["photo"] = tiles[:20]
    return out


def auc(pos, neg):
    wins = 0.0
    for p in pos:
        for n in neg:
            wins += 1.0 if p > n else (0.5 if p == n else 0.0)
    return wins / (len(pos) * len(neg))


def part_a(rng):
    result, rows = {}, []
    for name, items in covers(rng).items():
        clean_scores, clean_flags = [], []
        per_rate = {r: {"flags": [], "scores": [], "mse": [], "psnr": [], "ssim": [], "payload": []} for r in RATES}
        for png in items:
            det = detect_lsb_chi_square(png)
            clean_scores.append(det["score"])
            clean_flags.append(det["suspicious"])
            cover_arr = from_png(png)
            cap = lsb.capacity(png)
            for r in RATES:
                payload = rng.randbytes(int(cap * r))
                stego = lsb.embed(png, payload)
                d = detect_lsb_chi_square(stego)
                s_arr = from_png(stego)
                bucket = per_rate[r]
                bucket["flags"].append(d["suspicious"])
                bucket["scores"].append(d["score"])
                bucket["mse"].append(mse(cover_arr, s_arr))
                bucket["psnr"].append(psnr(cover_arr, s_arr))
                bucket["ssim"].append(ssim(cover_arr, s_arr))
                bucket["payload"].append(len(payload))
        entry = {"covers": len(items), "clean_false_positive_rate": sum(clean_flags) / len(items), "rates": {}}
        for r in RATES:
            b = per_rate[r]
            stats = {"detection_rate": sum(b["flags"]) / len(items), "auc": auc(b["scores"], clean_scores),
                     "mean_payload_bytes": mean_sd(b["payload"])[0], "mse": mean_sd(b["mse"]), "psnr_db": mean_sd(b["psnr"]),
                     "ssim": mean_sd(b["ssim"])}
            entry["rates"]["%d%%" % round(r * 100)] = stats
            rows.append({"covers": name, "n": len(items), "rate": r, "payload_bytes": stats["mean_payload_bytes"],
                         "detection_rate": stats["detection_rate"], "clean_fpr": entry["clean_false_positive_rate"],
                         "auc": stats["auc"], "mse_mean": stats["mse"][0], "psnr_mean": stats["psnr_db"][0],
                         "psnr_sd": stats["psnr_db"][1], "ssim_mean": stats["ssim"][0], "ssim_sd": stats["ssim"][1]})
        result[name] = entry
        print(name, len(items), "FPR", entry["clean_false_positive_rate"],
              {k: (round(v["detection_rate"], 3), round(v["auc"], 3), round(v["psnr_db"][0], 2), round(v["ssim"][0], 5))
               for k, v in entry["rates"].items()}, flush=True)
    return result, rows


def tag_bits(tag):
    message = lsb.MAGIC + len(tag).to_bytes(4, "big") + tag
    return [(byte >> s) & 1 for byte in message for s in range(7, -1, -1)]


def carrier_lsbs(png, count):
    img = Image.open(io.BytesIO(png))
    img.load()
    img = img.convert("RGB")
    raw = img.tobytes()
    return [raw[i] & 1 for i in range(count)]


def part_b(rng):
    signer = honeytoken.HoneytokenSigner(bytes(rng.randbytes(32)))
    cover = honeytoken.cover_image("payroll.png")
    variants = ["byte_exact", "png_resave", "png_resave_optimize"] + ["jpeg_q%d_to_png" % q for q in JPEG_QUALITIES] + ["jpeg_bytes_q95"]
    stats = {v: {"traced": 0, "bit_errors": [], "n": 0} for v in variants}
    for i in range(50):
        sid = "sess-%06d" % rng.randrange(10 ** 6)
        tagged = signer.embed(cover, sid)
        bits = tag_bits(signer.make_tag(sid))
        img = Image.open(io.BytesIO(tagged))
        img.load()
        candidates = {"byte_exact": tagged}
        for name, opt in (("png_resave", False), ("png_resave_optimize", True)):
            buf = io.BytesIO()
            img.save(buf, format="PNG", optimize=opt)
            candidates[name] = buf.getvalue()
        for q in JPEG_QUALITIES:
            buf = io.BytesIO()
            img.convert("RGB").save(buf, format="JPEG", quality=q)
            decoded = Image.open(io.BytesIO(buf.getvalue()))
            decoded.load()
            out = io.BytesIO()
            decoded.convert("RGB").save(out, format="PNG")
            candidates["jpeg_q%d_to_png" % q] = out.getvalue()
            if q == 95:
                candidates["jpeg_bytes_q95"] = buf.getvalue()
        for name, data in candidates.items():
            s = stats[name]
            s["n"] += 1
            s["traced"] += int(signer.trace(data) == sid)
            if name != "jpeg_bytes_q95":
                got = carrier_lsbs(data, len(bits))
                s["bit_errors"].append(sum(a != b for a, b in zip(got, bits)) / len(bits))
    return {v: {"sessions": s["n"], "trace_success_rate": s["traced"] / s["n"],
                "tag_bit_error_rate_mean": mean_sd(s["bit_errors"])[0] if s["bit_errors"] else None,
                "tag_bits": len(tag_bits(signer.make_tag("sess-000000")))} for v, s in stats.items()}


def main():
    rng = random.Random(SEED)
    a, rows = part_a(rng)
    b = part_b(rng)
    out = {"experiment": "E6 steganography and honeytokens", "seed": SEED, "environment": environment(),
           "detector": {"function": "detect_events.stego.detect_lsb_chi_square", "threshold_p_value": 0.5,
                        "prefix_windows": [0.10, 0.25, 0.50, 1.0]},
           "part_a_detection_quality": a, "part_b_honeytoken": b,
           "command": ".venv\\Scripts\\python.exe scripts\\paper\\e6_stego.py",
           "notes": ["Payloads are embedded sequentially from the first pixel (lsb.embed); the prefix-window chi-square is designed for that.",
                     "The photo class has 20 tiles from a single JPEG-decoded photograph; treat it as indicative only."]}
    write_json(RESULTS / "e6_stego.json", out)
    with open(RESULTS / "e6_stego_rates.csv", "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0].keys()), lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow({k: ("%.6g" % v if isinstance(v, float) else v) for k, v in row.items()})
    for k, v in b.items():
        print(k, v)


if __name__ == "__main__":
    sys.exit(main())
