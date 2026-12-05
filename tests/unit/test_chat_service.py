"""Interruption: when the UI stops an answer, the partial text is kept as 'interrupted'."""

from __future__ import annotations

from pathlib import Path

from spia_app.config import Settings
from spia_app.services.chat import ChatService
from spia_app.storage.chat_repo import ChatRepository
from spia_app.storage.db import make_engine, migrate
from tests.conftest import make_ollama, ollama_handler


async def test_closing_the_stream_marks_answer_interrupted(tmp_path: Path) -> None:
    engine = make_engine(f"sqlite:///{(tmp_path / 's.sqlite').as_posix()}")
    migrate(engine)
    repo = ChatRepository(engine)
    service = ChatService(repo, make_ollama(ollama_handler), Settings(data_dir=tmp_path))
    conv = repo.create_conversation("qwen3:0.6b")

    stream = service.answer(conv, "salut")
    received = [await anext(stream) for _ in range(3)]  # user_message, assistant, first token
    assert received[-1].startswith("event: token")
    await stream.aclose()  # what Starlette does when the client disconnects

    reply = repo.messages(conv.id)[-1]
    assert reply.role == "assistant"
    assert reply.status == "interrupted"
    assert reply.content == "Bună"
    assert not service.is_busy(conv.id)  # lock released
