"""The « Diseños » read: which design files a product has and how they are grouped, the design gate, and the file route with everything it refuses
(``..``, absolute paths, links, other products and folders, extensions, sizes). Against a fake factory in ``tmp_path``."""

import os
import sqlite3
import subprocess
import sys
import types
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_orders import BASE, _m, _router_module   # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from hermes_officecraft import designs, factory_view as fv   # noqa: E402

GATE = "✋ design gate: owner approves (Done) or rejects (Blocked + comment)"
BOARD_SCHEMA = """
CREATE TABLE tasks (id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL, assignee TEXT, body TEXT, created_at INTEGER);
CREATE TABLE task_comments (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT, author TEXT, body TEXT, created_at INTEGER);
"""
FACTORY_SCHEMA = """
CREATE TABLE products (slug TEXT PRIMARY KEY, name TEXT, board TEXT, repo TEXT, revision INTEGER, status TEXT, plan_json TEXT, created_at REAL, platforms TEXT);
CREATE TABLE cards (task_id TEXT PRIMARY KEY, board TEXT, product TEXT, kind TEXT, stage TEXT, agent TEXT, state TEXT DEFAULT 'open');
"""


def _db(path, schema, statements):
    con = sqlite3.connect(path)
    con.executescript(schema)
    for sql, args in statements:
        con.execute(sql, args)
    con.commit()
    con.close()


def put(base: Path, rel: str, content="x"):
    path = base / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, bytes):
        path.write_bytes(content)
    else:
        path.write_text(content, encoding="utf-8")
    return path


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16


@pytest.fixture
def world(tmp_path, monkeypatch):
    root = tmp_path / "Fabrica de APPS"
    (root / "state").mkdir(parents=True)
    boards = tmp_path / "boards"
    boards.mkdir()
    _db(boards / "cae.db", BOARD_SCHEMA, [
        ("INSERT INTO tasks VALUES ('t_gate0001', ?, 'ready', NULL, 'The design: 4 screens, see design/index.html', 1)", (GATE,)),
        ("INSERT INTO task_comments (task_id, author, body, created_at) VALUES ('t_gate0001', 'parrot', 'ready for review', 5)", ()),
    ])
    _db(boards / "agua.db", BOARD_SCHEMA, [("INSERT INTO tasks VALUES ('t_gate0002', ?, 'blocked', NULL, '', 1)", (GATE,))])
    _db(boards / "vacio.db", BOARD_SCHEMA, [])
    _db(root / "state" / "factory.sqlite", FACTORY_SCHEMA, [
        ("INSERT INTO products VALUES ('cae-la-noche', 'Cae la Noche', 'cae', 'x', 1, 'active', '{}', 1, NULL)", ()),
        ("INSERT INTO products VALUES ('contador-agua', 'Contador', 'agua', 'x', 1, 'cancelled', '{}', 2, '[\"mobile\"]')", ()),
        ("INSERT INTO products VALUES ('vacio', 'Sin diseño', 'vacio', 'x', 1, 'active', '{}', 3, NULL)", ()),
        ("INSERT INTO cards (task_id, board, product, kind, stage) VALUES ('t_gate0001', 'cae', 'cae-la-noche', 'gate', 'design')", ()),
        ("INSERT INTO cards (task_id, board, product, kind, stage) VALUES ('t_gate0002', 'agua', 'contador-agua', 'gate', 'design')", ()),
    ])
    cae = root / "products" / "cae-la-noche"
    put(cae, "design/index.html", "<h1>gallery</h1>")
    put(cae, "design/wireframes.html", "<p>wf</p>")
    put(cae, "design/mockups/home-mobile.html", "<p>m</p>")
    put(cae, "design/mockups/home-desktop.html", "<p>d</p>")
    put(cae, "design/mockups/settings-desktop.html", "<p>d2</p>")
    put(cae, "design/mockups/odd.html", "<p>odd</p>")
    put(cae, "design/tray/tray-idle.svg", "<svg xmlns='http://www.w3.org/2000/svg'/>")
    put(cae, "design/logo.png", PNG)
    put(cae, "design/notes.exe", "no")
    put(cae, "docs/design/FLOWS.md", "# Flows\n- a\n- b\n")
    put(cae, "docs/design/tokens.css", ":root { --bg: #1A120B; }")
    put(cae, "docs/design/tokens.json", "{}")
    put(cae, "docs/other/secret.md", "not a design folder")
    put(cae, "src/main.md", "not a design folder")
    agua = root / "products" / "contador-agua"
    put(agua, "design/wireframes.html", "<p>agua</p>")
    put(agua, "docs/design/SCREENS.md", "# agua")
    (root / "products" / "vacio").mkdir(parents=True)
    put(root, "state/secret.json", "{}")
    put(tmp_path, "outside/leak.md", "LEAK")
    mod = types.ModuleType("hermes_cli.kanban_db_boards")
    mod.list_boards = lambda include_archived=True: [{"slug": s, "db_path": str(boards / f"{d}.db")} for s, d in (("cae", "cae"), ("agua", "agua"), ("vacio", "vacio"))]
    monkeypatch.setitem(sys.modules, "hermes_cli", types.ModuleType("hermes_cli"))
    monkeypatch.setitem(sys.modules, "hermes_cli.kanban_db_boards", mod)
    monkeypatch.setenv(fv.ENV_ROOT, str(root))
    fv.reset()
    designs.reset()
    yield root
    designs.reset()
    fv.reset()


