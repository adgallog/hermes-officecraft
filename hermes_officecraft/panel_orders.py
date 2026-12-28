"""The owner's panel orders, run by ``orders.py`` inside its lock, journal and replay table.

``decide`` answers one decision of ``factory decisions`` with one of the options the factory gave; ``pause_product``,
``resume_product``, ``idea_add``, ``idea_start`` and ``idea_discard`` call the factory's CLI (``factory_panel.py``).

Nothing typed or sent by the page chooses what runs: the card, the option, the product and the idea are looked up in what the
CLI returns at the moment of acting; the steps are the factory's own; the owner's text only fills their ``<...>`` places (a
kanban comment or block reason, never a command). Every order is read back before it is said done. Same return as
``orders._execute``: ``(result, reason, before_status, after)``.
"""

import logging
import threading
import time
from typing import Optional

from . import factory_panel
from . import factory_view

log = logging.getLogger(__name__)

COMPLETE_RESULT = "Accepted by the owner (Officecraft)."
FAILED_KEPT_S = 600.0       # a pause or resume that failed stays said this long

# pause / resume runs in the background (the factory takes 2 to 3 s per card): one job per product, its state served with the digest
_jobs: dict = {}
_jobs_lock = threading.Lock()


def jobs(now: Optional[float] = None) -> list[dict]:
    now = time.time() if now is None else now
    with _jobs_lock:
        for slug in [s for s, j in _jobs.items() if j["state"] == "failed" and now - j["endedAt"] > FAILED_KEPT_S]:
            del _jobs[slug]
        return [{"slug": s, **{k: j[k] for k in ("verb", "state", "startedAt", "reason")}} for s, j in _jobs.items()]


def wait(slug: str, timeout: float = 10.0) -> None:
    """For the tests: until the job of this product has ended."""
    with _jobs_lock:
        job = _jobs.get(slug)
    if job is not None:
        job["thread"].join(timeout)


def reset() -> None:
    with _jobs_lock:
        _jobs.clear()


def _state_of(root, slug: str) -> Optional[str]:
    found = next((p for p in factory_panel.projects(root, fresh=True) if p["slug"] == slug), None)
    return None if found is None else "paused" if found["paused"] else "active"


def _run_job(root, order, before: str, record) -> None:
    want = "paused" if order.verb == "pause_product" else "active"
    result, reason, after = "failed", "factory_error", None
    try:
        factory_panel.set_paused(root, order.product, want == "paused")
        after = _state_of(root, order.product)
        result, reason = ("done", None) if after == want else ("failed", "not_done")
    except factory_panel.Unavailable as exc:
        result, reason = _unavailable(exc, True)[:2]
    except Exception as exc:   # noqa: BLE001 - a job must always end, and say how
        log.warning("hermes-officecraft %s job failed: %s", order.verb, type(exc).__name__)
    record(result, reason, before, {"status": after} if after else None)
    with _jobs_lock:
        if result == "done":
            _jobs.pop(order.product, None)
        else:
            _jobs[order.product].update(state="failed", reason=reason, endedAt=time.time())


def _start_job(root, order, record) -> tuple:
    with _jobs_lock:
        if _jobs.get(order.product, {}).get("state") == "running":
            return "refused", "busy", None, None
    before = _state_of(root, order.product)
    if before is None:
        return "refused", "unknown_product", None, None
    thread = threading.Thread(target=_run_job, args=(root, order, before, record), name="officecraft-pause", daemon=True)
    with _jobs_lock:
        _jobs[order.product] = {"verb": order.verb, "state": "running", "startedAt": time.time(), "endedAt": None, "reason": None, "thread": thread}
    thread.start()
    return "started", None, before, {"status": before}
# the reason a refused order gives when the factory cannot be asked
_UNAVAILABLE = {"missing": "factory_missing", "version": "factory_version"}


def _unavailable(exc: factory_panel.Unavailable, written: bool) -> tuple:
    # a write that ran out of time may have happened: unknown, never « did not go through »
    reason = "unknown_outcome" if written and exc.reason == "timeout" else _UNAVAILABLE.get(exc.reason, "factory_error")
    return "failed", reason, None, None


