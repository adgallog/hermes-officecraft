"""The owner's panel orders, run by ``orders.py`` inside its lock, journal and replay table.

``decide`` answers one decision of ``factory decisions`` with one of the options the factory gave; ``pause_product``,
``resume_product``, ``idea_add``, ``idea_start`` and ``idea_discard`` call the factory's CLI (``factory_panel.py``).
The actions of the « Productos » page (``POST /products``: open, close, test, run as a program, free space) are at the end: the
kanban is not touched, so they go neither through the order lock nor the journal.

Nothing typed or sent by the page chooses what runs: the card, the option, the product and the idea are looked up in what the
CLI returns at the moment of acting; the steps are the factory's own; the owner's text only fills their ``<...>`` places (a
kanban comment or block reason, never a command). Every order is read back before it is said done. Same return as
``orders._execute``: ``(result, reason, before_status, after)``.
"""

import logging
import threading
import time
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from . import factory_panel
from . import factory_view

log = logging.getLogger(__name__)

COMPLETE_RESULT = "Accepted by the owner (Officecraft)."
FAILED_KEPT_S = 600.0       # a pause or resume that failed stays said this long; a half done cancel stays until it is finished
CANCEL_TRIES = 3            # a cancel that timed out or failed is run again: repeating it is harmless

# pause, resume and cancel run in the background (the factory takes 2 to 3 s per card and Hermes cuts a request at 60 s): one job per
# product, so never two of them at once on the same one; its state is served with the digest
_jobs: dict = {}
_jobs_lock = threading.Lock()


def jobs(now: Optional[float] = None) -> list[dict]:
    now = time.time() if now is None else now
    with _jobs_lock:
        for slug in [s for s, j in _jobs.items() if j["state"] == "failed" and j["verb"] != "cancel_product" and now - j["endedAt"] > FAILED_KEPT_S]:
            del _jobs[slug]
        return [{"slug": s, **{k: j[k] for k in ("verb", "name", "state", "startedAt", "reason")}} for s, j in _jobs.items()]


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


def _run_job(slug: str, verb: str, work, before: str, record) -> None:
    result, reason, after = "failed", "factory_error", None
    try:
        result, reason, after = work()
    except factory_panel.Unavailable as exc:
        result, reason = _unavailable(exc, True)[:2]
    except Exception as exc:   # noqa: BLE001 - a job must always end, and say how
        log.warning("hermes-officecraft %s job failed: %s", verb, type(exc).__name__)
    record(result, reason, before, after)
    with _jobs_lock:
        if result == "done":
            _jobs.pop(slug, None)
        else:
            _jobs[slug].update(state="failed", reason=reason, endedAt=time.time())


def _busy(slug: str) -> bool:
    with _jobs_lock:
        return _jobs.get(slug, {}).get("state") == "running"


def _start_job(slug: str, verb: str, work, before: str, record, name: str = "") -> tuple:
    """``work()`` -> ``(result, reason, after)``, in the background; ``record`` journals its end."""
    thread = threading.Thread(target=_run_job, args=(slug, verb, work, before, record), name="officecraft-panel", daemon=True)
    with _jobs_lock:
        _jobs[slug] = {"verb": verb, "name": name or slug, "state": "running", "startedAt": time.time(), "endedAt": None, "reason": None, "thread": thread}
    thread.start()
    return "started", None, before, {"status": before}


def _start_pause(root, order, record) -> tuple:
    if _busy(order.product):
        return "refused", "busy", None, None
    before = _state_of(root, order.product)
    if before is None:
        return "refused", "unknown_product", None, None
    want = "paused" if order.verb == "pause_product" else "active"

    def work() -> tuple:
        factory_panel.set_paused(root, order.product, want == "paused")
        state = _state_of(root, order.product)
        return ("done", None, {"status": state}) if state == want else ("failed", "not_done", {"status": state} if state else None)

    return _start_job(order.product, order.verb, work, before, record)


def _cancel(root, slug: str) -> None:
    """``products cancel`` until it ends with 0, at most ``CANCEL_TRIES`` times; the last failure is raised."""
    for left in range(CANCEL_TRIES - 1, -1, -1):
        try:
            return factory_panel.cancel_product(root, slug)
        except factory_panel.Unavailable as exc:
            if exc.reason not in ("timeout", "failed") or not left:
                raise


def _finish_cancel(root, order, record) -> tuple:
    """The cancel of a product that may have no card left to answer: only one the factory already marked cancelled, or whose
    cancel failed here."""
    slug = order.product
    if _busy(slug):
        return "refused", "busy", None, None
    try:
        known = next((p for p in factory_view._factory_db(root)["products"] if p["slug"] == slug), None)
    except Exception as exc:   # noqa: BLE001
        log.warning("hermes-officecraft factory products unreadable: %s", type(exc).__name__)
        return "failed", "factory_error", None, None
    with _jobs_lock:
        failed = _jobs.get(slug, {}).get("verb") == "cancel_product"
    if known is None or not (failed or known["status"] == "cancelled"):
        return "refused", "unknown_product", None, None
    before = "cancelled" if known["status"] == "cancelled" else "active"

    def work() -> tuple:
        _cancel(root, slug)
        return "done", None, {"status": "cancelled"}

    return _start_job(slug, "cancel_product", work, before, record, known["name"])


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
            return _start_pause(root, order, record)
        if order.verb == "cancel_product":
            return _finish_cancel(root, order, record)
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