def _client():
    app = FastAPI()
    app.include_router(_router_module().router, prefix=BASE)
    return TestClient(app)


def _link(link: Path, target: Path) -> None:
    """A directory link: a symbolic link, else (Windows without the privilege) a junction. Skips the test when neither can be made."""
    try:
        os.symlink(target, link, target_is_directory=True)
        return
    except (OSError, NotImplementedError):
        pass
    if os.name == "nt":
        done = subprocess.run(["cmd", "/c", "mklink", "/J", str(link), str(target)], capture_output=True)
        if done.returncode == 0:
            return
    pytest.skip("cannot create a symlink or a junction here")


def _file_link(link: Path, target: Path) -> None:
    try:
        os.symlink(target, link)
    except (OSError, NotImplementedError):
        pytest.skip("cannot create a file symlink here")


# ------------------------------------------------------------------ listing and grouping

def test_only_products_with_design_files_or_a_ready_gate_are_listed(world):
    body = designs.list_designs(world)
    assert [p["slug"] for p in body["products"]] == ["cae-la-noche", "contador-agua"]   # `vacio` has neither files nor a gate


def test_files_are_grouped_with_screen_platform_size_and_mtime(world):
    cae = next(p for p in designs.list_designs(world)["products"] if p["slug"] == "cae-la-noche")
    f = cae["files"]
    assert [(m["screen"], m["platform"]) for m in f["mockups"]] == [("home", "desktop"), ("home", "mobile"), ("odd", None), ("settings", "desktop")]
    assert [g["path"] for g in f["gallery"]] == ["design/index.html"]
    assert [w["path"] for w in f["wireframes"]] == ["design/wireframes.html"]
    assert [a["path"] for a in f["assets"]] == ["design/logo.png", "design/tray/tray-idle.svg"]
    assert [d["path"] for d in f["docs"]] == ["docs/design/FLOWS.md", "docs/design/tokens.css", "docs/design/tokens.json"]
    assert all(isinstance(e["size"], int) and e["mtime"] > 0 for g in f.values() for e in g)
    assert cae["total"] == 11


def test_nothing_outside_the_two_folders_or_with_another_extension_is_listed(world):
    paths = {e["path"] for p in designs.list_designs(world)["products"] for g in p["files"].values() for e in g}
    assert not any("secret" in p or p.startswith("src/") or p.endswith(".exe") for p in paths)


def test_a_file_over_the_cap_is_not_listed(world, monkeypatch):
    monkeypatch.setattr(designs, "MAX_FILE", 20)
    put(world / "products" / "cae-la-noche", "design/big.html", "x" * 50)
    designs.reset()
    paths = {e["path"] for p in designs.list_designs(world)["products"] for g in p["files"].values() for e in g}
    assert "design/big.html" not in paths and "design/index.html" in paths


def test_platforms_come_from_the_factory_when_it_has_them_else_from_the_file_names(world):
    by = {p["slug"]: p for p in designs.list_designs(world)["products"]}
    assert (by["cae-la-noche"]["platforms"], by["cae-la-noche"]["platformsSource"]) == (["mobile", "desktop"], "files")
    assert (by["contador-agua"]["platforms"], by["contador-agua"]["platformsSource"]) == (["mobile"], "factory")


