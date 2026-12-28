"""The owner's panel: how the factory's CLI is run and read (``factory_panel.py``), the pictures it may serve, the panel orders
(``panel_orders.py`` through ``POST /orders``) and the notifications. The CLI is a fake runner; no factory, no Hermes."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from test_orders import BASE, _m, journal, order, world  # noqa: F401  (``world`` is the fixture)
from test_factory_gates import GATE, fac, refused  # noqa: F401  (``fac`` is the fixture)

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory_panel as fp, notify   # noqa: E402

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
CANCEL = {"id": "cancel", "label": "Cancelar el producto", "effect": "Se archiva todo.", "steps": [{"action": "cancel"}]}
GATE_OPTIONS = [{"id": "approve", "label": "Aprobar", "effect": "Empieza.", "steps": [{"action": "complete"}]},
                {"id": "reject", "label": "Rechazar", "effect": "Se rehace.", "steps": [{"action": "comment", "text": "<qué cambiar>"}, {"action": "block", "reason": "<motivo>"}]},
                CANCEL]


def decision(card, *, board="contador-agua", kind="block", options=None, **extra):
    return {"id": f"{board}/{card}", "type": kind, "gate": "plan" if kind == "gate" else None, "product": "contador-agua", "product_name": "Contador",
            "board": board, "card": card, "paused": False, "since": 1_800_000_000.0, "title": "Aprobar el plan de Contador",
            "question": "¿Apruebas el plan?", "detail": "", "options": GATE_OPTIONS if options is None else options,
            "files": {"gallery": None, "design_shots": {}, "app_shots": {}, "features": [], "documents": []}, **extra}


class FakeCli:
    """``factory.exe``: what it was asked and what it answers."""

    def __init__(self):
        self.calls = []
        self.decisions = []
        self.paused = {"contador-agua": False}
        self.ideas = [{"id": "recetas-1a2b3c", "title": "Recetas", "text": "Recetas", "status": "pending", "created_at": 1.0, "card": None}]
        self.version = 1
        self.fail = None

    def __call__(self, argv, *, env, cwd, timeout):
        self.calls.append({"argv": argv, "env": env, "cwd": cwd, "timeout": timeout})
        if self.fail:
            raise self.fail
        head = argv[1:argv.index("--hermes-home")]
        tail = argv[argv.index("--") + 1:] if "--" in argv else []
        out = {"version": self.version}
        if head[0] == "decisions":
            out.update(decisions=self.decisions, partial=[])
        elif head[0] == "digest":
            out.update(generated_at=2.0, hours=int(head[2]), partial=[], products=[
                {"slug": s, "name": s, "paused": p, "paused_since": None, "pause_reason": "", "finished": [], "waiting": [], "running": [], "recovered": [], "stopped": []}
                for s, p in self.paused.items()])
        elif head[:2] == ["products", "pause"] or head[:2] == ["products", "resume"]:
            self.paused[tail[0]] = head[1] == "pause"
        elif head[:2] == ["products", "cancel"]:
            return 0, "cancelled", ""
        elif head[:2] == ["ideas", "list"]:
            out["ideas"] = self.ideas
        elif head[:2] == ["ideas", "add"]:
            idea = {"id": "nueva-000000", "title": tail[0], "text": tail[0], "status": "pending", "created_at": 3.0, "card": None}
            self.ideas.append(idea)
            out["idea"] = idea
        else:
            next(i for i in self.ideas if i["id"] == tail[0])["status"] = "started" if head[1] == "start" else "discarded"
        return 0, json.dumps(out), ""

    def commands(self, *head):
        return [c for c in self.calls if c["argv"][1:1 + len(head)] == list(head)]


@pytest.fixture
def cli(tmp_path, monkeypatch):
    """A factory folder with its CLI in the venv, configured for the copy of the plugin the routes load and for this one."""
    root = tmp_path / "Fabrica de APPS"
    (root / "state").mkdir(parents=True)
    (root / "state" / "factory.sqlite").write_bytes(b"")
    exe = fp.cli_path(root)
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"")
    monkeypatch.setenv("OFFICECRAFT_FACTORY_ROOT", str(root))
    fake = FakeCli()
    home = tmp_path / "hermes"
    home.mkdir()
    for panel in (fp, _m("factory_panel")):
        panel.reset()
        monkeypatch.setattr(panel, "RUNNER", fake)
        monkeypatch.setattr(panel.factory_view, "_hermes_root", lambda: home)
    fake.root, fake.home = root, home
    yield fake
    _m("panel_orders").reset()
    fp.reset()
    _m("factory_panel").reset()


def post(world, verb, **fields):
    import uuid
    if verb == "decide" and "rev" not in fields:   # as the page: it says what it read
        _m("factory_panel").reset()
        seen = world.get(f"{BASE}/panel/decisions").json().get("decisions") or []
        fields["rev"] = next((d["rev"] for d in seen if d["card"] == fields["task"]), "0" * 16)
    return world.post(f"{BASE}/orders", json={"id": str(uuid.uuid4()), "verb": verb, **fields})


# ------------------------------------------------------------------ the CLI

def test_the_cli_is_run_with_a_list_an_explicit_home_and_a_time_limit(cli, monkeypatch):
    monkeypatch.setenv("PYTHONPATH", "x")
    monkeypatch.setenv("HERMES_HOME", "somewhere else")
    fp.decisions(cli.root)
    call = cli.calls[0]
    assert call["argv"] == [str(fp.cli_path(cli.root)), "decisions", "--json", "--hermes-home", str(cli.home)]
    assert call["env"]["HERMES_HOME"] == str(cli.home) and "PYTHONPATH" not in call["env"]
    assert call["cwd"] == str(cli.root) and call["timeout"] == fp.READ_TIMEOUT_S


def test_an_owner_text_is_one_argument_after_the_separator(cli):
    fp.idea_add(cli.root, '--now "; del *')
    assert cli.calls[0]["argv"][-2:] == ["--", '--now "; del *']


def test_reads_are_cached_and_a_write_drops_the_cache(cli):
    fp.decisions(cli.root)
    fp.decisions(cli.root)
    assert len(cli.calls) == 1
    fp.set_paused(cli.root, "contador-agua", True)
    fp.decisions(cli.root)
    assert len(cli.commands("decisions")) == 2


@pytest.mark.parametrize("setup,reason", [
    (lambda c: setattr(c, "version", 2), "version"),
    (lambda c: setattr(c, "fail", subprocess.TimeoutExpired("factory", 1)), "timeout"),
    (lambda c: setattr(c, "fail", OSError()), "failed"),
    (lambda c: fp.cli_path(c.root).unlink(), "missing"),
])
def test_a_cli_that_cannot_answer_is_an_answer_of_the_route(cli, world, setup, reason):
    setup(cli)
    res = world.get(f"{BASE}/panel/decisions")
    assert res.status_code == 200 and res.json()["ok"] is False and res.json()["reason"] == reason


def test_a_factory_without_these_commands_is_a_version_problem(cli, monkeypatch):
    monkeypatch.setattr(fp, "RUNNER", lambda *a, **k: (2, "", "factory: error: invalid choice: 'decisions'"))
    with pytest.raises(fp.Unavailable) as exc:
        fp.decisions(cli.root)
    assert exc.value.reason == "version"


@pytest.mark.parametrize("output", ["not json", "[]", '{"version": 1}'])
def test_bad_output_is_refused(cli, monkeypatch, output):
    monkeypatch.setattr(fp, "RUNNER", lambda *a, **k: (0, output, ""))
    with pytest.raises(fp.Unavailable):
        fp.decisions(cli.root)


def test_without_a_factory_the_panel_is_not_announced(world, monkeypatch, tmp_path):
    monkeypatch.setenv("OFFICECRAFT_FACTORY_ROOT", str(tmp_path / "none"))
    health = world.get(f"{BASE}/health").json()
    assert "panel" not in health["reads"] and "decide" not in health["capabilities"]
    assert world.get(f"{BASE}/panel/digest").json()["configured"] is False


def test_with_a_factory_the_panel_and_its_orders_are_announced(cli, world):
    health = world.get(f"{BASE}/health").json()
    assert "panel" in health["reads"] and {"decide", "pause_product", "idea_add"} <= set(health["capabilities"])


def test_decisions_are_whitelisted_and_the_steps_stay_in_the_server(cli, world):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate", detail="ev\u202eil <b>x</b>", warning="Cuidado", cause="quality", secret_key="x",
                              options=[*GATE_OPTIONS, {"id": "odd", "label": "Odd", "effect": "", "steps": [{"action": "rm -rf"}]}])]
    body = world.get(f"{BASE}/panel/decisions").json()
    d = body["decisions"][0]
    assert d["detailAuthor"] == "agent", "no detail_author: never taken for the factory's words"
    assert d["warning"] == "Cuidado" and d["cause"] == "quality" and "secret_key" not in d and "\u202e" not in d["detail"]
    assert [o["id"] for o in d["options"]] == ["approve", "reject", "cancel"], "an option with an unknown step is not offered"
    assert all("steps" not in o for o in d["options"]) and d["options"][1]["needsText"] and not d["options"][0]["needsText"]


def test_the_factory_is_running_only_with_a_fresh_supervisor_and_watcher(cli):
    assert fp.running(cli.root) is None
    state = cli.root / "state" / "supervisor.json"
    state.write_text(json.dumps({"updated": 1000, "services": {"watch": {"state": "ours"}}}))
    assert fp.running(cli.root, now=1010) is True
    assert fp.running(cli.root, now=2000) is False
    state.write_text(json.dumps({"updated": 1000, "services": {"watch": {"state": "idle"}}}))
    assert fp.running(cli.root, now=1010) is False


# ------------------------------------------------------------------ pictures

def put(root, rel, data=PNG):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def test_pictures_of_the_four_folders_are_served_as_data_urls(cli, world):
    for rel in ("products/a/design/s.png", "products/a/docs/img/s.png", "state/design-shots/a/run/s.png", "state/app-shots/a/s.png"):
        put(cli.root, rel)
        body = world.get(f"{BASE}/panel/image", params={"path": rel}).json()
        assert body["dataUrl"].startswith("data:image/png;base64,"), rel


@pytest.mark.parametrize("rel,status", [
    ("products/a/src/s.png", 400), ("state/logs/s.png", 400), ("state/design-shots/../../secret.png", 400), ("C:/Windows/x.png", 400),
    ("products/a/design/s.svg", 400), ("products/a/design/missing.png", 404), ("products/a/design/fake.png", 400),
    ("products/a/design/big.png", 413), ("products\\a\\design\\s.png", 400),
])
def test_anything_else_is_refused(cli, world, rel, status):
    put(cli.root, "products/a/design/s.svg")
    put(cli.root, "products/a/design/fake.png", b"<html>")
    put(cli.root, "products/a/design/big.png", PNG + b"0" * fp.MAX_IMAGE)
    put(cli.root, "products/a/src/s.png")
    assert world.get(f"{BASE}/panel/image", params={"path": rel}).status_code == status


def test_a_link_that_leaves_its_folder_is_refused(cli, tmp_path):
    outside = put(tmp_path / "elsewhere", "s.png").parent
    link = cli.root / "products" / "a" / "design" / "link"
    link.parent.mkdir(parents=True)
    try:
        if os.name == "nt":
            subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(outside)], check=True, capture_output=True)
        else:
            link.symlink_to(outside, target_is_directory=True)
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("no links here")
    with pytest.raises(fp.Refused) as exc:
        fp.resolve_image(cli.root, "products/a/design/link/s.png")
    assert exc.value.reason == "outside"


def test_the_absolute_paths_of_the_cli_become_references(cli, tmp_path):
    shot = put(cli.root, "state/design-shots/a/run/home-390-light.png")
    outside = put(tmp_path, "other.png")
    cli.decisions = [decision("t_aaaaaaa1", files={"gallery": str(cli.root / "x.html"), "design_shots": {"phone": [str(shot), str(outside)]},
                                                  "features": [{"name": "Uno", "priority": "imprescindible", "description": "d"}],
                                                  "documents": [str(cli.root / "docs" / "PLAN.md")]})]
    files = fp.decisions(cli.root)["decisions"][0]["files"]
    assert files["designShots"]["phone"] == ["state/design-shots/a/run/home-390-light.png"]
    assert files["documents"] == ["PLAN.md"] and files["features"][0]["must"] is True and files["gallery"] is True
    assert str(cli.root) not in json.dumps(files)


# ------------------------------------------------------------------ orders

def answer_card(world, fac, cli, card, options, kind="block"):
    cli.decisions = [decision(card, options=options, kind=kind)]


def test_answering_writes_the_comment_then_unblocks_and_is_read_back(cli, fac):
    fac.fake.add_task("contador-agua", "t_cccccccc", "blocked", title="work", assignee="shark")
    cli.decisions = [decision("t_cccccccc", options=[{"id": "answer", "label": "R", "effect": "e",
                                                     "steps": [{"action": "comment", "text": "<tu respuesta>"}, {"action": "unblock"}]}])]
    body = post(fac, "decide", board="contador-agua", task="t_cccccccc", option="answer", text=r"usa \1 SQLite").json()
    assert body["result"] == "done" and body["after"]["status"] == "ready"
    assert fac.fake.rows("contador-agua", "SELECT author, body FROM task_comments") == [("officecraft", r"usa \1 SQLite")]
    last = journal(fac)[-1]
    assert last["verb"] == "decide" and last["option"] == "answer" and "SQLite" not in json.dumps(last)


def test_accept_completes_a_blocked_checkpoint_and_retry_unblocks(cli, fac):
    fac.fake.add_task("contador-agua", "t_cccccccc", "blocked", title="⚙ checkpoint · qa")
    fac.fake.add_task("contador-agua", "t_dddddddd", "blocked", title="abandoned", assignee="shark")
    cli.decisions = [decision("t_cccccccc", options=[{"id": "accept", "label": "A", "effect": "e", "steps": [{"action": "complete"}]}]),
                     decision("t_dddddddd", options=[{"id": "retry", "label": "R", "effect": "e", "steps": [{"action": "unblock"}]}])]
    assert post(fac, "decide", board="contador-agua", task="t_cccccccc", option="accept").json()["result"] == "done"
    assert post(fac, "decide", board="contador-agua", task="t_dddddddd", option="retry").json()["result"] == "done"
    assert fac.fake.status("contador-agua", "t_cccccccc") == "done" and fac.fake.status("contador-agua", "t_dddddddd") == "ready"


def test_cancel_runs_the_cli_for_the_product_of_the_decision(cli, fac):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate")]
    original = cli.__class__.__call__

    def cancel_archives(argv, **kw):
        if argv[1:3] == ["products", "cancel"]:
            con_ok = fac.fake.path("contador-agua")
            import sqlite3
            con = sqlite3.connect(con_ok)
            con.execute("UPDATE tasks SET status='archived' WHERE id='t_aaaaaaa1'")
            con.commit()
            con.close()
        return original(cli, argv, **kw)

    _m("factory_panel").RUNNER = cancel_archives
    body = post(fac, "decide", board="contador-agua", task="t_aaaaaaa1", option="cancel").json()
    assert body["result"] == "started", body
    _m("panel_orders").wait("contador-agua")
    assert journal(fac)[-1]["result"] == "done"
    call = cli.commands("products", "cancel")[0]["argv"]
    assert call[3] == "--yes" and call[-2:] == ["--", "contador-agua"]


@pytest.mark.parametrize("fields,reason", [
    ({"task": "t_eeeeeeee", "option": "accept"}, "unknown_task"),
    ({"task": "t_aaaaaaa6", "option": "accept"}, "unknown_decision"),
    ({"task": "t_aaaaaaa1", "option": "accept"}, "unknown_option"),
    ({"task": "t_aaaaaaa1", "option": "approve"}, "unknown_option"),
    ({"task": "t_aaaaaaa1", "option": "reject", "text": "x"}, "unknown_option"),
])
def test_only_what_the_cli_returns_can_be_answered(cli, fac, fields, reason):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate")]
    refused(post(fac, "decide", board="contador-agua", **fields), reason)
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"


@pytest.mark.parametrize("body", [
    {"verb": "decide", "board": "a", "task": "t_aaaaaaa1"}, {"verb": "decide", "board": "a", "task": "t_aaaaaaa1", "option": "a; rm"},
    {"verb": "pause_product"}, {"verb": "pause_product", "product": "../x"}, {"verb": "idea_start", "idea": "--hermes-home"},
    {"verb": "idea_add"}, {"verb": "unblock", "board": "a"}, {"verb": "unblock", "board": "a", "task": "t_aaaaaaa1", "product": "a"},
])
def test_the_body_is_closed(cli, fac, body):
    import uuid
    assert fac.post(f"{BASE}/orders", json={"id": str(uuid.uuid4()), **body}).status_code == 422
    assert cli.calls == []


def test_pause_runs_in_the_background_and_is_journaled_when_it_ends(cli, fac):
    body = post(fac, "pause_product", product="contador-agua").json()
    assert body["ok"] is True and body["result"] == "started"
    _m("panel_orders").wait("contador-agua")
    assert cli.paused["contador-agua"] is True and _m("panel_orders").jobs() == []
    last = journal(fac)[-1]
    assert (last["verb"], last["product"], last["result"], last["after"]) == ("pause_product", "contador-agua", "done", {"status": "paused"})
    assert post(fac, "resume_product", product="contador-agua").json()["result"] == "started"
    _m("panel_orders").wait("contador-agua")
    assert cli.paused["contador-agua"] is False


def test_a_pause_that_fails_stays_said(cli, fac, monkeypatch):
    def fail(argv, **kw):
        if argv[1] == "products":
            return 2, "", "error"
        return cli(argv, **kw)

    monkeypatch.setattr(_m("factory_panel"), "RUNNER", fail)
    post(fac, "pause_product", product="contador-agua")
    _m("panel_orders").wait("contador-agua")
    assert [(j["state"], j["reason"]) for j in _m("panel_orders").jobs()] == [("failed", "factory_error")]
    assert journal(fac)[-1]["result"] == "failed"


def test_a_product_or_idea_the_cli_does_not_list_is_refused(cli, fac):
    refused(post(fac, "pause_product", product="nope"), "unknown_product")
    refused(post(fac, "idea_start", idea="nope"), "unknown_idea")
    assert not cli.commands("products") and not cli.commands("ideas", "start")


def test_ideas_are_saved_started_and_discarded(cli, fac):
    assert post(fac, "idea_add", text="Una app de recetas").json()["result"] == "done"
    assert not cli.commands("ideas", "start"), "saving spends nothing"
    assert post(fac, "idea_start", idea="nueva-000000").json()["after"]["status"] == "started"
    refused(post(fac, "idea_discard", idea="nueva-000000"), "idea_state")
    assert post(fac, "idea_discard", idea="recetas-1a2b3c").json()["result"] == "done"


@pytest.mark.parametrize("reason", ["Cancela la app vieja del menú", "cancelar", "CANCELAR PROYECTO"])
def test_a_rejection_never_reads_as_a_cancel(cli, fac, reason):
    order(fac, "reject_gate", "t_aaaaaaa1", board="contador-agua", text=reason)
    stored = json.loads(fac.fake.rows("contador-agua", "SELECT payload FROM task_events WHERE kind='blocked'")[0][0])["reason"]
    assert stored == f"Cambios pedidos: {reason}"


# ------------------------------------------------------------------ notifications

def fact(card, **extra):
    return {"type": "decision", "key": f"decision:a:{card}", "state": "blocked", "board": "a", "task": card, "title": "x", "agent": None, **extra}


def panel_of(*cards, boards=(), paused=False):
    return {"decisions": [{"board": "a", "card": c, "title": "Aprobar el diseño de Mi app", "since": 10.0, "paused": paused} for c in cards],
            "boards": list(boards)}


def run_plan(facts, state, **kw):
    routes = {t: ["telegram#00000000"] if t == "decision" else [] for t in notify.TYPES}
    return notify.plan(facts, routes, {"decision"}, state, 1000, **kw)


def test_each_decision_of_the_factory_is_told_once_with_what_and_which_project():
    facts = notify.owner_facts([fact("t_aaaaaaa1")], panel_of("t_aaaaaaa1", "t_aaaaaaa2"))
    assert [f["key"] for f in facts] == ["decision:a:t_aaaaaaa1", "decision:a:t_aaaaaaa2"]
    _, state = run_plan([], {})
    sent, state = run_plan(facts, state)
    assert len(sent) == 1 and len(sent[0]["facts"]) == 2
    text = notify.format_message(sent[0]["facts"], "es", now=1000)
    assert "Aprobar el diseño de Mi app" in text and "2 decisiones te esperan · a" in text
    state = notify.mark_sent(sent[0], state, 1000)
    assert run_plan(facts, state)[0] == []


def test_a_paused_product_is_not_insisted_on_and_is_told_once_when_it_resumes():
    _, state = run_plan([], {})
    facts = notify.owner_facts([fact("t_aaaaaaa1"), fact("t_aaaaaaa3")], panel_of("t_aaaaaaa2", boards=["a"], paused=True))
    assert [(f["task"], f["muted"]) for f in facts] == [("t_aaaaaaa2", True)], "a paused product's other cards say nothing"
    sent, state = run_plan(facts, state)
    assert sent == []
    sent, state = run_plan(notify.owner_facts([], panel_of("t_aaaaaaa2")), state)
    assert [f["task"] for f in sent[0]["facts"]] == ["t_aaaaaaa2"]


def test_a_read_that_failed_does_not_make_a_told_decision_new_again():
    _, state = run_plan([], {})
    facts = notify.owner_facts([], panel_of("t_aaaaaaa1"))
    sent, state = run_plan(facts, state)
    state = notify.mark_sent(sent[0], state, 1000)
    _, state = run_plan([], state, unread=frozenset({"decision"}))
    assert run_plan(facts, state)[0] == []


def test_the_notifier_reads_the_panel_and_keeps_off_what_cannot_be_asked(cli):
    cli.decisions = [decision("t_aaaaaaa1")]
    assert notify._read_panel()["panel"]["decisions"][0]["card"] == "t_aaaaaaa1"
    fp.reset()
    cli.fail = subprocess.TimeoutExpired("factory", 1)
    assert notify._read_panel() == {"panel": {"decisions": [], "boards": ["factory"]}, "panelUnread": True}
    fp.reset()
    cli.fail = None
    cli.version = 2
    assert notify._read_panel() == {}
