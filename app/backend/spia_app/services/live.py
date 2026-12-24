"""What the interface follows all the time, in one stream (``GET /events``).

Without it, four parts of the window each asked their own question every few seconds, on every
screen. The stream sends the state once, then only what changed:

    protection  ProtectionStatus       demo       DemoStatus
    approvals   {items: ToolCallView[]}  providers  {items: ProviderStatus[]}
    log         {seq: int}  the newest audit event: runs, tool calls or settings changed,
                            so a screen that shows them asks again (its filters stay with it)

Every change of a tool call is in the log after it is made (RF21), so the approval queue is
read again only when the log has grown. A comment line is sent when nothing else was for
``HEARTBEAT_S``: a client that hears nothing for longer knows that the state is unknown.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncGenerator

from spia_app.adapters.ollama import OllamaClient, ProviderStatus
from spia_app.services.agents import AgentService
from spia_app.services.demo_mode import DemoMode
from spia_app.services.sse import sse
from spia_app.services.status import ProtectionMonitor
from spia_app.storage.audit_repo import AuditLog

TICK_S = 1.0
HEARTBEAT_S = 3.0
PROVIDERS_EVERY_S = 5.0
HEARTBEAT = ": \n\n"


class LiveFeed:
    def __init__(
        self,
        monitor: ProtectionMonitor,
        demo: DemoMode,
        agents: AgentService,
        audit: AuditLog,
        ollama: OllamaClient,
    ) -> None:
        self._monitor = monitor
        self._demo = demo
        self._agents = agents
        self._audit = audit
        self._ollama = ollama

    def _state(self, seen: int | None) -> tuple[int, list[tuple[str, str]]]:
        """The newest event, and a frame for everything that may have changed since ``seen``."""
        frames = [
            ("protection", sse("protection", self._monitor.status())),
            ("demo", sse("demo", self._demo.status())),
        ]
        newest = self._audit.last_seq()  # first: what is written meanwhile is read next time
        if newest != seen:
            calls = self._agents.repo.calls(state="pending")
            items: list[object] = [c.model_dump(mode="json") for c in calls]
            frames.append(("approvals", sse("approvals", {"items": items})))
            frames.append(("log", sse("log", {"seq": newest})))
        return newest, frames

    async def frames(self) -> AsyncGenerator[str, None]:
        sent: dict[str, str] = {}
        seen: int | None = None
        last_sent = asked = time.monotonic()
        # On its own: a stopped Ollama takes seconds to say so, and the rest must not wait.
        asking: asyncio.Task[ProviderStatus] | None = asyncio.create_task(self._ollama.status())
        try:
            while True:
                seen, frames = await asyncio.to_thread(self._state, seen)
                now = time.monotonic()
                if asking is not None and asking.done():
                    items: list[object] = [asking.result().model_dump(mode="json")]
                    frames.append(("providers", sse("providers", {"items": items})))
                    asking = None
                elif asking is None and now - asked >= PROVIDERS_EVERY_S:
                    asking, asked = asyncio.create_task(self._ollama.status()), now
                for name, frame in frames:
                    if sent.get(name) != frame:
                        sent[name], last_sent = frame, now
                        yield frame
                if now - last_sent >= HEARTBEAT_S:
                    last_sent = now
                    yield HEARTBEAT
                await asyncio.sleep(TICK_S)
        finally:
            if asking is not None:
                asking.cancel()
