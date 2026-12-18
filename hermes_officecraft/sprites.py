"""Custom sprite packs: read-only reads of ``<HERMES_ROOT>/officecraft-sprites/<profile>/``.

A pack is a ``manifest.json`` and horizontal PNG strips (see ``docs/SPRITES.md``). This module only reads, validates and
describes them; the page decodes the pictures and draws them. Nothing here ever writes, and nothing outside the sprites
folder is ever opened: names are matched against a strict pattern, paths are resolved and must stay inside the root.
"""

import base64
import hashlib
import json
import logging
import os
import re
import struct
import sys
from itertools import islice
from pathlib import Path
from typing import Optional

log = logging.getLogger(__name__)

FOLDER = "officecraft-sprites"
NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
MAX_FILE_BYTES = 1024 * 1024
MAX_FILES = 256
MAX_FRAME = 128
MAX_FRAMES = 64
MAX_PACK_BYTES = 24 * 1024 * 1024   # everything one pack sends to the page, before base64
MAX_TICKS = 100
DEFAULT_FRAME = (32, 48)

ACTIONS = frozenset({
    "working", "waiting", "active", "stale", "unknown", "idle", "sleep", "new",
    "queued", "walk", "foosball", "coffee",
    "sofa", "sit", "nap", "doze", "eat", "read", "board", "console",
    "portrait",
})
DIRECTIONS = ("front", "back")


def sprites_root() -> Path:
    """``<Hermes root>/officecraft-sprites``. The root is the one that holds ``profiles/``, not the home of the profile the plugin
    runs in (``get_hermes_home()`` is ``<root>/profiles/<name>`` there)."""
    root: Optional[Path] = None
    try:
        from hermes_constants import get_default_hermes_root
        root = Path(get_default_hermes_root())
    except Exception:  # noqa: BLE001 - an older Hermes has no such function: derive it
        try:
            from hermes_constants import get_hermes_home
            home = Path(get_hermes_home())
            root = home.parent.parent if home.parent.name == "profiles" else home
        except Exception:  # noqa: BLE001
            if sys.platform == "win32":   # where hermes_constants puts it
                base = os.environ.get("LOCALAPPDATA", "").strip()
                root = (Path(base) if base else Path.home() / "AppData" / "Local") / "hermes"
            else:
                root = Path.home() / ".hermes"
    return root / FOLDER


