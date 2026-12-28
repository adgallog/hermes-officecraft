"""The « Fábrica » read: what the software factory's boards and state say about how its agents are doing. Read-only.

Nothing is executed and nothing is written: the factory's own files are opened read-only (``state/factory.sqlite``,
``state/alerts.jsonl``) and so are the boards' databases (the same read-only connection ``snapshot.py`` uses). In particular
``factory alerts`` is NOT called: it marks the alerts seen. Nor is ``factory scorecard`` run as a subprocess: a plugin has no
capability for that and the numbers are plain reads, so ``build_scorecard`` below re-implements the factory's definitions
(``factory/board/scorecard.py``) and a test holds the two together on the same data.

Where the factory is: ``OFFICECRAFT_FACTORY_ROOT`` (an environment variable), else ``{"root": "..."}`` in ``factory.json`` of this plugin's
data folder, else the folder ``Fabrica de APPS`` next to the Hermes root. A root counts only when ``state/factory.sqlite`` is there; no
root, no ``factory`` read (``/health`` does not announce it and the page shows no tab).

The answer is cached for ``TTL_S`` seconds per product and computed with a time limit: a slow disk or a locked database answers the last
good read (flagged ``stale``), never blocks ``/live``, which this module is not part of.
"""

import json
import logging
import os
import re
import sqlite3
import statistics
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from pathlib import Path
from typing import Any, Optional

log = logging.getLogger(__name__)

ENV_ROOT = "OFFICECRAFT_FACTORY_ROOT"
CONFIG_FILE = "factory.json"
FOLDER = "Fabrica de APPS"
PITCH_BOARD = "factory"           # the board of the ideas and the alerts (factory/board/apply.py)
TTL_S = 60.0
TIMEOUT_S = 10.0
CRASH_OUTCOMES = ("crashed", "timed_out", "spawn_failed")
WORKER_OUTCOMES = ("completed", "crashed", "timed_out", "spawn_failed", "gave_up", "reclaimed")
PAUSE_NOTE = "factory: paused by the owner"   # factory/board/pause.py: a run `pause --now` ended is not an attempt
FLAG_STRIKES = 2                  # factory/board/scorecard.py FLAG_STRIKES
BLOCKED_LONG_S = 24 * 3600        # a card blocked for longer than this is « not done »
REPEAT_WINDOW_S = 7 * 86400       # « repeats » looks at the last week
LIST_MAX = 40                     # rows of each list served
TEXT_MAX = 200

_pool_lock = threading.Lock()
_pool: Optional[ThreadPoolExecutor] = None
_cache: dict[str, tuple[float, dict]] = {}
_cache_lock = threading.Lock()
_inflight: dict[str, Future] = {}   # cache key -> the build being computed: one at a time per key


class UnknownProduct(Exception):
    """The product asked for is not one of the factory's (never confused with a KeyError of the code itself)."""


# ---------------------------------------------------------------- where the factory is

def _hermes_root() -> Optional[Path]:
    try:
        from hermes_constants import get_default_hermes_root
        return Path(get_default_hermes_root())
    except Exception:   # noqa: BLE001 - an older Hermes: the same derivation as sprites.py
        try:
            from .sprites import sprites_root
            return sprites_root().parent
        except Exception:   # noqa: BLE001
            return None


def _is_root(path: Path) -> bool:
    try:
        return (path / "state" / "factory.sqlite").is_file()
    except OSError:
        return False


def factory_root() -> Optional[Path]:
    """The factory's folder, or ``None`` when there is none (then nothing of this module is announced)."""
    env = os.environ.get(ENV_ROOT, "").strip()
    if env:
        return Path(env) if _is_root(Path(env)) else None
    try:
        from . import audit
        raw = json.loads((audit.data_dir() / CONFIG_FILE).read_text(encoding="utf-8"))
        if isinstance(raw, dict) and isinstance(raw.get("root"), str) and raw["root"].strip():
            return Path(raw["root"]) if _is_root(Path(raw["root"])) else None
    except Exception:   # noqa: BLE001 - no data folder, no file, a damaged one: the default below
        pass
    base = _hermes_root()
    guess = base.parent / FOLDER if base is not None else None
    return guess if guess is not None and _is_root(guess) else None


def configured() -> bool:
    return factory_root() is not None


# ---------------------------------------------------------------- small readers

def _text(value: Any, limit: int = TEXT_MAX) -> str:
    from .snapshot import printable
    return printable(re.sub(r"\s+", " ", value[:limit * 2]))[:limit] if isinstance(value, str) else ""


