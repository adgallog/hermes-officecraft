"""Second review of the owner's panel: no gate approved blind, a cancel can always be finished, honest notices."""
import importlib
import sqlite3
import subprocess
import time

from hermes_officecraft import factory_panel as fp
from hermes_officecraft import notify
from test_factory_panel import BASE, decision, post
from test_factory_panel import cli  # noqa: F401 - the fixtures
from test_factory_panel_review import fresh, refused  # noqa: F401
from test_orders import world  # noqa: F401
from test_factory_gates import fac  # noqa: F401


def _m(name):
    import sys
    loaded = [m for n, m in sys.modules.items() if n.endswith(f".{name}") and n != f"hermes_officecraft.{name}"]
    return loaded[0] if loaded else importlib.import_module(f"hermes_officecraft.{name}")


def gate(fac, cli, **extra):
    cli.decisions = [decision("t_aaaaaaa1", kind="gate", **extra)]


def state_db(cli, status="active"):
    con = sqlite3.connect(cli.root / "state" / "factory.sqlite")
    con.execute("CREATE TABLE products (slug TEXT, name TEXT, board TEXT, status TEXT, created_at REAL)")
    con.execute("INSERT INTO products VALUES ('contador-agua', 'Contador', 'contador-agua', ?, 1)", (status,))
    con.commit()
    con.close()


# ------------------------------------------------------------------ A1: a listed gate is never answered blind

def test_a_listed_gate_is_not_answered_without_saying_what_was_read(cli, fac):
    gate(fac, cli, warning="Esta versión no pasó las pruebas.")
    for verb, extra in (("approve_gate", {}), ("reject_gate", {"text": "otro color"})):
        refused(post(fac, verb, board="contador-agua", task="t_aaaaaaa1", **extra), "decision_changed")
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"


def test_a_factory_that_cannot_be_read_approves_nothing(cli, fac):
    gate(fac, cli)
    cli.fail = subprocess.TimeoutExpired("factory", 1)
    refused(post(fac, "approve_gate", board="contador-agua", task="t_aaaaaaa1"), "factory_unread")
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"
    cli.fail = None
    assert post(fac, "approve_gate", board="contador-agua", task="t_aaaaaaa1", rev=fresh(fac)["t_aaaaaaa1"]).json()["result"] == "done"


def test_a_board_the_factory_could_not_read_approves_nothing(cli, fac, monkeypatch):
    gate(fac, cli)
    monkeypatch.setattr(_m("factory_panel"), "decisions", lambda *a, **k: {"decisions": [], "partial": ["contador-agua"]})
    refused(post(fac, "approve_gate", board="contador-agua", task="t_aaaaaaa1"), "factory_unread")
    assert fac.fake.status("contador-agua", "t_aaaaaaa1") == "ready"


def test_a_cli_of_another_version_keeps_the_old_way(cli, fac):
    gate(fac, cli)
    cli.version = 2
    assert post(fac, "approve_gate", board="contador-agua", task="t_aaaaaaa1").json()["result"] == "done"


# ------------------------------------------------------------------ A2: a cancel cut short can be finished

def cancels(cli, codes):
    """Each ``products cancel`` answers the next code of ``codes`` (``None`` = a time out)."""
    done = []

    def run(argv, **kw):
        if argv[1:3] == ["products", "cancel"]:
            code = codes[len(done)] if len(done) < len(codes) else codes[-1]
            done.append(code)
            if code is None:
                raise subprocess.TimeoutExpired("factory", 1)
            return code, "", "boom" if code else ""
        return cli(argv, **kw)

    _m("factory_panel").RUNNER = run
    return done


def cancel_and_wait(fac):
    body = post(fac, "cancel_product", product="contador-agua").json()
    assert body["result"] == "started", body
    _m("panel_orders").wait("contador-agua")
    return _m("panel_orders").jobs()


def test_a_cancel_is_repeated_until_the_cli_ends_with_zero(cli, fac):
    state_db(cli, "cancelled")
    done = cancels(cli, [None, 1, 0])
    assert cancel_and_wait(fac) == [] and done == [None, 1, 0]
    line = fac.get(f"{BASE}/orders?limit=1").json()["entries"][0]
    assert (line["verb"], line["product"], line["result"]) == ("cancel_product", "contador-agua", "done")


def test_a_cancel_that_fails_three_times_stays_said_until_it_is_finished(cli, fac):
    state_db(cli, "cancelled")
    done = cancels(cli, [1])
    [job] = cancel_and_wait(fac)
    assert (job["verb"], job["state"], job["name"], len(done)) == ("cancel_product", "failed", "Contador", 3)
    assert _m("panel_orders").jobs(now=time.time() + 86400) != [], "a half done cancel does not fade away"
    cancels(cli, [0])
    assert cancel_and_wait(fac) == []


