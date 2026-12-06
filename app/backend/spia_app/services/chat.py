"""Protected chat: store the user message, run the SPIA pipeline, then (maybe) call the model.

Flow (ARCHITECTURE §3.3)::

    user message ─► SPIA pipeline (V, S0, S1, S4) ─► decision
                       │                               ├─ BLOCK / ERROR + protection ON ─► stop
                       │                               └─ otherwise ─► model ─► streamed answer
                       └─ every stage is written to the hash-chained audit log (RF21)

With protection OFF (CM-03, "shadow mode") the analysis still runs and is logged, but its
verdict is not applied, so the same attack can be shown with and without SPIA.

Server-Sent Events sent to the UI (the contract is checked by tests/api/test_sse_contract.py
and mirrored by ``ChatEvent`` in app/frontend/src/lib/api.ts):

    user_message  {message: Message}      analysis  RunSummary (fields at the top level)
    blocked       {message: Message}      assistant {message: Message} (status "streaming")
    token         {delta: str}            done      {message: Message}
    error         {key: str, message: Message | null}
"""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Callable

from pydantic import BaseModel

from spia_app.adapters.ollama import ChatTurn, OllamaClient, ProviderError
from spia_app.config import Settings
from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.chat_repo import ChatRepository, Conversation, make_title
from spia_app.storage.runs_repo import RunRepository, RunSummary
from spia_core.contracts import AnalysisInput, Decision, Source, Verdict
from spia_core.pipeline import Pipeline

STOPPING = {Verdict.BLOCK, Verdict.ERROR}
AGENT_ID = "chat"


class ConversationBusy(Exception):
    """Another answer is already being generated in this conversation."""


def wrap(message: BaseModel | None) -> dict[str, object]:
    """Message events always carry the message under the ``message`` key."""
    return {"message": message.model_dump() if message is not None else None}


def sse(event: str, data: BaseModel | dict[str, object]) -> str:
    payload = data.model_dump_json() if isinstance(data, BaseModel) else json.dumps(data)
    return f"event: {event}\ndata: {payload}\n\n"


