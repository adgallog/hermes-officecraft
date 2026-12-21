"""The « Aprendizaje » read and the owner's commands: a fake factory folder with a lessons table, a scorecard and a command inbox."""

import json
import os
import sqlite3
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_orders import BASE, _m, _router_module   # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory_view as fv, learning_view as lv   # noqa: E402

NOW = 1_790_000_000.0
LESSONS = """CREATE TABLE lessons (id TEXT PRIMARY KEY, agent TEXT, stage TEXT, text TEXT, origin TEXT, source_kind TEXT, source_ref TEXT,
 status TEXT, pinned INT, created REAL, updated REAL, applied INT, recurrences INT);"""
ROSTER = "agents:\n  - {id: mole, animal: Mole, title: Coder}\n  - {id: owl, animal: Owl, title: Reviewer}\n"


def make_root(tmp, lessons=True, scorecard=True):
    root = tmp / "fab"
    (root / "state").mkdir(parents=True)
    (root / "agents").mkdir()
    (root / "agents" / "roster.yaml").write_text(ROSTER, encoding="utf-8")
    con = sqlite3.connect(root / "state" / "factory.sqlite")
    if lessons:
        con.executescript(LESSONS)
        rows = [
            ("L1", "mole", "backend", "Run cargo check before saying done", "retro", "card", "t_1", "active", 0, NOW - 900, NOW - 800, 4, 2),
            ("L2", "mole", None, "Never touch files outside src-tauri", "owner", "owner", "chat", "active", 1, NOW - 700, NOW - 600, 9, 0),
            ("L3", "mole", None, "Split cards bigger than one slice", "agent", "card", "t_2", "proposed", 0, NOW - 500, NOW - 400, 0, 0),
            ("L4", "*", None, "Write the test first", "auto", "stats", "w12", "retired", 0, NOW - 3000, NOW - 2000, 3, 1),
            ("L5", "owl", "review", "Check the design gate", "auto", "stats", "w12", "rejected", 0, NOW - 300, NOW - 200, 0, 0),
            ("BAD ID", "mole", None, "ignored: the id has a space", "auto", "x", "y", "active", 0, 1, 1, 0, 0),
            ("L6", "mole", None, "ignored: unknown status", "auto", "x", "y", "weird", 0, 1, 1, 0, 0),
        ]
        con.executemany("INSERT INTO lessons VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)
    con.commit(); con.close()
    if scorecard:
        (root / "state" / "scorecard.json").write_text(json.dumps({"generated_at": NOW, "agents": {
            "mole": {"done": 12, "runs": 20, "timeouts": 2, "crashes": 1, "scope_strikes": 1, "fix_loops": 3, "given_up": 0, "avg_minutes": 41.5,
                     "lessons_active": 2, "lessons_proposed": 1, "recurrences_total": 2,
                     "trend": {"done": [5, 3], "timeouts": [0, 2], "scope_strikes": [1, 1], "fix_loops": [2, 1]}},
            "owl": {"done": "x", "trend": {"done": [1]}}}}), encoding="utf-8")
    return root


def inbox(root):
    d = root / "state" / "commands"
    return sorted(p for p in d.glob("*.json")) if d.is_dir() else []


# ------------------------------------------------------------------ the read

def test_the_read_gives_lessons_scorecard_roster_and_stages(tmp_path):
    root = make_root(tmp_path)
    out = None
    from unittest import mock
    with mock.patch("hermes_officecraft.factory_view.factory_root", return_value=root):
        out = lv.read(NOW)
    assert out["ok"] and out["configured"] and out["has_data"]
    assert [l["id"] for l in out["lessons"]] == ["L5", "L3", "L2", "L1", "L4"], "newest change first; a bad id and a bad status are dropped"
    l1 = next(l for l in out["lessons"] if l["id"] == "L1")
    assert (l1["agent"], l1["stage"], l1["origin"], l1["status"], l1["pinned"], l1["applied"], l1["recurrences"]) == ("mole", "backend", "retro", "active", False, 4, 2)
    assert next(l for l in out["lessons"] if l["id"] == "L2")["pinned"] is True
    assert [a["id"] for a in out["roster"]] == ["mole", "owl"] and "backend" in out["stages"]
    sc = out["scorecard"]["agents"]
    assert sc["mole"]["done"] == 12 and sc["mole"]["avg_minutes"] == 41.5 and sc["mole"]["trend"]["done"] == [5.0, 3.0]
    assert sc["owl"]["done"] == 0 and sc["owl"]["trend"] == {}, "a figure that is not a number is 0 and a short trend is dropped"


def test_a_missing_table_and_a_missing_scorecard_are_not_data_rather_than_a_failure(tmp_path):
    root = make_root(tmp_path, lessons=False, scorecard=False)
    from unittest import mock
    with mock.patch("hermes_officecraft.factory_view.factory_root", return_value=root):
        out = lv.read(NOW)
    assert out["ok"] and out["has_data"] is False and out["lessons"] == [] and out["scorecard"] is None


def test_a_damaged_scorecard_is_nothing_and_a_huge_one_is_not_read(tmp_path):
    root = make_root(tmp_path, scorecard=False)
    (root / "state" / "scorecard.json").write_text("{not json", encoding="utf-8")
    assert lv.read_scorecard(root) is None
    (root / "state" / "scorecard.json").write_text(json.dumps({"agents": []}), encoding="utf-8")
    assert lv.read_scorecard(root) is None
    (root / "state" / "scorecard.json").write_bytes(b" " * (lv.SCORECARD_CAP + 1))
    assert lv.read_scorecard(root) is None


def test_pending_and_failed_commands_with_their_error_text(tmp_path):
    root = make_root(tmp_path)
    d = root / "state" / "commands"
    (d / "failed").mkdir(parents=True)
    (d / "done").mkdir()
    (d / "100-aa.json").write_text(json.dumps({"op": "approve", "id": "L3", "ts": NOW}), encoding="utf-8")
    (d / "101-bb.json").write_text("garbage", encoding="utf-8")
    (d / "102-cc.json").write_text(json.dumps({"op": "launch_missiles"}), encoding="utf-8")
    (d / "done" / "99-zz.json").write_text(json.dumps({"op": "reject", "id": "L9"}), encoding="utf-8")
    (d / "failed" / "98-ff.json").write_text(json.dumps({"op": "edit", "id": "L2", "text": "new", "ts": NOW - 5}), encoding="utf-8")
    (d / "failed" / "98-ff.json.err").write_text("unknown lesson id\nL2", encoding="utf-8")
    (d / "failed" / "97-gg.json").write_text(json.dumps({"op": "delete", "id": "L1"}), encoding="utf-8")
    (d / "failed" / "97-gg.err").write_text("sk-abcdefghijklmnopqrstuvwxyz is not allowed", encoding="utf-8")
    old = d / "failed" / "50-old.json"
    old.write_text(json.dumps({"op": "delete", "id": "L1"}), encoding="utf-8")
    os.utime(old, (NOW - 3 * 86400, NOW - 3 * 86400))
    os.utime(d / "failed" / "98-ff.json", (NOW - 5, NOW - 5))
    os.utime(d / "failed" / "97-gg.json", (NOW - 6, NOW - 6))
    assert [c["file"] for c in lv.read_pending(root)] == ["100-aa"], "only valid command files that wait; done/ and failed/ are not pending"
    failed = {c["file"]: c for c in lv.read_failed(root, NOW)}
    assert set(failed) == {"98-ff", "97-gg"}, "a day-old failure is not shown"
    assert failed["98-ff"]["error"] == "unknown lesson id L2" and failed["98-ff"]["op"] == "edit"
    assert "sk-abcdefghij" not in failed["97-gg"]["error"] and failed["97-gg"]["error"].endswith("is not allowed"), "a key in an error text is blanked"


def test_the_database_is_opened_read_only(tmp_path):
    root = make_root(tmp_path)
    con = lv._ro(root / "state" / "factory.sqlite")
    with pytest.raises(sqlite3.OperationalError):
        con.execute("DELETE FROM lessons")
    con.close()


# ------------------------------------------------------------------ the command

@pytest.fixture
def world(tmp_path, monkeypatch):
    root = make_root(tmp_path)
    monkeypatch.setenv(fv.ENV_ROOT, str(root))
    _router_module()
    _m("learning_view").reset()
    fv.reset()
    yield root
    _m("learning_view").reset()
    fv.reset()


def _client():
    app = FastAPI()
    app.include_router(_router_module().router, prefix=BASE)
    return TestClient(app)


def post(c, body, **kw):
    return c.post(f"{BASE}/learning/command", json=body, **kw)


def test_health_announces_learning_only_with_a_factory_and_the_route_reads(world, tmp_path, monkeypatch):
    c = _client()
    assert "learning" in c.get(f"{BASE}/health").json()["reads"]
    body = c.get(f"{BASE}/learning").json()
    assert body["ok"] and body["configured"] and len(body["lessons"]) == 5
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path / "none"))
    assert "learning" not in c.get(f"{BASE}/health").json()["reads"]
    assert c.get(f"{BASE}/learning").json()["configured"] is False
    assert post(c, {"op": "approve", "id": "L3"}).status_code == 404
    assert c.put(f"{BASE}/learning").status_code == 405