def _ro(path: Path) -> sqlite3.Connection:
    from .snapshot import _ro as ro
    return ro(path)


def _factory_db(root: Path) -> dict:
    """``{products, strikes, alerts, cards}`` of ``state/factory.sqlite``; a table that is missing answers empty."""
    out: dict = {"products": [], "strikes": [], "alerts": [], "cards": {}}
    path = root / "state" / "factory.sqlite"
    con = _ro(path)
    try:
        def rows(sql: str):
            try:
                return con.execute(sql).fetchall()
            except sqlite3.OperationalError as exc:
                if "no such" in str(exc):   # a factory that never wrote strikes or alerts has no such table: that is an empty list
                    return []
                raise   # locked, damaged, not a database: an error, never « an empty factory »
        out["products"] = [{"slug": r[0], "name": r[1], "board": r[2], "status": r[3]} for r in rows("SELECT slug, name, board, status FROM products ORDER BY created_at")]
        out["strikes"] = [{"agent": r[0], "task_id": r[1], "kind": r[2], "ts": r[3]} for r in rows("SELECT agent, task_id, kind, ts FROM strikes")]
        out["alerts"] = [{"ts": r[0], "product": r[1], "task_id": r[2], "message": r[3], "card": r[4], "seen": bool(r[5]), "key": r[6]} for r in rows("SELECT ts, product, task_id, message, alert_card, seen, key FROM alerts ORDER BY ts DESC LIMIT 200")]
        agent = "agent" if "agent" in {r[1] for r in con.execute("PRAGMA table_info(cards)")} else "NULL"
        out["cards"] = {r[0]: {"product": r[1], "kind": r[2], "stage": r[3], "state": r[4], "agent": r[5]} for r in rows(f"SELECT task_id, product, kind, stage, state, {agent} FROM cards")}
    finally:
        con.close()
    return out


def _alerts_jsonl(root: Path) -> list[dict]:
    """``state/alerts.jsonl`` read as it is (read-only; the file may be absent: no alert was ever raised)."""
    path = root / "state" / "alerts.jsonl"
    out: list[dict] = []
    try:
        lines = path.read_text(encoding="utf-8").splitlines()[-500:]
    except OSError:
        return out
    for line in lines:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict) and isinstance(row.get("message"), str):
            out.append({"ts": row.get("ts") if isinstance(row.get("ts"), (int, float)) else None, "key": _text(row.get("key"), 120),
                        "product": _text(row.get("product"), 64) or None, "task_id": _text(row.get("task_id"), 64) or None,
                        "message": _text(row["message"]), "card": _text(row.get("alert_card"), 64) or None})
    return out


def _board_paths(slugs: set[str]) -> dict[str, Path]:
    from hermes_cli.kanban_db_boards import list_boards
    return {m["slug"]: Path(m["db_path"]) for m in list_boards(include_archived=True) if m.get("slug") in slugs and m.get("db_path")}


def _cols(con: sqlite3.Connection, table: str) -> set[str]:
    try:
        return {r[1] for r in con.execute(f"PRAGMA table_info({table})")}
    except sqlite3.Error:
        return set()


def _epoch(value: Any) -> Optional[float]:
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None


def read_board_facts(path: Path) -> dict:
    """The cards, their worker runs and their blocked / gave-up events of one board (read-only)."""
    out: dict = {"tasks": [], "runs": {}, "blocked": {}, "blocked_at": {}, "gave": set()}
    if not path.is_file():
        return out
    con = _ro(path)
    try:
        have = _cols(con, "tasks")
        if not {"id", "title", "status"} <= have:
            return out
        wanted = [c for c in ("id", "title", "status", "assignee", "created_at", "completed_at") if c in have]
        for row in con.execute(f"SELECT {', '.join(wanted)} FROM tasks"):
            r = dict(zip(wanted, row))
            out["tasks"].append({"id": r["id"], "title": r.get("title") or "", "status": r["status"], "assignee": r.get("assignee") or None,
                                 "created": _epoch(r.get("created_at")), "completed": _epoch(r.get("completed_at"))})
        run_cols = _cols(con, "task_runs")
        if {"task_id", "outcome", "started_at"} <= run_cols:
            wanted = [c for c in ("task_id", "profile", "outcome", "started_at", "ended_at", "worker_pid", "metadata", "error") if c in run_cols]
            for row in con.execute(f"SELECT {', '.join(wanted)} FROM task_runs ORDER BY id"):
                r = dict(zip(wanted, row))
                out["runs"].setdefault(r["task_id"], []).append({
                    "profile": r.get("profile") or None, "outcome": r.get("outcome"), "started": _epoch(r.get("started_at")), "ended": _epoch(r.get("ended_at")),
                    "pid": r.get("worker_pid"), "protocol": _is_protocol(r.get("metadata"), r.get("error")),
                    "paused": r.get("outcome") == "reclaimed" and PAUSE_NOTE in str(r.get("error") or "")})
        if {"task_id", "kind", "created_at"} <= _cols(con, "task_events"):
            for tid, kind, at in con.execute("SELECT task_id, kind, created_at FROM task_events WHERE kind IN ('blocked', 'gave_up') ORDER BY id"):
                if kind == "blocked":
                    out["blocked"][tid] = out["blocked"].get(tid, 0) + 1
                    out["blocked_at"][tid] = _epoch(at)
                else:
                    out["gave"].add(tid)
    finally:
        con.close()
    return out


