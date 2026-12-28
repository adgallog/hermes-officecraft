"""The software factory on the kanban (an owner-approval gate, an alert), as Officecraft sees and answers it.

The factory (a separate project that runs on Hermes' kanban) puts two kinds of card in front of its owner:

* a GATE: ``✋ <name> gate: owner approves (Done) or rejects (Blocked + comment)``, unassigned, on the product's board. The
  factory's watcher reads the owner's answer from the card: ``Done`` = approved (``_gate_done``); ``Blocked`` = rejected, and
  after a grace period it takes the reason from the ``reason`` of the card's last ``blocked`` event plus the comments of authors
  that are neither the factory nor one of its agents (``_owner_reason``), then writes a plan-revision / rework card from it.
* an ALERT: an unassigned card ``⚠ <product>: <message>`` on the board ``factory``, born ``blocked`` (older ones are in triage). Nothing in
  the factory reads its status (the watcher never loads an ``alert`` card back); the owner closes it by archiving it (``ack_alert``), never by unblocking.

This module holds what both halves share: the recognition of a gate / an alert from a card's title, the three orders
(``approve_gate``, ``reject_gate``, ``ack_alert``, run by ``orders.py`` inside its lock, journal and replay table) and the
list of alerts the owner has already read (Officecraft's own file in its data folder; the card is not touched).

A gate is recognised by its title AND by being unassigned: a work card (assigned) or a checkpoint (``⚙ checkpoint ...``) never
is one, whatever its title says. Only a gate that is ``ready`` (its parents are done) is actionable; the others wait.
"""

import json
import logging
import os
import re
import tempfile
import threading
import time
from pathlib import Path
from typing import Any, Optional

log = logging.getLogger(__name__)

ALERT_BOARD = "factory"
GATE_RE = re.compile(r"^✋\s*(?P<name>[A-Za-z][A-Za-z0-9_-]{0,31})\s+gate\b")
ALERT_MARK = "⚠"
ACK_FILE = "acked_alerts.json"
ACK_KEEP = 500                  # acknowledged alerts remembered (the newest)
BODY_MAX = 16000                # characters of a gate's / alert's body served to the page (a real plan gate is ~4500; only ready gates are served)
COMMENTS_MAX = 3                # latest comments served with a gate
COMMENT_MAX = 600
APPROVE_RESULT = "Approved by the owner (Officecraft)."
# The factory reads a reason that STARTS with a cancel verb (« Cancela la app vieja del menú ») as « cancel the whole product ». A
# rejection only asks for changes, so it never starts with the owner's words; cancelling is its own order.
REJECT_PREFIX = "Cambios pedidos: "

_ack_lock = threading.Lock()


_ids_lock = threading.Lock()
_ids_cache: dict = {"at": 0.0, "root": None, "ids": None}
IDS_TTL_S = 10.0


def factory_gate_ids() -> Optional[set]:
    """The ids of the cards the factory registered as gates (``cards.kind = 'gate'`` of ``state/factory.sqlite``, read-only), or ``None``
    when no factory is configured (then the title alone decides) or its state cannot be read (logged; the title decides then too).
    Kept ``IDS_TTL_S`` seconds: ``/live`` asks every few seconds."""
    from . import factory_view
    root = factory_view.factory_root()
    if root is None:
        return None
    with _ids_lock:
        if _ids_cache["root"] == root and time.time() - _ids_cache["at"] < IDS_TTL_S:
            return _ids_cache["ids"]
    try:
        con = factory_view._ro(root / "state" / "factory.sqlite")
        try:
            ids = {r[0] for r in con.execute("SELECT task_id FROM cards WHERE kind = 'gate'")}
        finally:
            con.close()
    except Exception as exc:   # noqa: BLE001 - locked or damaged: the title decides, and it is said
        log.warning("hermes-officecraft factory gates not read: %s", type(exc).__name__)
        return None
    with _ids_lock:
        _ids_cache.update(at=time.time(), root=root, ids=ids)
    return ids


def reset_ids() -> None:
    with _ids_lock:
        _ids_cache.update(at=0.0, root=None, ids=None)


def is_gate(task_id: Any, title: Any, assignee: Any = None) -> Optional[str]:
    """The gate's name when this card is a real factory gate: the title and no assignee, and, when a factory is configured, the card is
    registered by the factory as a gate. ``None`` otherwise."""
    name = gate_name(title, assignee)
    if name is None:
        return None
    ids = factory_gate_ids()
    return name if ids is None or task_id in ids else None


def is_gate_card(conn, task: str) -> bool:
    row = conn.execute("SELECT title, assignee FROM tasks WHERE id = ?", (task,)).fetchone()
    return row is not None and is_gate(task, row[0], row[1]) is not None


def gate_name(title: Any, assignee: Any = None) -> Optional[str]:
    """``plan`` / ``design`` / ``release`` for the title of a gate, ``None`` for anything else (an assigned card never is one)."""
    if not isinstance(title, str) or assignee:
        return None
    found = GATE_RE.match(title.strip())
    return found.group("name") if found else None


