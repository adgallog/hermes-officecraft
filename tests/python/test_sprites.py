"""Custom sprite packs: ``GET /sprites`` and ``GET /sprites/{profile}`` (hermes_officecraft/sprites.py)."""
import base64
import importlib.util
import json
import struct
import sys
import types
import zlib
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]
BASE = "/api/plugins/hermes-officecraft"


def _load_router():
    spec = importlib.util.spec_from_file_location("floor_plugin_api_sprites", ROOT / "dashboard" / "plugin_api.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.router


def _sprites_module():
    return sys.modules["_officecraft_http.sprites"] if "_officecraft_http.sprites" in sys.modules else importlib.import_module("_officecraft_http.sprites")


def png(w: int, h: int, pad: int = 0) -> bytes:
    """A valid RGBA PNG of w x h (transparent), optionally padded with a text chunk to reach a size."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    raw = b"".join(b"\x00" + b"\x00" * (w * 4) for _ in range(h))
    out = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw))
    if pad:
        out += chunk(b"tEXt", b"k\x00" + b"x" * pad)
    return out + chunk(b"IEND", b"")


MANIFEST = {"version": 1, "frame": {"w": 32, "h": 48}, "anchor": [16, 46], "emissive": False, "animations": {"working.front": {"ticks": 2}}}


@pytest.fixture()
def root(tmp_path, monkeypatch):
    r = tmp_path / "officecraft-sprites"
    _load_router()
    monkeypatch.setattr(_sprites_module(), "sprites_root", lambda: r)
    return r


@pytest.fixture()
def client(root):
    app = FastAPI()
    app.include_router(_load_router(), prefix=BASE)
    return TestClient(app)


def make_pack(root: Path, profile="owl", manifest=MANIFEST, files=None):
    d = root / profile
    d.mkdir(parents=True, exist_ok=True)
    if manifest is not None:
        (d / "manifest.json").write_text(manifest if isinstance(manifest, str) else json.dumps(manifest), encoding="utf-8")
    for name, data in (files if files is not None else {"working_front.png": png(128, 48), "idle.png": png(32, 48)}).items():
        (d / name).write_bytes(data)
    return d


def test_no_folder_means_no_packs_and_no_error(client, root):
    body = client.get(f"{BASE}/sprites").json()
    assert body == {"root": str(root), "packs": {}}
    assert client.get(f"{BASE}/sprites/owl").status_code == 404


def test_a_valid_pack_is_listed_and_served(client, root):
    make_pack(root)
    listing = client.get(f"{BASE}/sprites").json()
    assert listing["packs"]["owl"]["files"] == ["idle.png", "working_front.png"]
    assert listing["packs"]["owl"]["errors"] == []
    assert len(listing["packs"]["owl"]["rev"]) == 16
    body = client.get(f"{BASE}/sprites/owl").json()
    assert body["rev"] == listing["packs"]["owl"]["rev"]
    assert body["manifest"]["frame"] == {"w": 32, "h": 48}
    assert body["manifest"]["anchor"] == [16, 46]
    assert body["manifest"]["animations"] == {"working.front": {"ticks": 2}}
    assert base64.b64decode(body["files"]["idle.png"]) == png(32, 48)
    assert body["errors"] == []


def test_the_revision_follows_the_files(client, root):
    d = make_pack(root)
    before = client.get(f"{BASE}/sprites").json()["packs"]["owl"]["rev"]
    assert client.get(f"{BASE}/sprites").json()["packs"]["owl"]["rev"] == before
    (d / "idle.png").write_bytes(png(64, 48))
    assert client.get(f"{BASE}/sprites").json()["packs"]["owl"]["rev"] != before


def test_a_file_that_is_not_a_png_is_ignored_and_said(client, root):
    make_pack(root, files={"idle.png": b"not a picture at all, long enough to look like something " * 2, "walk.png": png(32, 48)})
    body = client.get(f"{BASE}/sprites/owl").json()
    assert list(body["files"]) == ["walk.png"]
    assert any(e.startswith("idle.png: not a PNG") for e in body["errors"])


def test_a_strip_that_is_not_a_whole_number_of_frames_is_ignored(client, root):
    make_pack(root, files={"idle.png": png(40, 48), "walk.png": png(32, 40), "sit.png": png(32 * 65, 48), "ok.png": png(64, 48)})
    body = client.get(f"{BASE}/sprites/owl").json()
    assert list(body["files"]) == ["ok.png"]
    assert len(body["errors"]) == 3


def test_a_png_over_a_mebibyte_is_ignored(client, root):
    make_pack(root, files={"idle.png": png(32, 48, pad=1024 * 1024), "walk.png": png(32, 48)})
    body = client.get(f"{BASE}/sprites/owl").json()
    assert list(body["files"]) == ["walk.png"]
    assert any("larger than" in e for e in body["errors"])


def test_an_invalid_manifest_ignores_the_pack(client, root):
    make_pack(root, manifest="{ not json")
    body = client.get(f"{BASE}/sprites/owl").json()
    assert body["manifest"] is None and body["files"] == {}
    assert any(e.startswith("manifest.json") for e in body["errors"])
    listing = client.get(f"{BASE}/sprites").json()["packs"]["owl"]
    assert listing["files"] == [] and listing["errors"]


def test_a_missing_manifest_ignores_the_pack(client, root):
    make_pack(root, manifest=None)
    body = client.get(f"{BASE}/sprites/owl").json()
    assert body["manifest"] is None and body["files"] == {}
    assert any("manifest.json is missing" in e for e in body["errors"])


@pytest.mark.parametrize("bad", [
    {"version": 2}, {"frame": {"w": 0, "h": 48}}, {"frame": {"w": 129, "h": 48}}, {"frame": [32, 48]}, [], "x",
])
def test_a_manifest_that_cannot_be_trusted_ignores_the_pack(client, root, bad):
    make_pack(root, manifest=json.dumps(bad))
    body = client.get(f"{BASE}/sprites/owl").json()
    assert body["manifest"] is None and body["files"] == {}


def test_a_manifest_keeps_what_is_valid_and_drops_the_rest(client, root):
    m = {"version": 1, "frame": {"w": 32, "h": 48}, "anchor": "no", "bubble_y": -40,
         "animations": {"walk": {"ticks": 3, "frames": 4, "anchor": [1, 2]}, "bogus.front": {}, "idle.sideways": {}, "working.front": {"file": "../x.png"}, "nap": {"ticks": 0}}}
    make_pack(root, manifest=m)
    mf = client.get(f"{BASE}/sprites/owl").json()["manifest"]
    assert mf["anchor"] == [16, 47] and mf["bubble_y"] == -40
    assert mf["animations"] == {"walk": {"ticks": 3, "frames": 4, "anchor": [1, 2]}, "nap": {}}


def test_path_traversal_is_refused(client, root, tmp_path):
    make_pack(root)
    secret = tmp_path / "secret"
    secret.mkdir()
    make_pack(secret.parent / "officecraft-sprites", profile="..x")  # a name with dots is only a name
    for evil in ("..", "%2e%2e", "..%2f..%2fetc", "owl%2f..%2f..", "a%5cb", ".%2e", "owl%00"):
        assert client.get(f"{BASE}/sprites/{evil}").status_code in (404, 422), evil
    assert _sprites_module().read_pack("../officecraft-sprites", with_data=True, root=root) is None
    assert _sprites_module().read_pack("a/b", with_data=True, root=root) is None


def test_a_symlink_that_leaves_the_root_is_not_followed(client, root, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "stolen.png").write_bytes(png(32, 48))
    d = make_pack(root)
    try:
        (d / "evil.png").symlink_to(outside / "stolen.png")
        (root / "linked").symlink_to(outside, target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("no symlinks here")
    assert "evil.png" not in client.get(f"{BASE}/sprites/owl").json()["files"]
    assert "linked" not in client.get(f"{BASE}/sprites").json()["packs"]
    assert client.get(f"{BASE}/sprites/linked").status_code == 404


def test_unsafe_names_and_other_extensions_are_never_read(client, root):
    d = make_pack(root)
    (d / "notes.txt").write_text("hi")
    (d / "we ird.png").write_bytes(png(32, 48))
    (d / "sub").mkdir()
    (d / "sub.png").mkdir()   # a folder named like a picture
    body = client.get(f"{BASE}/sprites/owl").json()
    assert sorted(body["files"]) == ["idle.png", "working_front.png"]


def test_the_limit_of_files_per_profile(client, root):
    make_pack(root, files={f"f{i}.png": png(32, 48) for i in range(257)})
    body = client.get(f"{BASE}/sprites/owl").json()
    assert body["manifest"] is None and body["files"] == {} and body["errors"]


def test_the_routes_never_write(client, root):
    d = make_pack(root)
    before = sorted((p.name, p.stat().st_mtime_ns) for p in d.iterdir())
    client.get(f"{BASE}/sprites")
    client.get(f"{BASE}/sprites/owl")
    assert sorted((p.name, p.stat().st_mtime_ns) for p in d.iterdir()) == before
    assert client.post(f"{BASE}/sprites/owl").status_code == 405


# ---------- the root ----------
def _fake_constants(monkeypatch, **fns):
    mod = types.ModuleType("hermes_constants")
    for k, v in fns.items():
        setattr(mod, k, v)
    monkeypatch.setitem(sys.modules, "hermes_constants", mod)


def test_the_root_is_the_hermes_root_not_the_home_of_the_profile(monkeypatch, tmp_path):
    sp = _sprites_module()
    profile_home = tmp_path / "hermes" / "profiles" / "jaguar"
    # Hermes says where its root is
    _fake_constants(monkeypatch, get_default_hermes_root=lambda: tmp_path / "hermes", get_hermes_home=lambda: profile_home)
    assert sp.sprites_root() == tmp_path / "hermes" / "officecraft-sprites"
    # an older Hermes: derived from the home, two levels up from profiles/<name>
    _fake_constants(monkeypatch, get_hermes_home=lambda: profile_home)
    assert sp.sprites_root() == tmp_path / "hermes" / "officecraft-sprites"
    # the home of the default profile is the root itself
    _fake_constants(monkeypatch, get_hermes_home=lambda: tmp_path / "hermes")
    assert sp.sprites_root() == tmp_path / "hermes" / "officecraft-sprites"
    # Hermes is not importable: the home folder of the user
    monkeypatch.setitem(sys.modules, "hermes_constants", None)
    if sys.platform == "win32":
        monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "local"))
        assert sp.sprites_root() == tmp_path / "local" / "hermes" / "officecraft-sprites"
    else:
        assert sp.sprites_root() == Path.home() / ".hermes" / "officecraft-sprites"


# ---------- a folder that cannot be read, a huge one, a boolean version ----------
def test_a_folder_that_cannot_be_read_is_a_pack_with_an_error_not_a_500(client, root, monkeypatch):
    make_pack(root)
    sp = _sprites_module()

    def boom(*a, **k):
        raise PermissionError("denied")

    monkeypatch.setattr(sp, "_listing", boom)
    body = client.get(f"{BASE}/sprites/owl").json()
    assert body["manifest"] is None and body["files"] == {} and body["errors"] == ["cannot read the folder"]
    assert client.get(f"{BASE}/sprites").json()["packs"]["owl"]["errors"] == ["cannot read the folder"]


def test_a_root_that_cannot_be_listed_is_no_packs(client, root, monkeypatch):
    make_pack(root)
    monkeypatch.setattr(Path, "iterdir", lambda self: (_ for _ in ()).throw(PermissionError("denied")))
    assert client.get(f"{BASE}/sprites").json()["packs"] == {}


def test_a_huge_folder_is_not_walked_to_the_end(root):
    make_pack(root, files={f"f{i}.png": b"x" for i in range(600)})
    sp = _sprites_module()
    assert len(sp._listing(root / "owl", root)) <= sp.MAX_FILES + 2


@pytest.mark.parametrize("version", [True, 1.0, "1", 2])
def test_the_version_must_be_the_integer_one(client, root, version):
    make_pack(root, manifest=json.dumps({"version": version, "frame": {"w": 32, "h": 48}}))
    assert client.get(f"{BASE}/sprites/owl").json()["manifest"] is None
