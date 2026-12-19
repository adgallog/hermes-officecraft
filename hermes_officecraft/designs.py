"""The « Diseños » read: the design files the software factory's design stage produced, for the owner to SEE and approve. Read-only.

Where: ``<factory root>/products/<slug>/design/**`` (mockups ``design/mockups/<screen>-<mobile|desktop>.html``, the gallery
``design/index.html``, ``design/wireframes.html``, SVG / PNG assets) and ``<factory root>/products/<slug>/docs/design/**`` (``FLOWS.md``,
``SCREENS.md``, ``STRINGS.md``, ``tokens.css``, ``tokens.json``). Nothing is written, executed or served from here but the bytes of a file.

``list_designs`` answers, per product of the factory's ``products`` table that has design files (or a design gate waiting for the owner): the
platforms, the design gate (its card id, status, whether it is actionable, the card's text and latest comments, as the Decisions tab shows
them) and the files, grouped (mockups, gallery, wireframes, assets, docs) with size and mtime. ``read_file`` serves ONE file.

What keeps a file of the factory from becoming a file of the machine:

* the product (``slug``) must be a row of the factory's ``products`` table, never a path the caller made up;
* the requested path is a relative, forward-slash path under ``design/`` or ``docs/design/``: no absolute path, drive, ``..``, backslash, colon
  (an alternate data stream), control character or trailing dot / blank;
* every prefix of the path is resolved (``realpath``) and must be exactly the lexical path under the REAL product folder: a symbolic link or a
  junction anywhere on the way (the product folder, ``design``, a sub folder, the file) refuses the request;
* extension whitelist (``EXTENSIONS``), size cap (``MAX_FILE``), and a cap on the number of files and the depth of a listing;
* the file lists are cached ``TTL_S`` seconds per product (the gate is read each time: it changes when the owner answers).
"""

import base64
import json
import logging
import os
import re
import stat as statmod
import threading
import time
from pathlib import Path
from typing import Any, Optional

log = logging.getLogger(__name__)

SUBDIRS = ("design", "docs/design")
EXTENSIONS: dict[str, str] = {
    ".html": "text/html", ".htm": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
    ".md": "text/markdown", ".css": "text/css", ".json": "application/json", ".txt": "text/plain",
}
IMAGE_EXT = (".svg", ".png", ".jpg", ".webp")
HTML_EXT = (".html", ".htm")
MAX_FILE = 2 * 1024 * 1024
MAX_FILES = 500                  # files listed per product
MAX_DEPTH = 6
PATH_MAX = 300
TTL_S = 20.0                     # longer than the page's 15 s poll, so the cache serves it
MAX_ENTRIES = 5000              # directory entries visited per product
SKIP_DIRS = ('node_modules',)    # and any folder that starts with a dot
REPARSE = 0x400                 # FILE_ATTRIBUTE_REPARSE_POINT (a Windows junction or symlink)
PLATFORMS = ("mobile", "desktop")
GROUPS = ("mockups", "gallery", "wireframes", "assets", "docs")
_MOCKUP_RE = re.compile(r"^(?P<screen>.+)-(?P<platform>mobile|desktop)$", re.IGNORECASE)
_BAD_PART_RE = re.compile(r"[\x00-\x1f\x7f:\\*?\"<>|]")


