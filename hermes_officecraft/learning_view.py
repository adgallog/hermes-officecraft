"""The « Aprendizaje » page: how each agent of the software factory learns, and the owner's hand on it.

Read (``GET /learning``), all read-only: the factory's ``lessons`` table (``state/factory.sqlite``, opened ``mode=ro``), ``state/scorecard.json``, the
roster (``agents/roster.yaml``) and the command inbox (``state/commands/``): the files still waiting to be applied and the ones that failed, with
their ``.err`` text. The table or the files may not exist yet (the factory side is built apart): then the answer says there is no learning data, it
does not fail.

Write (``POST /learning/command``): the ONLY thing this module writes is one small JSON file in ``<factory>/state/commands/`` (a command of the
owner: approve, reject, retire, reactivate, edit, add, pin, unpin, delete a lesson). The factory's watcher applies it within about 15 s and moves it
to ``done/`` or ``failed/``. Every field is validated (a closed set of operations, a lesson id of a known shape, an agent of the roster or ``*``,
a stage of the factory, a text of 1..300 characters), the file is written to a temp name and renamed (the watcher reads ``*.json`` only), at most 30
per minute and 200 waiting at once. Nothing else is ever written.
"""

import json
import logging
import os
import re
import secrets
import sqlite3
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

log = logging.getLogger(__name__)

OPS = ("approve", "reject", "retire", "reactivate", "edit", "add", "pin", "unpin", "delete")
NEEDS_ID = ("approve", "reject", "retire", "reactivate", "edit", "pin", "unpin", "delete")
TAKES_TEXT = ("add", "edit")
STAGES = ("plan", "requirements", "architecture", "design", "copy", "frontend", "backend", "review", "qa", "security", "release", "marketing")
ID_RE = r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$"
AGENT_RE = r"^(\*|[a-z0-9][a-z0-9_.-]{0,63})$"
TEXT_MAX = 300
MAX_BODY_BYTES = 4096
RATE_MAX = 30
RATE_WINDOW_S = 60.0
QUEUE_MAX = 200
LESSONS_MAX = 600
LIST_MAX = 100
FAILED_AGE_S = 24 * 3600
FILE_CAP = 8192
SCORECARD_CAP = 1_000_000
BUSY_MS = 750
STATUSES = ("proposed", "active", "retired", "rejected")
ORIGINS = ("auto", "retro", "owner", "agent")

_rate_lock = threading.Lock()
_sent: deque = deque()


class CommandIn(BaseModel):
    """What the page may ask: a closed shape. ``ts`` is accepted for the page's convenience and ignored (the server stamps the file itself)."""
    model_config = ConfigDict(extra="forbid")

    op: Literal["approve", "reject", "retire", "reactivate", "edit", "add", "pin", "unpin", "delete"]
    id: Optional[str] = Field(default=None, pattern=ID_RE)
    agent: Optional[str] = Field(default=None, pattern=AGENT_RE)
    stage: Optional[str] = Field(default=None, max_length=32)
    text: Optional[str] = Field(default=None, max_length=TEXT_MAX * 4)
    ts: Optional[float] = None


# ---------------------------------------------------------------- small readers

def _line(value: Any, limit: int = TEXT_MAX) -> str:
    from .snapshot import printable
    if not isinstance(value, str):
        return ""
    text = printable(re.sub(r"\s+", " ", value[: limit * 4])).strip()
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _num(v: Any, default: float = 0.0) -> float:
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v or abs(v) > 1e15:
        return default
    return float(v)


def _int(v: Any) -> int:
    return max(0, int(_num(v)))


def _ro(path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True, timeout=BUSY_MS / 1000)
    try:
        con.execute("PRAGMA query_only = ON")
        con.execute(f"PRAGMA busy_timeout = {BUSY_MS}")
    except BaseException:
        con.close()
        raise
    return con


def _iso(ts: Any) -> Optional[str]:
    from .work_view import _iso as iso
    return iso(ts)


def read_roster(root: Path) -> list[dict]:
    from .models_view import _yaml
    rost = _yaml(root / "agents" / "roster.yaml").get("agents")
    out = []
    for a in rost if isinstance(rost, list) else []:
        if isinstance(a, dict) and isinstance(a.get("id"), str) and re.match(AGENT_RE, a["id"]) and a["id"] != "*":
            out.append({"id": a["id"], "animal": _line(a.get("animal"), 40) or None, "title": _line(a.get("title"), 60) or None})
    return out


