"""Unit tests for steganography/entropy heuristics and channel-event detection."""
import io
import random

from PIL import Image

from detect_events.stego import MAX_PIXELS, PNG_MAGIC, detect_lsb_chi_square, shannon_entropy


def _make_structured_png(size=(128, 128), mode="RGB"):
    """Build a deterministic smooth gradient PNG (distinct from uniform white noise)."""
    width, height = size
    img = Image.new(mode, size)
    pixels = []
    for y in range(height):
        for x in range(width):
            r = (x * 2) % 256
            g = (y * 2) % 256
            b = ((x + y) * 2) % 256
            if mode == "RGBA":
                pixels.append((r, g, b, 255))
            else:
                pixels.append((r, g, b))
    img.putdata(pixels)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _embed_sequential_lsb(png_bytes, payload_bytes, seed=42):
    """Test-only helper that flips sequential RGB LSBs in memory to simulate LSB embedding."""
    img = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    raw = bytearray(img.tobytes())
    rng = random.Random(seed)
    # Mix deterministic payload bits with pseudo-random bit stream to simulate encrypted/compressed stego payload.
    bits = []
    for byte in payload_bytes:
        for shift in range(7, -1, -1):
            bits.append((byte >> shift) & 1)
    while len(bits) < len(raw) // 4:
        bits.append(rng.randint(0, 1))
    for i, bit in enumerate(bits[:len(raw)]):
        raw[i] = (raw[i] & 0xFE) | bit
    out = Image.frombytes("RGB", img.size, bytes(raw))
    buf = io.BytesIO()
    out.save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def _channel_event(**overrides):
    event = {
        "event_id": "ch-000001",
        "ts": "2026-12-01T09:30:00Z",
        "session_id": "ses-000001",
        "host": "server-b",
        "direction": "target_to_attacker",
        "route": "decoy",
        "seq": 1,
        "kind": "exfil",
        "text": "download: sample",
        "ciphertext_len": 128,
        "entropy": 4.2,
        "file": None,
    }
    event.update(overrides)
    return event


# ---------- Shannon entropy ----------
def test_shannon_entropy_known_values_and_empty_inputs(tmp_path):
    assert shannon_entropy(b"") == 0.0
    assert shannon_entropy(None) == 0.0
    assert shannon_entropy(12345) == 0.0
    assert shannon_entropy("") == 0.0
    assert shannon_entropy(tmp_path / "does-not-exist.png") == 0.0

    assert shannon_entropy(b"\x00" * 128) == 0.0
    assert shannon_entropy(b"AB" * 64) == 1.0
    assert shannon_entropy(bytes(range(256))) == 8.0

    file_path = tmp_path / "sample.bin"
    file_path.write_bytes(bytes(range(256)))
    assert shannon_entropy(file_path) == 8.0
    assert shannon_entropy(str(file_path)) == 8.0


# ---------- Chi-square LSB detector ----------
def test_chi_square_clean_and_stego_png_bytes_and_paths(tmp_path):
    clean_png = _make_structured_png()
    stego_png = _embed_sequential_lsb(clean_png, b"PCL1" + b"secret-exfil-payload" * 20)

    clean_res = detect_lsb_chi_square(clean_png)
    assert clean_res["input_kind"] == "png"
    assert clean_res["suspicious"] is False
    assert clean_res["score"] < 0.5

    stego_res = detect_lsb_chi_square(stego_png)
    assert stego_res["input_kind"] == "png"
    assert stego_res["suspicious"] is True
    assert stego_res["score"] >= 0.5

    clean_path = tmp_path / "clean.png"
    stego_path = tmp_path / "stego.png"
    clean_path.write_bytes(clean_png)
    stego_path.write_bytes(stego_png)

    assert detect_lsb_chi_square(clean_path)["suspicious"] is False
    assert detect_lsb_chi_square(str(stego_path))["suspicious"] is True


