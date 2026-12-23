"""First-run guide (WIREFRAMES §9): state, completion, model download."""

from __future__ import annotations

import json
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from spia_app.services.preferences import PreferenceStore
from tests.api.test_chat import new_conversation, parse_sse
from tests.conftest import TOKEN, make_ollama, ollama_handler


def test_a_fresh_install_shows_the_guide(client: TestClient, auth: dict[str, str]) -> None:
    state = client.get("/api/v1/onboarding", headers=auth).json()
    assert state["done"] is False
    assert state["chat_model"] == "gemma4:12b-it-qat"
    assert state["profiles"] == ["permissive", "balanced", "strict"]


def test_completing_saves_the_model_and_the_profile(
    client: TestClient, auth: dict[str, str], settings: Settings
) -> None:
    r = client.post(
        "/api/v1/onboarding/complete",
        json={"chat_model": "qwen3:0.6b", "profile": "strict"},
        headers=auth,
    )
    assert r.status_code == 200, r.text
    assert r.json() == {
        "done": True,
        "chat_model": "qwen3:0.6b",
        "profile": "strict",
        "profiles": ["permissive", "balanced", "strict"],
    }
    # new conversations and /info use the chosen model
    conv = new_conversation(client, auth)
    detail = client.get(f"/api/v1/chat/conversations/{conv}", headers=auth).json()
    assert detail["conversation"]["model"] == "qwen3:0.6b"
    assert client.get("/api/v1/info", headers=auth).json()["default_chat_model"] == "qwen3:0.6b"
    assert client.get("/api/v1/policies", headers=auth).json()["active"] == "strict"

    # the choice survives a restart
    with TestClient(
        create_app(settings, TOKEN, ollama=make_ollama(ollama_handler)), base_url="http://127.0.0.1"
    ) as again:
        state = again.get("/api/v1/onboarding", headers=auth).json()
        assert state["done"] is True and state["chat_model"] == "qwen3:0.6b"

    reset = client.post("/api/v1/onboarding/reset", headers=auth).json()
    assert reset["done"] is False


def test_an_existing_user_is_not_sent_through_the_guide(
    client: TestClient, auth: dict[str, str]
) -> None:
    new_conversation(client, auth)
    assert client.get("/api/v1/onboarding", headers=auth).json()["done"] is True


@pytest.mark.parametrize("name", ["", "a b", "../x", "-flag", "x" * 201])
def test_bad_model_names_are_refused(client: TestClient, auth: dict[str, str], name: str) -> None:
    r = client.post("/api/v1/models/pull", json={"model": name}, headers=auth)
    assert r.status_code == 422
    r = client.post(
        "/api/v1/onboarding/complete",
        json={"chat_model": name, "profile": "balanced"},
        headers=auth,
    )
    assert r.status_code == 422


def test_the_guide_needs_the_ui_token(client: TestClient) -> None:
    assert client.get("/api/v1/onboarding").status_code == 401
    assert client.post("/api/v1/models/pull", json={"model": "qwen3:0.6b"}).status_code == 401


PULLS: list[dict[str, object]] = []


def pull_handler(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/api/pull":
        body = json.loads(request.content)
        PULLS.append(body)
        if body["model"] == "missing:1b":
            lines = [{"status": "pulling manifest"}, {"error": "pull model manifest: not found"}]
        else:
            lines = [
                {"status": "pulling manifest"},
                {"status": "pulling abc", "total": 1000, "completed": 0},
                {"status": "pulling abc", "total": 1000, "completed": 1},  # < 1 %: skipped
                {"status": "pulling abc", "total": 1000, "completed": 500},
                {"status": "pulling abc", "total": 1000, "completed": 1000},
                {"status": "success"},
            ]
        return httpx.Response(200, content="".join(json.dumps(x) + "\n" for x in lines).encode())
    return ollama_handler(request)


@pytest.fixture
def pull_client(settings: Settings) -> Iterator[TestClient]:
    PULLS.clear()
    with TestClient(
        create_app(settings, TOKEN, ollama=make_ollama(pull_handler)), base_url="http://127.0.0.1"
    ) as c:
        yield c


def test_pull_streams_the_progress(pull_client: TestClient, auth: dict[str, str]) -> None:
    r = pull_client.post("/api/v1/models/pull", json={"model": "qwen3:0.6b"}, headers=auth)
    events = parse_sse(r.text)
    assert PULLS == [{"model": "qwen3:0.6b", "stream": True}]
    names = [n for n, _ in events]
    assert names[-1] == "done" and events[-1][1] == {"model": "qwen3:0.6b"}
    completed = [d["completed"] for n, d in events if n == "progress" and d["total"]]
    assert completed == [0, 500, 1000]


def test_pull_reports_an_ollama_error(pull_client: TestClient, auth: dict[str, str]) -> None:
    r = pull_client.post("/api/v1/models/pull", json={"model": "missing:1b"}, headers=auth)
    events = parse_sse(r.text)
    assert events[-1][0] == "error" and events[-1][1]["key"] == "provider.pull_failed"


def test_the_look_of_the_interface_survives_a_restart(
    client: TestClient, auth: dict[str, str], settings: Settings
) -> None:
    url = "/api/v1/ui-preferences"
    keys = ("theme", "language", "accent", "sidebar", "zoom", "notifications", "updates")
    nothing = dict.fromkeys(keys)
    assert client.get(url, headers=auth).json() == nothing
    client.put(url, json={"theme": "dark"}, headers=auth)
    saved = client.put(url, json={"accent": "teal"}, headers=auth).json()
    assert saved == {**nothing, "theme": "dark", "accent": "teal"}  # merged, not replaced
    with TestClient(
        create_app(settings, TOKEN, ollama=make_ollama(ollama_handler)), base_url="http://127.0.0.1"
    ) as again:
        assert again.get(url, headers=auth).json() == saved
        assert again.get("/api/v1/onboarding", headers=auth).json()["done"] is False

    assert client.put(url, json={"accent": "red"}, headers=auth).status_code == 422
    assert client.put(url, json={"theme": "light"}).status_code == 401


def test_choices_saved_at_the_same_time_are_all_kept(settings: Settings) -> None:
    store = PreferenceStore(settings)
    choices: list[dict[str, object]] = [{"theme": "dark"}, {"zoom": "110"}, {"accent": "teal"}]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(store.save_ui, choices * 20))
    ui = PreferenceStore(settings).value.ui
    assert (ui.theme, ui.zoom, ui.accent) == ("dark", "110", "teal")
