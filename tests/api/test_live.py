"""GET /events: one stream instead of the periodic questions of every screen (stage 15)."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncGenerator, Iterator
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from spia_app.services import live as live_service
from spia_app.services.live import HEARTBEAT, LiveFeed
from spia_core.contracts import Source
from tests.api.test_nonfunctional import AGENT_TOKEN, live  # noqa: F401 - the real server
from tests.conftest import TOKEN, make_ollama, ollama_handler

Frames = AsyncGenerator[str, None]


@pytest.fixture
def feed(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> Iterator[LiveFeed]:
    monkeypatch.setattr(live_service, "TICK_S", 0.02)
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    with TestClient(app, base_url="http://127.0.0.1"):
        # The model is missing in tests: wait until the loader says so, then nothing changes.
        until = time.monotonic() + 5
        while app.state.classifier.state == "loading" and time.monotonic() < until:
            time.sleep(0.01)
        yield app.state.live


async def until(frames: Frames, name: str, seconds: float = 5.0) -> tuple[Any, list[str]]:
    """The next ``name`` event, and the names of what came before it."""
    before: list[str] = []
    async with asyncio.timeout(seconds):
        async for frame in frames:
            if frame == HEARTBEAT:
                before.append("heartbeat")
                continue
            head, data = frame.strip().split("\n")
            if head == f"event: {name}":
                return json.loads(data.removeprefix("data: ")), before
            before.append(head.removeprefix("event: "))
    raise AssertionError(f"no {name} event")


async def test_the_whole_state_comes_first(feed: LiveFeed) -> None:
    frames = feed.frames()
    got: dict[str, Any] = {}
    for name in ("protection", "demo", "approvals", "log", "providers"):
        got[name], _ = await until(frames, name)
    await frames.aclose()
    assert got["protection"] == feed._monitor.status().model_dump(mode="json")
    assert got["demo"]["active"] is False
    assert got["approvals"] == {"items": []}
    assert got["log"] == {"seq": feed._audit.last_seq()}
    assert [p["state"] for p in got["providers"]["items"]] == ["online"]


async def test_only_what_changed_is_sent_again(feed: LiveFeed) -> None:
    frames = feed.frames()
    await until(frames, "providers")
    await asyncio.to_thread(feed._monitor.set_chat, False)
    status, before = await until(frames, "protection")
    assert status["level"] == "chat_unprotected" and before == []
    # The switch is in the log too; the approval queue is the same, so it is not sent.
    log, before = await until(frames, "log")
    assert log["seq"] == feed._audit.last_seq() and before == []
    await frames.aclose()


async def test_a_waiting_tool_call_arrives_and_leaves(feed: LiveFeed) -> None:
    agents = feed._agents
    frames = feed.frames()
    await until(frames, "providers")
    web = await agents.ingest("a1", "Some web page text.", Source.WEB, None)
    email = {"to": ["ana@example.com"], "subject": "x", "body": "y"}
    call = await agents.tool_call("a1", "send_email", email, [web.content_id or ""])
    assert call.state == "pending"
    queue, _ = await until(frames, "approvals")
    assert [c["id"] for c in queue["items"]] == [call.id]
    await asyncio.to_thread(agents.decide, call.id, False, None)
    queue, _ = await until(frames, "approvals")
    assert queue["items"] == []
    await frames.aclose()


async def test_silence_is_broken_by_a_heartbeat(
    feed: LiveFeed, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(live_service, "HEARTBEAT_S", 0.05)
    frames = feed.frames()
    await until(frames, "providers")
    async with asyncio.timeout(5):
        assert await anext(frames) == HEARTBEAT
    await frames.aclose()


async def test_a_slow_provider_does_not_hold_up_the_rest(
    feed: LiveFeed, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def never() -> None:
        await asyncio.sleep(60)

    monkeypatch.setattr(feed._ollama, "status", never)
    frames = feed.frames()
    await until(frames, "log", seconds=2)
    await frames.aclose()


def test_the_stream_over_http(live: str) -> None:  # noqa: F811
    url = f"{live}/api/v1/events"
    assert httpx.get(url).status_code == 401
    assert httpx.get(url, headers={"Authorization": f"Bearer {AGENT_TOKEN}"}).status_code == 401
    with httpx.stream("GET", url, headers={"Authorization": f"Bearer {TOKEN}"}) as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        lines = response.iter_lines()
        assert next(lines) == "event: protection"
    # The page is gone: the service still answers.
    assert httpx.get(f"{live}/api/v1/health").status_code == 200