def test_parse_platforms_accepts_a_list_a_json_string_or_a_comma_list():
    assert designs.parse_platforms('["desktop", "mobile", "tv"]') == ["mobile", "desktop"]
    assert designs.parse_platforms("mobile, desktop") == ["mobile", "desktop"]
    assert designs.parse_platforms(["Desktop"]) == ["desktop"]
    assert designs.parse_platforms(None) == [] and designs.parse_platforms("") == [] and designs.parse_platforms(7) == []


def test_the_file_lists_are_cached_a_few_seconds(world):
    cae = world / "products" / "cae-la-noche"
    first = designs.list_designs(world, now=100.0)
    put(cae, "design/mockups/new-mobile.html", "<p>n</p>")
    assert designs.list_designs(world, now=102.0) == first
    again = next(p for p in designs.list_designs(world, now=100.0 + designs.TTL_S + 1)["products"] if p["slug"] == "cae-la-noche")
    assert any(m["screen"] == "new" for m in again["files"]["mockups"])


# ------------------------------------------------------------------ the gate

def test_the_design_gate_of_a_product_says_whether_it_is_actionable_and_carries_its_text(world):
    by = {p["slug"]: p for p in designs.list_designs(world)["products"]}
    g = by["cae-la-noche"]["gate"]
    assert (g["id"], g["board"], g["status"], g["ready"], g["wait"], g["rejected"]) == ("t_gate0001", "cae", "ready", True, False, False)
    assert "4 screens" in g["body"] and g["comments"][0]["author"] == "parrot"
    r = by["contador-agua"]["gate"]
    assert (r["status"], r["ready"], r["rejected"], r["body"]) == ("blocked", False, True, "")   # a gate that is not ready serves no text


def test_a_card_with_the_gate_title_that_is_assigned_is_no_gate(world):
    con = sqlite3.connect(world.parent / "boards" / "cae.db")
    con.execute("UPDATE tasks SET assignee = 'shark'")
    con.commit()
    con.close()
    assert next(p for p in designs.list_designs(world)["products"] if p["slug"] == "cae-la-noche")["gate"] is None


# ------------------------------------------------------------------ the file route

def test_a_text_file_is_served_as_text_and_an_image_as_a_data_url(world):
    c = _client()
    wf = c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/wireframes.html"}).json()
    assert wf["kind"] == "text" and wf["text"] == "<p>wf</p>" and wf["mime"] == "text/html"
    svg = c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/tray/tray-idle.svg"}).json()
    assert svg["kind"] == "image" and svg["dataUrl"].startswith("data:image/svg+xml;base64,")
    png = c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/logo.png"}).json()
    assert png["dataUrl"].startswith("data:image/png;base64,")
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "docs/design/FLOWS.md"}).json()["text"].startswith("# Flows")


@pytest.mark.parametrize("path", [
    "../../state/factory.sqlite", "design/../../../state/secret.json", "design/../docs/other/secret.md", "design/..", "..", "/etc/passwd",
    "C:/Windows/win.ini", "C:\\Windows\\win.ini", "\\\\host\\share\\x.md", "design\\wireframes.html", "design/./index.html", "design//index.html",
    "design/index.html:stream", "design/index.html.", "design/index.html ", "design/%2e%2e/x.md", "docs/other/secret.md", "src/main.md", "design",
    "docs/design", "design/", "", "products/cae-la-noche/design/index.html", "design/index.html\x00.png", "Design/index.html",
])
def test_paths_outside_the_design_folders_or_malformed_are_refused(world, path):
    res = _client().get(f"{BASE}/designs/cae-la-noche/file", params={"path": path})
    assert res.status_code in (400, 404, 422), (path, res.status_code)
    assert "LEAK" not in res.text and "sqlite" not in res.text.lower()


def test_a_file_of_another_product_is_not_reachable_through_this_one(world):
    c = _client()
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "../contador-agua/design/wireframes.html"}).status_code == 400
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/../../contador-agua/design/wireframes.html"}).status_code == 400
    assert c.get(f"{BASE}/designs/contador-agua/file", params={"path": "design/wireframes.html"}).json()["text"] == "<p>agua</p>"


