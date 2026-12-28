"""The « Fábrica » read: where the factory is, the scorecard (the same definitions as ``factory scorecard``), outcomes, repeats,
alerts, the cache and the time limit. Against fake boards and a fake factory state in ``tmp_path``."""

import json
import sqlite3
import sys
import time
import types
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_orders import BASE, _m, _router_module   # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory_view as fv   # noqa: E402

NOW = 1_800_000_000
GATE = "✋ plan gate: owner approves (Done) or rejects (Blocked + comment)"

BOARD_SCHEMA = """
CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL, assignee TEXT, created_at INTEGER, completed_at INTEGER);
CREATE TABLE task_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, profile TEXT, outcome TEXT, started_at INTEGER, ended_at INTEGER, worker_pid INTEGER, metadata TEXT, error TEXT);
CREATE TABLE task_events (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, kind TEXT, payload TEXT, created_at INTEGER);
"""
FACTORY_SCHEMA = """
CREATE TABLE products (slug TEXT PRIMARY KEY, name TEXT, board TEXT, repo TEXT, revision INTEGER, status TEXT, plan_json TEXT, created_at REAL);
CREATE TABLE cards (task_id TEXT PRIMARY KEY, board TEXT, product TEXT, kind TEXT, stage TEXT, agent TEXT, state TEXT DEFAULT 'open');
CREATE TABLE strikes (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, agent TEXT, task_id TEXT, kind TEXT, detail TEXT);
CREATE TABLE alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, product TEXT, task_id TEXT, message TEXT, alert_card TEXT, key TEXT, seen INTEGER);
"""


def _db(path, schema, statements):
    con = sqlite3.connect(path)
    con.executescript(schema)
    for sql, args in statements:
        con.execute(sql, args)
    con.commit()
    con.close()


def card(tid, title, status, assignee, done=None):
    return ("INSERT INTO tasks VALUES (?, ?, ?, ?, ?, ?)", (tid, title, status, assignee, NOW - 90000, done))


def run(tid, profile, outcome, start, end, pid=1, metadata=None, error=None):
    return ("INSERT INTO task_runs (task_id, profile, outcome, started_at, ended_at, worker_pid, metadata, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", (tid, profile, outcome, start, end, pid, metadata, error))


def event(tid, kind, at):
    return ("INSERT INTO task_events (task_id, kind, created_at) VALUES (?, ?, ?)", (tid, kind, at))


@pytest.fixture
def world(tmp_path, monkeypatch):
    root = tmp_path / "Fabrica de APPS"
    (root / "state").mkdir(parents=True)
    boards = tmp_path / "boards"
    boards.mkdir()
    _db(boards / "factory.db", BOARD_SCHEMA, [card("t_00000001", "idea: water meter", "done", "jaguar", NOW - 5000), run("t_00000001", "jaguar", "completed", NOW - 6000, NOW - 5000)])
    _db(boards / "contador-agua.db", BOARD_SCHEMA, [
        card("t_00000010", "frontend: UI", "done", "shark", NOW - 3000), run("t_00000010", "shark", "completed", NOW - 4000, NOW - 3000),
        card("t_00000011", "backend: API", "done", "mole", NOW - 2000),
        run("t_00000011", "mole", "crashed", NOW - 9000, NOW - 8000), run("t_00000011", "mole", "completed", NOW - 3000, NOW - 2000),
        card("t_00000012", "qa: tests", "blocked", "eagle"), event("t_00000012", "blocked", NOW - 3 * 86400),
        run("t_00000012", "eagle", "timed_out", NOW - 100000, NOW - 99000), run("t_00000012", "eagle", "timed_out", NOW - 50000, NOW - 49000),
        run("t_00000012", "eagle", "gave_up", NOW - 20000, NOW - 19000, metadata=json.dumps({"protocol_violation": True})),
        event("t_00000012", "gave_up", NOW - 19000),
        run("t_00000012", None, "blocked", NOW - 500, NOW - 500, pid=None),   # a synthetic run: not an attempt
        card("t_00000013", GATE, "ready", None), card("t_00000014", GATE.replace("plan", "design"), "blocked", None), event("t_00000014", "blocked", NOW - 600),
        card("t_00000015", "design: logo", "archived", "parrot"),   # archived before anyone touched it: ignored
    ])
    _db(root / "state" / "factory.sqlite", FACTORY_SCHEMA, [
        ("INSERT INTO products VALUES ('contador-agua', 'Contador de agua', 'contador-agua', 'x', 1, 'active', '{}', 1)", ()),
        ("INSERT INTO cards (task_id, board, product, kind, stage, agent) VALUES ('t_00000012', 'contador-agua', 'contador-agua', 'stage', 'qa', 'eagle')", ()),
        ("INSERT INTO cards (task_id, board, product, kind, stage) VALUES ('t_00000013', 'contador-agua', 'contador-agua', 'gate', 'plan')", ()),
        ("INSERT INTO cards (task_id, board, product, kind, stage) VALUES ('t_00000014', 'contador-agua', 'contador-agua', 'gate', 'design')", ()),
        ("INSERT INTO strikes (ts, agent, task_id, kind) VALUES (1, 'eagle', 't_00000012', 'protocol')", ()),
        ("INSERT INTO strikes (ts, agent, task_id, kind) VALUES (2, 'eagle', 't_00000012', 'gave_up')", ()),
        ("INSERT INTO strikes (ts, agent, task_id, kind) VALUES (3, 'mole', 't_other', 'scope')", ()),
        ("INSERT INTO alerts (ts, product, task_id, message, alert_card, key, seen) VALUES (?, 'contador-agua', 't_00000012', 'qa gave up on t_00000012', 't_aaaaaaa1', 'k1', 1)", (NOW - 2999.5,)),
    ])
    lines = [{"ts": NOW - 3000, "key": "k1", "product": "contador-agua", "task_id": "t_00000012", "board": "contador-agua", "message": "qa gave up on t_00000012", "alert_card": "t_aaaaaaa1"},
             {"ts": NOW - 2000, "key": "k2", "product": "contador-agua", "task_id": "t_00000019", "board": "contador-agua", "message": "qa gave up on t_00000019", "alert_card": "t_aaaaaaa2"}]
    (root / "state" / "alerts.jsonl").write_text("\n".join(json.dumps(x) for x in lines) + "\nnot json\n", encoding="utf-8")
    mod = types.ModuleType("hermes_cli.kanban_db_boards")
    mod.list_boards = lambda include_archived=True: [{"slug": s, "db_path": str(boards / f"{s}.db")} for s in ("default", "factory", "contador-agua")]
    pkg = types.ModuleType("hermes_cli")
    monkeypatch.setitem(sys.modules, "hermes_cli", pkg)
    monkeypatch.setitem(sys.modules, "hermes_cli.kanban_db_boards", mod)
    monkeypatch.setenv(fv.ENV_ROOT, str(root))
    fv.reset()
    yield root
    fv.reset()


