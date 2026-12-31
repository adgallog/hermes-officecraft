"""The owner's panel of the software factory: the ONE module that knows the factory's contract (its ``docs/PANEL.md``, version 1).

Everything the page shows about decisions, the digest, ideas, pauses and products (``factory showcase``) comes from the factory's own CLI
(``<factory>/.venv/Scripts/factory.exe``), never from its files; if the contract changes, only this module does. The CLI is run
with a list of arguments (no shell), a time limit, no console window, an explicit ``HERMES_HOME`` and its output in temporary
files (a child of the CLI that outlives it cannot hold a pipe open). Reads are cached a few seconds, one run at a time per
command; a write drops the cache.

What leaves this module is the plugin's own shape: texts cleaned and bounded, no absolute path (a picture is a reference
relative to the factory, served only from ``products/<slug>/design``, ``products/<slug>/docs``, ``state/design-shots`` and
``state/app-shots``). A CLI that is missing, older or newer is an answer (``Unavailable`` with a reason), never a crash.
"""

import base64
import hashlib
import json
import logging
import os
import re
import signal
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional

from . import factory_view
from .factory import multiline

log = logging.getLogger(__name__)

VERSION = 1
READ_TIMEOUT_S = 20.0              # well under the 60 s Hermes waits for a route
WRITE_TIMEOUT_S = 300.0            # a pause takes 2 to 3 s per card
TTL_S = 10.0                       # a read is not asked again within this time
FAILURE_TTL_S = 5.0
PROJECT_HOURS = 744                # the longest window the digest takes: the projects with anything to show
MAX_OUTPUT = 4 * 1024 * 1024
MAX_IMAGE = 5 * 1024 * 1024
MAX_SHOTS = 24
SUPERVISOR_STALE_S = 90.0          # the supervisor writes its state every few seconds

SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
CARD_RE = re.compile(r"^t_[0-9a-f]{8}$")
OPTION_RE = re.compile(r"^[A-Za-z][A-Za-z _-]{0,39}$")
PLACEHOLDER_RE = re.compile(r"<[^<>\n]{1,60}>")
ACTIONS = ("complete", "comment", "block", "unblock", "cancel")
GATES = ("plan", "features", "design", "release")
IDEA_STATES = ("pending", "started", "discarded")
IMAGE_MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


class Unavailable(Exception):
    """The factory could not be asked: ``missing`` (no CLI), ``version`` (another contract), ``timeout``, ``failed``, ``bad_output``.
    ``detail`` is what the CLI said when it refused (its ``error:`` line, no absolute path), or ``None``."""

    def __init__(self, reason: str, detail: Optional[str] = None):
        super().__init__(reason)
        self.reason = reason
        self.detail = detail


