"""The « En curso » read: a fake kanban board, a fake session store, a fake factory database and a real temporary git repository."""

import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_orders import BASE, _m, _router_module   # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory_view as fv, work_view as wv   # noqa: E402

NOW = 1_800_000_000.0
HAS_GIT = shutil.which("git") is not None
ROSTER = """
agents:
  - {id: mole, animal: Mole, router_role: coding}
  - {id: owl, animal: Owl, router_role: research}
"""
KANBAN = """
CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, assignee TEXT, status TEXT NOT NULL, started_at INTEGER, completed_at INTEGER,
  workspace_kind TEXT, workspace_path TEXT, branch_name TEXT, max_runtime_seconds INTEGER, current_run_id INTEGER);
CREATE TABLE task_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, status TEXT, started_at INTEGER NOT NULL, max_runtime_seconds INTEGER);
"""
STATE = """
CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at REAL NOT NULL);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT, reasoning TEXT, timestamp REAL);
"""


def git(path, *args):
    subprocess.run(["git", "-C", str(path), "-c", "user.email=a@b.c", "-c", "user.name=t", *args], check=True, capture_output=True)


def call(name, **args):
    import json
    return json.dumps([{"function": {"name": name, "arguments": json.dumps(args)}}])


@pytest.fixture
def world(tmp_path):
    factory = tmp_path / "fab"
    (factory / "agents").mkdir(parents=True)
    (factory / "state").mkdir()
    (factory / "agents" / "roster.yaml").write_text(ROSTER, encoding="utf-8")
    con = sqlite3.connect(factory / "state" / "factory.sqlite")
    con.executescript("CREATE TABLE cards (task_id TEXT PRIMARY KEY, board TEXT, stage TEXT);"
                      "CREATE TABLE card_meta (task_id TEXT PRIMARY KEY, slice_of TEXT, slice_index INTEGER, slice_count INTEGER, title TEXT);")
    con.execute("INSERT INTO cards VALUES ('t_1','cae','backend')")
    con.execute("INSERT INTO card_meta VALUES ('t_1','t_0',1,5,'Audio')")
    con.commit(); con.close()
    con = sqlite3.connect(factory / "state" / "router.sqlite3")
    con.executescript("CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL, role TEXT, agent TEXT, candidate TEXT, outcome TEXT, status INTEGER, latency_ms INTEGER, detail TEXT);")
    con.execute("INSERT INTO events (ts, agent, candidate, outcome) VALUES (?,?,?,?)", (NOW - 5, "mole", "openrouter:z-ai/glm-5.3:free", "ok"))
    con.commit(); con.close()
    hermes = tmp_path / "hermes"
    wt = factory / "products" / "cae" / ".worktrees" / "t_1"
    wt.mkdir(parents=True)
    if HAS_GIT:
        git(wt, "init", "-b", "main")
        (wt / "a.txt").write_text("a")
        git(wt, "add", "."); git(wt, "commit", "-m", "base")
        git(wt, "checkout", "-b", "wt/t_1")
        (wt / "b.txt").write_text("b")
        git(wt, "add", "."); git(wt, "commit", "-m", "add b")
        (wt / "a.txt").write_text("changed")
        (wt / "new.txt").write_text("new")
    (hermes / "kanban" / "boards" / "cae").mkdir(parents=True)
    k = sqlite3.connect(hermes / "kanban" / "boards" / "cae" / "kanban.db")
    k.executescript(KANBAN)
    k.execute("INSERT INTO task_runs (id, task_id, status, started_at, max_runtime_seconds) VALUES (7,'t_1','running',?,9000)", (int(NOW) - 600,))
    k.execute("INSERT INTO tasks VALUES ('t_1','backend 2/5: Audio','mole','running',?,NULL,'worktree',?,'wt/t_1',7200,7)", (int(NOW) - 900, str(wt)))
    k.execute("INSERT INTO tasks VALUES ('t_9','old thing','owl','done',1,?,'scratch',NULL,NULL,NULL,NULL)", (int(NOW) - 3600,))
    k.commit(); k.close()
    (hermes / "profiles" / "mole").mkdir(parents=True)
    s = sqlite3.connect(hermes / "profiles" / "mole" / "state.db")
    s.executescript(STATE)
    s.execute("INSERT INTO sessions VALUES ('old', 1)")
    s.execute("INSERT INTO sessions VALUES ('new', 2)")
    rows = [
        ("old", "assistant", "from an older session", None, None, NOW - 9000),
        ("new", "assistant", "", call("write_file", path="src-tauri/Cargo.toml", content="SECRET FILE BODY " * 50), None, NOW - 100),
        ("new", "tool", '{"output": "tool output that must never show"}', None, None, NOW - 99),
        ("new", "assistant", "", call("terminal", command="cargo check --token=sk-abcdefghijklmnop1234"), None, NOW - 60),
        ("new", "assistant", "Compiling the audio crate now, " + "word " * 80, None, None, NOW - 40),
        ("new", "assistant", "", None, "thoughts", NOW - 20),
    ]
    s.executemany("INSERT INTO messages (session_id, role, content, tool_calls, reasoning, timestamp) VALUES (?,?,?,?,?,?)", rows)
    s.commit(); s.close()
    return factory, hermes