def test_chi_square_handles_raw_bytes_and_invalid_inputs_safely(tmp_path):
    assert detect_lsb_chi_square(b"")["suspicious"] is False
    assert detect_lsb_chi_square(b"")["score"] == 0.0
    assert detect_lsb_chi_square(None)["input_kind"] == "invalid"
    assert detect_lsb_chi_square(tmp_path / "missing.png")["suspicious"] is False

    bad_png = tmp_path / "corrupt.png"
    bad_png.write_bytes(b"\x89PNG\r\n\x1a\nnot-actually-png")
    res = detect_lsb_chi_square(bad_png)
    assert res["suspicious"] is False
    assert res["input_kind"] == "invalid"

    raw_res = detect_lsb_chi_square(bytes([i % 256 for i in range(512)]))
    assert raw_res["input_kind"] == "bytes"
    assert 0.0 <= raw_res["score"] <= 1.0


def test_oversized_png_is_rejected_before_pixel_decode(monkeypatch):
    class OversizedImage:
        format = "PNG"
        size = (MAX_PIXELS + 1, 1)

        def load(self):
            raise AssertionError("oversized images must be rejected before decoding pixels")

    monkeypatch.setattr("detect_events.stego.Image.open", lambda _source: OversizedImage())
    result = detect_lsb_chi_square(PNG_MAGIC + b"header")
    assert result["input_kind"] == "invalid"
    assert result["suspicious"] is False


# ---------- process_channel_event ----------
def test_process_channel_event_flags_stego_image_as_t1027_003(processor, world, audit, contracts, tmp_path):
    stego_path = tmp_path / "org-chart.png"
    stego_path.write_bytes(_embed_sequential_lsb(_make_structured_png(), b"PCL1" + b"hidden-payload" * 30))

    record = _channel_event(event_id="ch-000010", file=str(stego_path), entropy=7.9)
    contracts.validate("channel_event", record)

    alert = processor.process_channel_event(record)
    assert alert is not None
    contracts.validate("security_event", alert)
    assert alert["technique_id"] == "T1027.003"
    assert alert["technique_name"] == "Steganography"
    assert alert["host"] == "server-b"
    assert world.alerts()[0]["event_id"] == alert["event_id"]
    audit_entries = audit.read_all()
    assert len(audit_entries) == 1
    assert audit_entries[0]["type"] == "detection"
    assert "T1027.003" in audit_entries[0]["summary"]

    # Repeated processing of the same channel event_id must not raise duplicate alerts.
    assert processor.process_channel_event(record) is None
    assert len(world.alerts()) == 1


def test_process_channel_event_ignores_clean_image(processor, world, tmp_path):
    clean_path = tmp_path / "clean.png"
    clean_path.write_bytes(_make_structured_png())
    record = _channel_event(event_id="ch-000011", file=str(clean_path), entropy=7.9)
    assert processor.process_channel_event(record) is None
    assert world.alerts() == []


def test_process_channel_event_flags_high_entropy_exfiltration_as_t1048(processor, world, audit, contracts):
    record = _channel_event(
        event_id="ch-000012",
        kind="exfil",
        file="dump.bin",
        entropy=7.82,
        text="download: dump.bin",
    )
    contracts.validate("channel_event", record)

    alert = processor.process_channel_event(record)
    assert alert is not None
    contracts.validate("security_event", alert)
    assert alert["technique_id"] == "T1048"
    assert alert["technique_name"] == "Exfiltration Over Alternative Protocol"
    assert len(audit.read_all()) == 1
    assert "T1048" in audit.read_all()[0]["summary"]

    # Deduplication by event_id
    assert processor.process_channel_event(record) is None
    assert len(world.alerts()) == 1

    # Low-entropy exfil and non-exfil events do not alert
    assert processor.process_channel_event(_channel_event(event_id="ch-000013", kind="exfil", file="notes.txt", entropy=4.1)) is None
    assert processor.process_channel_event(_channel_event(event_id="ch-000014", kind="reply", file=None, entropy=7.9)) is None


def test_process_channel_event_handles_malformed_and_missing_fields_safely(processor, world):
    assert processor.process_channel_event(None) is None
    assert processor.process_channel_event(["not", "a", "dict"]) is None
    assert processor.process_channel_event({}) is None
    assert processor.process_channel_event({"kind": "exfil", "file": "/nonexistent/img.png", "entropy": None}) is None
    assert processor.process_channel_event({"kind": "exfil", "entropy": "bad", "file": 123}) is None
    assert world.alerts() == []