# ------------------------------------------------------------------ where the factory is

def test_no_root_means_not_configured(tmp_path, monkeypatch):
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path / "nothing"))
    assert fv.factory_root() is None and fv.configured() is False
    assert fv.read() == {"ok": True, "configured": False}


def test_a_folder_without_factory_state_is_not_a_factory(tmp_path, monkeypatch):
    (tmp_path / "state").mkdir()
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path))
    assert fv.factory_root() is None


def test_the_default_is_the_folder_next_to_the_hermes_root(tmp_path, monkeypatch):
    monkeypatch.delenv(fv.ENV_ROOT, raising=False)
    guess = tmp_path / "Hermes" / ".." / fv.FOLDER
    (tmp_path / fv.FOLDER / "state").mkdir(parents=True)
    (tmp_path / fv.FOLDER / "state" / "factory.sqlite").write_bytes(b"")
    monkeypatch.setattr(fv, "_hermes_root", lambda: tmp_path / "Hermes")
    monkeypatch.setattr(fv, "_data_config", lambda: None, raising=False)
    from hermes_officecraft import audit
    monkeypatch.setattr(audit, "data_dir", lambda: tmp_path / "no-data")
    assert fv.factory_root() == tmp_path / fv.FOLDER
    assert guess  # (the path is only spelled out for the reader)


def test_the_plugin_config_file_overrides_the_default(tmp_path, monkeypatch):
    monkeypatch.delenv(fv.ENV_ROOT, raising=False)
    chosen = tmp_path / "elsewhere"
    (chosen / "state").mkdir(parents=True)
    (chosen / "state" / "factory.sqlite").write_bytes(b"")
    data = tmp_path / "data"
    data.mkdir()
    (data / fv.CONFIG_FILE).write_text(json.dumps({"root": str(chosen)}))
    from hermes_officecraft import audit
    monkeypatch.setattr(audit, "data_dir", lambda: data)
    assert fv.factory_root() == chosen


# ------------------------------------------------------------------ the numbers

def by_agent(body):
    return {a["agent"]: a for a in body["scorecard"]["agents"]}


