import base64
import hashlib
from pathlib import Path

from fastapi.testclient import TestClient

from atlas.api.app import create_app
from atlas.api.spa import VITE_ORIGINS, resolve_spa_dir
from atlas.db import create_memory_engine, init_schema, make_session_factory


def _client(spa_dir: Path | None = None) -> TestClient:
    engine = create_memory_engine()
    init_schema(engine)
    return TestClient(create_app(session_factory=make_session_factory(engine), spa_dir=spa_dir))


def test_cors_allows_vite_origin(client):
    response = client.options(
        "/metrics",
        headers={
            "Origin": VITE_ORIGINS[0],
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code in {200, 204}
    assert response.headers["access-control-allow-origin"] == VITE_ORIGINS[0]


def test_cors_rejects_non_vite_origin(client):
    response = client.options(
        "/metrics",
        headers={
            "Origin": "http://example.com",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert "access-control-allow-origin" not in response.headers


def test_spa_fallback_serves_index_for_ui_routes(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Atlas</title>", encoding="utf-8")
    (dist / "favicon.svg").write_text("<svg></svg>", encoding="utf-8")
    assets = dist / "assets"
    assets.mkdir()
    (assets / "app.js").write_text("console.log('atlas')", encoding="utf-8")

    client = _client(spa_dir=dist)

    home = client.get("/")
    assert home.status_code == 200
    assert "Atlas" in home.text
    assert "text/html" in home.headers["content-type"]

    index = client.get("/week")
    assert index.status_code == 200
    assert "Atlas" in index.text
    assert "text/html" in index.headers["content-type"]

    asset = client.get("/assets/app.js")
    assert asset.status_code == 200
    assert "atlas" in asset.text

    static = client.get("/favicon.svg")
    assert static.status_code == 200
    assert "<svg" in static.text


def test_spa_does_not_shadow_api_routes(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Atlas</title>", encoding="utf-8")

    client = _client(spa_dir=dist)
    created = client.post(
        "/metrics", json={"name": "Pushups", "value_type": "count", "aggregation": "sum"}
    )
    assert created.status_code == 201, created.text

    listed = client.get("/metrics")
    assert listed.status_code == 200
    assert listed.json()[0]["slug"] == "pushups"
    assert listed.headers["content-type"].startswith("application/json")

    schema = client.get("/openapi.json")
    assert schema.json()["info"]["title"] == "Atlas"


def test_unknown_path_is_404_when_spa_is_absent(client):
    response = client.get("/week")
    assert response.status_code == 404


def test_resolve_spa_dir_returns_none_without_index(tmp_path):
    assert resolve_spa_dir([tmp_path / "dist"]) is None


def test_resolve_spa_dir_finds_index(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html>", encoding="utf-8")
    assert resolve_spa_dir([dist]) == dist


def test_document_navigation_to_shadowed_pages_gets_the_spa(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Atlas</title>", encoding="utf-8")
    client = _client(spa_dir=dist)

    for path in (
        "/journal",
        "/habits",
        "/habits/week",
        "/habits/challenges",
        "/side-quests",
        "/side-quests/1",
    ):
        page = client.get(path, headers={"Accept": "text/html,application/xhtml+xml"})
        assert page.status_code == 200
        assert "text/html" in page.headers["content-type"]
        assert page.headers["vary"].startswith("Accept, Sec-Fetch-Dest")
        assert page.headers["cache-control"] == "no-cache"

    for path in ("/journal", "/habits", "/side-quests"):
        api = client.get(path)
        assert api.status_code == 200
        assert "application/json" in api.headers["content-type"]
        # The page's own fetch of the same URL must not be answered from the cached page.
        assert api.headers["vary"].startswith("Accept, Sec-Fetch-Dest")
        assert api.headers["cache-control"] == "no-cache"

    # The Week tab's address is also GET /habits/{slug}; a fetch still reaches the API.
    week = client.get("/habits/week")
    assert week.status_code == 404
    assert "application/json" in week.headers["content-type"]


def test_api_404_is_not_replaced_by_the_spa(tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>Atlas</title>", encoding="utf-8")

    client = _client(spa_dir=dist)
    missing = client.get("/goals/99999")
    assert missing.status_code == 404
    assert missing.headers["content-type"].startswith("application/json")
    assert "detail" in missing.json()

    page = client.get("/quests/goals/99999")
    assert page.status_code == 200
    assert "Atlas" in page.text


def test_built_files_are_kept_and_text_is_compressed(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>Atlas</title>", encoding="utf-8")
    (dist / "assets" / "app-abc123.js").write_text("console.log('atlas');" * 200, encoding="utf-8")
    client = _client(spa_dir=dist)

    script = client.get("/assets/app-abc123.js", headers={"Accept-Encoding": "gzip"})
    page = client.get("/quests", headers={"Accept": "text/html"})

    assert "immutable" in script.headers["cache-control"]
    assert script.headers["content-encoding"] == "gzip"
    assert script.text.startswith("console.log")
    assert page.headers["cache-control"] == "no-cache"


def test_page_runs_only_the_scripts_it_was_built_with(tmp_path):
    script = "document.title = 'Atlas'"
    (tmp_path / "index.html").write_text(f"<script>{script}</script>", encoding="utf-8")
    digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()

    for path in ("/", "/quests/plan", "/index.html"):
        policy = _client(spa_dir=tmp_path).get(path).headers["content-security-policy"]
        assert f"script-src 'self' 'sha256-{digest}';" in policy
        assert "connect-src 'self'" in policy


def test_paths_no_file_can_have_are_not_an_error(tmp_path):
    (tmp_path / "index.html").write_text("<title>Atlas</title>", encoding="utf-8")
    client = _client(spa_dir=tmp_path)

    assert client.get("/%00").status_code == 404
    assert client.get("/" + "a" * 5000).status_code == 404
    assert "root:" not in client.get("/..%2f..%2f..%2fetc%2fpasswd").text
