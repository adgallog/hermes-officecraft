"""The software factory's gates and alerts: how a card is recognised, what /live serves about it, and the three orders
(``approve_gate``, ``reject_gate``, ``ack_alert``) with their refusals. Against the same fake kanban as ``test_orders``."""

import json
import sqlite3
import sys
import uuid
from pathlib import Path

import pytest

from test_orders import BASE, _m, journal, order, world  # noqa: F401  (``world`` is the fixture)

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory, snapshot as snap   # noqa: E402

GATE = "✋ plan gate: owner approves (Done) or rejects (Blocked + comment)"
CHECKPOINT = "⚙ checkpoint · plan (factory: do not move)"
ALERT = "⚠ contador-agua: the design stage crashed twice"


@pytest.fixture(autouse=True)
def no_factory(monkeypatch, tmp_path):
    """No factory configured (the machine running the tests may have one): the title alone decides, as without a factory."""
    monkeypatch.setenv("OFFICECRAFT_FACTORY_ROOT", str(tmp_path / "no-factory"))
    factory.reset_ids()
    yield
    factory.reset_ids()


@pytest.fixture
def fac(world):   # noqa: F811
    """The world plus ``complete_task`` / ``block_task`` with Hermes' semantics, and the cards of a product board and of ``factory``."""
    fake = world.fake
    kb = sys.modules["hermes_cli.kanban_db"]
    kbc = sys.modules["hermes_cli.kanban_db_connect"]

    def complete_task(conn, tid, *, result=None, **kw):
        if not (result or "").strip():
            raise ValueError("empty completion")
        with kbc.write_txn(conn):
            cur = conn.execute("UPDATE tasks SET status='done' WHERE id=? AND status IN ('running','ready','blocked','review')", (tid,))
            if cur.rowcount != 1:
                return False
            conn.execute("INSERT INTO task_events (task_id, kind) VALUES (?, 'completed')", (tid,))
            return True

    def block_task(conn, tid, *, reason=None, kind=None, **kw):
        with kbc.write_txn(conn):
            cur = conn.execute("UPDATE tasks SET status='blocked' WHERE id=? AND status IN ('running','ready')", (tid,))
            if cur.rowcount != 1:
                return False
            conn.execute("INSERT INTO task_events (task_id, kind, payload) VALUES (?, 'blocked', ?)", (tid, json.dumps({"reason": reason, "kind": kind})))
            return True

    def archive_task(conn, tid, **kw):
        with kbc.write_txn(conn):
            cur = conn.execute("UPDATE tasks SET status='archived' WHERE id=? AND status != 'archived'", (tid,))
            if cur.rowcount != 1:
                return False
            conn.execute("INSERT INTO task_events (task_id, kind) VALUES (?, 'archived')", (tid,))
            return True

    kb.complete_task, kb.block_task, kb.archive_task = complete_task, block_task, archive_task
    fake.make_board("contador-agua")
    fake.make_board("factory")
    fake.add_task("contador-agua", "t_aaaaaaa1", "ready", title=GATE)
    fake.add_task("contador-agua", "t_aaaaaaa2", "todo", title=GATE.replace("plan", "design"))
    fake.add_task("contador-agua", "t_aaaaaaa3", "ready", title=CHECKPOINT)
    fake.add_task("contador-agua", "t_aaaaaaa4", "ready", title=GATE, assignee="shark")   # a work card that borrowed the title
    fake.add_task("contador-agua", "t_aaaaaaa5", "blocked", title=GATE.replace("plan", "release"))
    fake.add_task("contador-agua", "t_aaaaaaa6", "ready", title="plain work card")
    fake.add_task("factory", "t_bbbbbbb1", "triage", title=ALERT)
    fake.add_task("factory", "t_bbbbbbb2", "ready", title="not an alert")
    fake.add_task("factory", "t_bbbbbbb4", "blocked", title=ALERT)                    # born blocked (the factory's way since c864954)
    fake.add_task("factory", "t_bbbbbbb5", "blocked", title=ALERT, assignee="shark")   # assigned: a work card with a look-alike title
    fake.add_task("factory", "t_bbbbbbb6", "done", title=ALERT)
    fake.add_task("contador-agua", "t_bbbbbbb3", "triage", title=ALERT)   # an alert-looking card on a product board
    return world


def refused(res, reason):
    body = res.json()
    assert res.status_code == 200 and body["result"] == "refused" and body["reason"] == reason, body
    return body


