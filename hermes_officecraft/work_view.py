"""The « En curso » read: what each agent of the software factory is doing right now. Read-only.

For every agent of the factory's roster (``agents/roster.yaml``) it says whether it is working and, if so, on which card, in which slice, with which
model, how long it has been at it, what its worktree holds (files touched, commits ahead of ``main``) and its latest steps. Sources, all read-only:

* the Hermes kanban boards (``<hermes root>/kanban/boards/<slug>/kanban.db``): the cards that are ``running`` and assigned to the agent, their run and
  the last card the agent finished;
* the factory's database (``state/factory.sqlite``: ``cards.stage``, ``card_meta`` for the slice; either table may be missing);
* the router's database (``state/router.sqlite3``): the model of each agent's last successful request (one grouped query);
* the card's git worktree, only for a working agent: ``git status`` and ``git log <main>..HEAD``, no shell, 3 s each, a global cap per build. A
  worktree's own config belongs to the agent, so git runs with the system config off and with fsmonitor, hooks, an external diff, signature
  checks and submodule summaries switched off;
* the agent's Hermes session store (``<hermes root>/profiles/<agent>/state.db``): the latest ``kanban`` session that started with the run. The steps are
  read in SQL (``json_each`` / ``json_extract``), so only the tool name and a few short arguments ever leave the database, never a file's contents.

Every SQLite file is opened ``mode=ro`` with ``PRAGMA query_only`` and a short busy timeout. ``.env`` and ``auth.json`` are never opened. Tool outputs are
never read; the one-line summaries are cut and anything that looks like a key or a token is blanked first (a text that was cut loses its last,
incomplete word BEFORE that, so half a key cannot slip through).
"""

import logging
import os
import re
import sqlite3
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

log = logging.getLogger(__name__)

TTL_S = 5.0
GIT_TIMEOUT_S = 3.0
BUILD_BUDGET_S = 8.0         # the git and session reads of all the agents, together
BUSY_MS = 750
ACTIVITY_MAX = 20
CHANGED_MAX = 50
COMMITS_MAX = 8
SCAN_MESSAGES = 120          # the newest assistant messages looked at to find ACTIVITY_MAX steps
SUMMARY_MAX = 140
ARG_CAP = 400                # an argument is read up to here (the content of a file is not an argument that is read at all)
TEXT_CAP = 600
SESSION_SLACK_S = 60         # a session counts as the run's when it started at most this long before the run
BOARD_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
AGENT_RE = re.compile(r"^[a-z0-9][a-z0-9_.-]{0,63}$")
ARG_KEYS = ("command", "cmd", "code", "path", "file_path", "filepath", "file", "filename", "target", "pattern", "query", "q", "regex", "url", "name", "task", "title")

_SECRET = [
    re.compile(r"\bsk-[A-Za-z0-9_\-]{8,}"),
    re.compile(r"\b(?:AIza|gsk_|nvapi-|ghp_|github_pat_|xox[abp]-|glpat-)[A-Za-z0-9_\-]{8,}"),
    re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]*"),                                                   # a JWT
    re.compile(r"(?i)\b(?:basic|bearer|token)\s+[A-Za-z0-9._~+/=\-]{6,}"),                              # an Authorization header
    re.compile(r"(?i)[A-Za-z0-9_.-]*(?:api[_-]?key|token|secret|passw(?:or)?d|pwd|credential|private[_-]?key|auth)[A-Za-z0-9_.-]*\s*[=:]\s*[\"']?[^\s\"'&]+"),
    re.compile(r"(?i)--?(?:password|passwd|pass|token|secret|api-key)(?:[=\s]+)\S+"),                    # a flag with its value
    re.compile(r"(?<=://)[^\s/@:]+:[^\s/@]+(?=@)"),                                                   # user:password@ of a URL
    re.compile(r"\b[0-9a-fA-F]{32,}\b"),
    re.compile(r"[A-Za-z0-9+/_\-]{40,}={0,2}"),
]
_pool_lock = threading.Lock()
_cache: dict[str, tuple[float, dict]] = {}
_building: dict[str, threading.Event] = {}
_executor: Optional[ThreadPoolExecutor] = None


def redact(text: str) -> str:
    """Blank what looks like a key, a token, a password, a credential in a URL or a long opaque string."""
    for rx in _SECRET:
        text = rx.sub("[…]", text)
    return text