class Refused(Exception):
    """A picture that is not served: ``bad_path``, ``outside``, ``extension``, ``not_found``, ``too_large``, ``not_an_image``."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


# ---------------------------------------------------------------- running the CLI

def cli_path(root: Path) -> Path:
    return root / ".venv" / "Scripts" / "factory.exe" if os.name == "nt" else root / ".venv" / "bin" / "factory"


def _env(home: Path) -> dict:
    env = dict(os.environ)
    # the gateway's own Python and kanban pins must not leak into the factory's process
    for name in ("PYTHONPATH", "PYTHONHOME", "PYTHONSTARTUP", "VIRTUAL_ENV", "HERMES_KANBAN_DB", "HERMES_KANBAN_BOARD", "HERMES_PROFILE"):
        env.pop(name, None)
    env.update(HERMES_HOME=str(home), PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    return env


def _kill_tree(proc: subprocess.Popen, flags: int) -> None:
    """End the CLI this module started AND what it started (its own Hermes calls): only that tree, by its process id."""
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, creationflags=flags, timeout=15, check=False)
        else:
            os.killpg(proc.pid, signal.SIGKILL)   # its own session (below), never ours
    except (OSError, subprocess.SubprocessError) as exc:
        log.warning("hermes-officecraft factory CLI tree not ended: %s", type(exc).__name__)
    proc.kill()


def _spawn(argv: list[str], *, env: dict, cwd: str, timeout: float) -> tuple[int, str, str]:
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        proc = subprocess.Popen(argv, env=env, cwd=cwd, stdin=subprocess.DEVNULL, stdout=out, stderr=err, shell=False, creationflags=flags,
                                start_new_session=os.name != "nt")
        try:
            code = proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            _kill_tree(proc, flags)
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                pass
            raise
        texts = []
        for handle in (out, err):
            handle.seek(0)
            texts.append(handle.read(MAX_OUTPUT + 1).decode("utf-8", errors="replace"))
    return code, texts[0], texts[1]


RUNNER: Callable[..., tuple[int, str, str]] = _spawn


def _run(root: Path, args: list[str], positional: tuple[str, ...] = (), *, timeout: float) -> str:
    exe = cli_path(root)
    if not exe.is_file():
        raise Unavailable("missing")
    home = factory_view._hermes_root()
    if home is None:
        raise Unavailable("failed")
    argv = [str(exe), *args, "--hermes-home", str(home)]
    if positional:
        argv += ["--", *positional]   # an owner's text that starts with « - » is a value, never an option
    try:
        code, out, err = RUNNER(argv, env=_env(home), cwd=str(root), timeout=timeout)
    except subprocess.TimeoutExpired:
        raise Unavailable("timeout") from None
    except (OSError, ValueError) as exc:
        log.warning("hermes-officecraft factory CLI not run: %s", type(exc).__name__)
        raise Unavailable("failed") from None
    if code != 0:
        log.warning("hermes-officecraft factory CLI %s %s exit %s", args[0], args[1] if len(args) > 1 else "", code)
        if code == 2 and "invalid choice" in err:
            raise Unavailable("version")
        raise Unavailable("failed", _said(err))
    if len(out) > MAX_OUTPUT:
        raise Unavailable("bad_output")
    return out


def _json(root: Path, args: list[str], positional: tuple[str, ...] = (), *, timeout: float = READ_TIMEOUT_S) -> dict:
    out = _run(root, [*args, "--json"], positional, timeout=timeout)
    try:
        data = json.loads(out)
    except ValueError:
        raise Unavailable("bad_output") from None
    if not isinstance(data, dict):
        raise Unavailable("bad_output")
    if data.get("version") != VERSION or isinstance(data.get("version"), bool):
        raise Unavailable("version")
    return data


def _said(err: str) -> Optional[str]:
    """The CLI's own words when it refuses: its last ``error: ...`` line on stderr (anything else is a traceback, not for the owner)."""
    lines = [line for line in err.splitlines() if line.startswith("error: ")]
    return (_clean(lines[-1][7:], 300) or None) if lines else None


# ---------------------------------------------------------------- cache (one run at a time per command)

_lock = threading.Lock()
_cache: dict = {}
_locks: dict = {}
_generation = 0     # moved by every write: what a read started before it brings back is not kept


def reset() -> None:
    global _generation
    with _lock:
        _generation += 1
        _cache.clear()


def _keep(key: tuple, generation: int, entry: tuple) -> None:
    with _lock:
        if generation == _generation:
            _cache[key] = entry


def _cached(key: tuple, fetch: Callable[[], Any], fresh: bool, ttl: float) -> Any:
    with _lock:
        lock = _locks.setdefault(key, threading.Lock())
    with lock:
        hit = _cache.get(key)
        if hit and not fresh and time.monotonic() - hit[0] < (FAILURE_TTL_S if hit[1] else ttl):
            if hit[1]:
                raise Unavailable(hit[1])
            return hit[2]
        with _lock:
            generation = _generation
        try:
            value = fetch()
        except Unavailable as exc:
            _keep(key, generation, (time.monotonic(), exc.reason, None))
            raise
        _keep(key, generation, (time.monotonic(), None, value))
        return value


# ---------------------------------------------------------------- cleaning (every text is bounded; agents wrote some of them)

def _line(value: Any, limit: int = 300) -> str:
    return factory_view._text(value, limit).strip()


_PATH_RE = re.compile(r'(?<![A-Za-z])[A-Za-z]:[\\/](?:[^\\/:*?"<>|\r\n]+[\\/])*[^\\/:*?"<>|\s]*')


def _clean(value: Any, limit: int = 300) -> str:
    """A line with no absolute path in it."""
    return _line(_PATH_RE.sub("…", value), limit) if isinstance(value, str) else ""


def _num(value: Any) -> Optional[float]:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) < 1e12 else None