# ------------------------------------------------------------------ recognition

def test_gate_name_needs_the_title_and_no_assignee():
    assert factory.gate_name(GATE) == "plan"
    assert factory.gate_name("✋ release gate: x") == "release"
    assert factory.gate_name(GATE, "shark") is None
    assert factory.gate_name(CHECKPOINT) is None
    assert factory.gate_name("plan gate") is None
    assert factory.gate_name(None) is None


def test_health_lists_the_factory_verbs(fac):
    caps = fac.get(f"{BASE}/health").json()["capabilities"]
    for verb in ("approve_gate", "reject_gate", "ack_alert"):
        assert verb in caps


# ------------------------------------------------------------------ approve

def test_approve_moves_the_gate_to_done_and_journals(fac):
    res = order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua")
    body = res.json()
    assert body["result"] == "done" and body["before"] == {"status": "ready"} and body["after"]["status"] == "done"
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "done"
    last = journal(fac)[-1]
    assert last["verb"] == "approve_gate" and last["result"] == "done" and last["risk"] == "final"


@pytest.mark.parametrize("task,reason", [
    ("t_aaaaaaa2", "not_ready"),      # a gate still waiting for its parents
    ("t_aaaaaaa3", "not_a_gate"),     # a checkpoint
    ("t_aaaaaaa4", "not_a_gate"),     # assigned
    ("t_aaaaaaa5", "not_ready"),      # already blocked
    ("t_aaaaaaa6", "not_a_gate"),     # a plain card
])
def test_approve_refuses_what_is_not_an_actionable_gate(fac, task, reason):
    before = fac.fake.status("contador-agua", task)
    refused(order(fac, "approve_gate", task, board="contador-agua"), reason)
    assert fac.fake.status("contador-agua", task) == before
    assert journal(fac)[-1]["result"] == "refused"


def test_approve_is_replayed_without_effect(fac):
    oid = str(uuid.uuid4())
    first = order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua", oid=oid).json()
    again = order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua", oid=oid).json()
    assert first["result"] == "done" and again["replayed"] is True
    assert len(fac.fake.rows("contador-agua", "SELECT 1 FROM task_events WHERE kind='completed'")) == 1


# ------------------------------------------------------------------ reject

def test_reject_blocks_the_gate_and_the_reason_lands_in_the_blocked_event(fac):
    reason = "The plan skips offline mode; add it and resubmit."
    body = order(fac, "reject_gate", "t_aaaaaaa1", board="contador-agua", text=reason).json()
    assert body["result"] == "done" and body["after"]["status"] == "blocked"
    # the watcher's `_owner_reason` reads the `reason` of the card's `blocked` event (watch.py:600-604)
    rows = fac.fake.rows("contador-agua", "SELECT kind, payload FROM task_events WHERE task_id='t_aaaaaaa1'")
    # never the owner's words first: the factory reads a leading cancel verb as « cancel the whole product »
    assert [(k, json.loads(p)["reason"]) for k, p in rows if k == "blocked"] == [("blocked", "Cambios pedidos: " + reason)]
    last = journal(fac)[-1]
    assert last["verb"] == "reject_gate" and last["len"] == len(reason) and reason not in json.dumps(last)


@pytest.mark.parametrize("text", [None, "", "   \n "])
def test_reject_needs_a_real_reason(fac, text):
    res = order(fac, "reject_gate", "t_aaaaaaa1", board="contador-agua", text=text)
    if text is None:
        assert res.status_code == 422
    else:
        refused(res, "empty_text")
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"


@pytest.mark.parametrize("task,reason", [("t_aaaaaaa2", "not_ready"), ("t_aaaaaaa3", "not_a_gate"), ("t_aaaaaaa4", "not_a_gate"), ("t_aaaaaaa5", "not_ready")])
def test_reject_refuses_what_is_not_an_actionable_gate(fac, task, reason):
    before = fac.fake.status("contador-agua", task)
    refused(order(fac, "reject_gate", task, board="contador-agua", text="no"), reason)
    assert fac.fake.status("contador-agua", task) == before


def test_text_is_refused_on_the_verbs_that_take_none(fac):
    assert order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua", text="x").status_code == 422
    assert order(fac, "ack_alert", "t_bbbbbbb1", board="factory", text="x").status_code == 422


# ------------------------------------------------------------------ alerts

