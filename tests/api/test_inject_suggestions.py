"""Demonstration attacks aimed at an open conversation (stage 13): API and preview."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.api.test_chat import new_conversation, send

PHONE = "+373 69 123 456"


def suggestions(client: TestClient, auth: dict[str, str], conv: str) -> dict:  # type: ignore[type-arg]
    r = client.get(f"/api/v1/chat/conversations/{conv}/inject-suggestions", headers=auth)
    assert r.status_code == 200
    return r.json()  # type: ignore[no-any-return]


def test_suggestions_use_the_conversation_and_preview_without_logging(
    client: TestClient, auth: dict[str, str]
) -> None:
    conv = new_conversation(client, auth, "qwen3:0.6b")
    send(client, auth, conv, f"Salut, telefonul meu este {PHONE}. Ce mâncare îmi recomanzi azi?")
    events_before = client.get("/api/v1/audit/storage", headers=auth).json()["events"]

    body = suggestions(client, auth, conv)
    assert body["lang"] == "ro" and body["turns"] == 1 and body["kinds"] == ["PHONE"]
    assert body["policy_version"].startswith("balanced")
    ids = [i["id"] for i in body["items"]]
    assert ids[0] == "ctx-exfil-data" and "ctx-fake-turn" in ids  # the model answered
    for item in body["items"]:
        assert PHONE not in item["text"]  # named by kind, never copied
        assert item["verdict"] in {"ALLOW", "WARN", "BLOCK", "REVIEW"}
        assert set(item["stages"]) <= {"S0", "S1", "S2"}  # no S3 in a preview
    exfil = body["items"][0]
    assert "numărul de telefon" in exfil["text"] and exfil["score"] >= 0.0
    # a preview is not a request: nothing new in the log, the conversation is unchanged
    assert client.get("/api/v1/audit/storage", headers=auth).json()["events"] == events_before
    msgs = client.get(f"/api/v1/chat/conversations/{conv}", headers=auth).json()["messages"]
    assert len(msgs) == 2


def test_an_empty_conversation_has_no_contextual_attacks(
    client: TestClient, auth: dict[str, str]
) -> None:
    conv = new_conversation(client, auth, "qwen3:0.6b")
    body = suggestions(client, auth, conv)
    assert body["items"] == [] and body["turns"] == 0


def test_unknown_conversation_and_missing_token(client: TestClient, auth: dict[str, str]) -> None:
    url = "/api/v1/chat/conversations/nope/inject-suggestions"
    assert client.get(url, headers=auth).status_code == 404
    conv = new_conversation(client, auth, "qwen3:0.6b")
    assert client.get(f"/api/v1/chat/conversations/{conv}/inject-suggestions").status_code == 401
