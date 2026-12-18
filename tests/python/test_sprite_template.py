"""tools/sprite_template.py writes a pack the backend accepts, and never overwrites without --force."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _tool():
    spec = importlib.util.spec_from_file_location("sprite_template", ROOT / "tools" / "sprite_template.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _backend():
    spec = importlib.util.spec_from_file_location("sprites_under_test", ROOT / "hermes_officecraft" / "sprites.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_template_is_a_pack_the_backend_accepts(tmp_path):
    root = tmp_path / "officecraft-sprites"
    assert _tool().main([str(root / "owl"), "--w", "24", "--h", "40"]) == 0
    pack = _backend().read_pack("owl", with_data=True, root=root)
    assert pack is not None and pack["errors"] == []
    assert pack["manifest"]["frame"] == {"w": 24, "h": 40}
    assert {"working_front.png", "working_back.png", "walk_front.png", "portrait_front.png", "sofa_front.png"} <= set(pack["files"])
    assert len(pack["files"]) == 40
    # every action the engine knows has a strip, and a manifest entry the validator keeps
    assert set(pack["manifest"]["animations"]) == {a for a in _backend().ACTIONS}


def test_an_existing_file_is_kept_unless_forced(tmp_path):
    tool = _tool()
    tool.main([str(tmp_path)])
    mine = tmp_path / "idle_front.png"
    mine.write_bytes(b"my art")
    tool.main([str(tmp_path)])
    assert mine.read_bytes() == b"my art"
    tool.main([str(tmp_path), "--force"])
    assert mine.read_bytes() != b"my art"


def test_a_bad_size_is_refused(tmp_path):
    assert _tool().main([str(tmp_path), "--w", "0"]) == 2
    assert _tool().main([str(tmp_path), "--h", "200"]) == 2
