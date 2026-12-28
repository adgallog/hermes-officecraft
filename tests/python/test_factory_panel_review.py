"""Review fixes of the owner's panel: what was read is what is accepted, a cancel runs in the background, one notice per decision."""

import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from test_orders import BASE, _m, journal, world  # noqa: F401
from test_factory_gates import fac, refused  # noqa: F401
from test_factory_panel import CANCEL, GATE_OPTIONS, cli, decision, fp, notify, post  # noqa: F401

QUALITY = [{"id": "APROBAR CALIDAD", "label": "Aprobar", "effect": "Falta configuración.", "steps": [{"action": "comment", "text": "APROBAR CALIDAD"}, {"action": "unblock"}]}]


def revs(world):
    return {d["card"]: d.get("rev") for d in world.get(f"{BASE}/panel/decisions?").json()["decisions"]}


def fresh(world):
    for panel in (fp, _m("factory_panel")):
        panel.reset()
    return revs(world)


# ------------------------------------------------------------------ H1: never accept something else than what was read

def test_an_option_whose_meaning_changed_is_not_run(cli, fac):
    fac.fake.add_task("contador-agua", "t_cccccccc", "blocked", title="quality", assignee="shark")
    cli.decisions = [decision("t_cccccccc", cause="config", options=QUALITY)]
    read = fresh(fac)["t_cccccccc"]
    assert read and len(read) == 16
    changed = [{**QUALITY[0], "effect": "Hay un secreto en el código: revoca la clave."}]
    cli.decisions = [decision("t_cccccccc", cause="secret", options=changed)]
    refused(post(fac, "decide", board="contador-agua", task="t_cccccccc", option="APROBAR CALIDAD", rev=read), "decision_changed")
    assert fac.fake.status("contador-agua", "t_cccccccc") == "blocked"
    assert fac.fake.rows("contador-agua", "SELECT body FROM task_comments") == []
    assert post(fac, "decide", board="contador-agua", task="t_cccccccc", option="APROBAR CALIDAD", rev=fresh(fac)["t_cccccccc"]).json()["result"] == "done"


def test_a_gate_whose_warning_appeared_after_it_was_read_is_not_approved(cli, fac):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate")]
    read = fresh(fac)["t_aaaaaaa1"]
    cli.decisions = [decision("t_aaaaaaa1", kind="gate", warning="Esta versión no pasó las pruebas.")]
    for verb, extra in (("approve_gate", {}), ("reject_gate", {"text": "otro color"})):
        refused(post(fac, verb, board="contador-agua", task="t_aaaaaaa1", rev=read, **extra), "decision_changed")
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"
    assert post(fac, "approve_gate", board="contador-agua", task="t_aaaaaaa1", rev=fresh(fac)["t_aaaaaaa1"]).json()["result"] == "done"


def test_an_answer_of_the_panel_must_say_what_it_read(cli, fac):
    import uuid
    body = {"id": str(uuid.uuid4()), "verb": "decide", "board": "contador-agua", "task": "t_aaaaaaa1", "option": "cancel"}
    assert fac.post(f"{BASE}/orders", json=body).status_code == 422


# ------------------------------------------------------------------ H2: a cancel never waits inside the request

def test_a_cancel_runs_in_the_background_without_holding_other_orders(cli, fac, monkeypatch):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate")]
    read = fresh(fac)["t_aaaaaaa1"]
    release = threading.Event()
    original = cli.__class__.__call__

    def slow_cancel(argv, **kw):
        if argv[1:3] == ["products", "cancel"]:
            release.wait(20)
            con = sqlite3.connect(fac.fake.path("contador-agua"))
            con.execute("UPDATE tasks SET status='archived' WHERE id='t_aaaaaaa1'")
            con.commit()
            con.close()
        return original(cli, argv, **kw)

    monkeypatch.setattr(_m("factory_panel"), "RUNNER", slow_cancel)
    started = time.monotonic()
    body = post(fac, "decide", board="contador-agua", task="t_aaaaaaa1", option="cancel", rev=read).json()
    assert body["result"] == "started" and body["ok"] is True and time.monotonic() - started < 10
    assert [(j["slug"], j["verb"], j["state"]) for j in _m("panel_orders").jobs()] == [("contador-agua", "cancel_product", "running")]
    refused(post(fac, "pause_product", product="contador-agua"), "busy")
    assert post(fac, "idea_add", text="otra idea").json()["result"] == "done", "the other orders are not held"
    release.set()
    _m("panel_orders").wait("contador-agua")
    assert _m("panel_orders").jobs() == []
    last = journal(fac)[-1]
    assert (last["verb"], last["option"], last["result"], last["after"]) == ("decide", "cancel", "done", {"status": "archived"})


def test_no_cancel_while_the_product_is_being_paused(cli, fac, monkeypatch):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate")]
    read = fresh(fac)["t_aaaaaaa1"]
    release = threading.Event()
    original = cli.__class__.__call__

    def slow_pause(argv, **kw):
        if argv[1:3] == ["products", "pause"]:
            release.wait(20)
        return original(cli, argv, **kw)

    monkeypatch.setattr(_m("factory_panel"), "RUNNER", slow_pause)
    assert post(fac, "pause_product", product="contador-agua").json()["result"] == "started"
    refused(post(fac, "decide", board="contador-agua", task="t_aaaaaaa1", option="cancel", rev=read), "busy")
    release.set()
    _m("panel_orders").wait("contador-agua")
    assert cli.commands("products", "cancel") == []