def test_a_command_is_one_atomic_file_in_the_inbox(world):
    c = _client()
    r = post(c, {"op": "add", "agent": "mole", "stage": "backend", "text": "  Prefer   small\ncommits  ", "ts": 1})
    assert r.status_code == 200 and r.json()["ok"]
    (f,) = inbox(world)
    assert f.stem == r.json()["file"] and f.parent == world / "state" / "commands"
    saved = json.loads(f.read_text(encoding="utf-8"))
    assert saved["op"] == "add" and saved["agent"] == "mole" and saved["stage"] == "backend" and saved["text"] == "Prefer small commits"
    assert isinstance(saved["ts"], float) and saved["ts"] > 1e9, "the file is stamped by the server, not by the page"
    assert not list((world / "state" / "commands").glob("*.tmp")), "the temp name is gone"
    assert b"\r" not in f.read_bytes()
    r2 = post(c, {"op": "approve", "id": "L3"})
    assert r2.status_code == 200 and set(json.loads(next(p for p in inbox(world) if p.stem == r2.json()["file"]).read_text())) == {"op", "id", "ts"}


def test_the_file_is_written_to_a_temp_name_then_renamed(world, monkeypatch):
    seen = []
    real = os.replace
    live = _m("learning_view")
    monkeypatch.setattr(live.os, "replace", lambda a, b: (seen.append((Path(a).suffix, Path(b).suffix, Path(a).exists(), inbox(world))), real(a, b)))
    assert post(_client(), {"op": "pin", "id": "L1"}).status_code == 200
    assert seen == [(".tmp", ".json", True, [])], "the watcher never sees a file before the rename"