def read_lessons(root: Path) -> Optional[list[dict]]:
    """The lessons, newest change first; ``None`` when the factory has no ``lessons`` table yet."""
    con = _ro(root / "state" / "factory.sqlite")
    try:
        if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='lessons'").fetchone():
            return None
        rows = con.execute("SELECT id, agent, stage, text, origin, source_kind, source_ref, status, pinned, created, updated, applied, recurrences "
                           "FROM lessons ORDER BY COALESCE(updated, created) DESC LIMIT ?", (LESSONS_MAX,)).fetchall()
    except sqlite3.OperationalError as exc:
        if "no such" in str(exc):
            return None
        raise
    finally:
        con.close()
    out = []
    for r in rows:
        lid, agent, stage, text, origin, kind, ref, status, pinned, created, updated, applied, rec = r
        if not isinstance(lid, str) or not re.match(ID_RE, lid) or not isinstance(agent, str) or not re.match(AGENT_RE, agent):
            continue
        if status not in STATUSES:
            continue
        out.append({"id": lid, "agent": agent, "stage": stage if stage in STAGES else None, "text": _line(text),
                    "origin": origin if origin in ORIGINS else "auto", "source_kind": _line(kind, 40) or None, "source_ref": _line(ref, 120) or None,
                    "status": status, "pinned": bool(pinned), "created_at": _iso(created), "updated_at": _iso(updated),
                    "applied": _int(applied), "recurrences": _int(rec)})
    return out


def read_scorecard(root: Path) -> Optional[dict]:
    path = root / "state" / "scorecard.json"
    try:
        if not path.is_file() or path.stat().st_size > SCORECARD_CAP:
            return None
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(raw, dict) or not isinstance(raw.get("agents"), dict):
        return None
    agents: dict = {}
    for aid, a in list(raw["agents"].items())[:64]:
        if not isinstance(aid, str) or not re.match(AGENT_RE, aid) or not isinstance(a, dict):
            continue
        card = {k: _num(a.get(k)) for k in ("done", "runs", "timeouts", "crashes", "scope_strikes", "fix_loops", "given_up", "avg_minutes",
                                             "lessons_active", "lessons_proposed", "recurrences_total")}
        trend = a.get("trend") if isinstance(a.get("trend"), dict) else {}
        card["trend"] = {k: [_num(trend[k][0]), _num(trend[k][1])] for k in ("done", "timeouts", "scope_strikes", "fix_loops")
                         if isinstance(trend.get(k), list) and len(trend[k]) >= 2}
        agents[aid] = card
    return {"generated_at": _iso(raw.get("generated_at")), "agents": agents}


def _commands_dir(root: Path) -> Path:
    return root / "state" / "commands"


def _command_of(path: Path) -> Optional[dict]:
    try:
        if path.stat().st_size > FILE_CAP:
            return None
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if not isinstance(raw, dict) or raw.get("op") not in OPS:
        return None
    return {"file": path.stem, "op": raw["op"], "id": raw["id"] if isinstance(raw.get("id"), str) and re.match(ID_RE, raw["id"]) else None,
            "agent": raw["agent"] if isinstance(raw.get("agent"), str) and re.match(AGENT_RE, raw["agent"]) else None,
            "stage": raw["stage"] if raw.get("stage") in STAGES else None, "text": _line(raw.get("text")) or None, "at": _iso(raw.get("ts"))}


def _files(folder: Path, suffix: str = ".json") -> list[Path]:
    """The regular files of ``folder`` (never a link), newest first; none when it is not there."""
    try:
        if folder.is_symlink() or not folder.is_dir():
            return []
        found = [p for p in folder.iterdir() if p.suffix == suffix and p.is_file() and not p.is_symlink()]
        found.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        return found
    except OSError:
        return []


def read_pending(root: Path) -> list[dict]:
    out = []
    for p in _files(_commands_dir(root))[:LIST_MAX]:
        c = _command_of(p)
        if c:
            out.append(c)
    return out


def read_failed(root: Path, now: float) -> list[dict]:
    folder = _commands_dir(root) / "failed"
    out = []
    for p in _files(folder)[:LIST_MAX]:
        try:
            if now - p.stat().st_mtime > FAILED_AGE_S:
                continue
        except OSError:
            continue
        c = _command_of(p)
        if not c:
            continue
        err = ""
        for name in (p.name + ".err", p.stem + ".err"):
            q = folder / name
            try:
                if q.is_file() and not q.is_symlink():
                    from .work_view import redact
                    err = _line(redact(q.read_text(encoding="utf-8", errors="replace")[:FILE_CAP]), 300)
                    break
            except OSError:
                continue
        out.append({**c, "error": err or None})
        if len(out) >= 20:
            break
    return out


