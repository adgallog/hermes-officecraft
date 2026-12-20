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
CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT NOT NULL DEFAULT 'kanban', started_at REAL NOT NULL);
CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, tool_calls TEXT, reasoning TEXT, timestamp REAL);
"""


def git(path, *args):
    subprocess.run(["git", "-C", str(path), "-c", "user.email=a@b.c", "-c", "user.name=t", *args], check=True, capture_output=True)


def call(name, **args):
    """A tool call as Hermes stores it: the ``arguments`` come BEFORE the ``name`` (so a cut in the middle loses the name, never the arguments)."""
    import json
    return json.dumps([{"call_id": "c1", "function": {"arguments": json.dumps(args), "name": name}, "id": "c1", "type": "function"}])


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
    s.execute("INSERT INTO sessions VALUES ('old', 'kanban', ?)", (NOW - 90000,))
    s.execute("INSERT INTO sessions VALUES ('chat', 'oneshot', ?)", (NOW - 100,))   # newer, but not the run's
    s.execute("INSERT INTO sessions VALUES ('new', 'kanban', ?)", (NOW - 650,))
    rows = [
        ("old", "assistant", "from an older session", None, None, NOW - 90000),
        ("chat", "assistant", "from a chat that is not the run", None, None, NOW - 50),
        ("new", "assistant", "", "[not json", None, NOW - 200),
        ("new", "assistant", "", call("write_file", path="src-tauri/Cargo.toml", content="SECRET FILE BODY " * 20000), None, NOW - 100),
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
    assert "not the run" not in str(act)
    assert act[3]["summary"] == "write_file src-tauri/Cargo.toml" and act[3]["tool"] == "write_file"
    assert act[2]["summary"].startswith("terminal: cargo check") and "sk-abcdefgh" not in act[2]["summary"]
    assert len(act[1]["summary"]) <= wv.SUMMARY_MAX and act[1]["summary"].endswith("…")
    text = str(act)
    assert "SECRET FILE BODY" not in text and "must never show" not in text and "older session" not in text
    assert act[3]["summary"] == "write_file src-tauri/Cargo.toml", "a write_file with a megabyte of content is still listed"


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


@pytest.mark.parametrize("leak,secret", [
    ("OPENAI_API_KEY=abc123def456", "abc123def456"), ("DB_PASSWORD=hunter2", "hunter2"), ("client_secret=xyz789", "xyz789"),
    ("curl 'https://x.io/cb?access_token=Zq81Lm2n&a=1'", "Zq81Lm2n"), ("mysql --password hunter2 -u root", "hunter2"),
    ("git clone https://user:s3cr3tPass@github.com/a/b", "s3cr3tPass"), ("Authorization: Basic dXNlcjpwYXNzd29yZA==", "dXNlcjpwYXNzd29yZA"),
    ("jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.SflKxwRJSMeKKF2QT4fwpM", "SflKxwRJSMeKKF2QT4fwpM"),
    ("sk-abcdefghijklmnop", "abcdefghijklmnop"), ("api_key=hunter2hunter2", "hunter2hunter2"), ("a" * 40 + "b" * 8, "b" * 8),
    ("0123456789abcdef" * 3, "0123456789abcdef0123"), ("Authorization: Bearer abcdefgh12345678", "abcdefgh12345678"),
])
def test_redaction_blanks_keys_tokens_passwords_and_credentials_in_urls(leak, secret):
    assert secret not in wv.redact(leak) and "[…]" in wv.redact(leak)
    assert secret not in wv._line(leak)


def test_ordinary_commands_are_left_alone():
    for ok in ("cargo check -p audio", "git log main..HEAD", "cd /e/CODE/x && ls -la", "sed -n 1,20p src/main.rs"):
        assert wv.redact(ok) == ok


def test_a_cut_text_loses_its_last_word_before_it_is_redacted():
    text = "run with key sk-" + "A" * 10 + " then " + "x " * 10
    cut = ("echo " + "w" * 10 + " ") * 3 + "sk-ABCD"   # the key is cut after four characters: no pattern would match it any more
    assert wv._line(cut, cap=len(cut) - 3).endswith("w" * 10) and "sk-" not in wv._line(cut, cap=len(cut) - 3)
    assert wv._line(text, cap=10_000).count("[…]") >= 1


def test_epochs_in_any_shape():
    assert wv._epoch(5) == 5.0 and wv._epoch("1797790225") == 1797790225.0
    assert wv._epoch("2026-12-20T13:00:00Z") == wv._epoch("2026-12-20T13:00:00+00:00") == 1797771600.0
    assert wv._epoch("2026-12-20T13:00:00") == 1797771600.0, "no zone: UTC"
    assert wv._epoch("soon") is None and wv._epoch(None) is None and wv._epoch(True) is None and wv._epoch(float("nan")) is None


def test_text_epochs_on_a_board_are_read_and_compared_as_times(world):
    factory, hermes = world
    k = sqlite3.connect(hermes / "kanban" / "boards" / "cae" / "kanban.db")
    k.execute("UPDATE task_runs SET started_at = ?", ("2027-01-15T08:00:00Z",))
    k.execute("INSERT INTO tasks VALUES ('t_8','newer','owl','archived',1,?,'scratch',NULL,NULL,NULL,NULL)", ("2027-01-15T08:00:00Z",))
    k.commit(); k.close()
    snap = wv.build(factory, NOW, hermes)
    assert agent(snap, "mole")["card"]["started_at"] == "2027-01-15T08:00:00+00:00"
    assert agent(snap, "owl")["last_done"]["title"] == "newer", "an archived task counts, and the later text epoch wins over the older int"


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


def test_no_session_started_with_the_run_means_no_steps(world):
    factory, hermes = world
    s = sqlite3.connect(hermes / "profiles" / "mole" / "state.db")
    s.execute("UPDATE sessions SET started_at = started_at - 100000")
    s.commit(); s.close()
    m = agent(wv.build(factory, NOW, hermes), "mole")
    assert m["working"] and m["activity"] == []


def test_the_router_is_asked_once_for_all_agents_and_not_before_the_earliest_run(world):
    factory, _ = world
    con = sqlite3.connect(factory / "state" / "router.sqlite3")
    con.executemany("INSERT INTO events (ts, agent, candidate, outcome) VALUES (?,?,?,?)",
                    [(NOW - 100, "mole", "nvidia:n/new", "ok"), (NOW - 90, "mole", "nvidia:n/x", "transient"), (NOW - 80, "owl", "ollama:l", "ok"), (NOW - 5000, "owl", "ollama:old", "ok")])
    con.commit(); con.close()
    got = wv.read_models(factory, {"mole": NOW - 600, "owl": NOW - 600})
    assert got["owl"] == "ollama:l", "the event older than the earliest run is not read"
    assert got["mole"] == "openrouter:z-ai/glm-5.3:free", "the latest ok of the agent (the fixture's, NOW - 5), not a failure"
    assert wv.read_models(factory, {}) == {}


def test_ids_that_are_not_agent_names_are_dropped_from_the_roster(world):
    factory, hermes = world
    (factory / "agents" / "roster.yaml").write_text(ROSTER + "  - {id: 'bad name!', animal: X}\n  - {id: '../x', animal: Y}\n", encoding="utf-8")
    assert [a["name"] for a in wv.build(factory, NOW, hermes)["agents"]] == ["mole", "owl"]


def test_a_pragma_that_raises_does_not_leave_the_file_open(tmp_path, monkeypatch):
    closed = []

    class Con:
        def execute(self, sql):
            raise sqlite3.OperationalError("boom")

        def close(self):
            closed.append(1)

    monkeypatch.setattr(wv.sqlite3, "connect", lambda *a, **k: Con())
    with pytest.raises(sqlite3.OperationalError):
        wv._ro(tmp_path / "x.db")
    assert closed == [1]


def test_git_runs_hardened_without_a_shell(monkeypatch, tmp_path):
    seen = {}

    def fake(cmd, **kw):
        seen["cmd"], seen["kw"] = cmd, kw
        return subprocess.CompletedProcess(cmd, 0, b"", b"")

    monkeypatch.setattr(wv.subprocess, "run", fake)
    wv._git(tmp_path, "status", "--porcelain", "-z")
    cmd = " ".join(seen["cmd"])
    for flag in ("core.fsmonitor=false", "core.hooksPath=", "log.showSignature=false", "diff.external=", "status.submoduleSummary=false", "--no-optional-locks"):
        assert flag in cmd
    assert seen["kw"]["shell"] is False and seen["kw"]["env"]["GIT_CONFIG_NOSYSTEM"] == "1" and seen["kw"]["timeout"] == wv.GIT_TIMEOUT_S


@pytest.mark.skipif(not HAS_GIT, reason="git is needed")
def test_a_repository_whose_trunk_is_master_still_shows_its_commits(world):
    factory, hermes = world
    wt = factory / "products" / "cae" / ".worktrees" / "t_1"
    git(wt, "branch", "-m", "main", "master")
    w = agent(wv.build(factory, NOW, hermes), "mole")["worktree"]
    assert [c["message"] for c in w["commits"]] == ["add b"]
    git(wt, "branch", "-m", "master", "trunk")
    assert agent(wv.build(factory, NOW, hermes), "mole")["worktree"]["commits"] == [], "no main, no master: nothing to be ahead of"


def test_the_cache_is_stamped_when_the_build_is_ready(world, monkeypatch):
    factory, hermes = world
    monkeypatch.setenv(fv.ENV_ROOT, str(factory))
    ticks = iter([100.0, 130.0, 130.0, 131.0, 131.0, 131.0])
    monkeypatch.setattr(wv.time, "time", lambda: next(ticks))
    monkeypatch.setattr(wv, "build", lambda root, now, hr=None: {"agents": []})
    wv.reset()
    first = wv.read()
    assert first["cached"] is False
    assert wv.read()["cached"] is True, "stamped at 130, read at 131: fresh (it was not born stale because the build took 30 s)"
    wv.reset()


def test_while_one_build_runs_the_others_get_the_last_snapshot_and_nobody_builds_twice(world, monkeypatch):
    import threading
    factory, hermes = world
    monkeypatch.setenv(fv.ENV_ROOT, str(factory))
    gate, started, calls = threading.Event(), threading.Event(), []

    def slow(root, now, hr=None):
        calls.append(1)
        if len(calls) > 1:
            started.set()
            gate.wait(5)
        return {"agents": [], "n": len(calls)}

    monkeypatch.setattr(wv, "build", slow)
    wv.reset()
    assert wv.read(NOW)["n"] == 1
    out = []
    t = threading.Thread(target=lambda: out.append(wv.read(NOW + 10)))
    t.start()
    assert started.wait(5)
    mid = wv.read(NOW + 11)   # the lock is NOT held by the build
    assert mid["cached"] is True and mid["n"] == 1 and len(calls) == 2
    gate.set(); t.join(5)
    assert out[0]["n"] == 2 and out[0]["cached"] is False
    wv.reset()


@pytest.mark.skipif(not HAS_GIT, reason="git is needed")
def test_a_new_folder_lists_file_by_file_ignored_paths_stay_out_and_the_list_is_capped(world):
    factory, hermes = world
    wt = factory / "products" / "cae" / ".worktrees" / "t_1"
    (wt / ".gitignore").write_text("target/\n")
    (wt / "target").mkdir()
    (wt / "target" / "junk.bin").write_text("x")
    (wt / "src-tauri").mkdir()
    for i in range(60):
        (wt / "src-tauri" / f"f{i:02d}.rs").write_text("x")
    w = agent(wv.build(factory, NOW, hermes), "mole")["worktree"]
    paths = [c["path"] for c in w["changed"]]
    assert "src-tauri/" not in paths and not any(p.startswith("target") for p in paths)
    assert len(paths) == wv.CHANGED_MAX == 50
    # a.txt, new.txt, .gitignore and 60 files: the total counts all of them, the list only the cap
    assert w["changed_total"] == 63
    assert all(c["path"].startswith("src-tauri/") or c["path"] in {"a.txt", "new.txt", ".gitignore"} for c in w["changed"])


@pytest.mark.skipif(not HAS_GIT, reason="git is needed")
def test_the_changed_list_is_newest_first_and_the_total_is_plain_without_a_cap(world):
    import os
    factory, hermes = world
    wt = factory / "products" / "cae" / ".worktrees" / "t_1"
    os.utime(wt / "a.txt", (NOW - 5000, NOW - 5000))
    os.utime(wt / "new.txt", (NOW - 10, NOW - 10))
    w = agent(wv.build(factory, NOW, hermes), "mole")["worktree"]
    assert [c["path"] for c in w["changed"]] == ["new.txt", "a.txt"]
    assert w["changed_total"] == 2
