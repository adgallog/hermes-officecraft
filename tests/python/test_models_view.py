"""The « Modelos » read: the status of each model, the countdowns, who used what, with a fake ``/stats`` and a temporary router database."""

import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_orders import BASE, _m, _router_module   # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import factory_view as fv, models_view as mv   # noqa: E402

NOW = datetime(2026, 12, 20, 13, 0, 0, tzinfo=timezone.utc).timestamp()
MIDNIGHT = datetime(2026, 12, 21, 0, 0, 0, tzinfo=timezone.utc)

ROUTER_YAML = """
providers:
  openrouter: {key_env: K, rpm: 20, rpd: 50}
  nvidia: {key_env: N, rpm: 40}
  groq: {key_env: G}
  ollama: {local: true, key_env: null}
models:
  "openrouter:a/alpha:free": {context: 262144, tools: true, vision: false}
  "openrouter:b/beta:free": {context: 1000, tools: true, vision: true}
  "nvidia:n/gamma": {tools: true, vision: false}
  "groq:delta": {tools: true}
  "ollama:local1": {context: 65536, tools: true, vision: true}
roles:
  coding: {candidates: ["openrouter:a/alpha:free", "nvidia:n/gamma", "groq:delta", "ollama:local1"]}
  review: {candidates: ["openrouter:b/beta:free", "ollama:local1"]}
"""
ROSTER_YAML = """
settings: {router_base_url: "http://127.0.0.1:8800/v1"}
agents:
  - {id: mole, animal: Mole, router_role: coding}
  - {id: owl, animal: Owl, router_role: review}
"""


def iso(ts):
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat()


def cand(cid, status="ok", until=None, today=0):
    return {"id": cid, "status": status, "until": iso(until) if until else None, "today": today, "last_latency_ms": None}


def stats(**by_id):
    def get(cid, default=None):
        return by_id.get(cid, default or cand(cid))
    return {"now": iso(NOW), "agents": {"mole": {"role": "coding", "candidate": "nvidia:n/gamma", "at": iso(NOW - 60)}},
            "roles": {"coding": {"candidates": [get("openrouter:a/alpha:free"), get("nvidia:n/gamma"), get("groq:delta", cand("groq:delta", "no_key")),
                                                get("ollama:local1")]},
                      "review": {"candidates": [get("openrouter:b/beta:free"), get("ollama:local1")]}}}


def make_root(tmp_path, events=(), usage=(), cand_state=(), prov_state=()):
    (tmp_path / "config").mkdir()
    (tmp_path / "agents").mkdir()
    (tmp_path / "state").mkdir()
    (tmp_path / "config" / "router.yaml").write_text(ROUTER_YAML, encoding="utf-8")
    (tmp_path / "agents" / "roster.yaml").write_text(ROSTER_YAML, encoding="utf-8")
    con = sqlite3.connect(tmp_path / "state" / "router.sqlite3")
    con.executescript("""
CREATE TABLE candidate_state (candidate TEXT PRIMARY KEY, cooldown_until REAL, reason TEXT, consecutive_failures INTEGER NOT NULL DEFAULT 0,
  incompatible_until REAL, dropped_params TEXT NOT NULL DEFAULT '[]', last_ok_at REAL, last_latency_ms INTEGER);
CREATE TABLE provider_state (provider TEXT PRIMARY KEY, disabled_until REAL, reason TEXT, cooldown_until REAL);
CREATE TABLE usage (day TEXT NOT NULL, scope TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, scope));
CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, role TEXT, agent TEXT, candidate TEXT, outcome TEXT, status INTEGER,
  latency_ms INTEGER, detail TEXT);""")
    for e in events:
        con.execute("INSERT INTO events (ts, role, agent, candidate, outcome, detail) VALUES (?,?,?,?,?,?)", e)
    for u in usage:
        con.execute("INSERT INTO usage VALUES (?,?,?)", u)
    for c in cand_state:
        con.execute("INSERT INTO candidate_state (candidate, cooldown_until, reason, last_ok_at) VALUES (?,?,?,?)", c)
    for p in prov_state:
        con.execute("INSERT INTO provider_state VALUES (?,?,?,?)", p)
    con.commit()
    con.close()
    return tmp_path


def model(snap, cid):
    return next(m for m in snap["models"] if m["id"] == cid)