def test_the_digest_still_says_the_jobs_when_the_factory_cannot_be_read(cli, fac):
    state_db(cli, "cancelled")
    cancels(cli, [1])
    cancel_and_wait(fac)
    cli.fail = subprocess.TimeoutExpired("factory", 1)
    _m("factory_panel").RUNNER = cli
    _m("factory_panel").reset()
    body = fac.get(f"{BASE}/panel/digest").json()
    assert body["ok"] is False and [j["slug"] for j in body["jobs"]] == ["contador-agua"]


def test_only_a_product_being_cancelled_can_be_finished(cli, fac):
    state_db(cli, "active")
    done = cancels(cli, [0])
    for product in ("contador-agua", "nope"):
        refused(post(fac, "cancel_product", product=product), "unknown_product")
    assert done == []


# ------------------------------------------------------------------ B-c

def test_the_revision_covers_the_screenshots_and_the_features():
    base = decision("t_aaaaaaa1")
    shots = {**base, "files": {**base["files"], "design_shots": {"phone": ["/x/a.png"]}}}
    app = {**base, "files": {**base["files"], "app_shots": {"pc": ["/x/b.png"]}}}
    features = {**base, "files": {**base["files"], "features": [{"name": "Pagos", "priority": "imprescindible"}]}}
    assert len({fp._revision(d) for d in (base, shots, app, features)}) == 4


# ------------------------------------------------------------------ the notices: M-a, B-a, B-b

class Store(dict):
    def __bool__(self):   # an empty store is still a store
        return True

    def get(self, key, default=None):
        return dict.get(self, key, default)

    def set(self, key, value):
        import json
        self[key] = json.loads(json.dumps(value))


def watcher(monkeypatch, read):
    """A notifier whose only switch is « decision », its panel read being ``read()``; ``at(t)`` = one pass at that second."""
    routes = {t: ["telegram#00000000"] if t == "decision" else [] for t in notify.TYPES}
    monkeypatch.setattr(notify, "load_settings", lambda store: {"types": {t: t == "decision" for t in notify.TYPES}, "routes": routes, "lang": "es",
                                                                "label": "Officecraft", "quiet": {"on": False, "from": "22:00", "to": "07:00", "urgent": []}})
    monkeypatch.setattr(notify, "in_quiet", lambda *a: False)
    sent, clock, boards = [], [0.0], []
    n = notify.Notifier(store=Store(), send=lambda target, text: sent.append(text) or {"success": True}, read=lambda: (boards, None),
                        targets=lambda: [{"key": "telegram#00000000", "target": "t", "platform": "plain"}], extras=lambda b, r: read(),
                        clock=lambda: clock[0], threaded=False)

    def at(t):
        clock[0] = 1_800_000_000.0 + t
        before = len(sent)
        n.tick()
        return sent[before:]

    at.boards = boards
    return at


def ok(*cards, partial=(), board="contador-agua"):
    found = [{"board": board, "card": c, "title": "Aprobar el diseño", "since": 1.0, "paused": False} for c in cards]
    return {"panel": {"decisions": found, "boards": ["factory", "contador-agua", "otra"]}, "panelUnread": False, "panelPartial": list(partial)}


DOWN = {"panel": {"decisions": [], "boards": ["factory", "contador-agua"]}, "panelUnread": True}


def test_an_unreadable_factory_is_said_once_and_again_only_after_it_came_back(monkeypatch):
    now = [ok()]
    at = watcher(monkeypatch, lambda: now[0])
    assert at(0) == []
    now[0] = DOWN
    assert at(60) == [] and at(400) == []
    [text] = at(700)
    assert "No puedo leer la fábrica" in text and "decisión" not in text
    assert at(1300) == [] and at(2000) == []
    now[0] = ok()
    assert at(2100) == []
    now[0] = DOWN
    assert at(2200) == []
    assert len(at(2900)) == 1


def test_an_unreadable_factory_from_the_start_is_said_and_does_not_arm_the_type(monkeypatch):
    now = [DOWN]
    at = watcher(monkeypatch, lambda: now[0])
    assert at(0) == [] and len(at(700)) == 1
    now[0] = ok("t_aaaaaaa1")
    assert at(800) == [], "what was already waiting when the factory could first be read is the baseline, not news"
    now[0] = ok("t_aaaaaaa1", "t_aaaaaaa2")
    assert len(at(900)) == 1


def test_with_a_board_that_stays_unreadable_a_decision_that_returns_is_told_again(monkeypatch):
    now = [ok(partial=["otra"])]
    at = watcher(monkeypatch, lambda: now[0])
    assert at(0) == []
    now[0] = ok("t_aaaaaaa1", partial=["otra"])
    assert len(at(60)) == 1
    now[0] = ok(partial=["otra"])
    assert at(120) == []
    now[0] = ok("t_aaaaaaa1", partial=["otra"])
    assert len(at(180)) == 1
    now[0] = ok(partial=["contador-agua"])   # its own board unreadable: not forgotten
    assert at(240) == []
    now[0] = ok("t_aaaaaaa1")
    assert at(300) == []
