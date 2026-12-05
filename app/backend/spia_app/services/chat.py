"""Chat use case: store the user message, stream the model answer, persist the result.

Stage 2 has no protection yet. In stage 3 the SPIA pipeline is inserted between
``store user message`` and ``call the model`` (ARCHITECTURE §3.3).

The answer is streamed to the UI as Server-Sent Events:

    event: user_message   data: Message           (the stored user message)
    event: assistant      data: Message           (placeholder, status "streaming")
    event: token          data: {"delta": "..."}  (repeated)
    event: done           data: Message           (final, status "complete")
    event: error          data: {"key": "...", "message": Message}
"""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator, Callable

from pydantic import BaseModel

from spia_app.adapters.ollama import ChatTurn, OllamaClient, ProviderError
from spia_app.config import Settings
from spia_app.storage.chat_repo import ChatRepository, Conversation, make_title


class ConversationBusy(Exception):
    """Another answer is already being generated in this conversation."""


def sse(event: str, data: BaseModel | dict[str, object]) -> str:
    payload = data.model_dump_json() if isinstance(data, BaseModel) else json.dumps(data)
    return f"event: {event}\ndata: {payload}\n\n"


class ChatService:
    def __init__(self, repo: ChatRepository, ollama: OllamaClient, settings: Settings) -> None:
        self._repo = repo
        self._ollama = ollama
        self._settings = settings
        self._busy: set[str] = set()

    def is_busy(self, conversation_id: str) -> bool:
        return conversation_id in self._busy

    def _reserve(self, conversation_id: str) -> Callable[[], None]:
        # Check-and-add has no await in between, so it is atomic on the event loop.
        if conversation_id in self._busy:
            raise ConversationBusy(conversation_id)
        self._busy.add(conversation_id)
        return lambda: self._busy.discard(conversation_id)

    async def answer(self, conv: Conversation, content: str) -> AsyncIterator[str]:
        """Yield SSE frames for one user message.

        The conversation is reserved when the stream actually starts (not in the route), so a
        client that disconnects before the first byte cannot leave the conversation locked.
        """
        try:
            release = self._reserve(conv.id)
        except ConversationBusy:
            yield sse("error", {"key": "chat.busy", "message": None})
            return
        repo = self._repo
        try:
            history = [
                ChatTurn(role=m.role, content=m.content)
                for m in repo.messages(conv.id)
                if m.status == "complete"
            ]
            user_msg = repo.add_message(conv.id, "user", content)
            if not conv.title:
                repo.update_conversation(conv.id, title=make_title(content))
            yield sse("user_message", user_msg)

            reply = repo.add_message(conv.id, "assistant", "", status="streaming", model=conv.model)
            yield sse("assistant", reply)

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
                    num_gpu=self._settings.chat_num_gpu_by_model.get(conv.model),
                )
                async for chunk in stream:
                    if chunk.delta:
                        parts.append(chunk.delta)
                        yield sse("token", {"delta": chunk.delta})
                    if chunk.done:
                        repo.finish_message(
                            reply.id,
                            content="".join(parts),
                            status="complete",
                            tokens_in=chunk.prompt_tokens,
                            tokens_out=chunk.output_tokens,
                            duration_ms=int((time.perf_counter() - started) * 1000),
                        )
                        finished = True
                if not finished:  # stream ended without a final chunk
                    raise ProviderError("provider.bad_response", "stream ended early")
                done = next(m for m in repo.messages(conv.id) if m.id == reply.id)
                yield sse("done", done)
            except ProviderError as err:
                repo.finish_message(
                    reply.id, content="".join(parts), status="error", error_key=err.key
                )
                failed = next(m for m in repo.messages(conv.id) if m.id == reply.id)
                yield sse("error", {"key": err.key, "message": failed.model_dump()})
            except (asyncio.CancelledError, GeneratorExit):
                # The UI pressed "stop" or the window closed: keep what was generated.
                # Synchronous DB call on purpose: an await here could itself be cancelled.
                repo.finish_message(
                    reply.id,
                    content="".join(parts),
                    status="interrupted",
                    duration_ms=int((time.perf_counter() - started) * 1000),
                )
                raise
        finally:
            release()