def _line(value: Any, limit: int = SUMMARY_MAX, cap: int = 4000) -> str:
    """One short printable line. A text longer than ``cap`` was cut by the reader: its last, incomplete word goes first; secrets are blanked BEFORE the cut to ``limit``."""
    from .snapshot import printable
    if not isinstance(value, str):
        return ""
    if len(value) > cap:
        value = re.sub(r"\S*$", "", value[:cap])
    text = redact(re.sub(r"\s+", " ", value)).strip()
    text = printable(text)
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _iso(ts: Any) -> Optional[str]:
    from .models_view import _iso as iso
    ts = _epoch(ts)
    return iso(ts) if ts is not None else None


def _epoch(v: Any) -> Optional[float]:
    """An epoch in seconds from what a board stored: an int or float, a numeric string, or an ISO-8601 text (as ``kanban_db._to_epoch`` reads it)."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if v == v and abs(v) < 1e14 else None
    if isinstance(v, str) and v.strip():
        t = v.strip()
        try:
            return float(t)
        except ValueError:
            pass
        try:
            d = datetime.fromisoformat(t[:-1] + "+00:00" if t.endswith(("Z", "z")) else t)
        except ValueError:
            return None
        return (d if d.tzinfo else d.replace(tzinfo=timezone.utc)).timestamp()
    return None


# ---------------------------------------------------------------- the databases

def _ro(path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(f"{Path(path).resolve().as_uri()}?mode=ro", uri=True, timeout=BUSY_MS / 1000)
    try:
        con.execute("PRAGMA query_only = ON")
        con.execute(f"PRAGMA busy_timeout = {BUSY_MS}")
    except BaseException:
        con.close()   # a pragma that raises must not leave the file open
        raise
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
    """``{running: {agent: card}, done: {agent: {title, at}}}``: the running card of each agent (the latest started) and the last one it finished.
    Times are epochs in seconds whatever the board stored (an int, a numeric text or an ISO-8601 text)."""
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
                started = _epoch(run[0][0]) if run and run[0][0] else None
                started = started if started is not None else _epoch(r[3])
                limit = (run[0][1] if run and run[0][1] else None) or r[7]
                card = {"board": slug, "task_id": r[0], "title": r[2], "started": started, "max_runtime": limit,
                        "workspace_kind": r[4], "workspace_path": r[5], "branch": r[6]}
                if r[1] not in running or (started or 0) > (running[r[1]]["started"] or 0):
                    running[r[1]] = card
            for assignee, title, at in _rows(con, "SELECT assignee, title, MAX(completed_at) FROM tasks WHERE completed_at IS NOT NULL "
                                                  "AND status IN ('done', 'archived') AND assignee IS NOT NULL GROUP BY assignee"):
                when = _epoch(at)
                if when is not None and (assignee not in done or when > done[assignee]["at"]):
                    done[assignee] = {"title": title, "at": when}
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


def read_models(root: Path, starts: dict[str, float]) -> dict:
    """``{agent: candidate}``: the model of each agent's last successful request, in ONE grouped query bounded by the earliest run start (minus a grace)."""
    out: dict[str, str] = {}
    if not starts:
        return out
    try:
        con = _ro(root / "state" / "router.sqlite3")
    except (sqlite3.Error, OSError, ValueError):
        return out
    try:
        agents = list(starts)
        marks = ",".join("?" * len(agents))
        since = min(starts.values()) - 600
        for agent, cand, _ in _rows(con, f"SELECT agent, candidate, MAX(ts) FROM events WHERE outcome = 'ok' AND ts >= ? AND agent IN ({marks}) GROUP BY agent",
                                    (since, *agents)):
            if isinstance(cand, str):
                out[agent] = cand
    except sqlite3.Error:
        pass
    finally:
        con.close()
    return out


# ---------------------------------------------------------------- the worktree (git, read-only)

