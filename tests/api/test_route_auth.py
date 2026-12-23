"""Every route of the service needs a token, and each token opens only its own routes.
The list comes from the running app, so a new route without protection fails here."""

from __future__ import annotations

import re

from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from tests.conftest import TOKEN, make_ollama, ollama_handler

AGENT_TOKEN = "agent-token-for-tests-0123456789"
PUBLIC = {("get", "/api/v1/health")}  # only says that the service is up


def test_every_route_checks_its_token(settings: Settings) -> None:
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    routes = {
        (method, path)
        for path, item in app.openapi()["paths"].items()
        for method in item
        if method in {"get", "post", "put", "patch", "delete"}
    }
    assert len(routes) > 60 and routes >= PUBLIC
    open_routes = []
    with TestClient(app, base_url="http://127.0.0.1") as client:
        for method, path in sorted(routes - PUBLIC):
            other = TOKEN if path.startswith("/api/v1/agent/") else AGENT_TOKEN
            url = re.sub(r"\{\w+\}", "x", path)
            for headers in ({}, {"Authorization": f"Bearer {other}"}):
                status = client.request(method, url, headers=headers).status_code
                if status != 401:
                    open_routes.append((method, path, bool(headers), status))
    assert open_routes == []