def agent(snap, name):
    return next(a for a in snap["agents"] if a["name"] == name)


def test_the_working_agent_comes_first_with_its_card_slice_and_model(world):
    factory, hermes = world
    snap = wv.build(factory, NOW, hermes)
    assert [a["name"] for a in snap["agents"]] == ["mole", "owl"]
    m = agent(snap, "mole")
    assert m["working"] and m["animal"] == "Mole" and m["role"] == "coding"
    c = m["card"]
    assert (c["board"], c["task_id"], c["title"], c["stage"]) == ("cae", "t_1", "backend 2/5: Audio", "backend")
    assert c["slice"] == {"index": 2, "count": 5, "title": "Audio"}
    assert c["max_runtime_s"] == 9000, "the run's own limit wins over the card's"
    assert c["started_at"].startswith("2027-") or c["started_at"].startswith("2026-")
    assert (c["model"], c["model_label"]) == ("openrouter:z-ai/glm-5.3:free", "glm-5.3")


def test_an_idle_agent_rests_and_shows_the_last_finished_task(world):
    factory, hermes = world
    o = agent(wv.build(factory, NOW, hermes), "owl")
    assert (o["working"], o["card"], o["worktree"], o["activity"]) == (False, None, None, [])
    assert o["last_done"]["title"] == "old thing" and o["last_done"]["finished_at"]


def test_activity_is_the_latest_session_newest_first_one_short_redacted_line_each(world):
    factory, hermes = world
    act = agent(wv.build(factory, NOW, hermes), "mole")["activity"]
    assert [a["kind"] for a in act] == ["thinking", "message", "tool", "tool"]
    assert act[3]["summary"] == "write_file src-tauri/Cargo.toml" and act[3]["tool"] == "write_file"
    assert act[2]["summary"].startswith("terminal: cargo check") and "sk-abcdefgh" not in act[2]["summary"]
    assert len(act[1]["summary"]) <= wv.SUMMARY_MAX and act[1]["summary"].endswith("…")
    text = str(act)
    assert "SECRET FILE BODY" not in text and "must never show" not in text and "older session" not in text


@pytest.mark.skipif(not HAS_GIT, reason="git is needed")
def test_the_worktree_lists_changed_files_and_commits_ahead_of_main(world):
    factory, hermes = world
    w = agent(wv.build(factory, NOW, hermes), "mole")["worktree"]
    assert w["branch"] == "wt/t_1"
    assert {(c["path"], c["status"]) for c in w["changed"]} == {("a.txt", "M"), ("new.txt", "?")}
    assert [c["message"] for c in w["commits"]] == ["add b"] and len(w["commits"][0]["sha"]) == 8
    assert w["last_write_at"]