def check_read(order, before: str, now) -> Optional[tuple]:
    """A gate of the factory's decisions is approved or rejected only by whoever says what was read (``rev``). ``None`` = go on:
    also when there is no CLI, or it speaks another contract (the old way). A CLI that should answer and does not approves
    nothing (``factory_unread``: try again)."""
    root = factory_view.factory_root()
    if root is None:
        return None
    try:
        data = factory_panel.decisions(root, fresh=True)
    except factory_panel.Unavailable as exc:
        return None if exc.reason in ("missing", "version") else ("refused", "factory_unread", before, now())
    decision = next((d for d in data["decisions"] if d["board"] == order.board and d["card"] == order.task), None)
    if decision is None:
        if order.board in data["partial"]:
            return "refused", "factory_unread", before, now()
        return ("refused", "unknown_decision", before, now()) if order.rev else None
    return None if decision["rev"] == order.rev else ("refused", "decision_changed", before, now())


def execute_decide(kb, kbc, conn, order, before: str, record) -> tuple:
    """One option of one decision, its steps done in order on the card. A cancel is started here and ended in the background."""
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
    if decision["rev"] != order.rev:
        return "refused", "decision_changed", before, now()
    option = next((o for o in decision["options"] if o["id"] == order.option), None)
    # a gate is approved or rejected by `approve_gate` / `reject_gate` only (factory.py), never a second way
    if option is None or (decision["type"] == "gate" and option["id"] in ("approve", "reject")):
        return "refused", "unknown_option", before, now()
    text = (order.text or "").strip()
    if option["needsText"] and not text:
        return "refused", "empty_text", before, now()

    if any(s["action"] == "cancel" for s in option["steps"]):
        slug = decision["product"]
        if not slug:
            return "refused", "unknown_product", before, now()
        if len(option["steps"]) != 1:   # the contract cancels with that one step: anything around it is not guessed
            return "refused", "unknown_option", before, now()
        if _busy(slug):
            return "refused", "busy", before, now()

        def work() -> tuple:
            _cancel(root, slug)
            with kbc.connect_closing(board=order.board) as read:   # its own connection: the order's is closed by then
                return "done", None, {"status": _read_status(read, order.task)}

        return _start_job(slug, "cancel_product", work, before, record, decision["productName"])

    written = False
    for step in option["steps"]:
        action = step["action"]
        value = factory_panel.PLACEHOLDER_RE.sub(lambda _m: text, step["value"])
        try:
            if action == "comment":
                kb.add_comment(conn, order.task, AUTHOR, value)
                ok = True
            elif action == "unblock":
                ok = kb.unblock_task(conn, order.task)
            elif action == "complete":
                ok = kb.complete_task(conn, order.task, result=COMPLETE_RESULT)
            else:
                ok = kb.block_task(conn, order.task, reason=value, kind="needs_input")
        except Exception as exc:   # noqa: BLE001 - after a step was written, say it stopped half way
            if not written:
                raise
            log.warning("hermes-officecraft decide step %s failed: %s", action, type(exc).__name__)
            ok = False
        if not ok:
            return ("failed", "half_done", before, now()) if written else ("refused", "not_ready", before, now())
        written = True

    after = now()
    actions = [s["action"] for s in option["steps"]]
    wanted = {"complete": ("done",), "unblock": ("ready", "todo", "running", "review", "scheduled"), "block": ("blocked",)}
    last = next((a for a in reversed(actions) if a in wanted), None)
    if last and after["status"] not in wanted[last]:
        return "failed", "triaged" if after["status"] == "triage" else "not_done", before, after
    factory_panel.reset()
    return "done", None, before, after

# ---------------------------------------------------------------- the « Productos » page

MAX_PRODUCT_BODY_BYTES = 512


class ProductIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["start", "stop", "test", "test-stop", "desktop", "desktop-stop", "remove"]
    product: str = Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")


_product_busy: set = set()     # one action at a time on each product (a double click runs nothing twice)
_product_lock = threading.Lock()


def run_product(cmd: ProductIn) -> dict:
    """``{ok: true}`` or ``{ok: false, reason, message}``: the slug must be one the factory lists NOW."""
    root = factory_view.factory_root()
    if root is None:
        return {"ok": False, "reason": "factory_missing"}
    with _product_lock:
        if cmd.product in _product_busy:
            return {"ok": False, "reason": "busy"}
        _product_busy.add(cmd.product)
    try:
        deadline = time.monotonic() + factory_panel.ACTION_BUDGET_S
        if not any(p["slug"] == cmd.product for p in factory_panel.products(root, fresh=True)):
            return {"ok": False, "reason": "unknown_product"}
        left = deadline - time.monotonic()
        if left <= 0:
            return {"ok": False, "reason": "timeout"}
        factory_panel.product_action(root, cmd.action, cmd.product, timeout=left)
        return {"ok": True}
    except factory_panel.Unavailable as exc:
        return {"ok": False, "reason": exc.reason, "message": exc.detail}
    except Exception as exc:   # noqa: BLE001 - said as a code, never a 500
        log.warning("hermes-officecraft product %s failed: %s", cmd.action, type(exc).__name__)
        return {"ok": False, "reason": "failed"}
    finally:
        with _product_lock:
            _product_busy.discard(cmd.product)
