"""Interruption: when the UI stops an answer, the partial text is kept as 'interrupted'."""

from __future__ import annotations

from pathlib import Path

from spia_app.config import Settings
from spia_app.services.chat import ChatService
from spia_app.storage.attachments_repo import AttachmentRepository
from spia_app.storage.audit_repo import AuditLog
from spia_app.storage.chat_repo import ChatRepository
from spia_app.storage.db import make_engine, migrate
from spia_app.storage.runs_repo import RunRepository
from spia_core.masking import Masker
from spia_core.pipeline import Pipeline
from spia_core.policy import load_policy
from tests.conftest import CHAT_REPLY, make_ollama, ollama_handler


async def test_closing_the_stream_marks_answer_interrupted(tmp_path: Path) -> None:
    engine = make_engine(f"sqlite:///{(tmp_path / 's.sqlite').as_posix()}")
    migrate(engine)
    repo = ChatRepository(engine)
    settings = Settings(data_dir=tmp_path)
    pipeline = Pipeline(load_policy(settings.policy_file))
    masker = Masker(b"k" * 32)
    service = ChatService(
        repo,
        make_ollama(ollama_handler),
        settings,
        lambda: pipeline,
        RunRepository(engine, masker),
        AuditLog(engine, masker),
        AttachmentRepository(engine),
    )
    conv = repo.create_conversation("qwen3:0.6b")

    stream = service.answer(conv, "salut")
    # user_message, analysis, assistant, first token
    received = [await anext(stream) for _ in range(4)]
    assert received[-1].startswith("event: token")
    await stream.aclose()  # what Starlette does when the client disconnects

    reply = repo.messages(conv.id)[-1]
    assert reply.role == "assistant"
    assert reply.status == "interrupted"
    # The held-back text (S5) is kept as generated, even if it was not shown yet.
    assert reply.content == "".join(CHAT_REPLY)
    assert not service.is_busy(conv.id)  # lock released