def _git(path: Path, *args: str) -> Optional[str]:
    """One read-only git command, no shell. The worktree's own config is the agent's: nothing in it may run (fsmonitor, hooks, an external diff, signature
    checks) and the system config is off."""
    cmd = ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotepath=off", "-c", f"core.hooksPath={os.devnull}",
           "-c", "log.showSignature=false", "-c", "diff.external=", "-c", "status.submoduleSummary=false", "-C", str(path), *args]
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1"}
    try:
        res = subprocess.run(cmd, capture_output=True, timeout=GIT_TIMEOUT_S, shell=False, env=env, check=False,   # noqa: S603
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except (OSError, subprocess.SubprocessError):
        return None
    return res.stdout.decode("utf-8", "replace") if res.returncode == 0 else None


def _base_branch(path: Path) -> Optional[str]:
    """``main``, or ``master`` when there is no ``main``; ``None`` when neither exists (then there is nothing to be ahead of)."""
    for name in ("main", "master"):
        if _git(path, "rev-parse", "--verify", "--quiet", f"refs/heads/{name}") is not None:
            return name
    return None


def status_letter(xy: str) -> str:
    """The one letter of a porcelain status: ``?`` untracked, else the first of U, A, D, R, C, M that either column holds."""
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
    changed_total = 0
    # --untracked-files=all lists a new folder file by file; gitignored paths (target/, node_modules/) stay out.
    out = _git(path, "status", "--porcelain", "-z", "--untracked-files=all", "--ignore-submodules=all")
    if out:
        every = parse_status(out)
        changed_total = len(every)
        changed = every[:CHANGED_MAX]
    base = _base_branch(path)
    log_out = _git(path, "log", f"{base}..HEAD", f"-n{COMMITS_MAX}", "--no-show-signature", "--format=%H%x1f%s%x1f%ct") if base else None
    for line in (log_out or "").splitlines():
        sha, _, rest = line.partition("\x1f")
        msg, _, ts = rest.partition("\x1f")
        if sha:
            commits.append({"sha": sha[:8], "message": _line(msg, 120), "at": _iso(float(ts)) if ts.isdigit() else None})
    last = 0.0
    stamps: dict[str, float] = {}
    for c in changed:   # at most CHANGED_MAX stats, each confined to the worktree
        try:
            target = (path / c["path"]).resolve()
            target.relative_to(path)
            stamps[c["path"]] = target.stat().st_mtime
        except (OSError, ValueError):
            continue
    if stamps:
        last = max(stamps.values())
        changed.sort(key=lambda c: -stamps.get(c["path"], 0.0))   # newest first; stable for the rest
    if commits and commits[0]["at"]:
        last = max(last, _epoch(commits[0]["at"]) or 0.0)
    return {"path": str(path), "branch": _line(card.get("branch"), 80) or None, "changed": changed, "changed_total": changed_total, "commits": commits, "last_write_at": _iso(last) if last else None}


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
        return f"{name}: {_line(cmd, SUMMARY_MAX - len(name) - 2, ARG_CAP)}" if cmd else name
    path = _arg(args, "path", "file_path", "filepath", "file", "filename", "target")
    if path:
        return f"{name} {_line(path, SUMMARY_MAX - len(name) - 1, ARG_CAP)}"
    q = _arg(args, "pattern", "query", "q", "regex", "url", "name", "task", "title")
    return f"{name}: {_line(q, SUMMARY_MAX - len(name) - 2, ARG_CAP)}" if q else name


def _steps_sql() -> str:
    """The latest assistant messages of a session, one row per tool call; the names and the few short arguments are pulled out by SQLite's JSON1, so a
    ``write_file`` with a megabyte of content costs nothing and a message with a call that is not valid JSON is simply a message."""
    cols = ",\n  ".join(f"CASE WHEN json_valid(c.args) THEN substr(json_extract(c.args, '$.{k}'), 1, {ARG_CAP + 1}) END" for k in ARG_KEYS)
    return f"""
WITH recent AS (
  SELECT id, timestamp, substr(content, 1, {TEXT_CAP + 1}) AS content, (reasoning IS NOT NULL AND reasoning != '') AS thought, tool_calls
  FROM messages WHERE session_id = ? AND role = 'assistant' ORDER BY id DESC LIMIT ?),
calls AS (
  SELECT r.id, r.timestamp, r.content, r.thought, j.key AS k, json_extract(j.value, '$.function.name') AS name,
         json_extract(j.value, '$.function.arguments') AS args
  FROM recent r LEFT JOIN json_each(CASE WHEN json_valid(r.tool_calls) THEN r.tool_calls ELSE '[]' END) j)
SELECT c.id, c.timestamp, c.content, c.thought, c.k, c.name,
  {cols}
FROM calls c ORDER BY c.id DESC, c.k DESC"""


def read_activity(hermes_root: Path, agent: str, run_start: Optional[float]) -> list[dict]:
    """The latest steps (newest first) of the agent's session for THIS run: the latest ``kanban`` session that started with it. None, no steps."""
    if not AGENT_RE.match(agent) or run_start is None:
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
        ses = _rows(con, "SELECT id FROM sessions WHERE source = 'kanban' AND started_at >= ? ORDER BY started_at DESC LIMIT 1", (run_start - SESSION_SLACK_S,))
        if not ses:
            return []
        seen_msg: set[int] = set()
        for row in _rows(con, _steps_sql(), (ses[0][0], SCAN_MESSAGES)):
            mid, ts, content, thought, key, name = row[:6]
            at = _iso(ts)
            if name:
                args = {k: v for k, v in zip(ARG_KEYS, row[6:]) if isinstance(v, str) and v}
                items.append({"at": at, "kind": "tool", "tool": _line(name, 40), "summary": summarize_call(name, args)})
            if mid in seen_msg:
                continue
            seen_msg.add(mid)
            text = _line(content, SUMMARY_MAX, TEXT_CAP) if isinstance(content, str) else ""
            if text:
                items.append({"at": at, "kind": "message", "tool": None, "summary": text})
            elif not name and thought:
                items.append({"at": at, "kind": "thinking", "tool": None, "summary": ""})
            if len(items) >= ACTIVITY_MAX * 2:
                break
    except sqlite3.Error:
        return []
    finally:
        con.close()
    return items[:ACTIVITY_MAX]


# ---------------------------------------------------------------- the snapshot

def _pool() -> ThreadPoolExecutor:
    global _executor
    with _pool_lock:
        if _executor is None:
            _executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="oc-work")
        return _executor


