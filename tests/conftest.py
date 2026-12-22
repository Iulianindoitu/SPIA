from __future__ import annotations

import json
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


CHAT_REPLY = ["Bună", "! Sunt ", "un model local."]
CHAT_REQUESTS: list[dict[str, object]] = []


def ndjson(*objs: object) -> bytes:
    return "".join(json.dumps(o) + "\n" for o in objs).encode()


def chat_stream_body(parts: list[str]) -> bytes:
    chunks: list[object] = [
        {"model": "m", "message": {"role": "assistant", "content": p}, "done": False} for p in parts
    ]
    chunks.append(
        {
            "model": "m",
            "message": {"role": "assistant", "content": ""},
            "done": True,
            "prompt_eval_count": 12,
            "eval_count": 7,
            "total_duration": 1_500_000_000,
        }
    )
    return ndjson(*chunks)


def ollama_handler(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/api/chat":
        body = json.loads(request.content)
        CHAT_REQUESTS.append(body)
        if body["model"] == "missing:1b":
            return httpx.Response(404, json={"error": "model 'missing:1b' not found"})
        return httpx.Response(200, content=chat_stream_body(CHAT_REPLY))
    if request.url.path == "/api/version":
        return httpx.Response(200, json={"version": "0.40.5"})
    if request.url.path == "/api/tags":
        return httpx.Response(200, json=TAGS_PAYLOAD)
    return httpx.Response(404)


def refuse_connection(request: httpx.Request) -> httpx.Response:
    raise httpx.ConnectError("connection refused", request=request)


def make_ollama(handler: Handler) -> OllamaClient:
    return OllamaClient("http://127.0.0.1:11434", transport=httpx.MockTransport(handler))


@pytest.fixture(autouse=True)
def isolated_environment(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Tests must not depend on the developer's .env or SPIA_* variables."""
    import os

    for name in list(os.environ):
        if name.startswith("SPIA_"):
            monkeypatch.delenv(name)
    monkeypatch.chdir(tmp_path)  # Settings reads ".env" from the working directory
    monkeypatch.setenv("SPIA_SECRETS", "memory")  # never the developer's Credential Manager


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    CHAT_REQUESTS.clear()
    return Settings(
        frontend_dist=tmp_path / "no-dist",
        data_dir=tmp_path / "data",
        study_dir=tmp_path / "studies",  # never the developer's Documents folder
        secrets="memory",
        s3_enabled=False,  # never call the real local model from the test suite
    )


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as test_client:
        yield test_client


@pytest.fixture
def auth() -> dict[str, str]:
    return {"Authorization": f"Bearer {TOKEN}"}