def test_scorecard_follows_the_factory_definitions(world):
    body = fv.read(now=NOW)
    a = by_agent(body)
    assert set(a) == {"jaguar", "shark", "mole", "eagle"}   # the archived untouched card of `parrot` is ignored; a synthetic run is not an attempt
    assert (a["shark"]["cards"], a["shark"]["done"], a["shark"]["runs"], a["shark"]["retries"], a["shark"]["median_seconds"]) == (1, 1, 1, 0, 1000.0)
    assert (a["mole"]["runs"], a["mole"]["retries"], a["mole"]["crashes_timeouts"]) == (2, 1, 1)
    e = a["eagle"]
    assert (e["cards"], e["done"], e["runs"], e["retries"], e["crashes_timeouts"], e["blocks"], e["given_up"]) == (1, 0, 3, 2, 2, 1, 1)
    assert e["protocol_violations"] == 2        # the run marked in its metadata + the factory's own `protocol` strike
    assert e["strikes"] == {"gave_up": 1, "protocol": 1} and e["strike_total"] == 2
    assert body["scorecard"]["flags"] == ["eagle: 2 strikes (gave_up 1, protocol 1)", "eagle: 1 card(s) given up"]
    assert a["mole"]["strikes"] == {"scope": 1}   # no product filter: every strike counts


def test_product_filter_drops_the_pitch_board_and_the_strikes_of_other_cards(world):
    body = fv.read("contador-agua", now=NOW)
    a = by_agent(body)
    assert "jaguar" not in a and a["mole"]["strikes"] == {} and a["eagle"]["strike_total"] == 2
    assert fv.read("contador-agua", now=NOW)["cached"] is True


def test_an_unknown_product_is_refused(world):
    assert fv.read("nope", now=NOW) == {"ok": False, "configured": True, "reason": "unknown_product"}


def test_what_went_well_is_a_done_card_with_no_retry(world):
    wins = fv.read(now=NOW)["wins"]
    assert [(w["agent"], w["task"]) for w in wins] == [("shark", "t_00000010"), ("jaguar", "t_00000001")]   # `mole` retried: not a clean win


def test_what_went_badly_and_what_could_not_be_done(world):
    body = fv.read(now=NOW)
    kinds = sorted({f["kind"] for f in body["failures"]})
    assert kinds == ["alert", "blocked", "crash", "gave_up", "protocol", "timeout"]
    undone = {(u["kind"], u["task"]) for u in body["undone"]}
    assert undone == {("gave_up", "t_00000012"), ("blocked_long", "t_00000012"), ("rejected_gate", "t_00000014")}
    assert body["gates"] == {"waiting": 1, "rejected": 1}


def test_repeats_group_the_same_agent_failing_the_same_way_and_the_same_alert(world):
    rows = fv.read(now=NOW)["repeats"]
    assert [r["count"] for r in rows if (r["kind"], r["agent"]) == ("timeout", "eagle")] == [2]
    assert [r["count"] for r in rows if r["kind"] == "alert"] == [2]      # the two ids fold into one pattern
    assert not [r for r in rows if (r["kind"], r["agent"]) == ("crash", "mole")]   # once is not a repeat


def test_a_failure_older_than_the_window_is_not_a_repeat():
    old = NOW - fv.REPEAT_WINDOW_S - 10
    failures = [{"kind": "crash", "agent": "mole", "title": "x", "at": old}, {"kind": "crash", "agent": "mole", "title": "x", "at": NOW}]
    assert fv.repeats(failures, NOW) == []


def test_the_alert_log_is_read_not_marked_seen(world):
    con = sqlite3.connect(world / "state" / "factory.sqlite")
    before = con.execute("SELECT seen FROM alerts").fetchall()
    con.close()
    alerts = fv.read(now=NOW)["alerts"]
    assert [a["message"] for a in alerts] == ["qa gave up on t_00000019", "qa gave up on t_00000012"] and [a["seen"] for a in alerts] == [False, True]
    con = sqlite3.connect(world / "state" / "factory.sqlite")
    assert con.execute("SELECT seen FROM alerts").fetchall() == before
    con.close()


# ------------------------------------------------------------------ cache and time limit

def test_the_read_is_cached_for_a_minute(world, monkeypatch):
    calls = []
    real = fv.build
    monkeypatch.setattr(fv, "build", lambda *a, **k: calls.append(1) or real(*a, **k))
    first = fv.read(now=NOW)
    again = fv.read(now=NOW + 30)
    later = fv.read(now=NOW + 61)
    assert (first["cached"], again["cached"], later["cached"]) == (False, True, False) and len(calls) == 2


def test_a_slow_read_serves_the_last_good_answer_flagged_stale(world, monkeypatch):
    fv.read(now=NOW)
    monkeypatch.setattr(fv, "build", lambda *a, **k: time.sleep(0.5))
    body = fv.read(now=NOW + 100, timeout=0.05)
    assert body["ok"] is True and body["stale"] is True and body["reason"] == "timeout" and body["scorecard"]["agents"]


