"""The helper scripts in detect/tools."""
import json
import subprocess
import sys

import pytest

from detect_helpers import REPO_ROOT

sys.path.insert(0, str(REPO_ROOT / "detect" / "tools"))
import build_attack_table  # noqa: E402


def fake_bundle(revoked=False):
    objects = [{"type": "x-mitre-collection", "x_mitre_version": "99.9"}]
    for technique_id, name, phase in (("T1110", "Brute Force", "credential-access"), ("T1046", "Network Service Discovery", "discovery")):
        item = {"type": "attack-pattern", "name": name, "kill_chain_phases": [{"phase_name": phase}],
                "external_references": [{"source_name": "mitre-attack", "external_id": technique_id}]}
        if revoked and technique_id == "T1046":
            item["revoked"] = True
        objects.append(item)
    return {"objects": objects}


def test_table_is_built_from_a_bundle():
    table = build_attack_table.build_table(fake_bundle(), ["T1110", "T1046"], {"22": "T1110", "137": None})
    assert table["meta"]["source"] == "MITRE ATT&CK Enterprise, version 99.9"
    assert [t["id"] for t in table["techniques"]] == ["T1110", "T1046"]
    assert table["techniques"][0]["tactics"] == ["credential-access"]
    assert table["techniques"][0]["url"] == "https://attack.mitre.org/techniques/T1110/"
    assert "MITRE Corporation" in table["meta"]["notice"]


def test_sub_technique_links_use_a_slash():
    bundle = fake_bundle()
    bundle["objects"].append({"type": "attack-pattern", "name": "SSH", "kill_chain_phases": [{"phase_name": "lateral-movement"}],
                              "external_references": [{"source_name": "mitre-attack", "external_id": "T1021.004"}]})
    table = build_attack_table.build_table(bundle, ["T1021.004"], {})
    assert table["techniques"][0]["url"] == "https://attack.mitre.org/techniques/T1021/004/"


def test_unknown_or_revoked_techniques_stop_the_build():
    with pytest.raises(SystemExit):
        build_attack_table.build_table(fake_bundle(), ["T0000"], {})
    with pytest.raises(SystemExit):
        build_attack_table.build_table(fake_bundle(revoked=True), ["T1046"], {})


def test_the_shipped_table_matches_the_builders_lists(techniques):
    assert techniques.ids() == build_attack_table.TECHNIQUE_IDS
    assert {str(p) for p in techniques.hinted_ports()} == set(build_attack_table.PORT_HINTS)


def test_demo_script_runs_and_prints_alerts():
    result = subprocess.run([sys.executable, str(REPO_ROOT / "detect" / "tools" / "demo_events.py")],
                            capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr
    assert "evt-000001" in result.stdout and "evt-000003" in result.stdout and "audit log" in result.stdout
    assert "Brute Force (T1110)" in result.stdout


def test_stego_experiment_runs_with_graph_lsb():
    lsb_path = REPO_ROOT / "graph" / "graph_channel" / "lsb.py"
    if not lsb_path.is_file():
        pytest.skip("GRAPH lsb.py not present")
    import run_stego_experiment  # noqa: E402

    report = run_stego_experiment.run_experiment(num_images=4, seed=42, image_size=(64, 64))
    repeat = run_stego_experiment.run_experiment(num_images=4, seed=42, image_size=(64, 64))

    assert report["experiment"] == "offline_lsb_steganography_calibration"
    assert report["data_origin"] == "synthetic_offline_experiment"
    assert report["seed"] == 42
    assert report["clean_images"] == 4
    assert report["stego_images_per_rate"] == 4
    assert report["total_samples_evaluated"] == 20
    assert 0 <= report["false_positives"] <= 4
    assert 0.0 <= report["false_positive_rate"] <= 1.0
    assert set(report["embedding_rates"]) == {"10%", "25%", "50%", "100%"}
    assert set(report["detection_rates"]) == {"10%", "25%", "50%", "100%"}
    for rate_key, details in report["embedding_rates"].items():
        assert details["stego_images"] == 4
        assert 0 <= details["detected"] <= 4
        assert details["detection_rate"] == report["detection_rates"][rate_key]
        assert details["mean_payload_bytes"] > 0
    assert report["detector_config"]["detector"] == "detect_events.stego.detect_lsb_chi_square"
    assert report["detector_config"]["method"] == "Pairs-of-Values (PoV) chi-square over prefix windows of PNG RGB channels"
    assert report["detector_config"]["threshold"] == 0.5
    assert report["detector_config"]["min_pairs"] == 4
    assert report["detector_config"]["prefix_fractions"] == [0.1, 0.25, 0.5, 1.0]
    assert report["detector_config"]["lsb_embedder"] == "graph.graph_channel.lsb.embed"
    assert "synthetic" in report["notes"].lower()
    assert "not proof of steganography" in report["notes"].lower()
    report_without_timestamp = {key: value for key, value in report.items() if key != "generated_at"}
    repeat_without_timestamp = {key: value for key, value in repeat.items() if key != "generated_at"}
    assert report_without_timestamp == repeat_without_timestamp


def test_shipped_stego_report_json_has_expected_structure():
    report_path = REPO_ROOT / "results" / "stego_report.json"
    if not report_path.is_file():
        pytest.skip("results/stego_report.json not present")
    report = json.loads(report_path.read_text(encoding="utf-8"))
    assert report["seed"] == 42
    assert report["clean_images"] == 200
    assert report["stego_images_per_rate"] == 200
    assert report["total_samples_evaluated"] == 1000
    assert set(report["embedding_rates"]) == {"10%", "25%", "50%", "100%"}
    assert "false_positives" in report and "false_positive_rate" in report
    assert "detector_config" in report and "notes" in report