@pytest.mark.parametrize("body", [
    {"op": "explode", "id": "L1"},
    {"op": "approve"},                                          # needs an id
    {"op": "approve", "id": "../etc/passwd"},                  # not a lesson id
    {"op": "approve", "id": "L 1"},
    {"op": "approve", "id": "L1", "text": "x"},                # text only for add and edit
    {"op": "add", "agent": "mole"},                            # needs a text
    {"op": "add", "agent": "mole", "text": "   "},
    {"op": "add", "agent": "mole", "text": "x" * 301},
    {"op": "add", "text": "no agent"},
    {"op": "add", "agent": "ghost", "text": "not on the roster"},
    {"op": "add", "agent": "../x", "text": "bad agent"},
    {"op": "add", "agent": "mole", "text": "ok", "stage": "wizardry"},
    {"op": "add", "agent": "mole", "text": "ok", "id": "L1"},
    {"op": "approve", "id": "L1", "stage": "backend"},
    {"op": "edit", "id": "L1", "text": "bad \u202e text"},
    {"op": "edit", "id": "L1", "text": "ok", "path": "/etc"},     # an unknown field
    {"op": "approve", "id": "L1", "agent": "ghost"},
])
def test_a_command_that_does_not_validate_writes_nothing(world, body):
    r = post(_client(), body)
    assert r.status_code == 422, r.text
    assert inbox(world) == []
    assert not (world / "state" / "commands").exists() or not list((world / "state" / "commands").iterdir())


def test_the_limits_are_inclusive(world):
    c = _client()
    assert post(c, {"op": "add", "agent": "*", "text": "x" * 300}).status_code == 200
    assert post(c, {"op": "add", "agent": "owl", "text": "x"}).status_code == 200
    assert post(c, {"op": "delete", "id": "L" + "9" * 63}).status_code == 200


def test_a_body_that_is_not_json_or_too_large_is_refused(world):
    c = _client()
    assert c.post(f"{BASE}/learning/command", content=b"op=approve", headers={"content-type": "text/plain"}).status_code == 422
    assert c.post(f"{BASE}/learning/command", content=b"x" * 5000, headers={"content-type": "application/json"}).status_code == 413
    assert inbox(world) == []


def test_at_most_30_a_minute(world):
    c = _client()
    codes = [post(c, {"op": "pin", "id": "L1"}).status_code for _ in range(32)]
    assert codes[:30] == [200] * 30 and codes[30:] == [429, 429]
    assert len(inbox(world)) == 30


def test_the_rate_window_slides(tmp_path, monkeypatch):
    lv.reset()
    t = [1000.0]
    monkeypatch.setattr(lv.time, "monotonic", lambda: t[0])
    assert [lv._limited(t[0]) for _ in range(31)] == [False] * 30 + [True]
    t[0] += 61
    assert lv._limited(t[0]) is False
    lv.reset()


def test_a_full_inbox_is_refused(world, monkeypatch):
    monkeypatch.setattr(_m("learning_view"), "QUEUE_MAX", 2)
    c = _client()
    assert [post(c, {"op": "pin", "id": "L1"}).status_code for _ in range(3)] == [200, 200, 429]


def test_nothing_is_written_outside_the_inbox_even_with_a_link(world, tmp_path):
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    try:
        os.symlink(outside, world / "state" / "commands", target_is_directory=True)
    except (OSError, NotImplementedError):
        pytest.skip("no symlinks here")
    r = post(_client(), {"op": "pin", "id": "L1"})
    assert r.status_code == 500 and list(outside.iterdir()) == []


def test_a_write_that_fails_says_so_and_leaves_no_temp(world, monkeypatch):
    live = _m("learning_view")
    def boom(a, b):
        raise OSError("disk full")
    monkeypatch.setattr(live.os, "replace", boom)
    r = post(_client(), {"op": "pin", "id": "L1"})
    assert r.status_code == 500 and r.json() == {"ok": False, "reason": "write_failed"}
    assert not list((world / "state" / "commands").glob("*")), "the half-written file is removed"