def execute_factory(order, record) -> tuple:
    """The orders that name no card: pause / resume a product (started here, finished in the background: ``record`` journals the
    end), add / start / discard an idea."""
    root = factory_view.factory_root()
    if root is None:
        return "refused", "factory_missing", None, None
    written = False
    try:
        if order.verb in ("pause_product", "resume_product"):
            return _start_job(root, order, record)
        if order.verb == "idea_add":
            text = (order.text or "").strip()
            if not text or "\x00" in text:
                return "refused", "empty_text", None, None
            before = None
            written = True
            new = factory_panel.idea_add(root, text)
            found = next((i for i in factory_panel.ideas(root, fresh=True) if i["id"] == new), None)
            after = found["status"] if found else None
            ok = found is not None
        else:
            def status() -> Optional[str]:
                return next((i["status"] for i in factory_panel.ideas(root, fresh=True) if i["id"] == order.idea), None)

            before = status()
            if before is None:
                return "refused", "unknown_idea", None, None
            start = order.verb == "idea_start"
            if before == ("discarded" if start else "started"):
                return "refused", "idea_state", before, {"status": before}
            written = True
            factory_panel.idea_change(root, "start" if start else "discard", order.idea)
            after = status()
            ok = after == ("started" if start else "discarded")
    except factory_panel.Unavailable as exc:
        return _unavailable(exc, written)
    return ("done", None, before, {"status": after}) if ok else ("failed", "not_done", before, {"status": after})


def execute_decide(kb, conn, order, before: str) -> tuple:
    """One option of one decision, its steps done in order on the card."""
    from .orders import AUTHOR, _count_comments, _read_status

    def now() -> dict:
        return {"status": _read_status(conn, order.task), "comments": _count_comments(conn, order.task)}

    root = factory_view.factory_root()
    if root is None:
        return "refused", "factory_missing", before, now()
    try:
        found = factory_panel.decisions(root, fresh=True)["decisions"]
    except factory_panel.Unavailable as exc:
        return _unavailable(exc, False)
    decision = next((d for d in found if d["board"] == order.board and d["card"] == order.task), None)
    if decision is None:
        return "refused", "unknown_decision", before, now()
    option = next((o for o in decision["options"] if o["id"] == order.option), None)
    # a gate is approved or rejected by `approve_gate` / `reject_gate` only (factory.py), never a second way
    if option is None or (decision["type"] == "gate" and option["id"] in ("approve", "reject")):
        return "refused", "unknown_option", before, now()
    text = (order.text or "").strip()
    if option["needsText"] and not text:
        return "refused", "empty_text", before, now()
    if any(s["action"] == "cancel" for s in option["steps"]) and not decision["product"]:
        return "refused", "unknown_product", before, now()

    written = False
    for step in option["steps"]:
        action = step["action"]
        value = factory_panel.PLACEHOLDER_RE.sub(lambda _m: text, step["value"])
        if action == "comment":
            kb.add_comment(conn, order.task, AUTHOR, value)
            ok = True
        elif action == "unblock":
            ok = kb.unblock_task(conn, order.task)
        elif action == "complete":
            ok = kb.complete_task(conn, order.task, result=COMPLETE_RESULT)
        elif action == "block":
            ok = kb.block_task(conn, order.task, reason=value, kind="needs_input")
        else:
            try:
                factory_panel.cancel_product(root, decision["product"])
            except factory_panel.Unavailable as exc:
                return _unavailable(exc, True)
            ok = True
        if not ok:
            return ("failed", "not_done", before, now()) if written else ("refused", "not_ready", before, now())
        written = True

    after = now()
    actions = [s["action"] for s in option["steps"]]
    wanted = {"complete": ("done",), "cancel": ("archived", "done"), "unblock": ("ready", "todo", "running", "review", "scheduled"), "block": ("blocked",)}
    last = next((a for a in reversed(actions) if a in wanted), None)
    if last and after["status"] not in wanted[last]:
        return "failed", "triaged" if after["status"] == "triage" else "not_done", before, after
    factory_panel.reset()
    return "done", None, before, after