def test_a_healthy_router_makes_everything_available_and_ollama_local(tmp_path):
    snap = mv.build(make_root(tmp_path), NOW, stats())
    assert snap["ok"] and snap["router"] == {"up": True, "url": "http://127.0.0.1:8800"} and snap["window_hours"] == 24
    assert model(snap, "openrouter:a/alpha:free")["status"] == "available"
    assert model(snap, "ollama:local1")["status"] == "local"
    assert model(snap, "groq:delta")["status"] == "no_key"
    a = model(snap, "openrouter:a/alpha:free")
    assert (a["label"], a["free"], a["context"], a["roles"], a["vision"]) == ("alpha", True, 262144, ["coding"], False)
    assert {p["id"]: p["status"] for p in snap["providers"]} == {"openrouter": "available", "nvidia": "available", "groq": "no_key", "ollama": "available"}


def test_a_short_cooldown_is_busy_or_cooling_with_the_routers_until(tmp_path):
    root = make_root(tmp_path, cand_state=[("openrouter:a/alpha:free", NOW + 20, "upstream_busy", None), ("nvidia:n/gamma", NOW + 90, "transient", None)])
    snap = mv.build(root, NOW, stats(**{"openrouter:a/alpha:free": cand("openrouter:a/alpha:free", "cooldown", NOW + 20),
                                        "nvidia:n/gamma": cand("nvidia:n/gamma", "cooldown", NOW + 90)}))
    a, g = model(snap, "openrouter:a/alpha:free"), model(snap, "nvidia:n/gamma")
    assert (a["status"], a["until"]) == ("busy", iso(NOW + 20))
    assert (g["status"], g["until"]) == ("cooling", iso(NOW + 90))


def test_quota_daily_is_exhausted_and_degraded_is_degraded(tmp_path):
    root = make_root(tmp_path, cand_state=[("openrouter:a/alpha:free", NOW + 3600, "quota_daily", None), ("nvidia:n/gamma", NOW + 1800, "degraded", None)])
    snap = mv.build(root, NOW, stats(**{"openrouter:a/alpha:free": cand("openrouter:a/alpha:free", "cooldown", NOW + 3600),
                                        "nvidia:n/gamma": cand("nvidia:n/gamma", "cooldown", NOW + 1800)}))
    assert (model(snap, "openrouter:a/alpha:free")["status"], model(snap, "openrouter:a/alpha:free")["until"]) == ("exhausted", iso(NOW + 3600))
    assert (model(snap, "nvidia:n/gamma")["status"], model(snap, "nvidia:n/gamma")["until"]) == ("degraded", iso(NOW + 1800))


def test_the_providers_daily_limit_exhausts_all_its_models_until_utc_midnight(tmp_path):
    root = make_root(tmp_path, usage=[("2026-12-20", "provider:openrouter", 50), ("2026-12-19", "provider:nvidia", 999)])
    # the router reports « budget » as a cooldown with no until
    snap = mv.build(root, NOW, stats(**{"openrouter:a/alpha:free": cand("openrouter:a/alpha:free", "cooldown"), "openrouter:b/beta:free": cand("openrouter:b/beta:free", "cooldown")}))
    p = next(p for p in snap["providers"] if p["id"] == "openrouter")
    assert (p["status"], p["used_today"], p["limits"], p["until"], p["resets_at"]) == ("exhausted", 50, {"rpm": 20, "rpd": 50}, MIDNIGHT.isoformat(), MIDNIGHT.isoformat())
    for cid in ("openrouter:a/alpha:free", "openrouter:b/beta:free"):
        m = model(snap, cid)
        assert (m["status"], m["until"]) == ("exhausted", MIDNIGHT.isoformat())
    assert model(snap, "nvidia:n/gamma")["status"] == "available"   # yesterday's count of another provider is not today's


def test_a_budget_cooldown_below_the_daily_limit_is_the_per_minute_window(tmp_path):
    snap = mv.build(make_root(tmp_path), NOW, stats(**{"nvidia:n/gamma": cand("nvidia:n/gamma", "cooldown")}))
    m = model(snap, "nvidia:n/gamma")
    assert (m["status"], m["until"]) == ("busy", None), "no invented countdown: it is not recomputed on each read"
    assert "menos de un minuto" in m["reason"]


def test_disabled_provider_and_the_neutral_reasons(tmp_path):
    root = make_root(tmp_path, prov_state=[("nvidia", NOW + 7200, "auth", None)])
    snap = mv.build(root, NOW, stats(**{"nvidia:n/gamma": cand("nvidia:n/gamma", "disabled", NOW + 7200)}))
    g = model(snap, "nvidia:n/gamma")
    assert (g["status"], g["until"]) == ("disabled", iso(NOW + 7200))
    assert g["reason"] == "Clave rechazada", "the provider's stored reason, not the generic text"
    assert next(p for p in snap["providers"] if p["id"] == "nvidia")["status"] == "disabled"