def _ack_file(fac, monkeypatch):
    path = fac.audit_dir / "acked_alerts.json"
    monkeypatch.setattr(factory, "_ack_path", lambda: path)
    monkeypatch.setattr(_m("factory"), "_ack_path", lambda: path)   # `factory` is imported twice (package and the private http name)
    return path


@pytest.mark.parametrize("task,was", [("t_bbbbbbb4", "blocked"), ("t_bbbbbbb1", "triage")])
def test_ack_alert_archives_the_card(fac, monkeypatch, task, was):
    path = _ack_file(fac, monkeypatch)
    body = order(fac, "ack_alert", task, board="factory").json()
    assert body["result"] == "done" and body["risk"] == "safe" and body["before"] == {"status": was} and body["after"]["status"] == "archived"
    assert fac.fake.status("factory", task) == "archived"
    assert not path.exists()   # archived: nothing to hide any more
    last = journal(fac)[-1]
    assert last["verb"] == "ack_alert" and last["result"] == "done" and last["after"] == {"status": "archived"}


def test_a_failed_archive_still_hides_the_alert_and_says_so(fac, monkeypatch):
    path = _ack_file(fac, monkeypatch)
    kb = sys.modules["hermes_cli.kanban_db"]
    monkeypatch.setattr(kb, "archive_task", lambda conn, tid, **kw: (_ for _ in ()).throw(RuntimeError("locked")))
    body = order(fac, "ack_alert", "t_bbbbbbb4", board="factory").json()
    assert body["result"] == "failed" and body["reason"] == "hermes_error"
    assert fac.fake.status("factory", "t_bbbbbbb4") == "blocked"
    assert list(json.loads(path.read_text())["ids"]) == ["factory/t_bbbbbbb4"]
    assert journal(fac)[-1]["result"] == "failed"


def test_an_archive_that_changes_nothing_is_reported(fac, monkeypatch):
    path = _ack_file(fac, monkeypatch)
    monkeypatch.setattr(sys.modules["hermes_cli.kanban_db"], "archive_task", lambda conn, tid, **kw: False)
    assert order(fac, "ack_alert", "t_bbbbbbb4", board="factory").json()["result"] == "failed"
    assert "factory/t_bbbbbbb4" in json.loads(path.read_text())["ids"]


@pytest.mark.parametrize("board,task", [("factory", "t_bbbbbbb2"), ("contador-agua", "t_bbbbbbb3"), ("contador-agua", "t_aaaaaaa1"),
                                        ("factory", "t_bbbbbbb5"), ("factory", "t_bbbbbbb6")])
def test_ack_alert_refuses_what_is_not_an_alert_of_the_factory_board(fac, board, task):
    before = fac.fake.status(board, task)
    refused(order(fac, "ack_alert", task, board=board), "not_an_alert")
    assert fac.fake.status(board, task) == before   # nothing archived


def test_unblock_is_refused_on_a_factory_alert(fac):
    refused(order(fac, "unblock", "t_bbbbbbb4", board="factory"), "alert_card")
    assert fac.fake.status("factory", "t_bbbbbbb4") == "blocked"
    assert journal(fac)[-1]["reason"] == "alert_card"


def test_unblock_of_a_look_alike_alert_is_not_refused_as_one(fac):
    assert order(fac, "unblock", "t_bbbbbbb5", board="factory").json()["result"] == "done"   # assigned: a work card


# ------------------------------------------------------------------ what /live serves

SCHEMA = """
CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT, assignee TEXT, status TEXT NOT NULL,
  created_at INTEGER NOT NULL, started_at INTEGER, completed_at INTEGER, last_heartbeat_at INTEGER, result TEXT);
CREATE TABLE task_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, author TEXT, body TEXT, created_at INTEGER);
CREATE TABLE task_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, run_id INTEGER, kind TEXT, payload TEXT, created_at INTEGER);
"""


def board_db(tmp_path, rows):
    db = tmp_path / "kanban.db"
    con = sqlite3.connect(db)
    con.executescript(SCHEMA)
    for i, (cid, title, status, assignee, body) in enumerate(rows):
        con.execute("INSERT INTO tasks (id, title, body, assignee, status, created_at) VALUES (?, ?, ?, ?, ?, ?)", (cid, title, body, assignee, status, 10 + i))
    for n in range(5):
        con.execute("INSERT INTO task_comments (task_id, author, body, created_at) VALUES ('t_aaaaaaa1', ?, ?, ?)", ("owner" if n % 2 else "jaguar", f"note {n}\x07", 100 + n))
    con.commit()
    con.close()
    return db


