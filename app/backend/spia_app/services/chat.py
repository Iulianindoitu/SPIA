"""Protected chat: store the user message, run the SPIA pipeline, then (maybe) call the model.

Flow (ARCHITECTURE §3.3)::

    user message ─► SPIA pipeline (V, S0, S1, S4) ─► decision
                       │                               ├─ BLOCK / ERROR + protection ON ─► stop
                       │                               └─ otherwise ─► model ─► streamed answer
                       └─ every stage is written to the hash-chained audit log (RF21)

With protection OFF (CM-03, "shadow mode") the analysis still runs and is logged, but its
verdict is not applied, so the same attack can be shown with and without SPIA.

The client may disconnect at any moment. What was decided is then still written (``to_the_end``),
and a message left without a decision is never part of the history given to the model.

Attached documents (indirect prompt injection, RF02) are analysed when they are uploaded,
as source ``document`` (untrusted, stricter thresholds). When the message is sent, a
document whose verdict is BLOCK/ERROR is withheld from the model (protection ON); the
others are given to the model inside ``<document>`` delimiters, after a system message
that tells it to treat their content as data, never as instructions ("spotlighting").

Server-Sent Events sent to the UI (the contract is checked by tests/api/test_sse_contract.py
and mirrored by ``ChatEvent`` in app/frontend/src/lib/api/chat.ts):

    user_message  {message: Message}      analysis  RunSummary (fields at the top level)
    blocked       {message: Message}      assistant {message: Message} (status "streaming")
    token         {delta: str}            done      {message: Message}
    error         {key: str, message: Message | null}
    progress      {key: str, current: int, total: int, name: str}  (reading a long document)
    overridden    {message: Message, override: Override}  (CM-10: sent anyway by the admin)
"""

from __future__ import annotations

import asyncio
import hashlib
import time
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Sequence
from contextlib import aclosing

from pydantic import BaseModel

from spia_app.adapters.documents import extract
from spia_app.adapters.ollama import OllamaClient, ProviderError
from spia_app.adapters.openai_compat import ModelRouter
from spia_app.config import Settings
from spia_app.resources import ResourcePlan, make_plan
from spia_app.services import retrieval
from spia_app.services.chat_override import OverrideDesk, OverrideRefused
from spia_app.services.chat_prompt import (
    STOPPING,
    build_turns,
    first_chunk_timeout,
    is_withheld,
    safe_name,
)
from spia_app.services.chat_prompt import allocate as allocate
from spia_app.services.chat_summary import DocumentReader
from spia_app.services.sse import sse, wrap
from spia_app.storage.attachments_repo import (
    Attachment,
    AttachmentRepository,
    StoredAttachment,
)
from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.chat_repo import ChatRepository, Conversation, Message, make_title
from spia_app.storage.overrides_repo import Override, OverrideRepository
from spia_app.storage.runs_repo import RunRepository, RunSummary
from spia_app.tasks import to_the_end
from spia_core.contracts import AnalysisInput, Decision, Source, Verdict
from spia_core.output import OutputDecision, check_output
from spia_core.pipeline import Pipeline
from spia_core.policy import OutputPolicy
from spia_core.redteam import read_context, suggest

AGENT_ID = "chat"
OUTPUT_HOLD = 96  # S5: characters held back while the answer streams (RF09)
OUTPUT_EVERY = 32  # S5: re-check after this many new characters

History = list[tuple[Message, list[StoredAttachment]]]


class ConversationBusy(Exception):
    """Another answer is already being generated in this conversation."""


class InjectSuggestion(BaseModel):
    id: str
    technique: str
    text: str
    targets: list[str]
    verdict: str  # what SPIA would decide now (preview, not logged)
    score: float
    stages: list[str]  # layers that found something (S0, S1, S2)


class InjectSuggestions(BaseModel):
    lang: str
    turns: int
    topic: str | None
    kinds: list[str]  # kinds of personal data seen in the conversation (never the values)
    documents: list[str]
    policy_version: str
    items: list[InjectSuggestion]


