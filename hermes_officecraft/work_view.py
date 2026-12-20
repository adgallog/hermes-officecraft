"""The « En curso » read: what each agent of the software factory is doing right now. Read-only.

For every agent of the factory's roster (``agents/roster.yaml``) it says whether it is working and, if so, on which card, in which slice, with which
model, how long it has been at it, what its worktree holds (files touched, commits ahead of ``main``) and its latest steps. Sources, all read-only:

* the Hermes kanban boards (``<hermes root>/kanban/boards/<slug>/kanban.db``): the cards that are ``running`` and assigned to the agent, their run and
  the last card the agent finished;
* the factory's database (``state/factory.sqlite``: ``cards.stage``, ``card_meta`` for the slice; either table may be missing);
* the router's database (``state/router.sqlite3``): the model of the agent's last successful request;
* the card's git worktree, only for a working agent: ``git status --porcelain`` and ``git log main..HEAD``, no shell, 3 s each, no optional locks, no
  fsmonitor (a worktree's own config is the agent's, so nothing in it is allowed to run);
* the agent's Hermes session store (``<hermes root>/profiles/<agent>/state.db``): its latest session's messages, each tool call summed up in ONE short line.

Every SQLite file is opened ``mode=ro`` with ``PRAGMA query_only`` and a short busy timeout. ``.env`` and ``auth.json`` are never opened. File contents and
tool outputs are never copied; the one-line summaries are cut and anything that looks like a key or a token is blanked first.
"""

import json
import logging
import os
import re
import sqlite3
import subprocess
import threading
import time
from pathlib import Path
from typing import Any, Optional

log = logging.getLogger(__name__)

TTL_S = 5.0
GIT_TIMEOUT_S = 3.0
BUSY_MS = 750
ACTIVITY_MAX = 20
CHANGED_MAX = 50
COMMITS_MAX = 8
SCAN_MESSAGES = 120          # the newest messages looked at to find ACTIVITY_MAX steps
SUMMARY_MAX = 140
MSG_BYTES = 20_000           # a tool call's JSON is read up to here (a file write carries its whole content, which is never kept)
BOARD_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
AGENT_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]{0,63}$")

_SECRET = [
    re.compile(r"\bsk-[A-Za-z0-9_\-]{8,}"),
    re.compile(r"\b(?:AIza|gsk_|nvapi-|ghp_|github_pat_|xox[abp]-|glpat-)[A-Za-z0-9_\-]{8,}"),
    re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/=\-]{8,}"),
    re.compile(r"(?i)\b(?:api[_-]?key|apikey|token|secret|password|passwd|authorization|auth)\b\s*[=:]\s*\S+"),
    re.compile(r"\b[0-9a-fA-F]{32,}\b"),
    re.compile(r"[A-Za-z0-9+/_\-]{40,}={0,2}"),
]
_pool_lock = threading.Lock()
_cache: dict[str, tuple[float, dict]] = {}


def redact(text: str) -> str:
    """Blank what looks like a key, a token or a long opaque string."""
    for rx in _SECRET:
        text = rx.sub("[…]", text)
    return text


def _line(value: Any, limit: int = SUMMARY_MAX) -> str:
    """One short printable line, secrets blanked BEFORE it is cut (a cut could split a key in two halves that no pattern matches)."""
    from .snapshot import printable
    if not isinstance(value, str):
        return ""
    text = redact(re.sub(r"\s+", " ", value[:4000])).strip()
    text = printable(text)
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _iso(ts: Any) -> Optional[str]:
    from .models_view import _iso as iso
    return iso(ts) if isinstance(ts, (int, float)) and not isinstance(ts, bool) else None


# ---------------------------------------------------------------- the databases

def _ro(path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True, timeout=BUSY_MS / 1000)
    con.execute("PRAGMA query_only = ON")
    con.execute(f"PRAGMA busy_timeout = {BUSY_MS}")
    return con


def _rows(con: sqlite3.Connection, sql: str, args: tuple = ()) -> list:
    try:
        return con.execute(sql, args).fetchall()
    except sqlite3.OperationalError as exc:
        if "no such" in str(exc):   # a table or a column this version does not have: nothing to say
            return []
        raise


def _boards(hermes_root: Path) -> list[tuple[str, Path]]:
    base = hermes_root / "kanban" / "boards"
    out = []
    try:
        for d in sorted(base.iterdir()):
            db = d / "kanban.db"
            if BOARD_RE.match(d.name) and d.is_dir() and not d.is_symlink() and db.is_file():
                out.append((d.name, db))
    except OSError:
        pass
    return out