def test_process_channel_event_does_not_misclassify_non_png_bytes_with_png_name(processor, world):
    # Random high-entropy non-PNG bytes disguised with a .png name must not be flagged as PNG LSB stego (T1027.003).
    rng = random.Random(7)
    raw_blob = rng.randbytes(1024)
    record = _channel_event(event_id="ch-000020", kind="exfil", file="disguised.png", entropy=None)
    alert = processor.process_channel_event(record, payload=raw_blob)
    assert alert is not None
    assert alert["technique_id"] == "T1048"
    assert "bits/byte" in alert["explanation"]
    assert f"{shannon_entropy(raw_blob):.4f}" in alert["explanation"]
    assert len(world.alerts()) == 1


def test_process_channel_event_exfil_falls_back_to_text_entropy_when_file_unavailable(processor, world):
    # When entropy is null and the named file is not on disk, exfil text entropy is still evaluated.
    # Uniformly covering all 128 1-byte ASCII codepoints gives Shannon entropy = 7.0 bits/byte on 512 bytes (< 1024).
    high_entropy_text = "".join(chr(i) for i in range(128)) * 4
    record = _channel_event(
        event_id="ch-000021",
        kind="exfil",
        file="missing-remote.bin",
        entropy=None,
        text=high_entropy_text,
    )
    alert = processor.process_channel_event(record)
    assert alert is not None
    assert alert["technique_id"] == "T1048"
    assert "512-byte payload" in alert["explanation"]
    assert "bits/byte" not in alert["explanation"]
    assert len(world.alerts()) == 1


def test_process_channel_event_respects_explicit_empty_payload_even_if_file_exists(processor, world, tmp_path):
    stego_path = tmp_path / "on-disk.png"
    stego_path.write_bytes(_embed_sequential_lsb(_make_structured_png(), b"PCL1" + b"hidden" * 20))
    record = _channel_event(event_id="ch-000022", kind="exfil", file=str(stego_path), entropy=None)
    assert processor.process_channel_event(record, payload=b"") is None

    # Explicitly empty payload on non-image exfil must not fall back to a high-entropy file on disk or text.
    bin_path = tmp_path / "on-disk.bin"
    bin_path.write_bytes(random.Random(11).randbytes(2048))
    record_bin = _channel_event(
        event_id="ch-000023",
        kind="exfil",
        file=str(bin_path),
        entropy=7.9,
        text="".join(chr(i) for i in range(128)) * 8,
    )
    assert processor.process_channel_event(record_bin, payload=b"") is None
    assert world.alerts() == []


def test_process_channel_event_t1048_small_payload_omits_numerical_entropy_and_shows_bytes(processor, world):
    small_payload = random.Random(19).randbytes(600)
    record = _channel_event(event_id="ch-000024", kind="exfil", file="short.bin", entropy=7.8)
    alert = processor.process_channel_event(record, payload=small_payload)
    assert alert is not None
    assert alert["technique_id"] == "T1048"
    assert "600-byte payload" in alert["explanation"]
    assert "bits/byte" not in alert["explanation"]
    assert "7.8" not in alert["explanation"]
    assert f"{shannon_entropy(small_payload):.4f}" not in alert["explanation"]


def test_process_channel_event_t1048_exact_1024_byte_payload_displays_computed_entropy(processor, world):
    exact_payload = bytearray(random.Random(23).randbytes(1024))
    expected_entropy = shannon_entropy(exact_payload)
    record = _channel_event(event_id="ch-000025", kind="exfil", file="exact.bin", entropy=None)
    alert = processor.process_channel_event(record, payload=memoryview(exact_payload))
    assert alert is not None
    assert alert["technique_id"] == "T1048"
    assert "1024-byte payload" in alert["explanation"]
    assert f"Shannon entropy={expected_entropy:.4f} bits/byte" in alert["explanation"]
    assert "threshold 7.00" in alert["explanation"]