def test_a_read_is_not_waited_for_longer_than_hermes_waits():
    assert fp.READ_TIMEOUT_S <= 20


# ------------------------------------------------------------------ M1, minors

def test_a_read_started_before_a_write_is_not_kept():
    fp.reset()
    state, going, go_on = {"v": "before"}, threading.Event(), threading.Event()

    def slow():
        value = state["v"]
        going.set()
        go_on.wait(10)
        return value

    first = threading.Thread(target=lambda: fp._cached(("t",), slow, False, 60))
    first.start()
    going.wait(10)
    state["v"] = "after"
    fp.reset()
    go_on.set()
    first.join(10)
    assert fp._cached(("t",), slow, False, 60) == "after"
    fp.reset()


def test_a_cli_out_of_time_takes_its_children_with_it(tmp_path):
    marker = tmp_path / "child.txt"
    child = f"import time,pathlib; time.sleep(4); pathlib.Path({str(marker)!r}).write_text('alive')"
    parent = f"import subprocess,sys,time; subprocess.Popen([sys.executable,'-c',{child!r}]); time.sleep(30)"
    with pytest.raises(subprocess.TimeoutExpired):
        fp._spawn([sys.executable, "-c", parent], env=dict(os.environ), cwd=str(tmp_path), timeout=2)
    time.sleep(4.5)
    assert not marker.exists()


def test_a_step_that_fails_after_a_comment_is_said_half_done(cli, fac):
    fac.fake.add_task("contador-agua", "t_cccccccc", "ready", title="work", assignee="shark")   # not blocked: the unblock fails
    fac.fake.add_task("contador-agua", "t_dddddddd", "blocked", title="work", assignee="shark")
    cli.decisions = [decision("t_dddddddd", options=[{"id": "answer", "label": "R", "effect": "e",
                                                     "steps": [{"action": "comment", "text": "<r>"}, {"action": "complete"}, {"action": "unblock"}]}])]
    read = fresh(fac)["t_dddddddd"]
    body = post(fac, "decide", board="contador-agua", task="t_dddddddd", option="answer", text="x", rev=read).json()
    assert (body["result"], body["reason"]) == ("failed", "half_done"), body


# ------------------------------------------------------------------ H3: one notice per decision

def blocked(board, task, title, **extra):
    return {"slug": board, "tasks": [{"id": task, "title": title, "status": "blocked", "assignee": None, **extra}]}


def keys(boards, panel):
    return [f["key"] for f in notify.detect(boards, None, 1000, panel=panel) if f["type"] == "decision"]


def test_the_factory_boards_say_only_what_the_panel_lists():
    boards = [blocked("factory", "t_f0000001", "⚠ Contador: qa bloqueada"), blocked("contador-agua", "t_aaaaaaa1", "⚙ checkpoint"),
              blocked("mine", "t_bbbbbbb1", "my card")]
    panel = {"decisions": [{"board": "contador-agua", "card": "t_aaaaaaa1", "title": "Aceptar la calidad de Contador", "paused": False, "since": 1.0}],
             "boards": ["factory", "contador-agua"]}
    assert keys(boards, panel) == ["decision:mine:t_bbbbbbb1", "decision:contador-agua:t_aaaaaaa1"]
    assert keys(boards, {"decisions": [], "boards": ["factory", "contador-agua"]}) == ["decision:mine:t_bbbbbbb1"]


def test_an_unreadable_panel_adds_nothing_new_from_the_factory_boards(cli):
    con = sqlite3.connect(cli.root / "state" / "factory.sqlite")
    con.execute("CREATE TABLE products (slug TEXT, name TEXT, board TEXT, status TEXT, created_at REAL)")
    con.execute("INSERT INTO products VALUES ('contador-agua', 'Contador', 'contador-agua', 'active', 1)")
    con.commit()
    con.close()
    cli.fail = subprocess.TimeoutExpired("factory", 1)
    read = notify._read_panel()
    assert read["panelUnread"] is True
    assert keys([blocked("factory", "t_f0000001", "⚠ x"), blocked("contador-agua", "t_aaaaaaa1", "y")], read.get("panel")) == []


def test_a_decision_names_the_alert_cards_of_its_card(cli, world):
    con = sqlite3.connect(cli.root / "state" / "factory.sqlite")
    con.execute("CREATE TABLE alerts (ts REAL, product TEXT, task_id TEXT, message TEXT, alert_card TEXT, seen INTEGER, key TEXT)")
    con.execute("INSERT INTO alerts VALUES (1, 'contador-agua', 't_aaaaaaa1', 'blocked', 't_f0000001', 0, 'k')")
    con.commit()
    con.close()
    cli.decisions = [decision("t_aaaaaaa1")]
    assert world.get(f"{BASE}/panel/decisions").json()["decisions"][0]["alerts"] == ["t_f0000001"]