def test_history_counts_the_day_and_builds_the_agents_view(tmp_path):
    day0 = (NOW // 86400) * 86400
    ev = [
        (NOW - 30 * 3600, "coding", "mole", "nvidia:n/gamma", "ok", None),            # outside the window
        (day0 - 60, "coding", "mole", "nvidia:n/gamma", "ok", None),                  # yesterday, inside the window
        (day0 + 60, "coding", "mole", "nvidia:n/gamma", "ok", None),
        (day0 + 120, "coding", "mole", "nvidia:n/gamma", "transient", "wall-clock timeout"),
        (day0 + 130, "coding", "mole", "nvidia:n/gamma", "wait", None),                # not an attempt of a model
        (day0 + 200, "coding", "mole", "ollama:local1", "ok", None),
        (day0 + 300, "review", "owl", "ollama:local1", "ok", None),
    ]
    snap = mv.build(make_root(tmp_path, events=ev), NOW, stats())
    g = model(snap, "nvidia:n/gamma")
    assert (g["today_ok"], g["today_fail"], g["last_outcome"], g["last_error"]) == (1, 1, "transient", "wall-clock timeout")
    mole = next(a for a in snap["agents"] if a["name"] == "mole")
    assert mole["role"] == "coding" and mole["animal"] == "Mole" and mole["current_model"] == "ollama:local1"
    assert mole["window"] == [{"model": "nvidia:n/gamma", "ok": 2, "fail": 1}, {"model": "ollama:local1", "ok": 1, "fail": 0}]
    assert mole["ollama_share"] == pytest.approx(0.333, abs=1e-3)
    owl = next(a for a in snap["agents"] if a["name"] == "owl")
    assert owl["ollama_share"] == 1.0 and owl["last_ok_at"] == iso(day0 + 300)


def test_with_the_router_down_the_history_still_answers(tmp_path):
    root = make_root(tmp_path, events=[(NOW - 60, "coding", "mole", "nvidia:n/gamma", "ok", None)],
                     cand_state=[("openrouter:a/alpha:free", NOW + 300, "rate_limited", None)])
    snap = mv.build(root, NOW, fetch=False)
    assert snap["ok"] and snap["router"]["up"] is False
    assert model(snap, "openrouter:a/alpha:free")["status"] == "cooling"
    assert model(snap, "nvidia:n/gamma")["status"] == "down"
    assert model(snap, "ollama:local1")["status"] == "local"
    assert next(p for p in snap["providers"] if p["id"] == "nvidia")["status"] == "down"
    assert next(a for a in snap["agents"] if a["name"] == "mole")["current_model"] == "nvidia:n/gamma"


def test_a_missing_database_and_config_still_give_a_snapshot(tmp_path):
    snap = mv.build(tmp_path, NOW, stats())
    assert snap["ok"] and snap["router"]["up"] and len(snap["models"]) == 5 and snap["agents"][0]["name"] == "mole"


def test_the_router_url_is_only_ever_a_local_one():
    assert mv.router_url({"settings": {"router_base_url": "http://127.0.0.1:9000/v1"}}) == "http://127.0.0.1:9000"
    assert mv.router_url({"settings": {"router_base_url": "http://evil.example:8800/v1"}}) == mv.DEFAULT_URL
    assert mv.router_url({"settings": {"router_base_url": "file:///etc/passwd"}}) == mv.DEFAULT_URL
    assert mv.router_url({}) == mv.DEFAULT_URL


def test_the_database_is_opened_read_only(tmp_path):
    root = make_root(tmp_path)
    mv.build(root, NOW, stats())
    from hermes_officecraft.snapshot import _ro
    con = _ro(root / "state" / "router.sqlite3")
    with pytest.raises(sqlite3.OperationalError):
        con.execute("INSERT INTO usage VALUES ('x','y',1)")
    con.close()


# ------------------------------------------------------------------ the route

@pytest.fixture
def world(tmp_path, monkeypatch):
    (tmp_path / "fab").mkdir()
    root = make_root(tmp_path / "fab")
    (root / "state" / "factory.sqlite").write_bytes(b"")
    monkeypatch.setenv(fv.ENV_ROOT, str(root))
    _router_module()
    live = _m("models_view")   # the route's own copy of the module (loaded by file path under a private name)
    monkeypatch.setattr(live, "fetch_stats", lambda url, timeout=2.0: stats())
    fv.reset()
    live.reset()
    yield root
    live.reset()
    fv.reset()


def _client():
    app = FastAPI()
    app.include_router(_router_module().router, prefix=BASE)
    return TestClient(app)


def test_route_and_health_announce_models_only_with_a_factory(world, tmp_path, monkeypatch):
    c = _client()
    assert "models" in c.get(f"{BASE}/health").json()["reads"]
    body = c.get(f"{BASE}/models").json()
    assert body["ok"] and body["configured"] and body["router"]["up"] and len(body["models"]) == 5
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path / "none"))
    assert "models" not in c.get(f"{BASE}/health").json()["reads"]
    off = c.get(f"{BASE}/models").json()
    assert (off["ok"], off["configured"], "models" in off) == (True, False, False)
    for verb in (c.post, c.put, c.delete, c.patch):
        assert verb(f"{BASE}/models").status_code == 405