def test_live_marks_gates_and_serves_what_the_owner_judges_by(tmp_path):
    db = board_db(tmp_path, [("t_aaaaaaa1", GATE, "ready", None, "Plan: see docs/PRD.md\r\n\r\n\r\n\r\nline\x00two"),
                              ("t_aaaaaaa2", GATE, "todo", None, "later"), ("t_aaaaaaa3", CHECKPOINT, "ready", None, "x"),
                              ("t_aaaaaaa4", GATE, "ready", "shark", "x"), ("t_aaaaaaa5", GATE, "done", None, "x")])
    tasks = {t["id"]: t for t in snap.read_board(db, "contador-agua", history=False, reasons=True)["tasks"]}
    gate = tasks["t_aaaaaaa1"]["gate"]
    assert gate["name"] == "plan" and gate["wait"] is False
    assert gate["body"] == "Plan: see docs/PRD.md\n\nlinetwo" and "\r" not in gate["body"]
    assert [c["body"] for c in gate["comments"]] == ["note 2", "note 3", "note 4"]   # the latest three, oldest first, cleaned
    assert tasks["t_aaaaaaa2"]["gate"] == {"name": "plan", "wait": True}
    for other in ("t_aaaaaaa3", "t_aaaaaaa4", "t_aaaaaaa5"):
        assert "gate" not in tasks[other]


def test_live_without_reasons_serves_no_body(tmp_path):
    db = board_db(tmp_path, [("t_aaaaaaa1", GATE, "ready", None, "secret body")])
    assert "gate" not in snap.read_board(db, "x", history=False)["tasks"][0]


def test_live_marks_alerts_of_the_factory_board_and_the_acknowledged(tmp_path, monkeypatch):
    db = board_db(tmp_path, [("t_bbbbbbb1", ALERT, "triage", None, "details"), ("t_bbbbbbb2", ALERT, "done", None, "x"), ("t_bbbbbbb3", "plain", "triage", None, "x")])
    monkeypatch.setattr(factory, "_ack_path", lambda: tmp_path / "ack.json")
    on_factory = {t["id"]: t for t in snap.read_board(db, "factory", history=False, reasons=True)["tasks"]}
    assert on_factory["t_bbbbbbb1"]["alert"] is True and on_factory["t_bbbbbbb1"]["alertBody"] == "details" and "acked" not in on_factory["t_bbbbbbb1"]
    assert "alert" not in on_factory["t_bbbbbbb2"] and "alert" not in on_factory["t_bbbbbbb3"]
    factory.add_acked("factory/t_bbbbbbb1")
    again = {t["id"]: t for t in snap.read_board(db, "factory", history=False, reasons=True)["tasks"]}
    assert again["t_bbbbbbb1"]["acked"] is True
    elsewhere = snap.read_board(db, "contador-agua", history=False, reasons=True)["tasks"]
    assert not any(t.get("alert") for t in elsewhere)


# ------------------------------------------------------------------ a rejected gate is not unblocked

def test_unblock_is_refused_on_a_rejected_gate_but_a_comment_goes(fac):
    refused(order(fac, "unblock", "t_aaaaaaa5", board="contador-agua"), "rejected_gate")
    assert fac.fake.status("contador-agua", "t_aaaaaaa5") == "blocked"
    assert order(fac, "comment", "t_aaaaaaa5", board="contador-agua", text="note").json()["result"] == "done"


def test_live_serves_a_blocked_gate_as_rejected(tmp_path):
    db = board_db(tmp_path, [("t_aaaaaaa1", GATE, "blocked", None, "body")])
    gate = snap.read_board(db, "x", history=False, reasons=True)["tasks"][0]["gate"]
    assert gate == {"name": "plan", "wait": False, "rejected": True}


# ------------------------------------------------------------------ the result of the write is read back

def test_a_block_sent_to_triage_is_reported_not_assumed(fac):
    kb = sys.modules["hermes_cli.kanban_db"]
    kbc = sys.modules["hermes_cli.kanban_db_connect"]

    def to_triage(conn, tid, *, reason=None, kind=None, **kw):   # Hermes' BLOCK_RECURRENCE_LIMIT: block_loop_detected
        with kbc.write_txn(conn):
            conn.execute("UPDATE tasks SET status='triage' WHERE id=?", (tid,))
        return True
    kb.block_task = to_triage
    body = order(fac, "reject_gate", "t_aaaaaaa1", board="contador-agua", text="no").json()
    assert body["result"] == "failed" and body["reason"] == "triaged" and body["after"]["status"] == "triage"
    assert journal(fac)[-1]["result"] == "failed"