def _is_protocol(metadata: Any, error: Any) -> bool:
    """A run marked ``protocol_violation`` in its metadata (Hermes dispatcher) or whose error says so (``scorecard._is_protocol``)."""
    flagged = False
    if isinstance(metadata, str) and metadata.lstrip().startswith("{"):
        try:
            flagged = bool(json.loads(metadata).get("protocol_violation"))
        except (ValueError, AttributeError):
            flagged = False
    return flagged or (isinstance(error, str) and "protocol violation" in error.lower())


def _is_worker_run(run: dict) -> bool:
    """A real attempt by a worker; a zero-length synthetic run (a card completed or blocked by hand) is not one (``scorecard._is_worker_run``)."""
    if run["outcome"] == "blocked":
        return bool(run["pid"])
    return run["outcome"] in WORKER_OUTCOMES and not run.get("paused")


# ---------------------------------------------------------------- the numbers

def gate_title(title: str) -> bool:
    from .factory import gate_name
    return gate_name(title) is not None


def build(root: Path, product: Optional[str] = None, now: Optional[float] = None) -> dict:
    """Everything the tab shows, from the factory's files and boards. Raises ``UnknownProduct`` for an unknown product."""
    now = time.time() if now is None else now
    fdb = _factory_db(root)
    products = fdb["products"]
    if product and not any(p["slug"] == product for p in products):
        raise UnknownProduct(product)
    chosen = [p for p in products if not product or p["slug"] == product]
    slug_of_board = {p["board"]: p["slug"] for p in chosen}
    boards = ([PITCH_BOARD] if not product else []) + [p["board"] for p in chosen]
    paths = _board_paths(set(boards))

    stats: dict[str, dict] = {}

    def agent(name: str) -> dict:
        return stats.setdefault(name, {"agent": name, "cards": 0, "done": 0, "runs": 0, "retries": 0, "crashes_timeouts": 0, "protocol_violations": 0,
                                       "blocks": 0, "given_up": 0, "durations": [], "strikes": {}})

    wins: list[dict] = []
    failures: list[dict] = []
    undone: list[dict] = []
    partial: list[str] = []
    gates = {"waiting": 0, "rejected": 0}
    for board in boards:
        if board not in paths:
            partial.append(board)
            continue
        try:
            facts = read_board_facts(paths[board])
        except sqlite3.Error:
            partial.append(board)
            continue
        label = slug_of_board.get(board)
        for t in facts["tasks"]:
            runs_all = facts["runs"].get(t["id"], [])
            title = _text(t["title"])
            if not t["assignee"]:   # a paused product's card is unassigned for the pause: the factory's record says whose it is
                t = {**t, "assignee": (fdb["cards"].get(t["id"]) or {}).get("agent") or None}
            # gates: unassigned, so they are not in the scorecard; a rejected one is « not done » until the factory has revised the work
            if not t["assignee"]:
                registered = fdb["cards"].get(t["id"])
                is_gate = gate_title(t["title"]) and (registered or {}).get("kind") == "gate"
                if is_gate and t["status"] == "blocked":
                    # « not done » only while the factory has not answered the rejection (its rework card is made when the gate is processed)
                    if registered is not None and registered.get("state") != "open":
                        continue
                    gates["rejected"] += 1
                    undone.append({"kind": "rejected_gate", "product": label, "board": board, "task": t["id"], "title": title, "agent": None, "at": facts["blocked_at"].get(t["id"])})
                elif is_gate and t["status"] == "ready":
                    gates["waiting"] += 1
                continue
            workers = [r for r in runs_all if _is_worker_run(r)]
            if t["status"] == "archived" and not runs_all:
                continue
            s = agent(t["assignee"])
            s["cards"] += 1
            s["done"] += t["status"] == "done"
            s["retries"] += max(0, len(workers) - 1)
            s["blocks"] += facts["blocked"].get(t["id"], 0)
            gave = t["id"] in facts["gave"] or any(r["outcome"] == "gave_up" for r in runs_all)
            if gave:
                s["given_up"] += 1
                failures.append({"kind": "gave_up", "agent": t["assignee"], "product": label, "board": board, "task": t["id"], "title": title, "at": facts["blocked_at"].get(t["id"]) or t["completed"]})
                undone.append({"kind": "gave_up", "agent": t["assignee"], "product": label, "board": board, "task": t["id"], "title": title, "at": facts["blocked_at"].get(t["id"]) or t["created"]})
            for r in workers:
                rs = agent(r["profile"] or t["assignee"])
                rs["runs"] += 1
                if r["outcome"] in CRASH_OUTCOMES:
                    rs["crashes_timeouts"] += 1
                    failures.append({"kind": "timeout" if r["outcome"] == "timed_out" else "crash", "agent": r["profile"] or t["assignee"], "product": label, "board": board,
                                     "task": t["id"], "title": title, "at": r["ended"] or r["started"]})
                if r["protocol"]:
                    rs["protocol_violations"] += 1
                    failures.append({"kind": "protocol", "agent": r["profile"] or t["assignee"], "product": label, "board": board, "task": t["id"], "title": title, "at": r["ended"] or r["started"]})
                if r["ended"] is not None and r["started"] is not None:
                    rs["durations"].append(float(r["ended"] - r["started"]))
            if t["status"] == "done" and len(workers) <= 1 and not gave:
                wins.append({"agent": t["assignee"], "product": label, "board": board, "task": t["id"], "title": title, "at": t["completed"], "runs": len(workers)})
            if t["status"] == "blocked":
                since = facts["blocked_at"].get(t["id"])
                failures.append({"kind": "blocked", "agent": t["assignee"], "product": label, "board": board, "task": t["id"], "title": title, "at": since})
                if since is not None and now - since > BLOCKED_LONG_S:
                    undone.append({"kind": "blocked_long", "agent": t["assignee"], "product": label, "board": board, "task": t["id"], "title": title, "at": since})

    in_product = {tid for tid, c in fdb["cards"].items() if c["product"] == product} if product else None
    for row in fdb["strikes"]:
        if in_product is not None and row["task_id"] not in in_product:
            continue
        s = agent(row["agent"])
        s["strikes"][row["kind"]] = s["strikes"].get(row["kind"], 0) + 1
        if row["kind"] == "protocol":
            s["protocol_violations"] += 1

    agents, flags = [], []
    for name in sorted(stats):
        s = stats[name]
        total = sum(s["strikes"].values())
        agents.append({"agent": name, "cards": s["cards"], "done": s["done"], "runs": s["runs"], "retries": s["retries"],
                       "crashes_timeouts": s["crashes_timeouts"], "protocol_violations": s["protocol_violations"], "blocks": s["blocks"],
                       "given_up": s["given_up"],
                       "median_seconds": round(statistics.median(s["durations"]), 1) if s["durations"] else None,
                       "total_seconds": round(sum(s["durations"]), 1), "strikes": dict(sorted(s["strikes"].items())), "strike_total": total})
        if total >= FLAG_STRIKES:
            flags.append(f"{name}: {total} strikes ({', '.join(f'{k} {v}' for k, v in sorted(s['strikes'].items()))})")
        if s["given_up"]:
            flags.append(f"{name}: {s['given_up']} card(s) given up")

    # alerts: the jsonl is the record; the row of the DB with the same `key` (else the same alert card) adds the `seen` flag
    seen_keys = {a["key"] for a in fdb["alerts"] if a["seen"] and a["key"]}
    seen_cards = {a["card"] for a in fdb["alerts"] if a["seen"] and a["card"]}
    alerts = []
    for a in _alerts_jsonl(root):
        if product and a["product"] != product:
            continue
        alerts.append({**a, "seen": a["key"] in seen_keys or (a["card"] is not None and a["card"] in seen_cards)})
        failures.append({"kind": "alert", "agent": None, "product": a["product"], "board": PITCH_BOARD, "task": a["card"] or a["task_id"], "title": a["message"], "at": a["ts"]})
    alerts.sort(key=lambda a: a["ts"] or 0, reverse=True)

    newest = lambda rows: sorted(rows, key=lambda r: r.get("at") or 0, reverse=True)   # noqa: E731
    return {
        "product": product,
        "products": [{"slug": p["slug"], "name": _text(p["name"], 80), "board": p["board"], "status": p["status"]} for p in products],
        "scorecard": {"agents": agents, "flags": flags},
        "wins": newest(wins)[:LIST_MAX],
        "failures": newest(failures)[:LIST_MAX],
        "repeats": repeats(failures, now),
        "undone": newest(undone)[:LIST_MAX],
        "alerts": alerts[:LIST_MAX],
        "gates": gates,
        "partial": partial,
    }