def is_alert_title(title: Any) -> bool:
    return isinstance(title, str) and title.strip().startswith(ALERT_MARK)


def multiline(value: Any, limit: int) -> str:
    """A body as plain text the page may draw: each line cleaned like a title (``snapshot.printable``), line breaks kept, bounded."""
    from .snapshot import printable
    if not isinstance(value, str):
        return ""
    lines = [printable(line.rstrip()) for line in value[:limit * 2].replace("\r\n", "\n").replace("\r", "\n").split("\n")]
    text = "\n".join(lines).strip()
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def read_details(con, ids: list[str]) -> dict[str, dict]:
    """``{card: {body, comments: [{author, body, at}]}}`` for the given cards of one board (read-only connection). A board
    without the columns answers nothing for them: the details are a help for the owner, never a requirement."""
    from .snapshot import _columns, _name, task_epoch
    out: dict[str, dict] = {i: {"body": "", "cut": False, "comments": []} for i in ids}
    if not ids:
        return out
    marks = ",".join("?" * len(ids))
    try:
        if "body" in _columns(con, "tasks"):
            for tid, body in con.execute(f"SELECT id, body FROM tasks WHERE id IN ({marks})", ids):
                out[tid]["body"] = multiline(body, BODY_MAX)
                out[tid]["cut"] = isinstance(body, str) and len(body.strip()) > BODY_MAX
        if {"task_id", "author", "body"} <= _columns(con, "task_comments"):
            order = "created_at DESC, id DESC" if "created_at" in _columns(con, "task_comments") else "id DESC"
            have_at = "created_at" in _columns(con, "task_comments")
            for tid in ids:
                rows = con.execute(f"SELECT author, body{', created_at' if have_at else ''} FROM task_comments WHERE task_id = ? ORDER BY {order} LIMIT {COMMENTS_MAX}", (tid,)).fetchall()
                out[tid]["comments"] = [{"author": _name(r[0]) or "?", "body": multiline(r[1], COMMENT_MAX), "at": task_epoch(r[2]) if have_at else None}
                                        for r in reversed(rows)]
    except Exception as exc:   # noqa: BLE001 - sqlite3.Error, or one damaged row
        log.warning("hermes-officecraft gate details not read: %s", type(exc).__name__)
    return out


def annotate_board(con, slug: str, tasks: list[dict], raw_titles: dict[str, str]) -> None:
    """Mark the cards of a board that are a gate (``gate``; ``rejected`` once blocked) or an alert (``alert``) and attach what the owner needs to judge them.

    ``tasks`` = the served cards; ``raw_titles`` = id -> the title as stored (the served one is cleaned). A gate is marked while it
    is ``ready`` (actionable) or ``todo`` (coming: ``wait``); an alert on the board ``factory`` while it is not done / archived."""
    want: list[str] = []
    ids = factory_gate_ids()
    for t in tasks:
        name = gate_name(raw_titles.get(t["id"]), t.get("assignee"))
        if name and ids is not None and t["id"] not in ids:
            name = None   # a card that merely carries the title: the factory never registered it as a gate
        if name and t["status"] in ("ready", "todo"):
            t["gate"] = {"name": name, "wait": t["status"] != "ready"}
            if t["status"] == "ready":
                want.append(t["id"])
        elif name and t["status"] == "blocked":
            t["gate"] = {"name": name, "wait": False, "rejected": True}   # answered: it waits for the factory's rework, it is not decided again
        elif is_alert_row(slug, raw_titles.get(t["id"]), t.get("assignee")) and t["status"] not in ("done", "archived"):
            t["alert"] = True
            want.append(t["id"])
    if not want:
        return
    acked = read_acked()
    details = read_details(con, want)
    for t in tasks:
        if t["id"] not in details:
            continue
        info = details[t["id"]]
        if "gate" in t:
            t["gate"].update(info)
        else:
            t["alertBody"] = info["body"]
            if f"{slug}/{t['id']}" in acked:
                t["acked"] = True


# ---------------------------------------------------------------- the alerts already read (Officecraft's own file)

def _ack_path() -> Path:
    from . import audit
    return audit.data_dir() / ACK_FILE


def read_acked() -> dict[str, float]:
    """``{"factory/t_xxxxxxxx": when}``; an absent or damaged file is « nothing acknowledged »."""
    try:
        raw = json.loads(_ack_path().read_text(encoding="utf-8"))
        ids = raw.get("ids") if isinstance(raw, dict) else None
        return {k: float(v) for k, v in ids.items() if isinstance(k, str)} if isinstance(ids, dict) else {}
    except Exception:   # noqa: BLE001 - no data folder, no file, a damaged one: nothing acknowledged
        return {}