def _inside(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
    except (ValueError, OSError):
        return False
    return True


def png_size(data: bytes) -> Optional[tuple[int, int]]:
    """(width, height) from the IHDR chunk, or None when it is not a PNG."""
    if len(data) < 33 or data[:8] != PNG_SIGNATURE or data[12:16] != b"IHDR":
        return None
    return struct.unpack(">II", data[16:24])


def _int(v, lo: int, hi: int) -> Optional[int]:
    return v if isinstance(v, int) and not isinstance(v, bool) and lo <= v <= hi else None


def _point(v) -> Optional[list[int]]:
    if isinstance(v, (list, tuple)) and len(v) == 2:
        x, y = _int(v[0], -512, 512), _int(v[1], -512, 512)
        if x is not None and y is not None:
            return [x, y]
    return None


def _key_ok(key) -> bool:
    if not isinstance(key, str):
        return False
    action, _, direction = key.partition(".")
    return action in ACTIONS and (direction == "" or direction in DIRECTIONS) and key.count(".") <= 1


def validate_manifest(raw, errors: list[str]) -> Optional[dict]:
    """The manifest as the page may trust it, or None (the pack is ignored). A bad optional entry is dropped, with a message."""
    if not isinstance(raw, dict):
        errors.append("manifest.json: not an object")
        return None
    v = raw.get("version", 1)
    if type(v) is not int or v != 1:
        errors.append("manifest.json: unsupported version")
        return None
    fr = raw.get("frame", {"w": DEFAULT_FRAME[0], "h": DEFAULT_FRAME[1]})
    w = _int(fr.get("w"), 1, MAX_FRAME) if isinstance(fr, dict) else None
    h = _int(fr.get("h"), 1, MAX_FRAME) if isinstance(fr, dict) else None
    if w is None or h is None:
        errors.append(f"manifest.json: frame must be {{w, h}} between 1 and {MAX_FRAME}")
        return None
    anchor = _point(raw["anchor"]) if "anchor" in raw else [w // 2, h - 1]
    if anchor is None:
        errors.append("manifest.json: anchor must be [x, y]; using the default")
        anchor = [w // 2, h - 1]
    out: dict = {"version": 1, "frame": {"w": w, "h": h}, "anchor": anchor, "emissive": raw.get("emissive") is True, "animations": {}}
    if "bubble_y" in raw:
        by = _int(raw["bubble_y"], -512, 512)
        if by is None:
            errors.append("manifest.json: bubble_y must be an integer; using the default")
        else:
            out["bubble_y"] = by
    anims = raw.get("animations", {})
    if not isinstance(anims, dict):
        errors.append("manifest.json: animations must be an object; ignored")
        anims = {}
    for key, spec in anims.items():
        if not _key_ok(key) or not isinstance(spec, dict):
            errors.append(f"manifest.json: animation {str(key)[:40]!r} ignored")
            continue
        entry: dict = {}
        if "file" in spec:
            f = spec["file"]
            if not (isinstance(f, str) and NAME_RE.match(f) and ".." not in f and f.lower().endswith(".png")):
                errors.append(f"manifest.json: animation {key}: bad file name; ignored")
                continue
            entry["file"] = f
        for field, hi in (("frames", MAX_FRAMES), ("ticks", MAX_TICKS)):
            if field in spec:
                n = _int(spec[field], 1, hi)
                if n is None:
                    errors.append(f"manifest.json: animation {key}: {field} must be 1..{hi}; ignored")
                else:
                    entry[field] = n
        if "anchor" in spec:
            p = _point(spec["anchor"])
            if p is None:
                errors.append(f"manifest.json: animation {key}: bad anchor; ignored")
            else:
                entry["anchor"] = p
        out["animations"][key] = entry
    return out


def _listing(directory: Path, root: Path) -> list[Path]:
    """The regular files of a pack folder that may be read: inside the root, named safely, ``.png`` or ``manifest.json``."""
    def wanted():
        for p in directory.iterdir():
            name = p.name
            if NAME_RE.match(name) and ".." not in name and (name == "manifest.json" or name.lower().endswith(".png")):
                yield p

    # one more than the limit is enough to know the pack is too big: a folder of a million names is not walked to the end
    named = sorted(islice(wanted(), MAX_FILES + 2), key=lambda q: q.name)
    return [p for p in named if p.is_file() and _inside(p, root)]


def _rev(files: list[Path]) -> str:
    h = hashlib.sha1()
    for p in files:
        try:
            st = p.stat()
        except OSError:
            continue
        h.update(f"{p.name}\0{st.st_mtime_ns}\0{st.st_size}\n".encode())
    return h.hexdigest()[:16]


def _profile_dir(profile: str, root: Path) -> Optional[Path]:
    if not isinstance(profile, str) or not NAME_RE.match(profile) or ".." in profile:
        return None
    d = root / profile
    try:
        if not d.is_dir() or not _inside(d, root):
            return None
    except OSError:
        return None
    return d


def read_pack(profile: str, *, with_data: bool, root: Optional[Path] = None) -> Optional[dict]:
    """One profile's pack, or None when it has no folder. ``with_data`` adds the manifest and the pictures (base64).
    A folder the plugin may not read is a pack with an error, never an exception (the route would answer 500)."""
    try:
        return _read_pack(profile, with_data=with_data, root=root)
    except OSError as exc:
        log.warning("hermes-officecraft sprites: cannot read %s: %s", profile, exc)
        return {"rev": "", "manifest": None, "files": {} if with_data else [], "errors": ["cannot read the folder"]}


def _read_pack(profile: str, *, with_data: bool, root: Optional[Path]) -> Optional[dict]:
    root = root or sprites_root()
    d = _profile_dir(profile, root)
    if d is None:
        return None
    errors: list[str] = []
    try:
        files = _listing(d, root)
    except OSError as exc:
        log.warning("hermes-officecraft sprites: cannot list %s: %s", profile, exc)
        return {"rev": "", "manifest": None, "files": {} if with_data else [], "errors": ["cannot read the folder"]}
    rev = _rev(files)
    if len(files) > MAX_FILES:
        errors.append(f"more than {MAX_FILES} files: the pack is ignored")
        return {"rev": rev, "manifest": None, "files": {} if with_data else [], "errors": errors}
    by_name = {p.name: p for p in files}
    manifest = None
    mp = by_name.get("manifest.json")
    if mp is None:
        errors.append("manifest.json is missing: the pack is ignored")
    else:
        try:
            if mp.stat().st_size > MAX_FILE_BYTES:
                raise ValueError("too large")
            manifest = validate_manifest(json.loads(mp.read_text(encoding="utf-8")), errors)
        except (OSError, ValueError, UnicodeDecodeError) as exc:
            errors.append(f"manifest.json: invalid ({type(exc).__name__})")
    good: dict[str, bytes] = {}   # name -> bytes (only the header when the pictures are not asked for)
    if manifest is not None:
        fw, fh = manifest["frame"]["w"], manifest["frame"]["h"]
        total = 0
        for name, p in by_name.items():
            if name == "manifest.json":
                continue
            try:
                size_on_disk = p.stat().st_size
                if size_on_disk > MAX_FILE_BYTES:
                    errors.append(f"{name}: larger than {MAX_FILE_BYTES // 1024} KiB; ignored")
                    continue
                if with_data:
                    data = p.read_bytes()
                else:   # the poll only needs the header: the size is in the first 33 bytes
                    with p.open("rb") as fp:
                        data = fp.read(33)
            except OSError:
                errors.append(f"{name}: unreadable; ignored")
                continue
            size = png_size(data)
            if size is None:
                errors.append(f"{name}: not a PNG; ignored")
                continue
            w, h = size
            if h != fh or w < fw or w % fw:
                errors.append(f"{name}: {w}x{h} is not a strip of {fw}x{fh} frames; ignored")
                continue
            if w // fw > MAX_FRAMES:
                errors.append(f"{name}: more than {MAX_FRAMES} frames; ignored")
                continue
            total += size_on_disk
            if total > MAX_PACK_BYTES:
                errors.append("the pack is larger than the page may receive; the rest is ignored")
                break
            good[name] = data
    if with_data:
        return {"rev": rev, "manifest": manifest, "files": {n: base64.b64encode(b).decode("ascii") for n, b in good.items()}, "errors": errors}
    return {"rev": rev, "files": sorted(good), "errors": errors}


def list_packs(root: Optional[Path] = None) -> dict:
    """``{"root", "packs": {profile: {rev, files, errors}}}``: what exists, without the pictures (cheap to poll)."""
    root = root or sprites_root()
    packs: dict = {}
    try:
        names = sorted(p.name for p in root.iterdir() if p.is_dir()) if root.is_dir() else []
    except OSError:
        names = []
    for name in names:
        pack = read_pack(name, with_data=False, root=root)
        if pack is not None:
            packs[name] = pack
    return {"root": str(root), "packs": packs}
