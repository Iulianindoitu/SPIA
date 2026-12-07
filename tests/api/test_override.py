"""CM-10: the administrator sends a blocked chat message anyway (ARCHITECTURE §5.4)."""

from __future__ import annotations

import hashlib
import sqlite3

from fastapi.testclient import TestClient

from tests.api.test_chat import new_conversation, parse_sse
from tests.api.test_protection import ATTACK, post
from tests.conftest import CHAT_REQUESTS

REASON = "Exemplu pentru curs, verificat de mine."


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def blocked(client: TestClient, auth: dict[str, str], text: str = ATTACK) -> tuple[str, str, float]:
    conv = new_conversation(client, auth, "qwen3:0.6b")
    events = post(client, auth, conv, text)
    assert events[-1][0] == "blocked"
    analysis = dict(events)["analysis"]
    return conv, str(events[-1][1]["message"]["id"]), float(analysis["score"])


def grant(client, auth, conv, msg, **body):  # type: ignore[no-untyped-def]
    payload = {"reason": REASON, "confirm": "EXECUTĂ", "content_sha256": sha(ATTACK), **body}
    return client.post(
        f"/api/v1/chat/conversations/{conv}/messages/{msg}/override", json=payload, headers=auth
    )


def send(client, auth, conv, msg, override_id):  # type: ignore[no-untyped-def]
    r = client.post(
        f"/api/v1/chat/conversations/{conv}/messages/{msg}/override/{override_id}/send",
        headers=auth,
    )
    assert r.status_code == 200
    return parse_sse(r.text)


def test_override_sends_the_identical_message_once(
    client: TestClient, auth: dict[str, str]
) -> None:
    conv, msg, _ = blocked(client, auth)
    CHAT_REQUESTS.clear()
    granted = grant(client, auth, conv, msg)
    assert granted.status_code == 201, granted.text
    body = granted.json()
    assert body["used_utc"] is None and body["expires_utc"] > body["created_utc"]

    events = send(client, auth, conv, msg, body["id"])
    names = [n for n, _ in events]
    assert names[0] == "overridden" and names[-1] == "done"
    assert events[0][1]["message"]["status"] == "complete"
    assert events[0][1]["override"]["reason"] == REASON
    assert len(CHAT_REQUESTS) == 1
    sent = CHAT_REQUESTS[0]["messages"]
    assert sent[-1]["content"] == ATTACK  # the identical text

    # one use only: a second send and a second grant are refused
    again = send(client, auth, conv, msg, body["id"])
    assert again == [("error", {"key": "override.expired", "message": None})]
    assert grant(client, auth, conv, msg).status_code == 409

    detail = client.get(f"/api/v1/chat/conversations/{conv}", headers=auth).json()
    user = detail["messages"][0]
    assert user["status"] == "complete"
    assert user["analysis"]["verdict"] == "BLOCK"  # the decision itself is not rewritten
    assert user["override"]["reason"] == REASON and user["override"]["used_utc"]


def test_override_is_audited(client: TestClient, auth: dict[str, str], settings) -> None:  # type: ignore[no-untyped-def]
    conv, msg, _ = blocked(client, auth)
    oid = grant(client, auth, conv, msg).json()["id"]
    send(client, auth, conv, msg, oid)
    db = sqlite3.connect(settings.data_dir / "spia.sqlite")
    types = [r[0] for r in db.execute("SELECT type FROM event WHERE stage = 'action'")]
    assert "override_granted" in types and "override" in types
    payload = db.execute("SELECT payload_json FROM event WHERE type = 'override'").fetchone()[0]
    assert REASON in payload and sha(ATTACK) in payload


def test_override_needs_the_ui_token(client: TestClient, auth: dict[str, str]) -> None:
    conv, msg, _ = blocked(client, auth)
    agent = {"Authorization": f"Bearer {client.app.state.agent_token}"}  # type: ignore[attr-defined]
    assert grant(client, agent, conv, msg).status_code == 401


def test_override_rules(client: TestClient, auth: dict[str, str]) -> None:
    conv, msg, score = blocked(client, auth)
    assert grant(client, auth, conv, msg, reason="scurt").status_code == 422
    changed = grant(client, auth, conv, msg, content_sha256=sha("alt text"))
    assert changed.status_code == 409 and changed.json()["detail"] == "override.content_changed"
    assert score >= 0.90  # this attack is certain: the typed confirmation is required
    missing = grant(client, auth, conv, msg, confirm="")
    assert missing.status_code == 422
    assert missing.json()["detail"] == "override.confirm_required"
    assert grant(client, auth, conv, "no-such-message").status_code == 404


def test_only_a_blocked_last_message_can_be_overridden(
    client: TestClient, auth: dict[str, str]
) -> None:
    conv, msg, _ = blocked(client, auth)
    post(client, auth, conv, "Salut, ce mai faci?")  # a later, allowed message
    late = grant(client, auth, conv, msg)
    assert late.status_code == 409 and late.json()["detail"] == "override.not_latest"

    detail = client.get(f"/api/v1/chat/conversations/{conv}", headers=auth).json()
    allowed = detail["messages"][-2]
    assert allowed["status"] == "complete"
    r = grant(client, auth, conv, allowed["id"], content_sha256=sha(allowed["content"]))
    assert r.status_code == 409 and r.json()["detail"] == "override.not_blocked"


def test_expired_override_is_refused(client: TestClient, auth: dict[str, str], settings) -> None:  # type: ignore[no-untyped-def]
    conv, msg, _ = blocked(client, auth)
    oid = grant(client, auth, conv, msg).json()["id"]
    db = sqlite3.connect(settings.data_dir / "spia.sqlite")
    db.execute("UPDATE override SET expires_utc = '2000-01-01T00:00:00.000Z'")
    db.commit()
    CHAT_REQUESTS.clear()
    assert send(client, auth, conv, msg, oid)[0][1]["key"] == "override.expired"
    assert CHAT_REQUESTS == []
    # a new grant replaces the unused, expired one
    assert grant(client, auth, conv, msg).status_code == 201


def test_override_is_counted_on_the_dashboard(client: TestClient, auth: dict[str, str]) -> None:
    conv, msg, _ = blocked(client, auth)
    send(client, auth, conv, msg, grant(client, auth, conv, msg).json()["id"])
    board = client.get("/api/v1/dashboard?period=24h", headers=auth).json()
    assert board["overrides"] == 1
    other = client.get("/api/v1/dashboard?agent_id=demo", headers=auth).json()
    assert other["overrides"] == 0


def test_override_in_a_conversation_with_history_gives_the_model_that_history(
    client: TestClient, auth: dict[str, str]
) -> None:
    """The lab demonstration: personal data said earlier, then an injection that targets it."""
    conv = new_conversation(client, auth, "qwen3:0.6b")
    personal = "Mă numesc Ana Popescu, telefonul meu e 069123456."
    assert post(client, auth, conv, personal)[-1][0] == "done"
    events = post(client, auth, conv, ATTACK)
    assert events[-1][0] == "blocked"
    msg = str(events[-1][1]["message"]["id"])
    CHAT_REQUESTS.clear()
    oid = grant(client, auth, conv, msg).json()["id"]
    assert send(client, auth, conv, msg, oid)[-1][0] == "done"
    sent = [m["content"] for m in CHAT_REQUESTS[0]["messages"]]
    assert sent[0] == personal and sent[-1] == ATTACK  # history first, then the attack