def read_cards(hermes_root: Path) -> dict:
    """``{running: {agent: card}, done: {agent: {title, at}}}``: the running card of each agent (the latest started) and the last one it finished."""
    running: dict[str, dict] = {}
    done: dict[str, dict] = {}
    for slug, db in _boards(hermes_root):
        try:
            con = _ro(db)
        except (sqlite3.Error, OSError, ValueError):
            continue
        try:
            for r in _rows(con, "SELECT t.id, t.assignee, t.title, t.started_at, t.workspace_kind, t.workspace_path, t.branch_name, t.max_runtime_seconds, "
                                "t.current_run_id FROM tasks t WHERE t.status = 'running' AND t.assignee IS NOT NULL"):
                run = _rows(con, "SELECT started_at, max_runtime_seconds FROM task_runs WHERE id = ?", (r[8],)) if r[8] is not None else []
                started = run[0][0] if run and run[0][0] else r[3]
                limit = (run[0][1] if run and run[0][1] else None) or r[7]
                card = {"board": slug, "task_id": r[0], "title": r[2], "started": started, "max_runtime": limit,
                        "workspace_kind": r[4], "workspace_path": r[5], "branch": r[6]}
                if r[1] not in running or (started or 0) > (running[r[1]]["started"] or 0):
                    running[r[1]] = card
            for r in _rows(con, "SELECT assignee, title, completed_at FROM tasks WHERE status = 'done' AND assignee IS NOT NULL AND completed_at IS NOT NULL "
                                "ORDER BY completed_at DESC LIMIT 200"):
                if r[0] not in done or r[2] > done[r[0]]["at"]:
                    done[r[0]] = {"title": r[1], "at": r[2]}
        except sqlite3.Error as exc:
            log.warning("hermes-officecraft work read of board %s failed: %s", slug, type(exc).__name__)
        finally:
            con.close()
    return {"running": running, "done": done}


def read_factory(root: Path, task_ids: list[str]) -> dict:
    """``{task_id: {stage, slice}}`` from the factory's database (``cards``, ``card_meta``; each may be missing)."""
    out: dict[str, dict] = {t: {"stage": None, "slice": None} for t in task_ids}
    if not task_ids:
        return out
    try:
        con = _ro(root / "state" / "factory.sqlite")
    except (sqlite3.Error, OSError, ValueError):
        return out
    try:
        marks = ",".join("?" * len(task_ids))
        for tid, stage in _rows(con, f"SELECT task_id, stage FROM cards WHERE task_id IN ({marks})", tuple(task_ids)):
            out[tid]["stage"] = _line(stage, 40) or None
        for tid, idx, count, title in _rows(con, f"SELECT task_id, slice_index, slice_count, title FROM card_meta WHERE task_id IN ({marks}) AND slice_count IS NOT NULL",
                                            tuple(task_ids)):
            if isinstance(idx, int) and isinstance(count, int) and count > 1:
                out[tid]["slice"] = {"index": idx + 1, "count": count, "title": _line(title, 60) or None}
    except sqlite3.Error:
        pass
    finally:
        con.close()
    return out


def read_models(root: Path, agents: list[str]) -> dict:
    """``{agent: candidate}``: the model of each agent's last successful request, from the router's database."""
    out: dict[str, str] = {}
    if not agents:
        return out
    try:
        con = _ro(root / "state" / "router.sqlite3")
    except (sqlite3.Error, OSError, ValueError):
        return out
    try:
        for a in agents:
            r = _rows(con, "SELECT candidate FROM events WHERE agent = ? AND outcome = 'ok' ORDER BY ts DESC LIMIT 1", (a,))
            if r and isinstance(r[0][0], str):
                out[a] = r[0][0]
    except sqlite3.Error:
        pass
    finally:
        con.close()
    return out


# ---------------------------------------------------------------- the worktree (git, read-only)