def _slug(value: Any) -> Optional[str]:
    return value if isinstance(value, str) and SLUG_RE.fullmatch(value) else None


def _dicts(value: Any) -> list[dict]:
    return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []


def _option(raw: dict) -> Optional[dict]:
    oid = raw.get("id")
    steps = _dicts(raw.get("steps"))
    if not isinstance(oid, str) or not OPTION_RE.fullmatch(oid) or not steps or len(steps) != len(raw.get("steps")):
        return None
    if any(s.get("action") not in ACTIONS for s in steps):
        return None   # a step this plugin does not know how to do: the option is not offered rather than half done
    clean = []
    for s in steps:
        key = "text" if s["action"] == "comment" else "reason" if s["action"] == "block" else None
        value = s.get(key) if key else None
        clean.append({"action": s["action"], "value": value[:500] if isinstance(value, str) else ""})
    return {"id": oid, "label": _line(raw.get("label"), 60) or oid, "effect": _line(raw.get("effect"), 400),
            "needsText": any(PLACEHOLDER_RE.search(s["value"]) for s in clean), "steps": clean}


# ---------------------------------------------------------------- pictures

def _image_parts(rel: Any) -> list[str]:
    if not isinstance(rel, str) or not rel or len(rel) > 400 or "\\" in rel:
        raise Refused("bad_path")
    parts = rel.split("/")
    for part in parts:
        if part in ("", ".", "..") or re.search(r'[:*?"<>|\x00-\x1f]', part) or part != part.strip() or part.endswith("."):
            raise Refused("bad_path")
    if len(parts) >= 4 and parts[0] == "products" and SLUG_RE.fullmatch(parts[1]) and parts[2] in ("design", "docs"):
        base = 3
    elif len(parts) >= 3 and parts[0] == "state" and parts[1] in ("design-shots", "app-shots"):
        base = 2
    else:
        raise Refused("outside")
    if os.path.splitext(parts[-1])[1].lower() not in IMAGE_MIME:
        raise Refused("extension")
    return [*parts[:base], "/".join(parts[base:])]


def _norm(path: str) -> str:
    return os.path.normcase(os.path.normpath(path))


def resolve_image(root: Path, rel: Any) -> Path:
    """The real file behind a picture reference, or ``Refused``: its REAL path must stay inside the folder it names (a link or a
    junction that leaves it is refused), itself inside the real factory."""
    parts = _image_parts(rel)
    base = os.path.join(os.path.realpath(root), *parts[:-1])
    target = root.joinpath(*parts[:-1], *parts[-1].split("/"))
    real = os.path.realpath(target)
    try:
        inside = os.path.commonpath([_norm(real), _norm(base)]) == _norm(base) and _norm(os.path.realpath(base)) == _norm(base)
    except ValueError:   # another drive
        inside = False
    if not inside:
        raise Refused("outside")
    if os.path.splitext(real)[1].lower() not in IMAGE_MIME:
        raise Refused("extension")
    if not os.path.isfile(real):
        raise Refused("not_found")
    if os.path.getsize(real) > MAX_IMAGE:
        raise Refused("too_large")
    return Path(real)


