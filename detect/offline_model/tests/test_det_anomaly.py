"""The anomaly detector: learns normal flows only, keeps to its false-alarm level, finds what does not fit."""
import json
from pathlib import Path

import numpy as np
import pytest

import run_anomaly
from det_anomaly import AnomalyDetector


@pytest.fixture(scope="module")
def flows():
    """Normal traffic: two kinds of flow with sizes over several orders of magnitude, and one column that never changes."""
    rng = np.random.default_rng(3)

    def normal(count):
        kind = rng.integers(0, 2, count)
        size = np.exp(rng.normal(np.where(kind, 4, 9), 0.4))
        return np.column_stack([size, size * rng.uniform(1.8, 2.2, count), rng.normal(0, 1, count), np.zeros(count)])

    detector = AnomalyDetector(jobs=1).fit(normal(1500), normal(500))
    return detector, normal


def test_false_alarms_stay_near_the_chosen_level(flows):
    detector, normal = flows
    for level in (0.02, 0.05, 0.1):
        assert (detector.score(normal(3000)) > detector.threshold(level)).mean() == pytest.approx(level, abs=0.025)


def test_it_finds_flows_that_do_not_fit(flows):
    detector, _normal = flows
    far = np.array([[1e7, 2e7, 0, 0]])                        # far larger than anything normal
    between = np.array([[np.exp(6.5), 2 * np.exp(6.5), 0, 0]])  # a usual size for neither kind
    broken = np.array([[np.exp(4), np.exp(9), 0, 0]])         # both numbers are usual, together they are not
    for odd in (far, between, broken):
        assert detector.score(odd)[0] > detector.threshold(0.01)


def test_a_column_that_never_changed_and_wild_values_do_no_harm(flows):
    detector, normal = flows
    same, changed = normal(50), None
    changed = same.copy()
    changed[:, 3] = 1e9
    assert np.allclose(detector.score(same), detector.score(changed)), "nothing was learned about this column"
    assert np.isfinite(detector.score(np.array([[1e300, -1e300, 0, 0]]))).all()


def test_the_report_gives_mean_and_range():
    split = lambda found: {level: {"false_alarms": level, "found": {"Bot": found}} for level in run_anomaly.LEVELS}  # noqa: E731
    result = run_anomaly.report([split(0.2), split(0.4)], {"Bot": 10})
    assert result["levels"][0]["found"]["Bot"] == {"mean": 0.3, "min": 0.2, "max": 0.4}
    assert result["splits"] == 2 and result["attack_rows"] == {"Bot": 10}


def test_the_published_report_is_complete():
    data = json.loads((Path(run_anomaly.OUT)).read_text(encoding="utf-8"))
    assert [level["allowed_false_alarms"] for level in data["levels"]] == list(run_anomaly.LEVELS)
    for level in data["levels"]:
        assert set(level["found"]) == {"Bot", "BruteForce", "DoS", "Infiltration", "PortScan", "WebAttack"}
        assert level["false_alarms"]["mean"] == pytest.approx(level["allowed_false_alarms"], abs=0.01)
    assert "not live traffic" in data["notes"]
