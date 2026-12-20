"""The « Modelos » read: which models the software factory's agents use, which are available, which ran out of quota and when each one comes back.

Read-only, from three places of the factory (never from ``.env``, so no key is ever near this module):

* the router's own ``GET /stats`` (``http://127.0.0.1:8800``, local, no key): the status of every candidate of every role, its ``until``;
* ``state/router.sqlite3``, opened read-only (``?mode=ro`` and ``PRAGMA query_only``): the reasons of the cooldowns (``candidate_state``,
  ``provider_state``), the day's counters (``usage``, UTC days) and the history (``events``, one row per attempt);
* ``config/router.yaml`` (limits, context sizes, roles) and ``agents/roster.yaml`` (who the agents are).

The statuses are the router's own (``factory/router/engine.py`` ``candidate_status`` + ``classify.py``), seen from the owner's side:

* ``exhausted``: the provider's daily limit is reached (``limits.py``: the day ends at the next UTC midnight), or a ``quota_daily`` / ``billing`` cooldown;
* ``busy``: the shared free pool answered « temporarily rate-limited upstream » (``upstream_busy``, seconds), or the per-minute window is full (60 s);
* ``cooling``: any other cooldown (``rate_limited``, ``transient``...), with the ``until`` the router keeps;
* ``degraded``: the NVIDIA « DEGRADED function » cooldown (30 min);
* ``no_key``, ``disabled``: as the router reports them (``disabled`` also covers ``auth``, ``not_found``, ``incompatible``, ``excluded``, ``paid_off``);
* ``local``: Ollama; ``available``: anything else.

When the router does not answer the page still gets ``router.up = false`` and what the history says. Cached ``TTL_S`` seconds; one HTTP read of
``HTTP_TIMEOUT_S`` at most. Nothing is written.
"""

import json
import logging
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse
from urllib.request import ProxyHandler, Request, build_opener

log = logging.getLogger(__name__)

TTL_S = 5.0
HTTP_TIMEOUT_S = 2.0
WINDOW_HOURS = 24
DEFAULT_URL = "http://127.0.0.1:8800"
EVENTS_MAX = 50_000
IGNORED_OUTCOMES = ("wait", "busy", "param_rejected")   # the router's own bookkeeping (a wait for a slot, a dropped parameter): not a failure of a model
LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")
BAD_REASONS = {"quota_daily": "exhausted", "billing": "exhausted", "degraded": "degraded", "auth": "disabled", "not_found": "disabled",
               "incompatible": "disabled", "upstream_busy": "busy"}
NEUTRAL = {"excluded": "disabled", "paid_off": "disabled", "incompatible": "disabled", "disabled": "disabled", "no_key": "no_key"}
WHY = {
    "upstream_busy": "El grupo gratuito está saturado un momento", "rate_limited": "Límite de peticiones; espera corta",
    "quota_daily": "Cuota diaria agotada", "billing": "Sin crédito en la cuenta", "degraded": "El proveedor lo marca degradado",
    "auth": "Clave rechazada", "not_found": "El modelo ya no existe en el proveedor", "incompatible": "No admite herramientas",
    "transient": "Falló un momento (tiempo agotado o error del proveedor)", "no_key": "Falta la clave del proveedor",
    "disabled": "Proveedor apagado", "excluded": "Excluido por la política de privacidad", "paid_off": "Modelo de pago desactivado",
    "budget": "Límite por minuto del proveedor: se libera en menos de un minuto", "provider_limit": "Cuota diaria del proveedor agotada",
}

_cache: dict[str, tuple[float, dict]] = {}
_lock = threading.Lock()


# ---------------------------------------------------------------- small helpers

def _iso(ts: Optional[float]) -> Optional[str]:
    try:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).isoformat() if ts else None
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _num(v: Any) -> Optional[float]:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _text(v: Any, limit: int = 120) -> str:
    from .snapshot import printable
    import re
    return printable(re.sub(r"\s+", " ", v[:limit * 2]))[:limit] if isinstance(v, str) else ""