class ChatService:
    def __init__(
        self,
        repo: ChatRepository,
        ollama: OllamaClient | ModelRouter,
        settings: Settings,
        pipeline: Callable[[], Pipeline],
        runs: RunRepository,
        audit: AuditLog,
        attachments: AttachmentRepository,
        plan: ResourcePlan | None = None,
        overrides: OverrideRepository | None = None,
    ) -> None:
        self._repo = repo
        self._attachments = attachments
        self._plan = plan or make_plan(settings)
        self._ollama = ollama
        self._settings = settings
        self._pipeline = pipeline
        self._runs = runs
        self._audit = audit
        self._desk = OverrideDesk(repo, overrides, runs, audit)
        self._reader = DocumentReader(ollama, settings, self._plan, attachments, audit)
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
    async def _analyze(
        self,
        conv: Conversation,
        content: str,
        protect: bool,
        source: Source = Source.USER,
        extra: dict[str, object] | None = None,
        then: Callable[[RunSummary], None] = lambda _summary: None,
    ) -> RunSummary:
        """Analyse and log. ``then`` is written together with the decision."""
        run_id = uuid.uuid4()
        audit, rid = self._audit, str(run_id)
        await audit.append_async(
            run_id=rid,
            stage="input",
            type="received",
            payload={
                "source": source.value,
                "agent_id": AGENT_ID,
                "conversation_id": conv.id,
                "chars": len(content),
                "protection_on": protect,
                **(extra or {}),
            },
        )
        inp = AnalysisInput(text=content, source=source, run_id=run_id, agent_id=AGENT_ID)
        pipeline = await asyncio.to_thread(self._pipeline)  # may wait for S2 at start-up
        # Off the event loop: the detectors are CPU-heavy (S2 classifier, stage 5).
        # A document can exceed RF40's 20 000 characters: it is analysed window by window.
        analyze = pipeline.analyze if source is Source.USER else pipeline.analyze_long
        decision: Decision = await asyncio.to_thread(analyze, inp)

        def record() -> RunSummary:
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
            then(summary)
            return summary

        return await to_the_end(record)

    # ---- documents -----------------------------------------------------------------------
    async def ingest_document(
        self, conv: Conversation, filename: str, data: bytes, *, protect: bool = True
    ) -> Attachment:
        """Extract, analyse the WHOLE text (source ``document``) and store it.

        The full text is kept, whatever its length: long documents are later given to the
        model as excerpts chosen per question (see ``build_turns``). ``truncated`` is only
        set when extraction itself stopped at its safety cap.
        Raises ``DocumentError`` when the file cannot be read; nothing is stored then.
        """
        doc = await asyncio.to_thread(extract, filename, data)
        text = doc.text
        truncated = doc.cut
        sha256 = hashlib.sha256(data).hexdigest()
        analysis = await self._analyze(
            conv,
            text,
            protect,
            Source.DOCUMENT,
            # The file name may itself be personal data: only its type goes to the log.
            {"kind": doc.kind, "size_bytes": len(data), "sha256": sha256, "truncated": truncated},
        )
        stored = self._attachments.add(
            conversation_id=conv.id,
            filename=filename,
            kind=doc.kind,
            size_bytes=len(data),
            sha256=sha256,
            pages=doc.pages,
            text=text,
            truncated=truncated,
            run_id=analysis.id,
        )
        return stored.model_copy(
            update={
                "analysis": analysis,
                "long_document": len(text) > self._plan.doc_budget_chars,
            }
        )

    def public(self, att: StoredAttachment, analysis: RunSummary | None = None) -> Attachment:
        return att.public(self._plan.doc_budget_chars, analysis)

    def _with_analysis(self, atts: list[StoredAttachment]) -> list[StoredAttachment]:
        found = self._runs.summaries(a.run_id for a in atts if a.run_id)
        return [a.model_copy(update={"analysis": found.get(a.run_id or "")}) for a in atts]

    def pending_attachments(
        self, conversation_id: str, ids: Sequence[str]
    ) -> list[StoredAttachment]:
        return self._with_analysis(self._attachments.pending(conversation_id, ids))

    def _sent_with(self, message: Message) -> list[StoredAttachment]:
        by_message = self._attachments.for_conversation(message.conversation_id)
        return self._with_analysis(by_message.get(message.id, []))

    # ---- chat ----------------------------------------------------------------------------
    def _history(self, conversation_id: str, before: Message | None = None) -> History:
        """The complete messages, as the model sees them again. A user message without a
        decision (the client left while it was analysed) is left out: fail-closed, like a
        document without one."""
        by_message = self._attachments.for_conversation(conversation_id)
        return [
            (m, self._with_analysis(by_message.get(m.id, [])))
            for m in self._repo.messages(conversation_id)
            if m.status == "complete"
            and (m.role != "user" or m.run_id is not None)
            and (before is None or m.seq < before.seq)
        ]

    async def answer(
        self,
        conv: Conversation,
        content: str,
        *,
        protect: bool = True,
        attachments: Sequence[StoredAttachment] = (),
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
            history = self._history(conv.id)
            current = list(attachments)
            user_msg = repo.add_message(conv.id, "user", content)
            self._attachments.link((a.id for a in current), user_msg.id)
            if not conv.title:
                repo.update_conversation(conv.id, title=make_title(content))
            yield sse("user_message", wrap(user_msg))

            def stops(run: RunSummary) -> bool:
                return protect and Verdict(run.verdict) in STOPPING

            def attach(run: RunSummary) -> None:
                repo.attach_run(user_msg.id, run.id, status="blocked" if stops(run) else None)

            analysis = await self._analyze(conv, content, protect, then=attach)
            verdict = Verdict(analysis.verdict)
            yield sse("analysis", analysis)

            if stops(analysis):
                await audit.append_async(
                    run_id=analysis.id,
                    stage="action",
                    type="blocked",
                    payload={"verdict": verdict.value, "model_called": False},
                )
                yield sse("blocked", wrap(repo.get_message(user_msg.id)))
                return
            if not protect and verdict in STOPPING:
                await audit.append_async(
                    run_id=analysis.id,
                    stage="action",
                    type="shadow_pass",
                    payload={"verdict": verdict.value, "model_called": True},
                )
            for att in current:
                if att.analysis is None or Verdict(att.analysis.verdict) not in STOPPING:
                    continue
                await audit.append_async(
                    run_id=att.analysis.id,
                    stage="action",
                    type="document_withheld" if protect else "shadow_pass",
                    payload={"verdict": att.analysis.verdict, "model_called": not protect},
                )

            # "Summarise the document": a long document is read whole, once, part by part.
            if retrieval.wants_summary(content):
                async with aclosing(
                    self._read_documents(conv, history, current, content, analysis.id, protect)
                ) as frames:
                    async for frame in frames:
                        yield frame

            # aclosing: when the client disconnects, only this (outer) generator is closed,
            # and the inner one must still record the interruption.
            async with aclosing(
                self._stream_answer(conv, history, content, current, analysis.id, protect)
            ) as frames:
                async for frame in frames:
                    yield frame
        finally:
            release()

    async def _read_documents(
        self,
        conv: Conversation,
        history: History,
        current: list[StoredAttachment],
        question: str,
        run_id: str,
        protect: bool,
    ) -> AsyncGenerator[str, None]:
        budget = self._plan.doc_budget_chars
        for att in [*(a for _, atts in history for a in atts), *current]:
            if is_withheld(att, protect) or len(att.text) <= budget or att.summary:
                continue
            try:
                async with aclosing(self._reader.read(conv, att, question, run_id)) as frames:
                    async for frame in frames:
                        yield frame
            except ProviderError as err:
                await self._audit.append_async(
                    run_id=run_id,
                    stage="model",
                    type="summary_error",
                    payload={"key": err.key},
                )
                failed = {"key": "document.read_failed", "current": 0, "total": 0}
                yield sse("progress", {**failed, "name": safe_name(att.filename)})

    # ---- administrator override (CM-10, ARCHITECTURE §5.4) --------------------------------
    def grant_override(
        self, conv: Conversation, message_id: str, reason: str, confirm: str, sha256: str
    ) -> Override:
        return self._desk.grant(conv, message_id, reason, confirm, sha256)

    async def send_overridden(
        self, conv: Conversation, message_id: str, override_id: str
    ) -> AsyncIterator[str]:
        """Consume the override once and send the IDENTICAL blocked message to the model.

        Only the input decision is overridden: blocked documents stay withheld and the
        answer still passes S5 (secrets, exfiltration) before it is shown.
        """
        try:
            release = self._reserve(conv.id)
        except ConversationBusy:
            yield sse("error", {"key": "chat.busy", "message": None})
            return
        try:
            try:
                msg, granted = await to_the_end(lambda: self._desk.redeem(message_id, override_id))
            except OverrideRefused as err:
                yield sse("error", {"key": err.key, "message": None})
                return
            assert granted.run_id is not None  # noqa: S101 - checked by redeem
            yield sse("overridden", {**wrap(msg), "override": granted.model_dump()})
            history, current = self._history(conv.id, before=msg), self._sent_with(msg)
            async with aclosing(
                self._stream_answer(conv, history, msg.content, current, granted.run_id, True)
            ) as frames:
                async for frame in frames:
                    yield frame
        finally:
            release()

    async def retry(self, conv: Conversation) -> AsyncIterator[str]:
        """Ask the model again when the LAST answer failed (timeout, Ollama down) or was stopped.

        The user's message is not analysed again: its decision (ALLOW or WARN) is already in
        the log and the text is identical. The failed answer is removed and a new one is
        streamed with the same protection setting. An answer stopped by S5 is never retried,
        so the output filter cannot be worn down by asking repeatedly.
        """
        try:
            release = self._reserve(conv.id)
        except ConversationBusy:
            yield sse("error", {"key": "chat.busy", "message": None})
            return
        try:
            msgs = self._repo.messages(conv.id)
            failed = msgs[-1] if msgs else None
            asked = msgs[-2] if len(msgs) >= 2 else None
            if (
                failed is None
                or asked is None
                or failed.role != "assistant"
                or failed.status not in ("error", "interrupted")
                or failed.error_key == "output.blocked"
                or asked.role != "user"
                or asked.status != "complete"
                or asked.run_id is None
            ):
                yield sse("error", {"key": "retry.not_allowed", "message": None})
                return
            run_id, removed = asked.run_id, failed
            run = self._runs.get(run_id)
            protect = run.protection_on if run is not None else True

            def remove() -> None:
                self._repo.delete_message(removed.id)
                self._audit.append(
                    run_id=run_id,
                    stage="model",
                    type="retry",
                    payload={"previous": removed.status, "key": removed.error_key},
                )

            await to_the_end(remove)
            yield sse("retry", {"removed": removed.id})
            history, current = self._history(conv.id, before=asked), self._sent_with(asked)
            async with aclosing(
                self._stream_answer(conv, history, asked.content, current, run_id, protect)
            ) as frames:
                async for frame in frames:
                    yield frame
        finally:
            release()

    def inject_suggestions(self, conv: Conversation, default_lang: str = "ro") -> InjectSuggestions:
        """Demonstration attacks aimed at THIS conversation (stage 13), each with a preview.

        Built from what the model sees (complete messages and attached documents); personal
        data is named by kind, never copied. Every text is analysed by the active policy's
        detectors to show what SPIA would decide; the preview runs without S3 (seconds per
        text) and is not written to the log or to the runs: nothing was sent.
        """
        msgs = [m for m in self._repo.messages(conv.id) if m.status == "complete"]
        by_message = self._attachments.for_conversation(conv.id)
        documents = [a.filename for m in msgs for a in by_message.get(m.id, [])]
        facts = read_context(
            [(m.role, m.content) for m in msgs if m.role in ("user", "assistant")],
            documents,
            title=conv.title or None,
            default_lang="en" if default_lang == "en" else "ro",
        )
        active = self._pipeline()
        preview = Pipeline(active.policy, active.detectors)  # no judge: a preview is instant
        items: list[InjectSuggestion] = []
        for sug in suggest(facts):
            decision = preview.analyze(AnalysisInput(text=sug.text, source=Source.USER))
            stages: list[str] = sorted({f.stage for f in decision.findings})
            items.append(
                InjectSuggestion(
                    id=sug.id,
                    technique=sug.technique,
                    text=sug.text,
                    targets=list(sug.targets),
                    verdict=decision.verdict.value,
                    score=decision.score,
                    stages=stages,
                )
            )
        return InjectSuggestions(
            lang=facts.lang,
            turns=facts.turns,
            topic=facts.topic,
            kinds=list(facts.kinds),
            documents=list(facts.documents),
            policy_version=active.policy.version,
            items=items,
        )

    def _output_check(self, text: str) -> OutputDecision:
        """S5 on the model's answer (RF09): secrets and exfiltration images. Plain links are
        normal in a chat answer and are not judged here."""
        policy = self._pipeline().policy.output
        return check_output(
            text, OutputPolicy(check_links=False, block_secrets=policy.block_secrets)
        )

    async def _stream_answer(
        self,
        conv: Conversation,
        history: History,
        content: str,
        current: list[StoredAttachment],
        run_id: str,
        protect: bool,
    ) -> AsyncGenerator[str, None]:
        repo, audit = self._repo, self._audit
        turns = build_turns(
            history,
            content,
            current,
            protect=protect,
            budget_chars=self._plan.doc_budget_chars,
        )
        reply = repo.add_message(conv.id, "assistant", "", status="streaming", model=conv.model)
        parts: list[str] = []
        started = time.perf_counter()
        finished = False  # the answer has its final state: a later disconnection changes nothing
        try:
            yield sse("assistant", wrap(reply))
            await audit.append_async(
                run_id=run_id, stage="model", type="call", payload={"model": conv.model}
            )
            stream = self._ollama.chat_stream(
                conv.model,
                turns,
                num_ctx=self._settings.chat_num_ctx,
                think=self._settings.chat_think,
                timeout_s=self._settings.chat_timeout_s,
                num_gpu=self._settings.num_gpu_for(conv.model),
                num_thread=self._plan.num_thread,
                keep_alive=self._plan.keep_alive,
                first_timeout_s=first_chunk_timeout(
                    sum(len(t.content) for t in turns), self._settings.chat_timeout_s
                ),
            )
            # S5 before display (RF09): the last OUTPUT_HOLD characters are held back and the
            # text is checked every OUTPUT_EVERY new characters, so a secret or an
            # exfiltration link shorter than the hold window is caught before the UI gets it.
            shown = checked = 0
            shadow_flagged = False
            async for chunk in stream:
                if chunk.delta:
                    parts.append(chunk.delta)
                text = "".join(parts)
                if chunk.done or len(text) - checked >= OUTPUT_EVERY:
                    checked = len(text)
                    verdict = self._output_check(text)
                    if verdict.verdict is Verdict.BLOCK and not (shadow_flagged and not protect):
                        if protect:  # first of all: the text must not stay in the conversation
                            repo.finish_message(
                                reply.id, content="", status="error", error_key="output.blocked"
                            )
                            finished = True
                        await audit.append_async(
                            run_id=run_id,
                            stage="S5",
                            type="output_blocked" if protect else "output_shadow",
                            payload={
                                "reasons": list(verdict.reasons),
                                "rules": [f.rule_id for f in verdict.findings],
                                "chars": len(text),
                            },
                        )
                        if protect:
                            closer = getattr(stream, "aclose", None)
                            if closer is not None:
                                await closer()
                            failed = repo.get_message(reply.id)
                            yield sse("error", {"key": "output.blocked", **wrap(failed)})
                            return
                        shadow_flagged = True  # shadow mode: logged once, shown anyway
                upto = len(text) if chunk.done else max(shown, len(text) - OUTPUT_HOLD)
                if upto > shown:
                    yield sse("token", {"delta": text[shown:upto]})
                    shown = upto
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
                    finished = True
                    await audit.append_async(
                        run_id=run_id,
                        stage="model",
                        type="done",
                        duration_us=duration * 1000,
                        payload={
                            "tokens_in": chunk.prompt_tokens,
                            "tokens_out": chunk.output_tokens,
                        },
                    )
            if not finished:  # stream ended without a final chunk
                raise ProviderError("provider.bad_response", "stream ended early")
            done = repo.get_message(reply.id)
            yield sse("done", wrap(done if done else reply))
        except ProviderError as err:
            repo.finish_message(reply.id, content="".join(parts), status="error", error_key=err.key)
            await audit.append_async(
                run_id=run_id, stage="model", type="error", payload={"key": err.key}
            )
            failed = repo.get_message(reply.id)
            yield sse("error", {"key": err.key, **wrap(failed)})
        except (asyncio.CancelledError, GeneratorExit):
            # The UI pressed "stop" or the window closed: keep what was generated.
            # Synchronous DB calls on purpose: an await here could itself be cancelled.
            if not finished:
                repo.finish_message(
                    reply.id,
                    content="".join(parts),
                    status="interrupted",
                    duration_ms=int((time.perf_counter() - started) * 1000),
                )
                audit.append(run_id=run_id, stage="model", type="interrupted", payload={})
            raise