def read(now: Optional[float] = None) -> dict:
    """``{configured: false}`` with no factory; else the whole page's data. A source that is missing is empty, one that cannot be read is a failure."""
    from .factory_view import factory_root
    root = factory_root()
    if root is None:
        return {"ok": True, "configured": False}
    clock = time.time() if now is None else now
    try:
        lessons = read_lessons(root)
        scorecard = read_scorecard(root)
        return {"ok": True, "configured": True, "generated_at": _iso(clock), "has_data": lessons is not None or scorecard is not None,
                "roster": read_roster(root), "stages": list(STAGES), "lessons": lessons or [], "scorecard": scorecard,
                "pending": read_pending(root), "failed": read_failed(root, clock)}
    except Exception as exc:   # noqa: BLE001 - a locked or half-written file: the page keeps its last good read
        log.warning("hermes-officecraft learning read failed: %s", type(exc).__name__)
        return {"ok": False, "configured": True, "reason": type(exc).__name__}


# ---------------------------------------------------------------- the command

def _limited(now: float) -> bool:
    with _rate_lock:
        while _sent and now - _sent[0] >= RATE_WINDOW_S:
            _sent.popleft()
        if len(_sent) >= RATE_MAX:
            return True
        _sent.append(now)
        return False


def reset() -> None:
    with _rate_lock:
        _sent.clear()


def _text_of(raw: Optional[str]) -> Optional[str]:
    """The owner's text: one line of 1..300 characters, no control or invisible characters; ``None`` when it is not one."""
    from .snapshot import printable
    if not isinstance(raw, str):
        return None
    text = re.sub(r"\s+", " ", raw).strip()
    if not text or len(text) > TEXT_MAX or printable(text) != text:
        return None
    return text


def run_command(cmd: CommandIn, now: Optional[float] = None) -> tuple[int, dict]:
    """Validate and queue one command. -> ``(status, body)``; the body never echoes the input."""
    from .factory_view import factory_root
    root = factory_root()
    if root is None:
        return 404, {"ok": False, "reason": "not_configured"}
    if cmd.op in NEEDS_ID and not cmd.id:
        return 422, {"ok": False, "reason": "id"}
    if cmd.op == "add" and cmd.id:
        return 422, {"ok": False, "reason": "id"}
    text = None
    if cmd.op in TAKES_TEXT:
        text = _text_of(cmd.text)
        if text is None:
            return 422, {"ok": False, "reason": "text"}
    elif cmd.text is not None:
        return 422, {"ok": False, "reason": "text"}
    if cmd.op == "add" and not cmd.agent:
        return 422, {"ok": False, "reason": "agent"}
    if cmd.agent is not None and cmd.agent != "*" and cmd.agent not in {a["id"] for a in read_roster(root)}:
        return 422, {"ok": False, "reason": "agent"}
    if cmd.stage is not None and (cmd.op not in TAKES_TEXT or cmd.stage not in STAGES):
        return 422, {"ok": False, "reason": "stage"}
    clock = time.time() if now is None else now
    if _limited(time.monotonic()):
        return 429, {"ok": False, "reason": "rate_limited"}
    folder = _commands_dir(root)
    tmp: Optional[Path] = None
    try:
        state = (root / "state").resolve()
        if folder.is_symlink():
            return 500, {"ok": False, "reason": "write_failed"}
        folder.mkdir(exist_ok=True)   # `state/` is there (the factory root is one only with it); the folder is the contract's
        if folder.resolve().parent != state:
            return 500, {"ok": False, "reason": "write_failed"}
        if len(_files(folder)) >= QUEUE_MAX:
            return 429, {"ok": False, "reason": "queue_full"}
        body: dict = {"op": cmd.op}
        if cmd.id:
            body["id"] = cmd.id
        if cmd.agent:
            body["agent"] = cmd.agent
        if cmd.stage:
            body["stage"] = cmd.stage
        if text is not None:
            body["text"] = text
        body["ts"] = round(clock, 3)
        name = f"{int(clock * 1000)}-{secrets.token_hex(4)}"
        tmp = folder / f"{name}.tmp"   # the watcher reads `*.json` only: a half-written file is never seen
        final = folder / f"{name}.json"
        with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(body, ensure_ascii=False))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, final)
    except OSError as exc:
        log.warning("hermes-officecraft learning command not written: %s", type(exc).__name__)
        if tmp is not None:
            try:
                tmp.unlink()
            except OSError:
                pass
        return 500, {"ok": False, "reason": "write_failed"}
    return 200, {"ok": True, "file": name}
