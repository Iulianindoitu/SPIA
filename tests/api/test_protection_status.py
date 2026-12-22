"""One truthful protection state (stage 14.1): each level, and a restart."""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from tests.conftest import TOKEN, make_ollama, ollama_handler

UI = {"Authorization": f"Bearer {TOKEN}"}
URL = "/api/v1/protection"


class FakeScorer:
    def score(self, texts: list[str]) -> list[float]:
        return [0.0 for _ in texts]


def state(client: TestClient) -> dict[str, Any]:
    data: dict[str, Any] = client.get(URL, headers=UI).json()
    return data


def load_s2(client: TestClient) -> None:
    client.app.state.protection.set_scorer(FakeScorer())  # type: ignore[attr-defined]


def demo(client: TestClient, on: bool) -> None:
    body = {"active": on, "minutes": 5, "reason": "lucrare de laborator"}
    assert client.put("/api/v1/demo-mode", json=body, headers=UI).is_success


def test_without_s2_the_protection_is_reduced(client: TestClient) -> None:
    s = state(client)
    assert (s["level"], s["s2_active"], s["s2_state"]) == ("reduced", False, "not_installed")


def test_with_s2_and_no_bypass_it_is_protected(client: TestClient) -> None:
    load_s2(client)
    s = state(client)
    assert (s["level"], s["issues"], s["profile"]) == ("protected", [], "balanced")


def test_chat_off_is_reported_and_logged(client: TestClient) -> None:
    load_s2(client)
    s = client.put(f"{URL}/chat", json={"on": False}, headers=UI).json()
    assert s["level"] == "chat_unprotected" and state(client) == s
    client.put(f"{URL}/chat", json={"on": False}, headers=UI)  # no change, no event
    assert client.put(f"{URL}/chat", json={"on": True}, headers=UI).json()["level"] == "protected"
    events = client.get("/api/v1/audit/events", headers=UI).json()
    types = [e["type"] for e in events if e["type"].startswith("chat_protection")]
    assert sorted(types) == ["chat_protection_off", "chat_protection_on"]


def test_demo_mode_is_the_worst_level_and_the_rest_stays_listed(client: TestClient) -> None:
    client.put(f"{URL}/chat", json={"on": False}, headers=UI)
    demo(client, True)
    s = state(client)
    assert s["level"] == "off"
    assert s["issues"] == ["off", "chat_unprotected", "reduced"]
    demo(client, False)
    assert state(client)["level"] == "chat_unprotected"


def test_a_restart_begins_with_the_chat_protected(settings: Settings) -> None:
    for turn_off in (True, False):
        app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler))
        with TestClient(app, base_url="http://127.0.0.1") as client:
            assert state(client)["chat_protected"] is True
            if turn_off:
                client.put(f"{URL}/chat", json={"on": False}, headers=UI)


@pytest.mark.parametrize("method", ["GET", "PUT"])
def test_agents_cannot_read_or_change_it(client: TestClient, method: str) -> None:
    agent = {"Authorization": f"Bearer {client.app.state.agent_token}"}  # type: ignore[attr-defined]
    url = URL if method == "GET" else f"{URL}/chat"
    assert client.request(method, url, json={"on": False}, headers=agent).status_code == 401


def test_security_headers_on_every_response(settings: Settings) -> None:
    settings.frontend_dist.mkdir(parents=True)
    (settings.frontend_dist / "index.html").write_text("<html></html>", encoding="utf-8")
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        for url in ("/", "/api/v1/health", URL):  # page, API, refused request
            headers = client.get(url).headers
            csp = headers["content-security-policy"]
            assert "default-src 'self'" in csp and "frame-ancestors 'none'" in csp
            assert "connect-src 'self'" in csp and "unsafe" not in csp
            assert headers["x-content-type-options"] == "nosniff"
            assert headers["referrer-policy"] == "no-referrer"
        refused = client.get("/", headers={"Host": "evil.example"})
        assert refused.status_code == 400 and "content-security-policy" in refused.headers