def test_the_answer_is_cached_for_five_seconds(world, monkeypatch):
    calls = []
    monkeypatch.setattr(mv, "fetch_stats", lambda url, timeout=2.0: calls.append(1) or stats())
    mv.reset()
    mv.read(NOW)
    assert mv.read(NOW + 4)["cached"] is True and len(calls) == 1
    assert mv.read(NOW + 6)["cached"] is False and len(calls) == 2
    mv.reset()


def test_the_database_until_wins_over_the_routers_max_that_includes_a_week_long_incompatibility(tmp_path):
    week = NOW + 7 * 86400
    root = make_root(tmp_path, cand_state=[("nvidia:n/gamma", NOW + 90, "transient", None)], prov_state=[("openrouter", NOW + 600, "auth", None)])
    snap = mv.build(root, NOW, stats(**{"nvidia:n/gamma": cand("nvidia:n/gamma", "cooldown", week),
                                        "openrouter:a/alpha:free": cand("openrouter:a/alpha:free", "disabled", week)}))
    assert model(snap, "nvidia:n/gamma")["until"] == iso(NOW + 90)
    assert model(snap, "openrouter:a/alpha:free")["until"] == iso(NOW + 600)


def test_a_provider_quota_cooldown_makes_the_provider_exhausted_with_its_until(tmp_path):
    root = make_root(tmp_path, prov_state=[("nvidia", None, "quota_daily", NOW + 5000)])
    snap = mv.build(root, NOW, stats())
    p = next(p for p in snap["providers"] if p["id"] == "nvidia")
    assert (p["status"], p["until"]) == ("exhausted", iso(NOW + 5000))
    (tmp_path / "b").mkdir()
    root2 = make_root(tmp_path / "b", prov_state=[("nvidia", None, "rate_limited", NOW + 50)])
    assert next(p for p in mv.build(root2, NOW, stats())["providers"] if p["id"] == "nvidia")["status"] == "cooling"


def test_router_bookkeeping_is_not_a_failure_and_the_newest_events_survive_a_cap(tmp_path, monkeypatch):
    ev = [(NOW - 50 + i, "coding", "mole", "nvidia:n/gamma", o, None) for i, o in enumerate(["wait", "busy", "param_rejected", "ok", "transient"])]
    snap = mv.build(make_root(tmp_path, events=ev), NOW, stats())
    g = model(snap, "nvidia:n/gamma")
    assert (g["today_ok"], g["today_fail"], g["last_outcome"]) == (1, 1, "transient")
    monkeypatch.setattr(mv, "EVENTS_MAX", 2)
    rows = mv.read_db(tmp_path / "state" / "router.sqlite3", NOW)["events"]
    assert [r[4] for r in rows] == ["ok", "transient"], "the cap drops the oldest, and the rows come back in time order"


def test_a_bad_port_and_the_proxy(monkeypatch):
    assert mv.router_url({"settings": {"router_base_url": "http://127.0.0.1:99999/v1"}}) == mv.DEFAULT_URL
    assert mv.router_url({"settings": {"router_base_url": "http://127.0.0.1:abc/v1"}}) == mv.DEFAULT_URL
    seen = []

    class Boom(Exception):
        pass

    def opener(*handlers):
        seen.append([type(h).__name__ for h in handlers])
        raise Boom

    monkeypatch.setattr(mv, "build_opener", opener)
    assert mv.fetch_stats("http://127.0.0.1:8800") is None
    assert seen == [["ProxyHandler"]], "no proxy is ever used for the local router"