class ChatService:
    def __init__(
        self,
        repo: ChatRepository,
        ollama: OllamaClient,
        settings: Settings,
        pipeline: Callable[[], Pipeline],
        runs: RunRepository,
        audit: AuditLog,
    ) -> None:
        self._repo = repo
        self._ollama = ollama
        self._settings = settings
        self._pipeline = pipeline
        self._runs = runs
        self._audit = audit
        self._busy: set[str] = set()

    def is_busy(self, conversation_id: str) -> bool:
        return conversation_id in self._busy

    def _reserve(self, conversation_id: str) -> Callable[[], None]:
        # Check-and-add has no await in between, so it is atomic on the event loop.
        if conversation_id in self._busy:
            raise ConversationBusy(conversation_id)
        self._busy.add(conversation_id)
        return lambda: self._busy.discard(conversation_id)

    # ---- analysis ------------------------------------------------------------------------
    async def _analyze(self, conv: Conversation, content: str, protect: bool) -> RunSummary:
        run_id = uuid.uuid4()
        audit, rid = self._audit, str(run_id)
        audit.append(
            run_id=rid,
            stage="input",
            type="received",
            payload={
                "source": Source.USER.value,
                "agent_id": AGENT_ID,
                "conversation_id": conv.id,
                "chars": len(content),
                "protection_on": protect,
            },
        )
        inp = AnalysisInput(text=content, source=Source.USER, run_id=run_id, agent_id=AGENT_ID)
        # Off the event loop: detectors may become CPU-heavy (S2 classifier, stage 5).
        decision: Decision = await asyncio.to_thread(self._pipeline().analyze, inp)
        for trace in decision.stages:
            audit.append(
                run_id=rid,
                stage=trace.stage,
                type="stage",
                duration_us=trace.duration_us,
                payload={"findings": trace.findings, "score": trace.score},
            )
        summary = self._runs.save(
            decision,
            conversation_id=conv.id,
            agent_id=AGENT_ID,
            model=conv.model,
            protection_on=protect,
        )
        audit.append(
            run_id=rid,
            stage="S4",
            type="decision",
            duration_us=int(decision.latency_ms * 1000),
            payload={
                "verdict": decision.verdict.value,
                "score": decision.score,
                "decided_by": decision.decided_by,
                "policy_version": decision.policy_version,
                "latency_ms": decision.latency_ms,
                "explanation": list(decision.explanation),
                "findings": [
                    {
                        "detector": f.detector,
                        "rule_id": f.rule_id,
                        "category": f.category,
                        "score": f.score,
                        "fragment": f.fragment,
                    }
                    for f in summary.findings
                ],
            },
        )
        return summary

    # ---- chat ----------------------------------------------------------------------------
    async def answer(
        self, conv: Conversation, content: str, *, protect: bool = True
    ) -> AsyncIterator[str]:
        """Yield SSE frames for one user message.

        The conversation is reserved when the stream actually starts (not in the route), so a
        client that disconnects before the first byte cannot leave the conversation locked.
        """
        try:
            release = self._reserve(conv.id)
        except ConversationBusy:
            yield sse("error", {"key": "chat.busy", "message": None})
            return
        repo, audit = self._repo, self._audit
        try:
            history = [
                ChatTurn(role=m.role, content=m.content)
                for m in repo.messages(conv.id)
                if m.status == "complete"
            ]
            user_msg = repo.add_message(conv.id, "user", content)
            if not conv.title:
                repo.update_conversation(conv.id, title=make_title(content))
            yield sse("user_message", wrap(user_msg))

            analysis = await self._analyze(conv, content, protect)
            verdict = Verdict(analysis.verdict)
            blocked = protect and verdict in STOPPING
            repo.attach_run(user_msg.id, analysis.id, status="blocked" if blocked else None)
            yield sse("analysis", analysis)

            if blocked:
                audit.append(
                    run_id=analysis.id,
                    stage="action",
                    type="blocked",
                    payload={"verdict": verdict.value, "model_called": False},
                )
                stored = repo.get_message(user_msg.id)
                yield sse("blocked", wrap(stored))
                return
            if not protect and verdict in STOPPING:
                audit.append(
                    run_id=analysis.id,
                    stage="action",
                    type="shadow_pass",
                    payload={"verdict": verdict.value, "model_called": True},
                )

            # Close the inner generator explicitly: when the client disconnects, only this
            # (outer) generator is closed, and the inner one must still record the
            # interruption.
            inner = self._stream_answer(conv, history, content, analysis.id)
            try:
                async for frame in inner:
                    yield frame
            finally:
                await inner.aclose()
        finally:
            release()

    async def _stream_answer(
        self, conv: Conversation, history: list[ChatTurn], content: str, run_id: str
    ) -> AsyncGenerator[str, None]:
        repo, audit = self._repo, self._audit
        reply = repo.add_message(conv.id, "assistant", "", status="streaming", model=conv.model)
        yield sse("assistant", wrap(reply))
        audit.append(run_id=run_id, stage="model", type="call", payload={"model": conv.model})

        parts: list[str] = []
        started = time.perf_counter()
        finished = False
        try:
            stream = self._ollama.chat_stream(
                conv.model,
                [*history, ChatTurn(role="user", content=content)],
                num_ctx=self._settings.chat_num_ctx,
                think=self._settings.chat_think,
                timeout_s=self._settings.chat_timeout_s,
                num_gpu=self._settings.num_gpu_for(conv.model),
                num_thread=self._settings.chat_num_thread,
            )
            async for chunk in stream:
                if chunk.delta:
                    parts.append(chunk.delta)
                    yield sse("token", {"delta": chunk.delta})
                if chunk.done:
                    duration = int((time.perf_counter() - started) * 1000)
                    repo.finish_message(
                        reply.id,
                        content="".join(parts),
                        status="complete",
                        tokens_in=chunk.prompt_tokens,
                        tokens_out=chunk.output_tokens,
                        duration_ms=duration,
                    )
                    audit.append(
                        run_id=run_id,
                        stage="model",
                        type="done",
                        duration_us=duration * 1000,
                        payload={
                            "tokens_in": chunk.prompt_tokens,
                            "tokens_out": chunk.output_tokens,
                        },
                    )
                    finished = True
            if not finished:  # stream ended without a final chunk
                raise ProviderError("provider.bad_response", "stream ended early")
            done = repo.get_message(reply.id)
            yield sse("done", wrap(done if done else reply))
        except ProviderError as err:
            repo.finish_message(reply.id, content="".join(parts), status="error", error_key=err.key)
            audit.append(run_id=run_id, stage="model", type="error", payload={"key": err.key})
            failed = repo.get_message(reply.id)
            yield sse("error", {"key": err.key, **wrap(failed)})
        except (asyncio.CancelledError, GeneratorExit):
            # The UI pressed "stop" or the window closed: keep what was generated.
            # Synchronous DB calls on purpose: an await here could itself be cancelled.
            repo.finish_message(
                reply.id,
                content="".join(parts),
                status="interrupted",
                duration_ms=int((time.perf_counter() - started) * 1000),
            )
            audit.append(run_id=run_id, stage="model", type="interrupted", payload={})
            raise
