"""A forecast model that learns what makes a target attractive, not only which moves it has counted before.

The Markov model (model.py) counts "from this host, where did the attacker go next?". On a big network most of those
counts are empty. This model scores every reachable host by three things and learns how much each one matters:
    1. how easy the move is (the network's own attack probability of that connection)
    2. how valuable the target is (its criticality)
    3. what the Markov model says (its counts, with its route-stage and zone backoff)
The chance of a host is its score against the scores of all other reachable hosts (a conditional logit, McFadden 1974).
What it learns on one connection helps on all others, so it also works for hosts it has never seen attacked.

The three weights are learned from the training routes only. The Markov feature is made out of fold (a model trained on
one half of the routes describes the other half), so the weights learn how far the counts can be trusted.
"""
import numpy as np

from .model import DEFAULT_ALPHA, NodeModel

FEATURES = ("ease of the move", "value of the target", "earlier moves")
REASONS = ("ease", "value", "earlier")  # the same three, as short names for reasons()
RIDGE = 0.01          # keeps the weights small when there is little to learn from
MAX_STEPS = 40
FLOOR = 1e-6


def _log(value, floor):
    return float(np.log(max(float(value), floor)))


def fit_weights(choices, ridge=RIDGE):
    """choices: [(features [candidates x k], index of the host that was attacked)]. Newton's method on a concave function,
    so the answer does not depend on where it starts."""
    if not choices:
        return np.zeros(len(FEATURES))
    size = choices[0][0].shape[1]
    weights = np.zeros(size)
    for _ in range(MAX_STEPS):
        gradient, curvature = -ridge * weights, ridge * np.eye(size)
        for x, chosen in choices:
            share = _shares(x @ weights)
            mean = share @ x
            gradient = gradient + x[chosen] - mean
            curvature = curvature + (x * share[:, None]).T @ x - np.outer(mean, mean)
        step = np.linalg.solve(curvature, gradient)
        weights = weights + step
        if np.abs(step).max() < 1e-8:
            break
    return weights


def _shares(scores):
    shares = np.exp(scores - scores.max())
    return shares / shares.sum()


class ChoiceModel:
    """Same interface as NodeModel: probabilities(), top(), counts, alpha."""

    kind = "Target choice model (ease, value and earlier moves)"

    def __init__(self, markov, weights, edge_probability, criticality):
        self.markov, self.weights = markov, np.asarray(weights, dtype=float)
        self._edge_probability, self._criticality = edge_probability, criticality

    @property
    def counts(self):
        return self.markov.counts

    @property
    def alpha(self):
        return self.markov.alpha

    @property
    def meta(self):
        return self.markov.meta

    @classmethod
    def train(cls, routes, edge_probability, criticality, candidates_fn, alpha=DEFAULT_ALPHA, host_zones=None):
        """routes: [{"path": [...]}]. edge_probability(here, there), criticality(host) and candidates_fn(here, path so far)
        describe the network."""
        choices = []
        halves = (routes[::2], routes[1::2])
        for known, described in (halves, halves[::-1]):
            fold = cls(NodeModel.train(known, alpha, host_zones=host_zones), np.zeros(len(FEATURES)), edge_probability, criticality)
            for route in described:
                path = route["path"]
                for stage, (here, there) in enumerate(zip(path, path[1:])):
                    candidates = candidates_fn(here, path[: stage + 1])
                    if there in candidates and len(candidates) > 1:
                        choices.append((fold._features(here, candidates, stage), candidates.index(there)))
        return cls(NodeModel.train(routes, alpha, host_zones=host_zones), fit_weights(choices), edge_probability, criticality)

    def _features(self, here, candidates, stage):
        earlier = self.markov.probabilities(here, candidates, stage=stage)
        return np.array([[_log(self._edge_probability(here, c), 1e-3), _log(self._criticality(c), 1e-3), _log(earlier[c], FLOOR)] for c in candidates])

    def probabilities(self, from_host, candidates, stage=None):
        """Candidate probabilities summing to one."""
        candidates = list(candidates)
        if not candidates:
            return {}
        shares = _shares(self._features(from_host, candidates, stage) @ self.weights)
        return {c: float(p) for c, p in zip(candidates, shares)}

    def reasons(self, from_host, candidates, stage=None):
        """Why each candidate got its chance: {host: {"ease", "value", "earlier"}}, as factors.

        1.9 means "1.9 times the average candidate, for this reason". It is no estimate made afterwards: a candidate's three
        factors multiplied, times one number that is the same for all candidates, are exactly its probability.
        """
        candidates = list(candidates)
        if not candidates:
            return {}
        x = self._features(from_host, candidates, stage)
        factors = np.exp((x - x.mean(axis=0)) * self.weights)
        return {c: dict(zip(REASONS, (round(float(f), 3) for f in row))) for c, row in zip(candidates, factors)}

    def top(self, from_host, candidates, k=3, stage=None):
        ranked = self.probabilities(from_host, candidates, stage=stage)
        return sorted(ranked.items(), key=lambda item: (-item[1], item[0]))[:k]

    def describe(self):
        return {"kind": self.kind, "alpha": self.alpha, "weights": {name: round(float(w), 3) for name, w in zip(FEATURES, self.weights)}}
