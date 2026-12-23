"""Anomaly detection: learns only what NORMAL traffic looks like and flags what does not fit.

The LCCDE ensemble (det_lccde.py) recognises attack types it was trained on and misses new ones: it finds 0 to 6% of a
type that was left out of the training. This detector never sees an attack, so no attack type is "new" to it. The price is
false alarms on normal traffic that is merely unusual; how many to accept is set by hand.

Two views are combined, and the more suspicious one counts:
    distance   how far away is the 5th nearest normal flow? Finds flows unlike anything seen (scans, floods).
    density    is the neighbourhood much emptier than around its neighbours? (Local Outlier Factor, Breunig et al. 2000)
Each view's score is turned into "what share of normal flows is less suspicious than this", so the two can be compared.
"""
import numpy as np
from sklearn.neighbors import LocalOutlierFactor, NearestNeighbors
from sklearn.preprocessing import StandardScaler

DISTANCE_NEIGHBOURS = 5
DENSITY_NEIGHBOURS = 20
CLIP = 8.0  # standard deviations; one absurd value must not decide everything


class AnomalyDetector:
    def __init__(self, jobs=2):
        self.jobs = jobs

    def fit(self, normal, calibration):
        """normal: flows to learn from. calibration: other normal flows, to know which scores are usual."""
        normal = np.asarray(normal, dtype=float)
        self.used = normal.std(axis=0) > 0
        self.scale = StandardScaler().fit(self._log(normal[:, self.used]))
        points = self._prepare(normal)
        self.distance = NearestNeighbors(n_neighbors=DISTANCE_NEIGHBOURS, n_jobs=self.jobs).fit(points)
        self.density = LocalOutlierFactor(n_neighbors=DENSITY_NEIGHBOURS, novelty=True, n_jobs=self.jobs).fit(points)
        self.usual = [np.sort(view) for view in self._views(calibration)]
        self._calibration = self._combine(self._views(calibration))
        return self

    @staticmethod
    def _log(values):
        """Flow features span many orders of magnitude (bytes, microseconds)."""
        return np.sign(values) * np.log1p(np.abs(values))

    def _prepare(self, flows):
        return np.clip(self.scale.transform(self._log(np.asarray(flows, dtype=float)[:, self.used])), -CLIP, CLIP)

    def _views(self, flows):
        points = self._prepare(flows)
        return self.distance.kneighbors(points)[0][:, -1], -self.density.score_samples(points)

    def _combine(self, views):
        shares = [np.searchsorted(usual, view) / len(usual) for usual, view in zip(self.usual, views)]
        # Beyond the most unusual calibration flow every share is 1; -log keeps the order readable near that end.
        return np.max([-np.log(1 - share + 0.5 / len(usual)) for share, usual in zip(shares, self.usual)], axis=0)

    def score(self, flows):
        """Higher is more suspicious."""
        return self._combine(self._views(flows))

    def threshold(self, false_alarms):
        """The score that this share of normal flows exceeds."""
        return float(np.quantile(self._calibration, 1 - false_alarms))
