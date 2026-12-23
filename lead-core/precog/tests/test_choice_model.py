"""The target choice model: it learns which properties of a target matter, and helps on moves it never saw."""
import json
import math
import random
from pathlib import Path

import numpy as np
import pytest

from precog_engine.choice import ChoiceModel, fit_weights
from precog_engine.model import NodeModel

HOSTS = ["h%02d" % i for i in range(24)]


@pytest.fixture(scope="module")
def world():
    """24 hosts, 8 ways out of each. The attackers take a host with a chance in proportion to ease^1.4 x value^1.3."""
    dice = random.Random(5)
    ease, value, reach = {}, {h: dice.randint(1, 5) for h in HOSTS}, {}
    for h in HOSTS:
        reach[h] = sorted(dice.sample([x for x in HOSTS if x != h], 8))
        ease.update({(h, x): dice.uniform(0.05, 0.95) for x in reach[h]})

    def attacks(count, seed):
        rng, out = random.Random(seed), []
        for _ in range(count):
            path = [rng.choice(HOSTS)]
            for _step in range(4):
                options = [x for x in reach[path[-1]] if x not in path]
                path.append(rng.choices(options, [ease[(path[-1], x)] ** 1.4 * value[x] ** 1.3 for x in options])[0])
            out.append({"path": path})
        return out

    candidates = lambda here, path: [x for x in reach[here] if x not in path]  # noqa: E731
    model = ChoiceModel.train(attacks(250, 1), lambda a, b: ease[(a, b)], value.__getitem__, candidates, alpha=0.1)
    return model, attacks, candidates, ease, value


def _right(model, routes, candidates):
    hits = [model.top(here, candidates(here, r["path"][: i + 1]), 1, stage=i)[0][0] == r["path"][i + 1]
            for r in routes for i, here in enumerate(r["path"][:-1])]
    return sum(hits) / len(hits)


def test_it_finds_the_weights_the_attackers_really_use(world):
    ease, value, earlier = world[0].weights
    assert ease == pytest.approx(1.4, abs=0.25) and value == pytest.approx(1.3, abs=0.3)
    assert abs(earlier) < 0.25, "with few routes per connection the counts add little"


def test_it_beats_counting_and_simple_rules_on_new_attacks(world):
    model, attacks, candidates, ease, _value = world
    fresh = attacks(600, 99)
    rules = sum(max(candidates(a, r["path"][: i + 1]), key=lambda c: ease[(a, c)]) == r["path"][i + 1]
                for r in fresh for i, a in enumerate(r["path"][:-1])) / (4 * len(fresh))
    assert _right(model, fresh, candidates) > max(_right(model.markov, fresh, candidates), rules) + 0.02


def test_probabilities_sum_to_one_and_ties_are_stable(world):
    model = world[0]
    shares = model.probabilities("h00", ["h01", "h02"] if ("h00", "h01") in world[3] and ("h00", "h02") in world[3] else world[2]("h00", []))
    assert sum(shares.values()) == pytest.approx(1) and all(0 < p < 1 for p in shares.values())
    assert model.probabilities("h00", []) == {} and model.top("h00", []) == []
    same = ChoiceModel(NodeModel({}, alpha=0.1), [1, 1, 0], lambda a, b: 0.5, lambda h: 3)
    assert [h for h, _ in same.top("x", ["c", "a", "b"])] == ["a", "b", "c"]


def test_the_reasons_multiply_to_the_probability(world):
    """The explanation is the calculation itself, not a story told afterwards."""
    model = world[0]
    options = world[2]("h00", [])
    shares, reasons = model.probabilities("h00", options, stage=1), model.reasons("h00", options, stage=1)
    product = {c: np.prod([reasons[c][k] for k in ("ease", "value", "earlier")]) for c in options}
    assert {c: product[c] / sum(product.values()) for c in options} == pytest.approx(shares, abs=0.002)
    assert model.reasons("h00", []) == {} and model.reasons("h00", options[:1])[options[0]] == {"ease": 1, "value": 1, "earlier": 1}
    plain = ChoiceModel(NodeModel({}, alpha=0.1), [1, 1, 0], lambda a, b: 0.8 if b == "b" else 0.2, lambda h: 3)
    seen = plain.reasons("x", ["a", "b"])
    assert seen["b"]["ease"] == pytest.approx(2) and seen["a"]["ease"] == pytest.approx(0.5) and seen["b"]["value"] == 1


def test_a_new_attractive_host_counts_at_once(world):
    """A decoy that was never attacked before is still likely, because it is easy and valuable."""
    model, _attacks, _candidates, ease, value = world
    here = "h00"
    options = [b for a, b in ease if a == here]
    with_decoy = ChoiceModel(model.markov, model.weights, lambda a, b: 0.9 if b == "decoy" else ease[(a, b)], lambda h: 5 if h == "decoy" else value[h])
    assert with_decoy.probabilities(here, options + ["decoy"])["decoy"] > 1 / (len(options) + 1)


def test_nothing_to_learn_from_means_no_opinion():
    assert np.allclose(fit_weights([]), 0)
    model = ChoiceModel.train([], lambda a, b: 0.5, lambda h: 1, lambda here, path: [])
    assert model.probabilities("a", ["b", "c"]) == pytest.approx({"b": 0.5, "c": 0.5})


def test_the_published_numbers_are_there_and_make_sense():
    data = json.loads((Path(__file__).resolve().parents[1] / "results" / "fresh_attacks.json").read_text(encoding="utf-8"))
    assert len(data["networks"]) == 8 and "nothing about real attackers" in data["notes"]
    for n in data["networks"]:
        assert n["forecasts"] > 5000
        assert n["lead_over_rules"] == pytest.approx(n["precog"] - n["rules"], abs=0.0002)
        assert n["lead_over_rules"] > 3 * n["lead_std_error"], "%s: not clearly better than simple rules" % n["network"]
        assert n["precog"] <= n["limit"] + 3 * n["precog_std_error"], "%s: better than possible" % n["network"]
        assert n["precog_std_error"] == pytest.approx(math.sqrt(n["precog"] * (1 - n["precog"]) / n["forecasts"]), abs=0.0002)
