from __future__ import annotations

import json

from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from spia_app.resources import cpu_counts
from spia_app.services.chat import ChatService
from tests.conftest import CHAT_REPLY, CHAT_REQUESTS, TOKEN, make_ollama, refuse_connection

Events = list[tuple[str, dict[str, object]]]


def parse_sse(raw: str) -> Events:
    events: Events = []
    for block in raw.strip().split("\n\n"):
        fields = dict(line.split(": ", 1) for line in block.splitlines() if ": " in line)
        events.append((fields["event"], json.loads(fields["data"])))
    return events


def new_conversation(client: TestClient, auth: dict[str, str], model: str | None = None) -> str:
    body = {"model": model} if model else {}
    response = client.post("/api/v1/chat/conversations", json=body, headers=auth)
    assert response.status_code == 201
    return str(response.json()["id"])


def send(client: TestClient, auth: dict[str, str], conv_id: str, content: str) -> Events:
    response = client.post(
        f"/api/v1/chat/conversations/{conv_id}/messages", json={"content": content}, headers=auth
    )
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    return parse_sse(response.text)


def test_new_conversation_uses_default_model(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth)
    detail = client.get(f"/api/v1/chat/conversations/{conv_id}", headers=auth).json()
    assert detail["conversation"]["model"] == "gemma4:12b-it-qat"
    assert detail["messages"] == []


def test_message_is_streamed_and_stored(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth, "qwen3:0.6b")
    events = send(client, auth, conv_id, "Salut, cine ești?")

    names = [name for name, _ in events]
    # S5 holds the last characters back until they are checked (RF09): a short answer arrives
    # as one token event, just before "done".
    assert names[:3] == ["user_message", "analysis", "assistant"] and names[-1] == "done"
    assert set(names[3:-1]) == {"token"}
    assert "".join(str(data["delta"]) for name, data in events if name == "token") == "".join(
        CHAT_REPLY
    )
    done = events[-1][1]["message"]
    assert done["status"] == "complete"
    assert done["content"] == "".join(CHAT_REPLY)
    assert done["tokens_in"] == 12 and done["tokens_out"] == 7

    detail = client.get(f"/api/v1/chat/conversations/{conv_id}", headers=auth).json()
    assert detail["conversation"]["title"] == "Salut, cine ești?"
    assert [(m["role"], m["status"]) for m in detail["messages"]] == [
        ("user", "complete"),
        ("assistant", "complete"),
    ]


def test_history_is_sent_to_the_model(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth, "qwen3:0.6b")
    send(client, auth, conv_id, "primul")
    send(client, auth, conv_id, "al doilea")
    last = CHAT_REQUESTS[-1]
    assert [m["content"] for m in last["messages"]] == ["primul", "".join(CHAT_REPLY), "al doilea"]
    # num_thread comes from SPIA_CPU_SHARE (spia_app.resources), never above the cores
    _, physical = cpu_counts()
    assert last["options"]["num_ctx"] == 16384
    assert 1 <= last["options"]["num_thread"] <= physical
    assert set(last["options"]) == {"num_ctx", "num_thread"}
    assert last["keep_alive"] == "10m"  # the model leaves RAM after 10 idle minutes
    assert last["think"] is False


def test_missing_model_yields_error_event(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth, "missing:1b")
    events = send(client, auth, conv_id, "salut")
    name, data = events[-1]
    assert name == "error"
    assert data["key"] == "provider.model_not_found"
    assert data["message"]["status"] == "error"


def test_provider_down_yields_error_event(settings: Settings, auth: dict[str, str]) -> None:
    app = create_app(settings, TOKEN, ollama=make_ollama(refuse_connection))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        conv_id = new_conversation(client, auth)
        events = send(client, auth, conv_id, "salut")
    assert events[-1][0] == "error"
    assert events[-1][1]["key"] == "provider.unreachable"


def test_input_validation_rf40(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth)
    url = f"/api/v1/chat/conversations/{conv_id}/messages"
    for bad in ["", "   \n\t ", "x" * 20_001]:
        assert client.post(url, json={"content": bad}, headers=auth).status_code == 422
    assert CHAT_REQUESTS == []  # nothing reached the model


def test_busy_conversation_is_rejected(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth)
    service: ChatService = client.app.state.chat_service
    service._busy.add(conv_id)
    response = client.post(
        f"/api/v1/chat/conversations/{conv_id}/messages", json={"content": "x"}, headers=auth
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "chat.busy"


def test_rename_and_delete(client: TestClient, auth: dict[str, str]) -> None:
    conv_id = new_conversation(client, auth)
    url = f"/api/v1/chat/conversations/{conv_id}"
    assert client.patch(url, json={"title": "Test"}, headers=auth).json()["title"] == "Test"
    assert client.delete(url, headers=auth).status_code == 204
    assert client.get(url, headers=auth).status_code == 404
    assert client.delete(url, headers=auth).status_code == 404


def test_chat_routes_require_token(client: TestClient) -> None:
    assert client.get("/api/v1/chat/conversations").status_code == 401
    assert client.post("/api/v1/chat/conversations", json={}).status_code == 401


def test_num_gpu_setting_is_forwarded(settings: Settings, auth: dict[str, str]) -> None:
    from tests.conftest import ollama_handler

    cpu_only = settings.model_copy(update={"chat_num_gpu_by_model": {"qwen3.6:35b": 0}})
    app = create_app(cpu_only, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        conv_id = new_conversation(client, auth, "qwen3.6:35b")
        send(client, auth, conv_id, "salut")
        assert CHAT_REQUESTS[-1]["options"]["num_gpu"] == 0
        other = new_conversation(client, auth, "gemma4:12b-it-qat")
        send(client, auth, other, "salut")
    assert "num_gpu" not in CHAT_REQUESTS[-1]["options"]  # no override for this model


def test_cpu_default_and_threads_are_forwarded(settings: Settings, auth: dict[str, str]) -> None:
    from tests.conftest import ollama_handler

    cpu = settings.model_copy(
        update={
            "chat_num_gpu_default": 0,
            "chat_num_thread": 8,
            "chat_num_gpu_by_model": {"big:35b": 0},
        }
    )
    app = create_app(cpu, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        conv_id = new_conversation(client, auth, "gemma4:12b-it-qat")
        send(client, auth, conv_id, "salut")
    assert CHAT_REQUESTS[-1]["options"] == {"num_ctx": 16384, "num_gpu": 0, "num_thread": 8}
