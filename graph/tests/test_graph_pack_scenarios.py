"""GRAPH source scenarios and the demo-6 runtime pack must stay synchronized."""
import json

from graph_helpers import REPO_ROOT


def test_demo6_pack_scenarios_match_their_graph_sources():
    source_dir = REPO_ROOT / "graph" / "graph_replay" / "scenarios"
    pack_dir = REPO_ROOT / "packs" / "demo-6" / "scenarios"
    source_paths = {path.name: path for path in source_dir.glob("*.json")}
    pack_paths = {path.name: path for path in pack_dir.glob("*.json")}

    assert pack_paths.keys() == source_paths.keys()
    for name, source_path in source_paths.items():
        source = json.loads(source_path.read_text(encoding="utf-8"))
        packed = json.loads(pack_paths[name].read_text(encoding="utf-8"))
        assert packed == source, "%s differs from its GRAPH source scenario" % name