def read_image(root: Path, rel: Any) -> dict:
    """``{kind: 'image', dataUrl, size}`` of one picture, checked by its first bytes too."""
    path = resolve_image(root, rel)
    with open(path, "rb") as handle:
        raw = handle.read(MAX_IMAGE + 1)
    if len(raw) > MAX_IMAGE:
        raise Refused("too_large")
    mime = ("image/png" if raw.startswith(b"\x89PNG\r\n\x1a\n") else "image/jpeg" if raw.startswith(b"\xff\xd8\xff")
            else "image/webp" if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP" else None)
    if mime is None:
        raise Refused("not_an_image")
    return {"kind": "image", "dataUrl": f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}", "size": len(raw)}


def _reference(root: Path, value: Any) -> Optional[str]:
    """The absolute path the CLI gave, as a reference relative to the factory; ``None`` unless it is a picture that would be served."""
    if not isinstance(value, str) or not value or len(value) > 600:
        return None
    try:
        rel = os.path.relpath(os.path.realpath(value), os.path.realpath(root)).replace(os.sep, "/")
        resolve_image(root, rel)
    except (OSError, ValueError, Refused):
        return None
    return rel


def _files(root: Path, raw: Any) -> dict:
    raw = raw if isinstance(raw, dict) else {}

    def shots(value: Any) -> dict:
        value = value if isinstance(value, dict) else {}
        return {device: [r for r in (_reference(root, p) for p in (value.get(device) or [])[:MAX_SHOTS]) if r]
                for device in ("phone", "tablet", "pc")}

    features = [{"name": _line(f.get("name"), 120), "must": f.get("priority") == "imprescindible", "description": _line(f.get("description"), 400)}
                for f in _dicts(raw.get("features"))[:60]]
    documents = [_line(re.split(r"[\\/]", d)[-1], 80) for d in (raw.get("documents") or []) if isinstance(d, str)][:8]
    return {"designShots": shots(raw.get("design_shots")), "appShots": shots(raw.get("app_shots")), "gallery": bool(raw.get("gallery")),
            "features": [f for f in features if f["name"]], "documents": documents}


# ---------------------------------------------------------------- reads

def _partial(data: dict) -> list[str]:
    return [s for s in (_slug(p) for p in data.get("partial") or []) if s]


def _revision(raw: dict) -> str:
    """A short fingerprint of what the owner reads before answering: an answer carries it, and a decision that says something
    else by then is not run (``decision_changed``)."""
    seen = [raw.get(k) for k in ("since", "cause", "warning", "question", "detail")]
    seen.append([[o.get("id"), o.get("effect"), o.get("steps")] for o in _dicts(raw.get("options"))])
    files = raw.get("files") if isinstance(raw.get("files"), dict) else {}
    seen.append([files.get(k) for k in ("design_shots", "app_shots", "features")])
    text = json.dumps(seen, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()[:16]


def _alert_cards(root: Path) -> dict:
    """``{card: [alert cards raised about it]}`` from the factory's state, so the page does not show the alert of a decision it
    already shows. Nothing when it cannot be read: the alert is then drawn too."""
    out: dict = {}
    try:
        for a in factory_view._factory_db(root)["alerts"]:
            if isinstance(a.get("card"), str) and CARD_RE.fullmatch(a["card"]):
                out.setdefault(a.get("task_id"), []).append(a["card"])
    except Exception as exc:   # noqa: BLE001
        log.debug("hermes-officecraft factory alerts unreadable: %s", type(exc).__name__)
    return out


def _decisions(root: Path) -> dict:
    data = _json(root, ["decisions"])
    if not isinstance(data.get("decisions"), list):
        raise Unavailable("bad_output")
    out, alerts = [], _alert_cards(root)
    for d in _dicts(data["decisions"]):
        board, card = _slug(d.get("board")), d.get("card")
        if board is None or not isinstance(card, str) or not CARD_RE.fullmatch(card) or d.get("type") not in ("gate", "block"):
            continue
        options = [o for o in (_option(o) for o in _dicts(d.get("options"))) if o]
        out.append({"id": f"{board}/{card}", "type": d["type"], "gate": d.get("gate") if d.get("gate") in GATES else None,
                    "product": _slug(d.get("product")), "productName": _line(d.get("product_name"), 80), "board": board, "card": card,
                    "paused": d.get("paused") is True, "since": _num(d.get("since")), "title": _line(d.get("title"), 200),
                    "question": _line(d.get("question"), 400), "detail": multiline(d.get("detail"), 1500),
                    # a detail of unknown origin is shown as the agent's words, never as the factory's
                    "detailAuthor": "factory" if d.get("detail_author") == "factory" else "agent",
                    "warning": _line(d.get("warning"), 500) or None, "cause": _line(d.get("cause"), 200) or None, "options": options,
                    "rev": _revision(d), "alerts": alerts.get(card, [])[:20],
                    "files": _files(root, d.get("files"))})
    return {"decisions": out, "partial": _partial(data)}


def decisions(root: Path, *, fresh: bool = False, ttl: float = TTL_S) -> dict:
    """Everything that waits for the owner (each option still carries its steps: ``public_decisions`` removes them)."""
    return _cached(("decisions", str(root)), lambda: _decisions(root), fresh, ttl)


def public_decisions(data: dict) -> dict:
    return {**data, "decisions": [{**d, "options": [{k: v for k, v in o.items() if k != "steps"} for o in d["options"]]}
                                  for d in data["decisions"]]}


def _digest(root: Path, hours: int) -> dict:
    data = _json(root, ["digest", "--hours", str(hours)])
    if not isinstance(data.get("products"), list):
        raise Unavailable("bad_output")

    def rows(value: Any) -> list[dict]:
        return [{"card": r.get("card") if isinstance(r.get("card"), str) and CARD_RE.fullmatch(r["card"]) else None,
                 "at": _num(r.get("at")) or _num(r.get("since")), "text": _line(r.get("text"), 300)} for r in _dicts(value)[:60]]

    products = []
    for p in _dicts(data["products"]):
        slug = _slug(p.get("slug"))
        if slug is None and p.get("slug") is not None:
            continue
        products.append({"slug": slug, "name": _line(p.get("name"), 80) or slug or "?", "paused": p.get("paused") is True,
                         "pausedSince": _num(p.get("paused_since")), "pauseReason": _line(p.get("pause_reason"), 300),
                         **{k: rows(p.get(k)) for k in ("finished", "waiting", "running", "recovered", "stopped")}})
    return {"generatedAt": _num(data.get("generated_at")), "hours": hours, "products": products, "partial": _partial(data)}


def digest(root: Path, hours: int = 24, *, fresh: bool = False, ttl: float = TTL_S) -> dict:
    return _cached(("digest", str(root), hours), lambda: _digest(root, hours), fresh, ttl)


def projects(root: Path, *, fresh: bool = False, ttl: float = TTL_S) -> list[dict]:
    """The products that can be paused or resumed: those the digest of the longest window knows (not the factory's own line)."""
    return [{k: p[k] for k in ("slug", "name", "paused", "pausedSince", "pauseReason")}
            for p in digest(root, PROJECT_HOURS, fresh=fresh, ttl=ttl)["products"] if p["slug"]]


def _idea(raw: Any) -> Optional[dict]:
    if not isinstance(raw, dict) or _slug(raw.get("id")) is None or raw.get("status") not in IDEA_STATES:
        return None
    return {"id": raw["id"], "title": _line(raw.get("title"), 160), "text": multiline(raw.get("text"), 4000), "status": raw["status"],
            "createdAt": _num(raw.get("created_at"))}


def _ideas(root: Path) -> list[dict]:
    data = _json(root, ["ideas", "list"])
    if not isinstance(data.get("ideas"), list):
        raise Unavailable("bad_output")
    return [i for i in (_idea(i) for i in data["ideas"]) if i]


def ideas(root: Path, *, fresh: bool = False) -> list[dict]:
    return _cached(("ideas", str(root)), lambda: _ideas(root), fresh, TTL_S)


def running(root: Path, now: Optional[float] = None) -> Optional[bool]:
    """Is the factory working? Its supervisor's state file (not part of the CLI contract): ``None`` when there is none to read."""
    try:
        raw = json.loads((root / "state" / "supervisor.json").read_text(encoding="utf-8"))
        updated = float(raw["updated"])
        watch = raw["services"]["watch"]["state"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    return watch in ("ours", "external") and (time.time() if now is None else now) - updated < SUPERVISOR_STALE_S


# ---------------------------------------------------------------- writes (the caller has validated the slug / id against a fresh read)

def _write(root: Path, args: list[str], positional: tuple[str, ...] = ()) -> dict:
    try:
        return _json(root, args, positional, timeout=WRITE_TIMEOUT_S)
    finally:
        reset()


def set_paused(root: Path, slug: str, paused: bool) -> None:
    _write(root, ["products", "pause" if paused else "resume"], (slug,))


def cancel_product(root: Path, slug: str) -> None:
    """``factory products cancel <slug> --yes`` (no JSON: the caller reads the card back)."""
    try:
        _run(root, ["products", "cancel", "--yes"], (slug,), timeout=WRITE_TIMEOUT_S)
    finally:
        reset()


def idea_add(root: Path, text: str) -> str:
    idea = _idea(_write(root, ["ideas", "add"], (text,)).get("idea"))
    if idea is None:
        raise Unavailable("bad_output")
    return idea["id"]


def idea_change(root: Path, verb: str, idea_id: str) -> None:
    """``verb`` = ``start`` or ``discard``."""
    _write(root, ["ideas", verb], (idea_id,))

# ---------------------------------------------------------------- products (``factory showcase``)

PRODUCTS_TTL_S = 1.5               # the page asks every 2 s while something is in progress
ACTION_BUDGET_S = 50.0             # the list read before an action AND the action: under the 58 s the page waits
PRODUCT_ACTIONS = ("start", "stop", "test", "test-stop", "desktop", "desktop-stop", "remove")
# the only addresses the page may open or frame: the factory's own servers, and a repository on GitHub
PRODUCT_URL_RE = re.compile(r"http://127\.0\.0\.1:471[0-9]{2}/")
REPO_URL_RE = re.compile(r"https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?")
COMMIT_RE = re.compile(r"^[0-9a-f]{4,40}$")
WHY_NOT = ("no_code", "cancelled", "no_web", "video")
RUN_STATES = ("stopped", "preparing", "running", "failed")
RUN_STEPS = ("copy", "install", "build", "start")
DESKTOP_STATES = ("stopped", "building", "running", "failed")
TEST_STATES = ("never", "running", "passed", "failed", "error")


def _one(value: Any, allowed: tuple, fallback: Optional[str] = None) -> Optional[str]:
    return value if isinstance(value, str) and value in allowed else fallback


def _full(value: Any, pattern: re.Pattern) -> Optional[str]:
    return value if isinstance(value, str) and len(value) <= 300 and pattern.fullmatch(value) else None


def _product(raw: dict) -> Optional[dict]:
    slug = _slug(raw.get("slug"))
    if slug is None:
        return None
    copy, run, desktop, test = ({} if not isinstance(raw.get(k), dict) else raw[k] for k in ("copy", "run", "desktop", "test"))
    problems = [{"check": _line(p.get("check"), 40), "message": _clean(p.get("message"), 400)} for p in _dicts(test.get("problems"))[:30]]
    return {
        "slug": slug, "name": _line(raw.get("name"), 80) or slug, "kind": _line(raw.get("kind"), 20),
        "platforms": [_line(p, 20) for p in (raw.get("platforms") if isinstance(raw.get("platforms"), list) else [])[:8] if isinstance(p, str)],
        "status": _line(raw.get("status"), 20), "commit": _full(raw.get("commit"), COMMIT_RE), "commitDate": _line(raw.get("commit_date"), 40),
        "repoUrl": _full(raw.get("repo_url"), REPO_URL_RE),
        "canOpen": raw.get("can_open") is True, "canDesktop": raw.get("can_desktop") is True, "canTest": raw.get("can_test") is True,
        "whyNot": _one(raw.get("why_not"), WHY_NOT),
        "copy": {"exists": copy.get("exists") is True, "outdated": copy.get("outdated") is True, "locked": copy.get("locked") is True,
                 "sizeMb": _num(copy.get("size_mb"))},
        "run": {"state": _one(run.get("state"), RUN_STATES, "stopped"), "step": _one(run.get("step"), RUN_STEPS),
                "url": _full(run.get("url"), PRODUCT_URL_RE), "since": _line(run.get("since"), 40), "error": _clean(run.get("error")) or None},
        "desktop": {"state": _one(desktop.get("state"), DESKTOP_STATES, "stopped"), "since": _line(desktop.get("since"), 40),
                    "error": _clean(desktop.get("error")) or None},
        "test": {"state": _one(test.get("state"), TEST_STATES, "never"), "commit": _full(test.get("commit"), COMMIT_RE),
                 "since": _line(test.get("since"), 40), "finishedAt": _line(test.get("finished_at"), 40), "seconds": _num(test.get("seconds")),
                 "problems": problems},
    }


def _products(root: Path) -> list[dict]:
    data = _json(root, ["showcase", "list"])
    if not isinstance(data.get("products"), list):
        raise Unavailable("bad_output")
    return [p for p in (_product(p) for p in _dicts(data["products"])) if p]


def products(root: Path, *, fresh: bool = False) -> list[dict]:
    return _cached(("products", str(root)), lambda: _products(root), fresh, PRODUCTS_TTL_S)


def product_action(root: Path, action: str, slug: str, *, timeout: float) -> None:
    """``factory showcase <action> <slug> --json`` (the caller has checked the slug against a fresh list; the page reads the list back)."""
    try:
        _json(root, ["showcase", action], (slug,), timeout=timeout)
    finally:
        reset()