def test_extensions_outside_the_whitelist_are_refused_even_inside_design(world):
    for name in ("design/notes.exe", "design/x.py", "design/x.sqlite", "design/x.svgz", "design/noext"):
        put(world / "products" / "cae-la-noche", name, "x")
        assert _client().get(f"{BASE}/designs/cae-la-noche/file", params={"path": name}).status_code == 400, name


def test_a_file_over_the_cap_is_413_and_a_missing_one_404(world, monkeypatch):
    c = _client()
    monkeypatch.setattr(_m("designs"), "MAX_FILE", 10)   # the copy of the module the routes use
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/wireframes.html"}).status_code == 200   # 9 bytes
    put(world / "products" / "cae-la-noche", "design/huge.html", "x" * 11)
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/huge.html"}).status_code == 413
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/nope.html"}).status_code == 404


def test_an_unknown_product_or_a_folder_that_is_no_product_is_404_and_a_bad_slug_422(world):
    c = _client()
    assert c.get(f"{BASE}/designs/nope/file", params={"path": "design/index.html"}).status_code == 404
    (world / "products" / "stray" / "design").mkdir(parents=True)
    put(world / "products" / "stray", "design/index.html", "x")
    assert c.get(f"{BASE}/designs/stray/file", params={"path": "design/index.html"}).status_code == 404   # not in the products table
    for slug in ("..", "a%2Fb", "UP", "a.b"):
        assert c.get(f"{BASE}/designs/{slug}/file", params={"path": "design/index.html"}).status_code in (404, 422), slug


def test_a_symlinked_design_folder_is_refused(world, tmp_path):
    cae = world / "products" / "cae-la-noche"
    put(tmp_path / "outside", "docs/leak.md", "LEAK")
    put(cae, "design/keep.md", "k")
    (cae / "design" / "mockups").rename(cae / "design" / "mockups-real")
    _link(cae / "design" / "mockups", tmp_path / "outside" / "docs")
    c = _client()
    res = c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/mockups/leak.md"})
    assert res.status_code == 400 and "LEAK" not in res.text
    designs.reset()
    listed = {e["path"] for p in designs.list_designs(world)["products"] for g in p["files"].values() for e in g}
    assert "design/mockups/leak.md" not in listed


def test_a_whole_design_folder_that_is_a_link_serves_nothing(world, tmp_path):
    cae = world / "products" / "cae-la-noche"
    put(tmp_path / "outside2", "index.html", "LEAK")
    import shutil
    shutil.rmtree(cae / "design")
    _link(cae / "design", tmp_path / "outside2")
    res = _client().get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/index.html"})
    assert res.status_code == 400 and "LEAK" not in res.text
    designs.reset()
    cae_entry = next((p for p in designs.list_designs(world)["products"] if p["slug"] == "cae-la-noche"), None)
    assert cae_entry is not None and not any(e["path"].startswith("design/") for g in cae_entry["files"].values() for e in g)


def test_a_symlinked_file_is_refused_and_not_listed(world, tmp_path):
    cae = world / "products" / "cae-la-noche"
    target = put(tmp_path, "outside/linked.md", "LEAK")
    _file_link(cae / "docs" / "design" / "linked.md", target)
    res = _client().get(f"{BASE}/designs/cae-la-noche/file", params={"path": "docs/design/linked.md"})
    assert res.status_code == 400 and "LEAK" not in res.text
    designs.reset()
    assert "docs/design/linked.md" not in {e["path"] for p in designs.list_designs(world)["products"] for g in p["files"].values() for e in g}


def test_a_symlinked_product_folder_is_refused(world, tmp_path):
    prod = world / "products" / "contador-agua"
    import shutil
    shutil.rmtree(prod)
    put(tmp_path / "elsewhere", "design/wireframes.html", "LEAK")
    _link(prod, tmp_path / "elsewhere")
    res = _client().get(f"{BASE}/designs/contador-agua/file", params={"path": "design/wireframes.html"})
    assert res.status_code == 400 and "LEAK" not in res.text


def test_the_routes_only_read(world):
    app = FastAPI()
    app.include_router(_router_module().router, prefix=BASE)
    methods = {m for r in app.routes if str(getattr(r, "path", "")).startswith(f"{BASE}/designs") for m in r.methods}
    assert methods <= {"GET", "HEAD"}
    c = TestClient(app)
    for verb in (c.post, c.put, c.delete, c.patch):
        assert verb(f"{BASE}/designs").status_code == 405
        assert verb(f"{BASE}/designs/cae-la-noche/file?path=design/index.html").status_code == 405