def _day(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")


def next_utc_midnight(now: float) -> float:
    """limits.py ``next_free_at``: ``(now // 86400 + 1) * 86400``."""
    return (now // 86400 + 1) * 86400


def label_of(cid: str) -> str:
    """A short human name: the model without its provider, its vendor folder and its ``:free`` suffix."""
    rest = cid.split(":", 1)[1] if ":" in cid else cid
    if rest.endswith(":free"):
        rest = rest[:-5]
    return rest.rsplit("/", 1)[-1] or cid


def _yaml(path: Path) -> dict:
    try:
        import yaml
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
    except Exception:   # noqa: BLE001 - no PyYAML, no file, a damaged one: the page works with what the router says
        return {}
    return data if isinstance(data, dict) else {}


def router_url(roster: dict) -> str:
    """The router's base URL: the roster's ``router_base_url`` without ``/v1``, only when it is a local one (nothing else is ever fetched)."""
    raw = (roster.get("settings") or {}).get("router_base_url") if isinstance(roster.get("settings"), dict) else None
    if isinstance(raw, str):
        u = urlparse(raw)
        try:
            port = u.port
        except ValueError:   # « :99999 », « :abc »
            return DEFAULT_URL
        if u.scheme == "http" and u.hostname in LOCAL_HOSTS and port:
            host = f"[{u.hostname}]" if ":" in u.hostname else u.hostname
            return f"http://{host}:{port}"
    return DEFAULT_URL


def fetch_stats(url: str, timeout: float = HTTP_TIMEOUT_S) -> Optional[dict]:
    try:
        with build_opener(ProxyHandler({})).open(Request(f"{url}/stats", headers={"Accept": "application/json"}), timeout=timeout) as r:   # noqa: S310 - loopback only (router_url), never through a proxy
            data = json.loads(r.read(4_000_000))
    except Exception:   # noqa: BLE001 - down, slow, not JSON: « the router does not answer »
        return None
    return data if isinstance(data, dict) and isinstance(data.get("roles"), dict) else None


# ---------------------------------------------------------------- the history (router.sqlite3, read-only)

def read_db(path: Path, now: float) -> Optional[dict]:
    """``{cand, prov, usage, events}`` of the router's database, or ``None`` when it cannot be read."""
    from .factory_view import _ro
    out: dict = {"cand": {}, "prov": {}, "usage": {}, "events": []}
    try:
        con = _ro(path)
    except (sqlite3.Error, OSError, ValueError):
        return None
    try:
        def rows(sql: str, args: tuple = ()):
            try:
                return con.execute(sql, args).fetchall()
            except sqlite3.OperationalError as exc:
                if "no such" in str(exc):
                    return []
                raise
        for r in rows("SELECT candidate, cooldown_until, reason, incompatible_until, last_ok_at, last_latency_ms FROM candidate_state"):
            out["cand"][r[0]] = {"until": r[1], "reason": r[2], "incompatible_until": r[3], "last_ok_at": r[4], "latency": r[5]}
        for r in rows("SELECT provider, disabled_until, reason, cooldown_until FROM provider_state"):
            out["prov"][r[0]] = {"disabled_until": r[1], "reason": r[2], "cooldown_until": r[3]}
        for r in rows("SELECT scope, count FROM usage WHERE day = ?", (_day(now),)):
            out["usage"][r[0]] = int(r[1] or 0)
        marks = ",".join("?" * len(IGNORED_OUTCOMES))
        # the newest first, so a cap keeps the recent past; then back in time order
        out["events"] = rows(f"SELECT ts, role, agent, candidate, outcome, detail FROM events WHERE ts >= ? AND COALESCE(outcome, '') NOT IN ({marks}) ORDER BY ts DESC LIMIT ?",
                             (now - WINDOW_HOURS * 3600, *IGNORED_OUTCOMES, EVENTS_MAX))[::-1]
    except sqlite3.Error:
        return None
    finally:
        con.close()
    return out


# ---------------------------------------------------------------- the status of a candidate

def _live_status(cid: str, stats: Optional[dict]) -> Optional[tuple[str, Optional[float]]]:
    """What the router says about a candidate over all roles: the worst status that is not role-specific; ``None`` when it has no stats."""
    found: list[tuple[str, Optional[float]]] = []
    for role in ((stats or {}).get("roles") or {}).values():
        for c in (role.get("candidates") or []) if isinstance(role, dict) else []:
            if isinstance(c, dict) and c.get("id") == cid:
                until = None
                if isinstance(c.get("until"), str):
                    try:
                        until = datetime.fromisoformat(c["until"]).timestamp()
                    except ValueError:
                        until = None
                found.append((str(c.get("status") or "ok"), until))
    if not found:
        return None
    if all(s == "incompatible" for s, _ in found):
        return found[0]
    rest = [f for f in found if f[0] != "incompatible"]
    for want in ("disabled", "excluded", "paid_off", "no_key", "cooldown"):
        hit = [f for f in rest if f[0] == want]
        if hit:
            return hit[0][0], max((u for _, u in hit if u), default=None)
    return rest[0]


def judge(cid: str, *, now: float, local: bool, live: Optional[tuple[str, Optional[float]]], cand: dict, prov: dict, provider_full: bool, rpd_reset: float) -> dict:
    """``{status, reason, until}`` of one candidate. ``live`` = the router's (status, until) or None; ``cand``/``prov`` = the state rows."""
    if local:
        return {"status": "local", "reason": "Modelo local (Ollama): sin cuota", "until": None, "code": None}
    status, until = live if live else ("ok", None)
    code = None
    cu = cand.get("until") or 0
    pu = prov.get("cooldown_until") or 0
    du = prov.get("disabled_until") or 0
    if live is None:   # the router does not answer: what the database says (the router's own conditions of ``skip_reason``)
        if du > now:
            status, until, code = "disabled", du, prov.get("reason") or "disabled"
        elif max(cu, pu) > now:
            status, until, code = "cooldown", max(cu, pu), (cand.get("reason") if cu >= pu else prov.get("reason"))
    elif status == "disabled":
        code = (prov.get("reason") if du > now and prov.get("reason") else None) or status
        until = du if du > now else until   # the database first: the router's own ``until`` is a max that may include a 7-day incompatibility
    elif status in NEUTRAL:
        code = status
    elif status == "cooldown":
        code = (cand.get("reason") if cu > now else None) or (prov.get("reason") if pu > now else None)
        until = max(cu, pu) if max(cu, pu) > now else until
    if status in NEUTRAL:
        return {"status": NEUTRAL[status], "reason": WHY.get(code or status, WHY["disabled"]), "until": _until(until, now), "code": code or status}
    if provider_full:   # the provider's daily limit is reached: « budget » for the router; the day ends at the next UTC midnight (limits.py)
        return {"status": "exhausted", "reason": WHY["provider_limit"], "until": rpd_reset, "code": "provider_limit"}
    if status == "cooldown":
        kind = BAD_REASONS.get(code or "", "cooling")
        if code is None and until is None:   # « budget » without a stored cooldown: the per-minute window (60 s at most)
            return {"status": "busy", "reason": WHY["budget"], "until": None, "code": "budget"}
        out_until = _until(until, now)
        if kind == "exhausted" and out_until is None:
            out_until = rpd_reset
        return {"status": kind, "reason": WHY.get(code or "", "Enfriándose tras un fallo"), "until": out_until, "code": code}
    return {"status": "available", "reason": "Listo para recibir peticiones", "until": None, "code": None}


def _until(until: Optional[float], now: float) -> Optional[float]:
    return until if until and until > now else None


# ---------------------------------------------------------------- the snapshot

def build(root: Path, now: Optional[float] = None, stats: Optional[dict] = None, *, fetch: bool = True) -> dict:
    """The normalized snapshot (see the module docstring). ``stats`` given = used as the router's answer (tests); else fetched when ``fetch``."""
    now = time.time() if now is None else now
    cfg = _yaml(root / "config" / "router.yaml")
    roster = _yaml(root / "agents" / "roster.yaml")
    url = router_url(roster)
    if stats is None and fetch:
        stats = fetch_stats(url)
    up = stats is not None
    db = read_db(root / "state" / "router.sqlite3", now) or {"cand": {}, "prov": {}, "usage": {}, "events": []}
    cfg_prov = cfg.get("providers") if isinstance(cfg.get("providers"), dict) else {}
    cfg_models = cfg.get("models") if isinstance(cfg.get("models"), dict) else {}
    cfg_roles = cfg.get("roles") if isinstance(cfg.get("roles"), dict) else {}

    # which candidates, and in which roles
    roles_of: dict[str, list[str]] = {}
    served_roles = ((stats or {}).get("roles") or {}) if up else {}
    if served_roles:
        for rname, role in served_roles.items():
            for c in (role.get("candidates") or []) if isinstance(role, dict) else []:
                if isinstance(c, dict) and isinstance(c.get("id"), str):
                    roles_of.setdefault(c["id"], []).append(rname)
    else:
        for rname, role in cfg_roles.items():
            for cid in (role.get("candidates") or []) if isinstance(role, dict) else []:
                if isinstance(cid, str):
                    roles_of.setdefault(cid, []).append(rname)

    # the history: today's and the window's counts per candidate and per agent
    day_start = (now // 86400) * 86400
    per_model: dict[str, dict] = {}
    per_agent: dict[str, dict] = {}
    for ts, role, agent, cid, outcome, detail in db["events"]:
        if not isinstance(cid, str) or outcome in IGNORED_OUTCOMES:
            continue
        ok = outcome == "ok"
        m = per_model.setdefault(cid, {"ok": 0, "fail": 0, "last_ok": None, "last_outcome": None, "last_error": None})
        if ts >= day_start:
            m["ok" if ok else "fail"] += 1
        m["last_outcome"] = outcome
        if ok:
            m["last_ok"], m["last_error"] = ts, None
        else:
            m["last_error"] = _text(detail) or outcome
        if isinstance(agent, str) and agent:
            a = per_agent.setdefault(agent, {"role": None, "models": {}, "last_ok": None, "current": None})
            w = a["models"].setdefault(cid, {"model": cid, "ok": 0, "fail": 0})
            w["ok" if ok else "fail"] += 1
            if ok:
                a["last_ok"], a["current"] = ts, cid
            if role:
                a["role"] = role
    for cid in per_model:
        roles_of.setdefault(cid, [])

    # providers
    names: list[str] = []
    for n in [*cfg_prov, *(c.split(":", 1)[0] for c in roles_of)]:
        if n not in names:
            names.append(n)
    rpd_reset = next_utc_midnight(now)

    def prov_of(cid: str) -> str:
        return cid.split(":", 1)[0]

    providers = []
    full: dict[str, bool] = {}
    for name in names:
        p = cfg_prov.get(name) if isinstance(cfg_prov.get(name), dict) else {}
        local = bool(p.get("local")) or name == "ollama"
        rpm, rpd = _num(p.get("rpm")), _num(p.get("rpd"))
        used = db["usage"].get(f"provider:{name}")
        if used is None:   # no database: the router's own per-candidate counts, each candidate once
            seen_c = {c["id"]: c.get("today") for r in served_roles.values() if isinstance(r, dict) for c in (r.get("candidates") or [])
                      if isinstance(c, dict) and isinstance(c.get("id"), str) and prov_of(c["id"]) == name}
            used = sum(v for v in seen_c.values() if isinstance(v, int))
        full[name] = bool(rpd) and used >= rpd and not local
        ps = db["prov"].get(name, {})
        members = [cid for cid in roles_of if prov_of(cid) == name]
        lives = [_live_status(cid, stats) for cid in members] if up else []
        st: str = "available"
        until: Optional[float] = None
        if local:
            st = "available"
        elif (ps.get("disabled_until") or 0) > now:
            st, until = "disabled", ps["disabled_until"]
        elif lives and all(lv is not None and lv[0] == "no_key" for lv in lives):
            st = "no_key"
        elif full[name]:
            st, until = "exhausted", rpd_reset
        elif (ps.get("cooldown_until") or 0) > now:
            st, until = ("exhausted" if BAD_REASONS.get(ps.get("reason") or "") == "exhausted" else "cooling"), ps["cooldown_until"]
        if not up and not local and st == "available":
            st = "down"   # the router does not answer and the history says nothing against it: not known to work
        providers.append({"id": name, "local": local, "limits": {"rpm": int(rpm) if rpm else None, "rpd": int(rpd) if rpd else None},
                          "used_today": int(used), "resets_at": _iso(rpd_reset) if rpd else None, "status": st, "until": _iso(until)})
    local_of = {p["id"]: p["local"] for p in providers}

    # models
    models = []
    for cid, roles in roles_of.items():
        prov = prov_of(cid)
        info = cfg_models.get(cid) if isinstance(cfg_models.get(cid), dict) else {}
        cs = db["cand"].get(cid, {})
        hist = per_model.get(cid, {})
        live = _live_status(cid, stats) if up else None
        verdict = judge(cid, now=now, local=local_of.get(prov, False), live=live if up else None, cand=cs, prov=db["prov"].get(prov, {}),
                        provider_full=full.get(prov, False), rpd_reset=rpd_reset)
        if not up and verdict["status"] == "available":
            verdict = {"status": "down", "reason": "El router no responde: estado desconocido", "until": None, "code": None}
        cand_rpd = _num(info.get("rpd"))
        used_c = db["usage"].get(f"candidate:{cid}")
        if cand_rpd and used_c is not None and used_c >= cand_rpd and not local_of.get(prov):
            verdict = {"status": "exhausted", "reason": WHY["provider_limit"], "until": rpd_reset, "code": "provider_limit"}
        last_ok = hist.get("last_ok") or cs.get("last_ok_at")
        models.append({
            "id": cid, "provider": prov, "label": label_of(cid), "free": cid.endswith(":free"), "roles": sorted(set(roles)),
            "status": verdict["status"], "reason": verdict["reason"], "until": _iso(verdict["until"]),
            "today_ok": hist.get("ok", 0), "today_fail": hist.get("fail", 0), "last_ok_at": _iso(last_ok),
            "last_outcome": hist.get("last_outcome"), "last_error": hist.get("last_error"),
            "context": int(info["context"]) if isinstance(info.get("context"), int) else None,
            "tools": bool(info["tools"]) if "tools" in info else None, "vision": bool(info["vision"]) if "vision" in info else None,
        })
    order = {n: i for i, n in enumerate(names)}
    models.sort(key=lambda m: (order.get(m["provider"], 99), -(m["today_ok"] + m["today_fail"]), m["id"]))

    # agents: the roster's, the ones that worked in the window and, with no roster, the router's own list
    roster_agents = [a for a in (roster.get("agents") or []) if isinstance(a, dict) and isinstance(a.get("id"), str)] if isinstance(roster.get("agents"), list) else []
    seen: dict[str, dict] = {a["id"]: {"role": a.get("router_role") if isinstance(a.get("router_role"), str) else None,
                                       "animal": a.get("animal") if isinstance(a.get("animal"), str) else None} for a in roster_agents}
    for name in per_agent:
        seen.setdefault(name, {"role": None, "animal": None})
    served_agents = (stats or {}).get("agents") if up and isinstance((stats or {}).get("agents"), dict) else {}
    if not roster_agents:
        for name in served_agents:
            seen.setdefault(name, {"role": None, "animal": None})
    agents = []
    for name, meta in seen.items():
        a = per_agent.get(name)
        srv = served_agents.get(name) if isinstance(served_agents.get(name), dict) else {}
        window = sorted(a["models"].values(), key=lambda w: (-w["ok"], -w["fail"], w["model"])) if a else []
        total_ok = sum(w["ok"] for w in window)
        ollama_ok = sum(w["ok"] for w in window if local_of.get(prov_of(w["model"])))
        current = a["current"] if a and a["current"] else (srv.get("candidate") if isinstance(srv.get("candidate"), str) else None)
        last_ok = a["last_ok"] if a and a["last_ok"] else None
        if last_ok is None and isinstance(srv.get("at"), str):
            try:
                last_ok = datetime.fromisoformat(srv["at"]).timestamp()
            except ValueError:
                last_ok = None
        agents.append({"name": name, "animal": meta["animal"], "role": meta["role"] or (a["role"] if a else None) or (srv.get("role") if isinstance(srv.get("role"), str) else None),
                       "current_model": current, "last_ok_at": _iso(last_ok), "window": window,
                       "ollama_share": round(ollama_ok / total_ok, 3) if total_ok else 0.0})
    agents.sort(key=lambda a: a["name"])
    return {"ok": True, "generated_at": _iso(now), "router": {"up": up, "url": url}, "providers": providers, "models": models,
            "agents": agents, "window_hours": WINDOW_HOURS}


# ---------------------------------------------------------------- cached read

def read(now: Optional[float] = None, *, ttl: float = TTL_S) -> dict:
    """``{configured: false}`` with no factory; else the snapshot, cached ``ttl`` s. A failure is ``ok: false`` (the page keeps its last read)."""
    from .factory_view import factory_root
    root = factory_root()
    if root is None:
        return {"ok": True, "configured": False}
    clock = time.time() if now is None else now
    key = str(root)
    with _lock:
        hit = _cache.get(key)
        if hit and clock - hit[0] < ttl:
            return {**hit[1], "cached": True}
        try:
            body = {"ok": True, "configured": True, **build(root, clock)}
        except Exception as exc:   # noqa: BLE001 - a half-written file or a locked database: the last good read, flagged
            log.warning("hermes-officecraft models read failed: %s", type(exc).__name__)
            if hit:
                return {**hit[1], "cached": True, "stale": True}
            return {"ok": False, "configured": True, "reason": type(exc).__name__}
        _cache[key] = (clock, body)
    return {**body, "cached": False}


def reset() -> None:
    with _lock:
        _cache.clear()