def pattern(message: str) -> str:
    """The shape of an alert message, so that the same failure on another card or product counts as the same one: card ids and numbers
    are folded (« t_1a2b3c4d », « 3 times »), the case and the blanks too."""
    text = re.sub(r"\bt_[0-9a-f]{8}\b", "#", message.lower())
    text = re.sub(r"\d+", "#", text)
    return re.sub(r"\s+", " ", text).strip()[:120]


def repeats(failures: list[dict], now: float) -> list[dict]:
    """What happens again: the same agent failing the same way (crash, timeout, protocol, gave up), or the same alert, at least twice in
    the last ``REPEAT_WINDOW_S``. Blocks are not repeats (a block is a decision, not a failure). Most frequent first."""
    groups: dict[tuple, dict] = {}
    for f in failures:
        if f["kind"] == "blocked" or (f.get("at") is not None and now - f["at"] > REPEAT_WINDOW_S):
            continue
        key = ("alert", pattern(f["title"])) if f["kind"] == "alert" else (f["kind"], f["agent"])
        g = groups.setdefault(key, {"kind": f["kind"], "agent": f["agent"], "label": f["title"] if f["kind"] == "alert" else None, "count": 0, "last": None, "products": set()})
        g["count"] += 1
        g["last"] = max(g["last"] or 0, f.get("at") or 0) or None
        if f.get("product"):
            g["products"].add(f["product"])
    rows = [{**g, "products": sorted(g["products"])} for g in groups.values() if g["count"] >= 2]
    return sorted(rows, key=lambda g: (-g["count"], -(g["last"] or 0)))[:LIST_MAX]