# ------------------------------------------------------------------ the tab exists only with a factory

def test_the_list_route_and_health_announce_designs_only_with_a_factory(world, tmp_path, monkeypatch):
    c = _client()
    assert "designs" in c.get(f"{BASE}/health").json()["reads"]
    body = c.get(f"{BASE}/designs").json()
    assert body["ok"] and body["configured"] and {p["slug"] for p in body["products"]} == {"cae-la-noche", "contador-agua"}
    monkeypatch.setenv(fv.ENV_ROOT, str(tmp_path / "no-factory"))
    assert "designs" not in c.get(f"{BASE}/health").json()["reads"]
    off = c.get(f"{BASE}/designs").json()
    assert (off["ok"], off["configured"], "products" in off) == (True, False, False)
    assert c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/index.html"}).status_code == 404


# ------------------------------------------------------------------ the review's fixes

def test_a_slug_of_the_factory_table_that_is_a_path_is_not_a_product(world, tmp_path):
    con = sqlite3.connect(world / "state" / "factory.sqlite")
    for bad in ("../../outside", str(tmp_path / "outside"), "a/b", "UP"):
        con.execute("INSERT INTO products VALUES (?, 'x', 'cae', 'x', 1, 'active', '{}', 9, NULL)", (bad,))
    con.commit()
    con.close()
    slugs = {p["slug"] for p in designs._products(world)}
    assert slugs == {"cae-la-noche", "contador-agua", "vacio"}
    put(tmp_path, "outside/design/index.html", "LEAK")
    res = _client().get(f"{BASE}/designs/x/file", params={"path": "design/index.html"})
    assert res.status_code in (404, 422) and "LEAK" not in res.text


def test_a_hard_linked_file_is_not_listed_and_not_served(world, tmp_path):
    cae = world / "products" / "cae-la-noche"
    target = put(tmp_path, "outside/hard.md", "LEAK")
    try:
        os.link(target, cae / "docs" / "design" / "hard.md")
    except (OSError, NotImplementedError):
        pytest.skip("cannot create a hard link here")
    res = _client().get(f"{BASE}/designs/cae-la-noche/file", params={"path": "docs/design/hard.md"})
    assert res.status_code == 400 and "LEAK" not in res.text
    designs.reset()
    assert "docs/design/hard.md" not in {e["path"] for p in designs.list_designs(world)["products"] for g in p["files"].values() for e in g}


def test_dot_folders_and_node_modules_are_skipped_and_the_listing_is_bounded(world, monkeypatch):
    cae = world / "products" / "cae-la-noche"
    put(cae, "design/.git/x.md", "x")
    put(cae, "design/node_modules/p/readme.md", "x")
    designs.reset()
    paths = {e["path"] for p in designs.list_designs(world)["products"] for g in p["files"].values() for e in g}
    assert not any(".git" in p or "node_modules" in p for p in paths)
    monkeypatch.setattr(designs, "MAX_ENTRIES", 3)
    designs.reset()
    cae_entry = next(p for p in designs.list_designs(world)["products"] if p["slug"] == "cae-la-noche")
    assert cae_entry["truncated"] is True and cae_entry["total"] <= 3


def test_the_cache_outlives_the_pages_poll():
    assert designs.TTL_S >= 15


def test_only_a_gate_named_design_is_the_design_gate(world):
    con = sqlite3.connect(world.parent / "boards" / "cae.db")
    con.execute("UPDATE tasks SET title = ?", (GATE.replace("design", "plan"),))
    con.commit()
    con.close()
    assert next(p for p in designs.list_designs(world)["products"] if p["slug"] == "cae-la-noche")["gate"] is None


def test_a_damaged_factory_state_on_the_file_route_is_503_not_500(world, monkeypatch):
    def boom(root):
        raise sqlite3.OperationalError("database is locked")
    c = _client()
    monkeypatch.setattr(_m("designs"), "_products", boom)
    res = c.get(f"{BASE}/designs/cae-la-noche/file", params={"path": "design/index.html"})
    assert res.status_code == 503 and "locked" not in res.text