def test_process_channel_event_t1048_large_payload_and_file_payload_display_actual_entropy(processor, world, tmp_path):
    large_payload = random.Random(29).randbytes(2048)
    expected_large = shannon_entropy(large_payload)
    alert_bytes = processor.process_channel_event(
        _channel_event(event_id="ch-000026", kind="exfil", file="large.bin", entropy=None),
        payload=large_payload,
    )
    assert alert_bytes is not None
    assert alert_bytes["technique_id"] == "T1048"
    assert "2048-byte payload" in alert_bytes["explanation"]
    assert f"Shannon entropy={expected_large:.4f} bits/byte" in alert_bytes["explanation"]

    # File-based payload >= 1024 bytes
    file_path = tmp_path / "exfil-large.bin"
    file_bytes = bytes(range(256)) * 6  # 1536 bytes, exact Shannon entropy = 8.0000
    file_path.write_bytes(file_bytes)
    alert_file = processor.process_channel_event(
        _channel_event(event_id="ch-000027", kind="exfil", file=str(file_path), entropy=None),
    )
    assert alert_file is not None
    assert alert_file["technique_id"] == "T1048"
    assert "1536-byte payload" in alert_file["explanation"]
    assert "Shannon entropy=8.0000 bits/byte" in alert_file["explanation"]
    assert "threshold 7.00" in alert_file["explanation"]

    # Small file-based payload (< 1024 bytes) omits numerical entropy and shows byte size
    small_file = tmp_path / "exfil-small.bin"
    small_file.write_bytes(random.Random(31).randbytes(500))
    alert_small_file = processor.process_channel_event(
        _channel_event(event_id="ch-000028", kind="exfil", file=str(small_file), entropy=None),
    )
    assert alert_small_file is not None
    assert alert_small_file["technique_id"] == "T1048"
    assert "500-byte payload" in alert_small_file["explanation"]
    assert "bits/byte" not in alert_small_file["explanation"]


def test_process_channel_event_t1048_record_entropy_retains_classification_when_payload_disagrees(processor):
    low_entropy_payload = bytes(range(2)) * 512  # 1024 bytes, exactly 1 bit/byte
    record = _channel_event(event_id="ch-000029", kind="exfil", file="large.bin", entropy=7.9)
    alert = processor.process_channel_event(record, payload=low_entropy_payload)
    assert alert is not None
    assert alert["technique_id"] == "T1048"
    assert "Shannon entropy=1.0000 bits/byte" in alert["explanation"]
    assert "alert threshold 7.00" in alert["explanation"]
    assert "meets or exceeds threshold" not in alert["explanation"]


def test_process_channel_event_t1048_payload_entropy_does_not_override_low_record_entropy(processor):
    high_entropy_payload = random.Random(37).randbytes(2048)
    assert shannon_entropy(high_entropy_payload) >= 7.0
    record = _channel_event(event_id="ch-000030", kind="exfil", file="large.bin", entropy=1.0)
    assert processor.process_channel_event(record, payload=high_entropy_payload) is None


def test_process_channel_event_t1048_1023_byte_payload_omits_entropy(processor):
    payload = random.Random(41).randbytes(1023)
    record = _channel_event(event_id="ch-000031", kind="exfil", file="short.bin", entropy=None)
    alert = processor.process_channel_event(record, payload=payload)
    assert alert is not None
    assert "1023-byte payload" in alert["explanation"]
    assert "bits/byte" not in alert["explanation"]


def test_process_channel_event_t1048_non_ascii_text_uses_utf8_byte_length(processor):
    text = "".join(chr(0x400 + i) for i in range(256)) * 4
    text_bytes = text.encode("utf-8")
    assert len(text_bytes) > len(text)
    record = _channel_event(event_id="ch-000032", kind="exfil", file="missing.bin", entropy=7.9, text=text)
    alert = processor.process_channel_event(record)
    assert alert is not None
    assert "%d-byte payload" % len(text_bytes) in alert["explanation"]
    assert f"Shannon entropy={shannon_entropy(text_bytes):.4f} bits/byte" in alert["explanation"]


def test_process_channel_event_short_payload_cannot_claim_impossible_entropy(processor, world):
    # 40 bytes can show at most log2(40) = 5.32 bits/byte, so a claimed 7.9 is impossible and must not alert.
    short_payload = random.Random(29).randbytes(40)
    record = _channel_event(event_id="ch-000031", kind="exfil", file="short.bin", entropy=7.9)
    assert processor.process_channel_event(record, payload=short_payload) is None
    assert world.alerts() == []