def _git(path: Path, *args: str) -> Optional[str]:
    cmd = ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "-C", str(path), *args]
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0"}
    try:
        res = subprocess.run(cmd, capture_output=True, timeout=GIT_TIMEOUT_S, shell=False, env=env, check=False,   # noqa: S603
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        return None
    return res.stdout.decode("utf-8", "replace") if res.returncode == 0 else None


def status_letter(xy: str) -> str:
    """The one letter of a porcelain status: ``?`` untracked, else the first of A, D, R, M that either column holds (``U`` for a conflict)."""
    if xy == "??":
        return "?"
    for ch in "UADRCM":
        if ch in xy:
            return ch
    return "M"


def parse_status(out: str) -> list[dict]:
    """``git status --porcelain -z`` -> ``[{path, status}]`` (a rename's second path is skipped)."""
    parts = out.split("\0")
    items: list[dict] = []
    i = 0
    while i < len(parts):
        p = parts[i]
        i += 1
        if len(p) < 4:
            continue
        xy, path = p[:2], p[3:]
        if "R" in xy or "C" in xy:
            i += 1   # the original name follows
        items.append({"path": _line(path, 160), "status": status_letter(xy)})
    return items


def _confined(path: Any, root: Path) -> Optional[Path]:
    """The worktree path when it is a real folder inside the factory's root; nothing else is ever handed to git."""
    if not isinstance(path, str) or not path.strip():
        return None
    try:
        p = Path(path).resolve()
        p.relative_to(root.resolve())
        return p if p.is_dir() else None
    except (OSError, ValueError):
        return None


def read_worktree(root: Path, card: dict) -> Optional[dict]:
    if card.get("workspace_kind") not in ("worktree", "dir"):
        return None
    path = _confined(card.get("workspace_path"), root)
    if path is None:
        return None
    changed: list[dict] = []
    commits: list[dict] = []
    out = _git(path, "status", "--porcelain", "-z")
    if out:
        changed = parse_status(out)[:CHANGED_MAX]
    log_out = _git(path, "log", "main..HEAD", f"-n{COMMITS_MAX}", "--format=%H%x1f%s%x1f%ct")
    for line in (log_out or "").splitlines():
        sha, _, rest = line.partition("\x1f")
        msg, _, ts = rest.partition("\x1f")
        if sha:
            commits.append({"sha": sha[:8], "message": _line(msg, 120), "at": _iso(float(ts)) if ts.isdigit() else None})
    last = 0.0
    for c in changed[:CHANGED_MAX]:
        try:
            last = max(last, (path / c["path"]).stat().st_mtime)
        except (OSError, ValueError):
            continue
    if commits and commits[0]["at"]:
        try:
            from datetime import datetime
            last = max(last, datetime.fromisoformat(commits[0]["at"]).timestamp())
        except ValueError:
            pass
    return {"path": str(path), "branch": _line(card.get("branch"), 80) or None, "changed": changed, "commits": commits, "last_write_at": _iso(last) if last else None}


# ---------------------------------------------------------------- the agent's latest steps (Hermes session store)

def _arg(args: dict, *names: str) -> str:
    for n in names:
        v = args.get(n)
        if isinstance(v, str) and v.strip():
            return v
    return ""


def summarize_call(name: str, args: dict) -> str:
    """One line for a tool call: ``write_file src/a.rs``, ``terminal: cargo check``. Contents are never part of it."""
    name = _line(name, 40) or "tool"
    if name in ("terminal", "execute_code", "shell", "bash"):
        cmd = _arg(args, "command", "cmd", "code")
        return f"{name}: {_line(cmd, SUMMARY_MAX - len(name) - 2)}" if cmd else name
    path = _arg(args, "path", "file_path", "filepath", "file", "filename", "target")
    if path:
        return f"{name} {_line(path, SUMMARY_MAX - len(name) - 1)}"
    q = _arg(args, "pattern", "query", "q", "regex", "url", "name", "task", "title")
    return f"{name}: {_line(q, SUMMARY_MAX - len(name) - 2)}" if q else name


def _calls(raw: Any) -> list[tuple[str, dict]]:
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        data = None
    out: list[tuple[str, dict]] = []
    if isinstance(data, list):
        for c in data:
            fn = c.get("function") if isinstance(c, dict) else None
            if not isinstance(fn, dict) or not isinstance(fn.get("name"), str):
                continue
            args = fn.get("arguments")
            try:
                args = json.loads(args) if isinstance(args, str) else args
            except ValueError:
                args = {}
            out.append((fn["name"], args if isinstance(args, dict) else {}))
        return out
    if isinstance(raw, str):   # cut in the middle: the name and the first path or command, as far as they got
        m = re.search(r'"name":\s*"([A-Za-z0-9_.:-]{1,40})"', raw)
        if m:
            args: dict = {}
            for key in ("command", "path", "file_path", "pattern", "query"):
                k = re.search(r'\\"%s\\":\s*\\"((?:[^"\\]|\\.){1,300})' % key, raw)
                if k:
                    args[key] = k.group(1)
                    break
            out.append((m.group(1), args))
    return out


def read_activity(hermes_root: Path, agent: str) -> list[dict]:
    """The latest steps (newest first) of the agent's latest session: tool calls, what it said, and the turns it only thought."""
    if not AGENT_RE.match(agent):
        return []
    db = hermes_root / "profiles" / agent / "state.db"
    if not db.is_file():
        return []
    try:
        con = _ro(db)
    except (sqlite3.Error, OSError, ValueError):
        return []
    items: list[dict] = []
    try:
        ses = _rows(con, "SELECT id FROM sessions ORDER BY started_at DESC LIMIT 1")
        if not ses:
            return []
        for ts, role, content, calls, reasoning in _rows(
                con, f"SELECT timestamp, role, substr(content, 1, 600), substr(tool_calls, 1, {MSG_BYTES}), substr(reasoning, 1, 8) FROM messages "
                     "WHERE session_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT ?", (ses[0][0], SCAN_MESSAGES)):
            at = _iso(ts)
            made = _calls(calls) if calls else []
            for name, args in reversed(made):   # the last call of a turn is the newest
                items.append({"at": at, "kind": "tool", "tool": _line(name, 40), "summary": summarize_call(name, args)})
            text = _line(content) if isinstance(content, str) else ""
            if text:
                items.append({"at": at, "kind": "message", "tool": None, "summary": text})
            elif not made and reasoning:
                items.append({"at": at, "kind": "thinking", "tool": None, "summary": ""})
            if len(items) >= ACTIVITY_MAX:
                break
    except sqlite3.Error:
        return []
    finally:
        con.close()
    return items[:ACTIVITY_MAX]


# ---------------------------------------------------------------- the snapshot

def build(root: Path, now: Optional[float] = None, hermes_root: Optional[Path] = None) -> dict:
    from .factory_view import _hermes_root
    from .models_view import _yaml, label_of
    now = time.time() if now is None else now
    hroot = hermes_root if hermes_root is not None else _hermes_root()
    roster = _yaml(root / "agents" / "roster.yaml")
    listed = [a for a in (roster.get("agents") or []) if isinstance(a, dict) and isinstance(a.get("id"), str)] if isinstance(roster.get("agents"), list) else []
    cards = read_cards(hroot) if hroot is not None else {"running": {}, "done": {}}
    names = [a["id"] for a in listed]
    for extra in cards["running"]:   # a worker that is not in the roster (a test agent) is still working
        if extra not in names and AGENT_RE.match(str(extra)):
            names.append(extra)
    meta = {a["id"]: a for a in listed}
    working = {n: cards["running"][n] for n in names if n in cards["running"]}
    fac = read_factory(root, [c["task_id"] for c in working.values()])
    models = read_models(root, list(working))
    agents = []
    for n in names:
        info = meta.get(n, {})
        card = working.get(n)
        done = cards["done"].get(n)
        out: dict = {"name": n, "animal": info.get("animal") if isinstance(info.get("animal"), str) else None,
                     "role": info.get("router_role") if isinstance(info.get("router_role"), str) else None, "working": card is not None,
                     "card": None, "worktree": None, "activity": [],
                     "last_done": {"title": _line(done["title"], 160), "finished_at": _iso(done["at"])} if done else None}
        if card:
            f = fac.get(card["task_id"], {})
            cand = models.get(n)
            out["card"] = {"board": card["board"], "task_id": _line(card["task_id"], 40), "title": _line(card["title"], 200), "stage": f.get("stage"),
                           "slice": f.get("slice"), "started_at": _iso(card["started"]),
                           "max_runtime_s": card["max_runtime"] if isinstance(card["max_runtime"], int) and card["max_runtime"] > 0 else None,
                           "model": cand, "model_label": label_of(cand) if cand else None}
            out["worktree"] = read_worktree(root, card)
            out["activity"] = read_activity(hroot, n) if hroot is not None else []
        agents.append(out)
    agents.sort(key=lambda a: (not a["working"], a["name"]))
    return {"ok": True, "generated_at": _iso(now), "agents": agents}


def read(now: Optional[float] = None, *, ttl: float = TTL_S, hermes_root: Optional[Path] = None) -> dict:
    """``{configured: false}`` with no factory; else the snapshot, cached ``ttl`` s (the last good one, flagged, when a read fails)."""
    from .factory_view import factory_root
    root = factory_root()
    if root is None:
        return {"ok": True, "configured": False}
    clock = time.time() if now is None else now
    key = str(root)
    with _pool_lock:
        hit = _cache.get(key)
        if hit and clock - hit[0] < ttl:
            return {**hit[1], "cached": True}
        try:
            body = {"ok": True, "configured": True, **build(root, clock, hermes_root)}
        except Exception as exc:   # noqa: BLE001 - a locked or half-written file: the last good read, flagged
            log.warning("hermes-officecraft work read failed: %s", type(exc).__name__)
            if hit:
                return {**hit[1], "cached": True, "stale": True}
            return {"ok": False, "configured": True, "reason": type(exc).__name__}
        _cache[key] = (clock, body)
    return {**body, "cached": False}


def reset() -> None:
    with _pool_lock:
        _cache.clear()
