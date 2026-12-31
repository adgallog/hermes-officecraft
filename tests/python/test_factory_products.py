"""The « Productos » page on the backend: ``factory showcase`` read and run through ``factory_panel.py``, ``GET/POST /products``.
The CLI is a fake runner that speaks the contract; no factory, no Hermes."""

import json
import sys
from pathlib import Path

import pytest

from test_orders import BASE, _m, world  # noqa: F401  (``world`` is the fixture)
from test_factory_panel import FakeCli, cli  # noqa: F401  (``cli`` is the fixture)

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory_panel as fp   # noqa: E402


def product(slug="calculadora", **extra):
    return {"slug": slug, "name": "Calculadora +10", "kind": "app", "platforms": ["web"], "status": "active", "created_at": "2026-12-01T10:00:00Z",
            "commit": "5f3e555", "commit_date": "2026-12-30T10:00:00Z", "repo_url": "https://github.com/someone/calculadora",
            "folder": "products/calculadora", "can_open": True, "can_desktop": False, "can_test": True, "why_not": None,
            "copy": {"exists": True, "commit": "5f3e555", "outdated": False, "size_mb": 210},
            "run": {"state": "stopped", "step": None, "url": None, "since": None, "error": None},
            "desktop": {"state": "stopped", "since": None, "error": None},
            "test": {"state": "never", "commit": None, "since": None, "finished_at": None, "seconds": None, "problems": []}, **extra}


class Showcase(FakeCli):
    def __init__(self):
        super().__init__()
        self.products = [product()]
        self.refusal = None

    def __call__(self, argv, *, env, cwd, timeout):
        if argv[1] != "showcase":
            return super().__call__(argv, env=env, cwd=cwd, timeout=timeout)
        self.calls.append({"argv": argv, "env": env, "cwd": cwd, "timeout": timeout})
        if argv[2] == "list":
            return 0, json.dumps({"version": self.version, "products": self.products}), ""
        if self.refusal:
            return 1, "", self.refusal
        return 0, json.dumps({"version": self.version, **self.products[0]}), ""


@pytest.fixture
def show(cli, monkeypatch):
    fake = Showcase()
    fake.root = cli.root
    for panel in (fp, _m("factory_panel")):
        monkeypatch.setattr(panel, "RUNNER", fake)
    return fake


def act(world, action, slug="calculadora"):
    return world.post(f"{BASE}/products", json={"action": action, "product": slug})


def test_the_list_is_whitelisted_and_the_read_is_announced(show, world):
    show.products = [product(secret="x", folder="C:\\somewhere"), product("BAD SLUG")]
    assert "products" in world.get(f"{BASE}/health").json()["reads"]
    body = world.get(f"{BASE}/products").json()
    assert body["ok"] and body["configured"]
    (p,) = body["products"]
    assert p["slug"] == "calculadora" and p["canOpen"] and p["copy"] == {"exists": True, "outdated": False, "locked": False, "sizeMb": 210.0}
    assert "secret" not in p and "folder" not in p and p["run"]["state"] == "stopped" and p["test"]["state"] == "never"
    assert show.calls[-1]["argv"][1:4] == ["showcase", "list", "--json"]


@pytest.mark.parametrize("url", ["http://localhost:47100/", "http://127.0.0.1:47200/", "http://127.0.0.1:80/", "https://127.0.0.1:47100/",
                                 "http://127.0.0.1:47100/x", "http://127.0.0.1:47100", "http://evil@127.0.0.1:47100/", "http://127.0.0.1:47100/\n"])
def test_only_the_factory_servers_address_is_given(show, world, url):
    show.products = [product(run={"state": "running", "url": url})]
    assert world.get(f"{BASE}/products").json()["products"][0]["run"]["url"] is None


def test_the_good_addresses_and_a_bad_repository_address(show, world):
    show.products = [product(run={"state": "running", "url": "http://127.0.0.1:47199/"}, repo_url="https://user:pw@github.com/a/b")]
    p = world.get(f"{BASE}/products").json()["products"][0]
    assert p["run"]["url"] == "http://127.0.0.1:47199/" and p["repoUrl"] is None
    for bad in ("http://github.com/a/b", "https://github.com.evil.test/a/b", "file:///c"):
        show.products = [product(repo_url=bad)]
        fp.reset(), _m("factory_panel").reset()
        assert world.get(f"{BASE}/products").json()["products"][0]["repoUrl"] is None