def add_acked(key: str) -> None:
    from . import audit
    with _ack_lock:
        current = read_acked()
        current[key] = time.time()
        newest = dict(sorted(current.items(), key=lambda kv: kv[1])[-ACK_KEEP:])
        path = _ack_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        audit.private_dir(path.parent)
        fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=".ack-", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"ids": newest}, f)
            os.replace(tmp, path)
        except BaseException:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise


# ---------------------------------------------------------------- the orders (called by orders._execute inside its lock)

def _row(conn, task: str):
    return conn.execute("SELECT status, title, assignee FROM tasks WHERE id = ?", (task,)).fetchone()


def _after(conn, task: str) -> dict:
    row = conn.execute("SELECT status FROM tasks WHERE id = ?", (task,)).fetchone()
    count = int(conn.execute("SELECT COUNT(*) FROM task_comments WHERE task_id = ?", (task,)).fetchone()[0])
    return {"status": None if row is None else str(row[0]), "comments": count}


def execute_gate(kb, conn, order, before: str) -> tuple[str, Optional[str], Optional[str], Optional[dict]]:
    """``approve_gate`` = ``complete_task`` (Done); ``reject_gate`` = ``block_task`` with the owner's reason (Blocked). Same return as
    ``orders._execute``. Only an unassigned gate in ``ready``: a checkpoint, a work card, a gate still waiting for its parents are
    refused, and so is a gate whose parents are not done (Hermes' ``complete_task`` says so by returning False). With a factory
    configured the card must also be one the factory registered as a gate.

    The card is RE-READ after the write: anything but ``done`` (approve) or ``blocked`` (reject) is reported (``not_done``; ``triaged``
    when Hermes' ``BLOCK_RECURRENCE_LIMIT`` sent the card to triage with ``block_loop_detected``), never assumed.
    Residual race: the validation above and the write are not one transaction (``complete_task`` / ``block_task`` open their own
    ``write_txn``), so a card that changes between the two is judged by Hermes' own guard (the ``UPDATE`` only matches ``ready``)."""
    row = _row(conn, order.task)
    if row is None:
        return "refused", "unknown_task", None, None
    if is_gate(order.task, row[1], row[2]) is None:
        return "refused", "not_a_gate", before, _after(conn, order.task)
    if before != "ready":
        return "refused", "not_ready", before, _after(conn, order.task)
    if order.verb == "approve_gate":
        done = kb.complete_task(conn, order.task, result=APPROVE_RESULT)
        want, bad = "done", "not_done"
    else:
        reason = (order.text or "").strip()
        if not reason:
            return "refused", "empty_text", before, _after(conn, order.task)
        # the `reason` of the `blocked` event is where the watcher reads it first (watch.py `_owner_reason`)
        done = kb.block_task(conn, order.task, reason=REJECT_PREFIX + reason, kind="needs_input")
        want, bad = "blocked", "triaged"
    after = _after(conn, order.task)
    if not done:
        return "refused", "not_ready", before, after
    if after["status"] != want:
        return "failed", bad, before, after
    return "done", None, before, after


def is_alert_row(slug: str, title: Any, assignee: Any) -> bool:
    """A factory alert: the board ``factory``, a ``⚠`` title and no assignee (whatever its status: born blocked, or an old triage card)."""
    return slug == ALERT_BOARD and is_alert_title(title) and not assignee


def is_alert_card(slug: str, conn, task: str) -> bool:
    row = _row(conn, task)
    return row is not None and is_alert_row(slug, row[1], row[2])


def execute_ack(kb, slug: str, conn, order, before: str) -> tuple[str, Optional[str], Optional[str], Optional[dict]]:
    """``ack_alert``: the owner read this alert, so the card is ARCHIVED (Hermes' ``archive_task``): a blocked alert would otherwise stay in
    the Blocked column for ever, and unblocking it would hand it to the automation. Only an unassigned ``⚠`` card of the board ``factory``
    that is neither done nor archived. The factory's watcher never reads an alert back, so archiving moves nothing there.

    The card is RE-READ after the write. If the archive fails (Hermes refused, or the card is not archived afterwards) the alert is still
    hidden in Officecraft (``acked_alerts.json``) and the order is reported as ``failed`` / ``hermes_error``."""
    row = _row(conn, order.task)
    if row is None:
        return "refused", "unknown_task", None, None
    if not is_alert_row(slug, row[1], row[2]) or before in ("done", "archived"):
        return "refused", "not_an_alert", before, _after(conn, order.task)
    key = f"{slug}/{order.task}"
    try:
        kb.archive_task(conn, order.task)
    except Exception as exc:   # noqa: BLE001 - Hermes refused (fence, locked database...): hidden here all the same, and said
        log.warning("hermes-officecraft alert not archived: %s", type(exc).__name__)
    after = _after(conn, order.task)
    if after["status"] != "archived":
        add_acked(key)   # the fallback: the alert leaves the page even though the card stays
        return "failed", "hermes_error", before, after
    return "done", None, before, after