def test_a_slow_first_read_says_why_there_is_nothing(world, monkeypatch):
    monkeypatch.setattr(fv, "build", lambda *a, **k: time.sleep(0.5))
    assert fv.read(timeout=0.05) == {"ok": False, "configured": True, "reason": "timeout"}


def test_a_damaged_database_is_an_error_code_not_a_crash(world, monkeypatch):
    (world / "state" / "factory.sqlite").write_bytes(b"not a database")
    body = fv.read(now=NOW)
    assert body["ok"] is False and body["reason"]


# ------------------------------------------------------------------ the route and the health

def _client():
    app = FastAPI()
    app.include_router(_router_module().router, prefix=BASE)
    return TestClient(app)


def test_the_route_serves_the_read_and_health_announces_it(world):
    client = _client()
    assert "factory" in client.get(f"{BASE}/health").json()["reads"]
    body = client.get(f"{BASE}/factory").json()
    assert body["ok"] is True and body["configured"] is True and body["scorecard"]["agents"]
    assert client.get(f"{BASE}/factory?product=contador-agua").json()["product"] == "contador-agua"
    assert client.get(f"{BASE}/factory?product=nope").status_code == 404
    assert client.get(f"{BASE}/factory?product=../x").status_code == 422


def test_without_a_factory_health_does_not_announce_the_read_and_the_route_says_so(tmp_path, monkeypatch):
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path / "nothing"))
    client = _client()
    assert "factory" not in client.get(f"{BASE}/health").json()["reads"]
    assert client.get(f"{BASE}/factory").json()["configured"] is False


def test_a_rejected_gate_stops_being_undone_once_the_factory_processed_it(world):
    assert ("rejected_gate", "t_00000014") in {(u["kind"], u["task"]) for u in fv.read(now=NOW)["undone"]}
    con = sqlite3.connect(world / "state" / "factory.sqlite")
    con.execute("UPDATE cards SET state = 'processed' WHERE task_id = 't_00000014'")
    con.commit()
    con.close()
    fv.reset()
    body = fv.read(now=NOW)
    assert "t_00000014" not in {u["task"] for u in body["undone"]} and body["gates"]["rejected"] == 0


def test_a_card_with_a_gate_title_the_factory_never_registered_is_no_gate(world):
    con = sqlite3.connect(world / "state" / "factory.sqlite")
    con.execute("DELETE FROM cards WHERE task_id IN ('t_00000013', 't_00000014')")
    con.commit()
    con.close()
    body = fv.read(now=NOW)
    assert body["gates"] == {"waiting": 0, "rejected": 0}


def test_only_one_build_runs_per_key_and_a_queued_one_is_cancelled_on_timeout(world, monkeypatch):
    import threading
    started, calls = threading.Event(), []
    release = threading.Event()

    def slow(*a, **k):
        calls.append(1)
        started.set()
        release.wait(2)
        return {"scorecard": {"agents": [], "flags": []}}
    monkeypatch.setattr(fv, "build", slow)
    first = fv.read(timeout=0.05)
    started.wait(1)
    second = fv.read(timeout=0.05)          # joins the build that is running: no second one
    release.set()
    assert first["reason"] == "timeout" and second["reason"] == "timeout" and len(calls) == 1


def test_an_internal_key_error_is_not_an_unknown_product(world, monkeypatch):
    def broken(*a, **k):
        raise KeyError("oops")
    monkeypatch.setattr(fv, "build", broken)
    body = fv.read(now=NOW)
    assert body["reason"] == "KeyError" and _client().get(f"{BASE}/factory").status_code == 200


def test_a_paused_run_is_not_an_attempt_and_an_unassigned_card_keeps_its_agent(world):
    """A pause reclaims the running attempt and unassigns the card: neither may change the agent's scorecard."""
    boards = world.parent / "boards"
    con = sqlite3.connect(boards / "contador-agua.db")
    for sql, args in (card("t_00000020", "frontend: screen", "todo", None),
                      run("t_00000020", "otter", "reclaimed", NOW - 900, NOW - 800, error="factory: paused by the owner"),
                      run("t_00000020", "otter", "completed", NOW - 700, NOW - 600)):
        con.execute(sql, args)
    con.commit()
    con.close()
    state = sqlite3.connect(world / "state" / "factory.sqlite")
    state.execute("INSERT INTO cards (task_id, board, product, kind, stage, agent) VALUES ('t_00000020', 'contador-agua', 'contador-agua', 'stage', 'frontend', 'otter')")
    state.commit()
    state.close()
    fv.reset()
    otter = by_agent(fv.read(now=NOW))["otter"]
    assert (otter["cards"], otter["runs"], otter["retries"]) == (1, 1, 0)