def test_errors_and_problems_carry_no_absolute_path(show, world):
    show.products = [product(run={"state": "failed", "error": "no se pudo escribir E:\\CODE\\Fabrica de APPS\\state\\x.log"},
                             test={"state": "failed", "problems": [{"check": "e2e", "message": "falla en C:/Users/x/a.ts linea 3"}]})]
    p = world.get(f"{BASE}/products").json()["products"][0]
    assert "CODE" not in p["run"]["error"] and "Users" not in p["test"]["problems"][0]["message"] and "linea 3" in p["test"]["problems"][0]["message"]


@pytest.mark.parametrize("action", ["start", "stop", "test", "test-stop", "desktop", "desktop-stop", "remove"])
def test_each_action_runs_its_command_with_the_slug_after_the_separator(show, world, action):
    res = act(world, action)
    assert res.status_code == 200 and res.json() == {"ok": True}
    call = show.calls[-1]
    assert call["argv"][1:4] == ["showcase", action, "--json"] and call["argv"][-2:] == ["--", "calculadora"]
    assert 0 < call["timeout"] <= _m("factory_panel").ACTION_BUDGET_S < 58


@pytest.mark.parametrize("body", [{"action": "rm", "product": "calculadora"}, {"action": "start", "product": "../x"},
                                  {"action": "start", "product": "calculadora", "path": "x"}, {"action": "start"}])
def test_a_body_outside_the_closed_shape_is_refused(show, world, body):
    assert world.post(f"{BASE}/products", json=body).status_code == 422
    assert not show.calls


def test_only_json_is_accepted(show, world):
    res = world.post(f"{BASE}/products", content='{"action":"start","product":"calculadora"}', headers={"content-type": "text/plain"})
    assert res.status_code == 422 and not show.calls


def test_a_slug_the_factory_does_not_list_runs_nothing(show, world):
    assert act(world, "start", "otra").json() == {"ok": False, "reason": "unknown_product"}
    assert [c["argv"][2] for c in show.calls] == ["list"]


def test_a_refusal_says_the_factorys_words(show, world):
    show.refusal = "Traceback\nerror: ya hay 4 productos abiertos; cierra uno\n"
    assert act(world, "start").json() == {"ok": False, "reason": "failed", "message": "ya hay 4 productos abiertos; cierra uno"}


def test_an_old_cli_without_showcase_is_a_version_problem(show, world, monkeypatch):
    old = lambda *a, **k: (2, "", "factory: error: argument command: invalid choice: 'showcase'")
    monkeypatch.setattr(_m("factory_panel"), "RUNNER", old)
    body = world.get(f"{BASE}/products").json()
    assert body["ok"] is False and body["reason"] == "version"
    assert act(world, "start").json()["reason"] == "version"


def test_one_action_at_a_time_on_a_product(show, world):
    orders = _m("panel_orders")
    orders._product_busy.add("calculadora")
    try:
        assert act(world, "start").json() == {"ok": False, "reason": "busy"}
    finally:
        orders._product_busy.clear()


def test_without_a_factory_nothing_is_offered(world, monkeypatch, tmp_path):
    monkeypatch.setenv("OFFICECRAFT_FACTORY_ROOT", str(tmp_path / "none"))
    assert "products" not in world.get(f"{BASE}/health").json()["reads"]
    assert world.get(f"{BASE}/products").json()["configured"] is False
    assert act(world, "start").json() == {"ok": False, "reason": "factory_missing"}


@pytest.mark.parametrize("took,left", [(12.0, 38.0), (51.0, None)])
def test_the_list_and_the_action_share_one_budget(show, world, monkeypatch, took, left):
    clock = [1000.0]
    monkeypatch.setattr(_m("panel_orders").time, "monotonic", lambda: clock[0])
    inner = _m("factory_panel").RUNNER

    def slow(argv, **kw):
        answer = inner(argv, **kw)
        clock[0] += took if argv[2] == "list" else 0
        return answer

    monkeypatch.setattr(_m("factory_panel"), "RUNNER", slow)
    body = act(world, "start").json()
    if left is None:
        assert body == {"ok": False, "reason": "timeout"} and [c["argv"][2] for c in show.calls] == ["list"]
    else:
        assert body == {"ok": True} and show.calls[-1]["timeout"] == left


def test_a_locked_copy_is_said(show, world):
    show.products = [product(copy={"exists": True, "outdated": True, "locked": True, "size_mb": 1})]
    assert world.get(f"{BASE}/products").json()["products"][0]["copy"]["locked"] is True


def test_an_address_is_not_mistaken_for_a_path(show, world):
    said = "no responde http://127.0.0.1:47100/index.html ni https://github.com/a/b"
    show.products = [product(run={"state": "failed", "error": said + " en E:\\x\\y.log"})]
    assert world.get(f"{BASE}/products").json()["products"][0]["run"]["error"] == said + " en …"