def build(root: Path, now: Optional[float] = None, hermes_root: Optional[Path] = None) -> dict:
    from .factory_view import _hermes_root
    from .models_view import _yaml, label_of
    now = time.time() if now is None else now
    hroot = hermes_root if hermes_root is not None else _hermes_root()
    roster = _yaml(root / "agents" / "roster.yaml")
    listed = [a for a in (roster.get("agents") or []) if isinstance(a, dict) and isinstance(a.get("id"), str) and AGENT_RE.match(a["id"])] if isinstance(roster.get("agents"), list) else []
    cards = read_cards(hroot) if hroot is not None else {"running": {}, "done": {}}
    names = [a["id"] for a in listed]
    for extra in cards["running"]:   # a worker that is not in the roster (a test agent) is still working
        if extra not in names and AGENT_RE.match(str(extra)):
            names.append(extra)
    meta = {a["id"]: a for a in listed}
    working = {n: cards["running"][n] for n in names if n in cards["running"]}
    fac = read_factory(root, [c["task_id"] for c in working.values()])
    models = read_models(root, {n: c["started"] for n, c in working.items() if c["started"] is not None})
    # git and the session store, one task per working agent, four at a time, all of them within the build's budget
    tasks = {n: _pool().submit(lambda c=c, n=n: (read_worktree(root, c), read_activity(hroot, n, c["started"]) if hroot is not None else []))
             for n, c in working.items()}
    wait(list(tasks.values()), timeout=BUILD_BUDGET_S)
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
            fut = tasks[n]
            if fut.done() and fut.exception() is None:
                out["worktree"], out["activity"] = fut.result()
            elif not fut.done():
                fut.cancel()   # past the budget: this agent shows its card without the slow parts
        agents.append(out)
    agents.sort(key=lambda a: (not a["working"], a["name"]))
    return {"ok": True, "generated_at": _iso(now), "agents": agents}


def read(now: Optional[float] = None, *, ttl: float = TTL_S, hermes_root: Optional[Path] = None) -> dict:
    """``{configured: false}`` with no factory; else the snapshot, cached ``ttl`` s. One build at a time and never under the lock: while one runs, the
    others get the last snapshot (flagged ``cached``), or wait for the first one. A failed build serves the last good one flagged ``stale``."""
    from .factory_view import factory_root
    root = factory_root()
    if root is None:
        return {"ok": True, "configured": False}
    clock = time.time() if now is None else now
    key = str(root)
    while True:
        with _pool_lock:
            hit = _cache.get(key)
            if hit and clock - hit[0] < ttl:
                return {**hit[1], "cached": True}
            running = _building.get(key)
            if running is None:
                mine = _building[key] = threading.Event()
                break
            if hit:
                return {**hit[1], "cached": True}
        running.wait(BUILD_BUDGET_S + 4)   # the very first read, while another one is still building it
        with _pool_lock:
            hit = _cache.get(key)
            if hit:
                return {**hit[1], "cached": True}
            if _building.get(key) is running:
                return {"ok": False, "configured": True, "reason": "busy"}
    try:
        body = {"ok": True, "configured": True, **build(root, clock, hermes_root)}
        stamp = time.time() if now is None else now   # when it was READY, so a slow build is not born stale
        with _pool_lock:
            _cache[key] = (stamp, body)
        return {**body, "cached": False}
    except Exception as exc:   # noqa: BLE001 - a locked or half-written file: the last good read, flagged
        log.warning("hermes-officecraft work read failed: %s", type(exc).__name__)
        if hit:
            return {**hit[1], "cached": True, "stale": True}
        return {"ok": False, "configured": True, "reason": type(exc).__name__}
    finally:
        with _pool_lock:
            _building.pop(key, None)
        mine.set()


def reset() -> None:
    with _pool_lock:
        _cache.clear()
