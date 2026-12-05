from __future__ import annotations

from collections.abc import Callable, Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from spia_app.adapters.ollama import OllamaClient
from spia_app.config import Settings
from spia_app.main import create_app

TOKEN = "test-token-0123456789"
Handler = Callable[[httpx.Request], httpx.Response]

TAGS_PAYLOAD = {
    "models": [
        {
            "name": "qwen3.6:35b",
            "model": "qwen3.6:35b",
            "modified_at": "2026-12-05T14:02:11.123456789+02:00",
            "size": 23_000_000_000,
            "details": {
                "family": "qwen3moe",
                "parameter_size": "35B",
                "quantization_level": "Q4_K_M",
            },
        },
        {"name": "alpha:1b", "size": 1_000, "details": {}},
    ]
}


def ollama_handler(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/api/version":
        return httpx.Response(200, json={"version": "0.40.5"})
    if request.url.path == "/api/tags":
        return httpx.Response(200, json=TAGS_PAYLOAD)
    return httpx.Response(404)


def refuse_connection(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("connection refused", request=request)


def make_ollama(handler: Handler) -> OllamaClient:
    return OllamaClient("http://127.0.0.1:11434", transport=httpx.MockTransport(handler))


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(frontend_dist=tmp_path / "no-dist")


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as test_client:
        yield test_client


@pytest.fixture
def auth() -> dict[str, str]:
    return {"Authorization": f"Bearer {TOKEN}"}
