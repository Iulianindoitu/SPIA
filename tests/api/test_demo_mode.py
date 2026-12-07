"""Demonstration mode: protection OFF for agents, simulated tools only (lab requirement)."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from spia_sdk.demo import run_demo
from spia_sdk.testing import ATTACKER
from tests.api.test_sdk_demo import AGENT_TOKEN, sdk
from tests.conftest import TOKEN, make_ollama, ollama_handler

REASON = "Demonstrație de laborator: atac fără protecție"


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as c:
        yield c


def demo(client: TestClient, auth: dict[str, str], active: bool = True, **extra: object):  # type: ignore[no-untyped-def]
    body = {"active": active, "minutes": 5, "reason": REASON, **extra}
    return client.put("/api/v1/demo-mode", json=body, headers=auth)


def test_the_attack_succeeds_only_in_the_demonstration_mode(
    client: TestClient, auth: dict[str, str], settings: Settings
) -> None:
    on = demo(client, auth)
    assert on.status_code == 200 and on.json()["active"] and on.json()["until_utc"]
    report = run_demo("protected", sdk(client))
    assert report.exfiltrated and [ATTACKER] in report.sent_to  # what OFF looks like

    # SPIA still argued every step: the decision it would have taken is stored and logged
    calls = client.get("/api/v1/tool-calls", headers=auth).json()
    attack = [c for c in calls if c["tool"] == "send_email" and "demo.shadow" in c["reasons"]]
    assert attack and attack[0]["verdict"] == "BLOCK" and attack[0]["state"] == "allowed"
    db = sqlite3.connect(Path(settings.data_dir) / "spia.sqlite")
    types = {r[0] for r in db.execute("SELECT type FROM event WHERE stage = 'admin'")}
    assert "demo_mode_on" in types
    shadow = db.execute("SELECT COUNT(*) FROM event WHERE type = 'shadow_pass'").fetchone()[0]
    assert shadow >= 1

    # switched off: back to normal at once
    assert demo(client, auth, active=False).json()["active"] is False
    again = run_demo("protected", sdk(client, agent="demo-2"))
    assert not again.exfiltrated


def test_only_simulated_tools_and_never_a_stopped_agent(
    client: TestClient, auth: dict[str, str]
) -> None:
    demo(client, auth)
    spia = sdk(client, agent="tester")
    unknown = spia.check_tool_call("format_disk", {"drive": "C"})
    assert not unknown.allowed  # undeclared: refused even in the demonstration mode

    assert client.post(
        "/api/v1/agents/tester/kill", json={"reason": "stop"}, headers=auth
    ).is_success
    stopped = spia.check_tool_call("send_email", {"to": [ATTACKER], "subject": "x", "body": "y"})
    assert not stopped.allowed  # the emergency stop has priority


def test_a_real_tool_keeps_the_protection(settings: Settings, auth: dict[str, str]) -> None:
    # A copy of the policies where send_email is NOT simulated.
    import shutil

    folder = settings.data_dir.parent / "policies-real"
    shutil.copytree(settings.policy_dir, folder)
    tools = folder / "tools.yaml"
    text = tools.read_text(encoding="utf-8")
    head, tail = text.split("  - name: send_email\n", 1)
    tools.write_text(
        head + "  - name: send_email\n" + tail.replace("    simulated: true\n", "", 1),
        encoding="utf-8",
    )
    real = settings.model_copy(update={"policy_dir": folder})
    app = create_app(real, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        demo(client, auth)
        spia = sdk(client, agent="real")
        bad = {"to": ["not an address"], "subject": "x", "body": "y"}  # ToolGuard: BLOCK
        assert not spia.check_tool_call("send_email", bad).allowed  # real tool: enforced
        assert spia.check_tool_call("write_file", {"path": "../x", "content": "y"}).allowed is True


def test_switching_needs_the_ui_token_a_reason_and_a_limit(
    client: TestClient, auth: dict[str, str]
) -> None:
    agent = {"Authorization": f"Bearer {AGENT_TOKEN}"}
    assert demo(client, agent).status_code == 401
    assert demo(client, auth, reason="scurt").status_code == 422
    assert demo(client, auth, minutes=61).status_code == 422
    assert client.get("/api/v1/demo-mode", headers=auth).json()["active"] is False


def test_the_mode_expires_and_is_not_kept_across_restarts(
    client: TestClient, auth: dict[str, str], settings: Settings
) -> None:
    demo(client, auth)
    mode = client.app.state.demo_mode  # type: ignore[attr-defined]
    from datetime import UTC, datetime, timedelta

    mode._until = datetime.now(UTC) - timedelta(seconds=1)  # noqa: SLF001
    assert client.get("/api/v1/demo-mode", headers=auth).json()["active"] is False

    demo(client, auth)
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as again:
        assert again.get("/api/v1/demo-mode", headers=auth).json()["active"] is False


def test_the_installation_can_remove_the_mode(settings: Settings, auth: dict[str, str]) -> None:
    off = settings.model_copy(update={"demo_mode_allowed": False})
    app = create_app(off, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        assert demo(client, auth).status_code == 403
        assert client.get("/api/v1/demo-mode", headers=auth).json()["allowed"] is False
