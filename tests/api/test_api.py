from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from spia_app.config import Settings
from spia_app.main import create_app
from tests.conftest import TOKEN, make_ollama, refuse_connection


def test_health_needs_no_token(client: TestClient) -> None:
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/api/v1/info", "/api/v1/models", "/api/v1/models/providers"])
def test_protected_routes_reject_missing_or_wrong_token(client: TestClient, path: str) -> None:
    assert client.get(path).status_code == 401
    assert client.get(path, headers={"Authorization": "Bearer wrong"}).status_code == 401
    assert client.get(path, headers={"Authorization": f"Basic {TOKEN}"}).status_code == 401


def test_info_reports_default_chat_model(client: TestClient, auth: dict[str, str]) -> None:
    body = client.get("/api/v1/info", headers=auth).json()
    assert body["default_chat_model"] == "gemma4:12b-it-qat"


def test_models_lists_installed_models(client: TestClient, auth: dict[str, str]) -> None:
    body = client.get("/api/v1/models", headers=auth).json()
    assert body["status"]["state"] == "online"
    assert {m["name"] for m in body["models"]} == {"alpha:1b", "qwen3.6:35b"}


def test_providers_when_ollama_is_down(settings: Settings, auth: dict[str, str]) -> None:
    app = create_app(settings, TOKEN, ollama=make_ollama(refuse_connection))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        body = client.get("/api/v1/models/providers", headers=auth).json()
    assert body[0]["state"] == "unreachable"
    assert body[0]["message_key"] == "provider.unreachable"


def test_foreign_host_header_is_rejected(client: TestClient) -> None:
    """DNS-rebinding defence: a page on evil.example cannot reach the local API."""
    response = client.get("/api/v1/health", headers={"Host": "evil.example"})
    assert response.status_code == 400


@pytest.mark.parametrize("host", ["0.0.0.0", "192.168.1.10", "example.com"])  # noqa: S104
def test_settings_refuse_non_loopback_host(host: str) -> None:
    with pytest.raises(ValidationError):
        Settings(host=host)


def test_spa_fallback_serves_index(tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>SPIA</title>", encoding="utf-8")
    settings = Settings(frontend_dist=dist, data_dir=tmp_path / "data")
    app = create_app(settings, TOKEN, ollama=make_ollama(refuse_connection))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        page = client.get("/chat")
        assert "SPIA" in page.text
        assert page.headers["cache-control"] == "no-cache"
        assert client.get("/../../secret").status_code in (200, 404)  # never escapes dist