# ---------------------------------------------------------------- the cached, time-limited read

def _executor() -> ThreadPoolExecutor:
    global _pool
    with _pool_lock:
        if _pool is None:
            _pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="officecraft-factory")
        return _pool


def reset() -> None:
    """Forget the cache (tests, and nothing else)."""
    with _cache_lock:
        _cache.clear()
        _inflight.clear()


def read(product: Optional[str] = None, *, now: Optional[float] = None, ttl: float = TTL_S, timeout: float = TIMEOUT_S) -> dict:
    """``{configured, ...}``. Cached ``ttl`` s per product; on a timeout or an error the last good answer is served with ``stale`` set
    (an answer that never existed is ``ok: false`` with the reason). An unknown product is ``unknown_product``."""
    root = factory_root()
    if root is None:
        return {"ok": True, "configured": False}
    key = f"{root}|{product or ''}"
    clock = time.time() if now is None else now
    with _cache_lock:
        hit = _cache.get(key)
    if hit and clock - hit[0] < ttl:
        return {**hit[1], "cached": True}
    with _cache_lock:   # at most one build in flight per key: a second reader waits for the first one's answer
        fut = _inflight.get(key)
        if fut is None or fut.done():
            fut = _executor().submit(build, root, product, clock)
            _inflight[key] = fut
            fut.add_done_callback(lambda f, k=key: _forget(k, f))
    try:
        data = fut.result(timeout=timeout)
    except UnknownProduct:
        return {"ok": False, "configured": True, "reason": "unknown_product"}
    except FutureTimeout:
        log.warning("hermes-officecraft factory read timed out after %ss", timeout)
        if fut.cancel():   # still queued: it never runs; one already running cannot be stopped, and the next reader joins it
            _forget(key, fut)
        return _stale(hit, "timeout")
    except Exception as exc:   # noqa: BLE001 - a locked or half-written database: the page keeps the last good read
        log.warning("hermes-officecraft factory read failed: %s", type(exc).__name__)
        return _stale(hit, type(exc).__name__)
    body = {"ok": True, "configured": True, "at": clock, "root": root.name, **data}
    with _cache_lock:
        _cache[key] = (clock, body)
    return {**body, "cached": False}


def _forget(key: str, fut: Future) -> None:
    with _cache_lock:
        if _inflight.get(key) is fut:
            del _inflight[key]


def _stale(hit: Optional[tuple[float, dict]], reason: str) -> dict:
    if hit:
        return {**hit[1], "cached": True, "stale": True, "reason": reason}
    return {"ok": False, "configured": True, "reason": reason}