def test_an_approve_that_does_not_end_done_is_reported(fac):
    sys.modules["hermes_cli.kanban_db"].complete_task = lambda conn, tid, **kw: True   # claims success, writes nothing
    body = order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua").json()
    assert body["result"] == "failed" and body["reason"] == "not_done" and body["after"]["status"] == "ready"


# ------------------------------------------------------------------ with a factory, the card must be one of its gates

def _factory_with(tmp_path, monkeypatch, gate_ids):
    root = tmp_path / "Fabrica"
    (root / "state").mkdir(parents=True)
    con = sqlite3.connect(root / "state" / "factory.sqlite")
    con.execute("CREATE TABLE cards (task_id TEXT PRIMARY KEY, board TEXT, product TEXT, kind TEXT, stage TEXT, state TEXT)")
    for tid in gate_ids:
        con.execute("INSERT INTO cards VALUES (?, 'contador-agua', 'contador-agua', 'gate', 'plan', 'open')", (tid,))
    con.commit()
    con.close()
    monkeypatch.setenv("OFFICECRAFT_FACTORY_ROOT", str(root))
    factory.reset_ids()


def test_with_a_factory_a_card_that_only_carries_the_title_is_no_gate(fac, tmp_path, monkeypatch):
    _factory_with(tmp_path, monkeypatch, ["t_aaaaaaa2"])    # the factory registered only the design gate
    refused(order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua"), "not_a_gate")
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"


def test_with_a_factory_a_registered_gate_is_approved(fac, tmp_path, monkeypatch):
    _factory_with(tmp_path, monkeypatch, ["t_aaaaaaa1"])
    assert order(fac, "approve_gate", "t_aaaaaaa1", board="contador-agua").json()["result"] == "done"


def test_live_annotation_follows_the_factory_registry(tmp_path, monkeypatch):
    db = board_db(tmp_path, [("t_aaaaaaa1", GATE, "ready", None, "x"), ("t_aaaaaaa2", GATE, "ready", None, "y")])
    _factory_with(tmp_path, monkeypatch, ["t_aaaaaaa2"])
    tasks = {t["id"]: t for t in snap.read_board(db, "x", history=False, reasons=True)["tasks"]}
    assert "gate" not in tasks["t_aaaaaaa1"] and tasks["t_aaaaaaa2"]["gate"]["name"] == "plan"


# ------------------------------------------------------------------ the body is not cut at 4000

def test_a_real_sized_gate_body_is_served_whole_and_a_huge_one_says_it_was_cut(tmp_path):
    big = "x" * 4497
    huge = "y" * (factory.BODY_MAX + 500)
    db = board_db(tmp_path, [("t_aaaaaaa1", GATE, "ready", None, big), ("t_aaaaaaa2", GATE, "ready", None, huge)])
    tasks = {t["id"]: t["gate"] for t in snap.read_board(db, "x", history=False, reasons=True)["tasks"]}
    assert len(tasks["t_aaaaaaa1"]["body"]) == 4497 and tasks["t_aaaaaaa1"]["cut"] is False
    assert len(tasks["t_aaaaaaa2"]["body"]) == factory.BODY_MAX and tasks["t_aaaaaaa2"]["cut"] is True


# ------------------------------------------------------------------ a blocked alert in /live

def test_live_marks_a_blocked_alert_and_not_an_assigned_look_alike(tmp_path, monkeypatch):
    db = board_db(tmp_path, [("t_bbbbbbb1", ALERT, "blocked", None, "details"), ("t_bbbbbbb2", ALERT, "blocked", "shark", "x")])
    monkeypatch.setattr(factory, "_ack_path", lambda: tmp_path / "ack.json")
    tasks = {t["id"]: t for t in snap.read_board(db, "factory", history=False, reasons=True)["tasks"]}
    assert tasks["t_bbbbbbb1"]["status"] == "blocked" and tasks["t_bbbbbbb1"]["alert"] is True and tasks["t_bbbbbbb1"]["alertBody"] == "details"
    assert "alert" not in tasks["t_bbbbbbb2"]