class Refused(Exception):
    """The path asked for is not one this module serves (``reason`` says why: a code, never an echo of the path)."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


_cache_lock = threading.Lock()
_files_cache: dict[str, tuple[float, dict]] = {}


def reset() -> None:
    """Forget the cached file lists (tests, and nothing else)."""
    with _cache_lock:
        _files_cache.clear()


# ---------------------------------------------------------------- products and paths

def _products(root: Path) -> list[dict]:
    """``[{slug, name, board, status, platforms}]`` of the factory's ``products`` table (read-only). ``platforms`` = what the factory
    stored for the product (a JSON list or a comma list), ``[]`` when the column does not exist or says nothing."""
    from . import factory_view
    con = factory_view._ro(root / "state" / "factory.sqlite")
    try:
        have = {r[1] for r in con.execute("PRAGMA table_info(products)")}
        if not {"slug", "name", "board", "status"} <= have:
            return []
        extra = ", platforms" if "platforms" in have else ""
        out = []
        from .orders import BOARD_RE
        for row in con.execute(f"SELECT slug, name, board, status{extra} FROM products ORDER BY created_at"):
            if not isinstance(row[0], str) or not re.fullmatch(BOARD_RE, row[0]):
                continue   # a slug is used as a folder name: never one that is a path
            out.append({"slug": row[0], "name": factory_view._text(row[1], 80), "board": row[2], "status": row[3], "platforms": parse_platforms(row[4] if extra else None)})
        return out
    finally:
        con.close()


def parse_platforms(value: Any) -> list[str]:
    """A subset of ``mobile`` / ``desktop`` from what the factory stored: a JSON list, or a string with commas / blanks. Anything else is ``[]``."""
    items: list = []
    if isinstance(value, (list, tuple)):
        items = list(value)
    elif isinstance(value, str) and value.strip():
        text = value.strip()
        try:
            loaded = json.loads(text)
            items = loaded if isinstance(loaded, list) else [loaded]
        except ValueError:
            items = re.split(r"[\s,;|+]+", text)
    found = {str(i).strip().lower() for i in items}
    return [p for p in PLATFORMS if p in found]


def _norm(path: str) -> str:
    return os.path.normcase(os.path.normpath(path))


def _product_dir(root: Path, slug: str) -> Optional[Path]:
    """``<root>/products/<slug>`` when it is a real folder (not a link) right under the real ``products`` folder."""
    products = root / "products"
    try:
        real_products = os.path.realpath(products)
        folder = products / slug
        if not folder.is_dir() or _norm(os.path.realpath(folder)) != _norm(os.path.join(real_products, slug)):
            return None
        return folder
    except OSError:
        return None


def _is_plain(real_base: str, parts: list[str], target: Path) -> bool:
    """True when ``target`` is exactly ``real_base/parts`` once resolved: no link or junction redirects any prefix of the path."""
    expect = real_base
    cur = Path(real_base)
    for part in parts:
        expect = os.path.join(expect, part)
        cur = cur / part
        try:
            if _norm(os.path.realpath(cur)) != _norm(expect):
                return False
        except OSError:
            return False
    return True


def clean_rel(rel: Any) -> list[str]:
    """The parts of a request path, or ``Refused``. Only ``design/...`` and ``docs/design/...`` with a whitelisted extension."""
    if not isinstance(rel, str) or not rel or len(rel) > PATH_MAX:
        raise Refused("bad_path")
    if rel.startswith("/") or rel.startswith("\\") or "\\" in rel:
        raise Refused("bad_path")
    parts = rel.split("/")
    if len(parts) > MAX_DEPTH + 3:
        raise Refused("bad_path")
    for part in parts:
        if part in ("", ".", "..") or _BAD_PART_RE.search(part) or part != part.strip() or part.endswith("."):
            raise Refused("bad_path")
    if not any("/".join(parts[:len(sub.split("/"))]) == sub and len(parts) > len(sub.split("/")) for sub in SUBDIRS):
        raise Refused("outside_design")
    if os.path.splitext(parts[-1])[1].lower() not in EXTENSIONS:
        raise Refused("extension")
    return parts


def resolve_file(root: Path, slug: str, rel: Any) -> Path:
    """The real path of one design file of one product, or ``Refused`` / ``UnknownProduct``. The caller reads it (and checks its size)."""
    from . import factory_view
    if not any(p["slug"] == slug for p in _products(root)):
        raise factory_view.UnknownProduct(slug)
    parts = clean_rel(rel)
    folder = _product_dir(root, slug)
    if folder is None:
        raise Refused("no_folder")
    real_folder = os.path.realpath(folder)
    target = folder.joinpath(*parts)
    if not _is_plain(real_folder, parts, target):
        raise Refused("link")
    real = os.path.realpath(target)
    sub = next(s for s in SUBDIRS if "/".join(parts[:len(s.split("/"))]) == s)
    allowed = os.path.join(real_folder, *sub.split("/"))
    try:
        inside = os.path.commonpath([_norm(real), _norm(allowed)]) == _norm(allowed)
    except ValueError:   # another drive
        inside = False
    if not inside:
        raise Refused("outside_design")
    if not os.path.isfile(real):
        raise Refused("not_found")
    return Path(real)


# ---------------------------------------------------------------- the file lists

def classify(rel: str) -> dict:
    """``{group, screen?, platform?}`` of a path relative to the product folder (forward slashes, lower or upper case alike)."""
    low = rel.lower()
    ext = os.path.splitext(low)[1]
    name = rel.rsplit("/", 1)[-1]
    stem = os.path.splitext(name)[0]
    if ext in IMAGE_EXT:
        return {"group": "assets"}
    if ext in HTML_EXT:
        if low == "design/index.html":
            return {"group": "gallery"}
        if low.startswith("design/mockups/"):
            found = _MOCKUP_RE.match(stem)
            if found:
                return {"group": "mockups", "screen": found.group("screen"), "platform": found.group("platform").lower()}
            parent = low.split("/")[-2]
            return {"group": "mockups", "screen": stem, "platform": parent if parent in PLATFORMS else None}
        return {"group": "wireframes"}
    return {"group": "docs"}


def _is_link(st) -> bool:
    """A symbolic link, or a Windows reparse point (junction, symlink, mount point), from an ``lstat``."""
    return statmod.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & REPARSE)


def _list_product(folder: Path) -> dict:
    """The grouped files of one product folder: a read-only walk that follows no link (each entry is ``lstat``-ed; a link, a junction, a hard-linked
    file, a dot folder and ``node_modules`` are skipped), bounded in entries, files and depth."""
    groups: dict[str, list] = {g: [] for g in GROUPS}
    state = {"files": 0, "entries": 0, "truncated": False}
    real_folder = os.path.realpath(folder)

    def walk(directory: str, rel_parts: list[str], depth: int) -> None:
        try:
            entries = sorted(os.scandir(directory), key=lambda e: e.name)
        except OSError:
            return
        for entry in entries:
            if state["truncated"]:
                return
            state["entries"] += 1
            if state["entries"] > MAX_ENTRIES:
                state["truncated"] = True
                return
            try:
                st = entry.stat(follow_symlinks=False)
            except OSError:
                continue
            if _is_link(st):
                continue
            name = entry.name
            if statmod.S_ISDIR(st.st_mode):
                if depth < MAX_DEPTH and not name.startswith(".") and name not in SKIP_DIRS:
                    walk(entry.path, rel_parts + [name], depth + 1)
                continue
            ext = os.path.splitext(name)[1].lower()
            if ext in EXTENSIONS:
                try:
                    st = os.lstat(entry.path)   # a DirEntry on Windows does not carry st_nlink
                except OSError:
                    continue
            if (not statmod.S_ISREG(st.st_mode) or st.st_nlink > 1 or ext not in EXTENSIONS or name != name.strip() or name.endswith(".")
                    or _BAD_PART_RE.search(name) or st.st_size > MAX_FILE):
                continue
            if state["files"] >= MAX_FILES:
                state["truncated"] = True
                return
            state["files"] += 1
            rel = "/".join(rel_parts + [name])
            info = classify(rel)
            item = {"path": rel, "name": name, "size": st.st_size, "mtime": st.st_mtime}
            if info["group"] == "mockups":
                item.update(screen=info["screen"], platform=info["platform"])
            groups[info["group"]].append(item)

    for sub in SUBDIRS:
        sub_parts = sub.split("/")
        base = folder.joinpath(*sub_parts)
        if base.is_dir() and _is_plain(real_folder, sub_parts, base):
            walk(str(base), sub_parts, 0)
    for g in GROUPS:
        groups[g].sort(key=lambda e: (e.get("screen") or "", e.get("platform") or "", e["path"]))
    return {"files": groups, "truncated": state["truncated"]}


def _cached_files(root: Path, slug: str, folder: Path, now: float) -> dict:
    key = f"{root}|{slug}"
    with _cache_lock:
        hit = _files_cache.get(key)
    if hit and now - hit[0] < TTL_S:
        return hit[1]
    data = _list_product(folder)
    with _cache_lock:
        _files_cache[key] = (now, data)
    return data


def infer_platforms(files: dict) -> list[str]:
    found = {m["platform"] for m in files.get("mockups", []) if m.get("platform") in PLATFORMS}
    return [p for p in PLATFORMS if p in found]


# ---------------------------------------------------------------- the design gate

def _design_gate(root: Path, product: dict) -> Optional[dict]:
    """The product's design gate: ``{id, board, name, status, ready, wait, rejected, body, cut, comments, registry}``, or ``None`` (no design gate
    yet, or its board cannot be read). Same texts and limits as a gate in the Decisions tab (``factory.read_details``). Several cards (a rework
    makes a new gate): the one waiting for the owner, else the newest."""
    from . import factory, factory_view
    con = factory_view._ro(root / "state" / "factory.sqlite")
    try:
        try:
            cards = con.execute("SELECT task_id, state FROM cards WHERE product = ? AND kind = 'gate' AND stage = 'design' ORDER BY rowid", (product["slug"],)).fetchall()
        except Exception:   # noqa: BLE001 - a factory without the table / columns: no gate
            return None
    finally:
        con.close()
    if not cards:
        return None
    path = factory_view._board_paths({product["board"]}).get(product["board"])
    if path is None or not path.is_file():
        return None
    bcon = factory_view._ro(path)
    try:
        found = []
        for tid, state in cards:
            row = bcon.execute("SELECT title, status, assignee FROM tasks WHERE id = ?", (tid,)).fetchone()
            if row is None or factory.gate_name(row[0], row[2]) != "design":
                continue
            found.append((tid, state, str(row[1])))
        if not found:
            return None
        chosen = next((f for f in found if f[2] == "ready"), found[-1])
        tid, state, status = chosen
        info = factory.read_details(bcon, [tid])[tid] if status == "ready" else {"body": "", "cut": False, "comments": []}
    finally:
        bcon.close()
    return {"id": tid, "board": product["board"], "name": "design", "status": status, "ready": status == "ready", "wait": status == "todo",
            "rejected": status == "blocked", "registry": state, **info}


# ---------------------------------------------------------------- the reads

def list_designs(root: Path, now: Optional[float] = None) -> dict:
    """``{products: [...]}``: every product of the factory with design files or a design gate waiting for the owner."""
    clock = time.time() if now is None else now
    out = []
    partial: list[str] = []
    for p in _products(root):
        folder = _product_dir(root, p["slug"])
        listing = _cached_files(root, p["slug"], folder, clock) if folder is not None else {"files": {g: [] for g in GROUPS}, "truncated": False}
        try:
            gate = _design_gate(root, p)
        except Exception as exc:   # noqa: BLE001 - a locked board: the files are still served, the gate is said unreadable
            log.warning("hermes-officecraft design gate not read: %s", type(exc).__name__)
            gate = None
            partial.append(p["slug"])
        files = listing["files"]
        total = sum(len(v) for v in files.values())
        if not total and not (gate and gate["ready"]):
            continue
        inferred = infer_platforms(files)
        out.append({"slug": p["slug"], "name": p["name"], "board": p["board"], "status": p["status"],
                    "platforms": p["platforms"] or inferred, "platformsSource": "factory" if p["platforms"] else "files",
                    "gate": gate, "files": files, "total": total, "truncated": listing["truncated"]})
    return {"products": out, "partial": partial}


def read_file(root: Path, slug: str, rel: Any) -> dict:
    """One file: ``{path, name, ext, mime, size, mtime, kind: 'text' | 'image', text | dataUrl}``. Raises ``Refused`` (``too_large`` too) or
    ``factory_view.UnknownProduct``."""
    real = resolve_file(root, slug, rel)
    ext = real.suffix.lower()
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(real, flags)
    except OSError:
        raise Refused("not_found")
    try:
        # the file opened is the file checked: same device and inode as the resolved path, one name only (a hard link may lead out of the folder)
        st = os.fstat(fd)
        now = os.stat(real)
        if (st.st_ino, st.st_dev) != (now.st_ino, now.st_dev) or not statmod.S_ISREG(st.st_mode):
            raise Refused("link")
        if st.st_nlink > 1:
            raise Refused("link")
        if st.st_size > MAX_FILE:
            raise Refused("too_large")
        with os.fdopen(fd, "rb", closefd=False) as f:
            data = f.read(MAX_FILE + 1)
    finally:
        os.close(fd)
    if len(data) > MAX_FILE:
        raise Refused("too_large")
    mime = EXTENSIONS[ext]
    body = {"path": "/".join(clean_rel(rel)), "name": real.name, "ext": ext, "mime": mime, "size": len(data), "mtime": st.st_mtime}
    if ext in IMAGE_EXT:
        return {**body, "kind": "image", "dataUrl": f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"}
    return {**body, "kind": "text", "text": data.decode("utf-8", errors="replace").lstrip("\ufeff")}
