"""Chat routes (RF25): conversations, history and streamed answers (SSE)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints

from spia_app.security import UiAuth
from spia_app.services.chat import ChatService
from spia_app.storage.chat_repo import ChatRepository, Conversation, Message
from spia_app.storage.runs_repo import RunRepository, RunSummary

router = APIRouter(prefix="/chat", tags=["chat"])

# RF40: UTF-8 text, 1 - 20 000 characters (JSON bodies are UTF-8 by definition, RFC 8259).
MessageText = Annotated[str, StringConstraints(min_length=1, max_length=20_000)]
ModelName = Annotated[str, StringConstraints(min_length=1, max_length=200, strip_whitespace=True)]


class NewConversation(BaseModel):
    model: ModelName | None = None


class ConversationPatch(BaseModel):
    title: Annotated[str, StringConstraints(max_length=200, strip_whitespace=True)] | None = None
    model: ModelName | None = None


class MessageWithAnalysis(Message):
    analysis: RunSummary | None = None


class ConversationDetail(BaseModel):
    conversation: Conversation
    messages: list[MessageWithAnalysis]


class NewMessage(BaseModel):
    content: MessageText = Field(description="User message, 1 - 20 000 characters")
    protect: bool = Field(default=True, description="Protection ON; OFF = shadow mode (CM-03)")


def _repo(request: Request) -> ChatRepository:
    repo: ChatRepository = request.app.state.chat_repo
    return repo


def _service(request: Request) -> ChatService:
    service: ChatService = request.app.state.chat_service
    return service


def _get_or_404(repo: ChatRepository, conversation_id: str) -> Conversation:
    conv = repo.get_conversation(conversation_id)
    if conv is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="chat.not_found")
    return conv


@router.get("/conversations")
def list_conversations(request: Request, _: UiAuth) -> list[Conversation]:
    return _repo(request).list_conversations()


@router.post("/conversations", status_code=status.HTTP_201_CREATED)
def create_conversation(request: Request, body: NewConversation, _: UiAuth) -> Conversation:
    model = body.model or request.app.state.settings.chat_model
    return _repo(request).create_conversation(model=model)


@router.get("/conversations/{conversation_id}")
def get_conversation(request: Request, conversation_id: str, _: UiAuth) -> ConversationDetail:
    repo = _repo(request)
    conv = _get_or_404(repo, conversation_id)
    messages = repo.messages(conversation_id)
    runs: RunRepository = request.app.state.runs
    analyses = runs.summaries(m.run_id for m in messages if m.run_id)
    return ConversationDetail(
        conversation=conv,
        messages=[
            MessageWithAnalysis(**m.model_dump(), analysis=analyses.get(m.run_id or ""))
            for m in messages
        ],
    )


@router.patch("/conversations/{conversation_id}")
def patch_conversation(
    request: Request, conversation_id: str, body: ConversationPatch, _: UiAuth
) -> Conversation:
    repo = _repo(request)
    _get_or_404(repo, conversation_id)
    updated = repo.update_conversation(conversation_id, title=body.title, model=body.model)
    assert updated is not None  # noqa: S101 - existence checked above
    return updated


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(request: Request, conversation_id: str, _: UiAuth) -> Response:
    if not _repo(request).delete_conversation(conversation_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="chat.not_found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/conversations/{conversation_id}/messages")
async def send_message(
    request: Request, conversation_id: str, body: NewMessage, _: UiAuth
) -> StreamingResponse:
    if not body.content.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="input.invalid")
    service = _service(request)
    conv = _get_or_404(_repo(request), conversation_id)
    if service.is_busy(conv.id):  # fast path; the stream re-checks atomically
        raise HTTPException(status.HTTP_409_CONFLICT, detail="chat.busy")
    return StreamingResponse(
        service.answer(conv, body.content, protect=body.protect),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