def test_a_worktree_outside_the_factory_is_never_handed_to_git(world, tmp_path):
    factory, hermes = world
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    k = sqlite3.connect(hermes / "kanban" / "boards" / "cae" / "kanban.db")
    k.execute("UPDATE tasks SET workspace_path = ?", (str(outside),))
    k.commit(); k.close()
    assert agent(wv.build(factory, NOW, hermes), "mole")["worktree"] is None


def test_porcelain_parsing_and_letters():
    out = "A  new.rs\0 M mod.rs\0?? tmp/\0D  gone.rs\0R  new_name.rs\0old_name.rs\0"
    assert [(i["path"], i["status"]) for i in wv.parse_status(out)] == [("new.rs", "A"), ("mod.rs", "M"), ("tmp/", "?"), ("gone.rs", "D"), ("new_name.rs", "R")]


def test_redaction_blanks_keys_tokens_and_long_opaque_strings():
    for bad in ("sk-abcdefghijklmnop", "Authorization: Bearer abcdefgh12345678", "api_key=hunter2hunter2", "a" * 40 + "b" * 8, "0123456789abcdef" * 3):
        assert "hunter2" not in wv.redact(bad) and "abcdefgh12" not in wv.redact(bad) and "0123456789abcdef0123" not in wv.redact(bad), bad
    assert wv.redact("cargo check -p audio") == "cargo check -p audio"


def test_summaries_never_carry_contents():
    assert wv.summarize_call("write_file", {"path": "a/b.rs", "content": "BODY"}) == "write_file a/b.rs"
    assert wv.summarize_call("terminal", {"command": "ls -la"}) == "terminal: ls -la"
    assert wv.summarize_call("search_files", {"pattern": "fn main"}) == "search_files: fn main"
    assert wv.summarize_call("todo", {}) == "todo"


def test_a_missing_table_or_database_is_not_an_error(world):
    factory, hermes = world
    (factory / "state" / "factory.sqlite").unlink()
    (factory / "state" / "router.sqlite3").unlink()
    shutil.rmtree(hermes / "profiles")
    snap = wv.build(factory, NOW, hermes)
    m = agent(snap, "mole")
    assert m["working"] and m["card"]["stage"] is None and m["card"]["slice"] is None and m["card"]["model"] is None and m["activity"] == []


def test_databases_are_opened_read_only(world):
    factory, hermes = world
    con = wv._ro(hermes / "kanban" / "boards" / "cae" / "kanban.db")
    with pytest.raises(sqlite3.OperationalError):
        con.execute("DELETE FROM tasks")
    con.close()


# ------------------------------------------------------------------ the route

def _client():
    app = FastAPI()
    app.include_router(_router_module().router, prefix=BASE)
    return TestClient(app)


def test_route_and_health_announce_work_only_with_a_factory(world, tmp_path, monkeypatch):
    factory, hermes = world
    monkeypatch.setenv(fv.ENV_ROOT, str(factory))
    live = _m("work_view")
    live.reset()
    monkeypatch.setattr(live, "build", lambda root, now, hr=None: {"agents": [], "generated_at": None})
    fv.reset()
    c = _client()
    assert "work" in c.get(f"{BASE}/health").json()["reads"]
    body = c.get(f"{BASE}/work").json()
    assert body["ok"] and body["configured"] and body["agents"] == []
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path / "none"))
    assert "work" not in c.get(f"{BASE}/health").json()["reads"]
    off = c.get(f"{BASE}/work").json()
    assert (off["ok"], off["configured"], "agents" in off) == (True, False, False)
    for verb in (c.post, c.put, c.delete, c.patch):
        assert verb(f"{BASE}/work").status_code == 405
    live.reset()


def test_the_answer_is_cached_for_five_seconds(world, monkeypatch):
    factory, hermes = world
    monkeypatch.setenv(fv.ENV_ROOT, str(factory))
    calls = []
    monkeypatch.setattr(wv, "build", lambda root, now, hr=None: calls.append(1) or {"agents": []})
    wv.reset()
    wv.read(NOW)
    assert wv.read(NOW + 4)["cached"] is True and len(calls) == 1
    assert wv.read(NOW + 6)["cached"] is False and len(calls) == 2
    wv.reset()
