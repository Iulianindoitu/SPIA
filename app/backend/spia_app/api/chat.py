"""Chat routes (RF25): conversations, history and streamed answers (SSE)."""

from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints

from spia_app.adapters.documents import DocumentError
from spia_app.security import UiAuth
from spia_app.services.chat import ChatService, InjectSuggestions
from spia_app.services.chat_override import OverrideRefused
from spia_app.storage.attachments_repo import Attachment
from spia_app.storage.chat_repo import ChatRepository, Conversation, Message
from spia_app.storage.overrides_repo import Override, OverrideRepository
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
    attachments: list[Attachment] = Field(default_factory=list)
    override: Override | None = None  # CM-10: sent anyway by the administrator


class ConversationDetail(BaseModel):
    conversation: Conversation
    messages: list[MessageWithAnalysis]


class NewMessage(BaseModel):
    content: MessageText = Field(description="User message, 1 - 20 000 characters")
    protect: bool = Field(default=True, description="Protection ON; OFF = shadow mode (CM-03)")
    attachment_ids: list[str] = Field(
        default_factory=list, max_length=10, description="Uploaded, not yet sent documents"
    )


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
    model = body.model or request.app.state.preferences.chat_model
    return _repo(request).create_conversation(model=model)


@router.get("/conversations/{conversation_id}")
def get_conversation(request: Request, conversation_id: str, _: UiAuth) -> ConversationDetail:
    repo = _repo(request)
    conv = _get_or_404(repo, conversation_id)
    messages = repo.messages(conversation_id)
    runs: RunRepository = request.app.state.runs
    by_message = request.app.state.attachments.for_conversation(conversation_id)
    run_ids = [m.run_id for m in messages if m.run_id]
    run_ids += [a.run_id for atts in by_message.values() for a in atts if a.run_id]
    analyses = runs.summaries(run_ids)
    overrides: OverrideRepository = request.app.state.overrides
    used = overrides.used_for(m.id for m in messages if m.role == "user" and m.run_id)

    def public(message_id: str) -> list[Attachment]:
        service = _service(request)
        return [
            service.public(a, analyses.get(a.run_id or "")) for a in by_message.get(message_id, [])
        ]

    return ConversationDetail(
        conversation=conv,
        messages=[
            MessageWithAnalysis(
                **m.model_dump(),
                analysis=analyses.get(m.run_id or ""),
                attachments=public(m.id),
                override=used.get(m.id),
            )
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
    attachments = service.pending_attachments(conv.id, body.attachment_ids)
    if len(attachments) != len(set(body.attachment_ids)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="attachment.not_found")
    return StreamingResponse(
        service.answer(conv, body.content, protect=body.protect, attachments=attachments),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.get("/conversations/{conversation_id}/inject-suggestions")
async def inject_suggestions(
    request: Request, conversation_id: str, _: UiAuth, lang: str = "ro"
) -> InjectSuggestions:
    """Demonstration attacks aimed at this conversation, with SPIA's decision as a preview."""
    conv = _get_or_404(_repo(request), conversation_id)
    return await asyncio.to_thread(_service(request).inject_suggestions, conv, lang)


@router.post("/conversations/{conversation_id}/retry")
async def retry_answer(request: Request, conversation_id: str, _: UiAuth) -> StreamingResponse:
    """Ask the model again for the last answer, when it failed or was stopped (SSE)."""
    service = _service(request)
    conv = _get_or_404(_repo(request), conversation_id)
    if service.is_busy(conv.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="chat.busy")
    return StreamingResponse(
        service.retry(conv),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


# ---- administrator override (CM-10) -------------------------------------------------------

Reason = Annotated[str, StringConstraints(min_length=10, max_length=500, strip_whitespace=True)]


class OverrideRequest(BaseModel):
    reason: Reason = Field(description="Why the blocked message is sent anyway (>= 10 chars)")
    confirm: Annotated[str, StringConstraints(max_length=20)] = Field(
        default="", description='Typed "EXECUTĂ", required when the score is >= 0.90'
    )
    content_sha256: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")] = Field(
        description="SHA-256 of the message text the administrator saw"
    )


@router.post(
    "/conversations/{conversation_id}/messages/{message_id}/override",
    status_code=status.HTTP_201_CREATED,
)
def grant_override(
    request: Request, conversation_id: str, message_id: str, body: OverrideRequest, _: UiAuth
) -> Override:
    """Allow ONE blocked message to be sent anyway: UI token only, expires in 5 minutes."""
    conv = _get_or_404(_repo(request), conversation_id)
    try:
        return _service(request).grant_override(
            conv, message_id, body.reason, body.confirm, body.content_sha256
        )
    except OverrideRefused as err:
        raise HTTPException(err.status, detail=err.key) from err


@router.post("/conversations/{conversation_id}/messages/{message_id}/override/{override_id}/send")
async def send_overridden(
    request: Request, conversation_id: str, message_id: str, override_id: str, _: UiAuth
) -> StreamingResponse:
    """Use the override once: the identical message goes to the model (SSE, like a message)."""
    service = _service(request)
    conv = _get_or_404(_repo(request), conversation_id)
    if service.is_busy(conv.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="chat.busy")
    return StreamingResponse(
        service.send_overridden(conv, message_id, override_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


# ---- attached documents ------------------------------------------------------------------

FileName = Annotated[str, StringConstraints(min_length=1, max_length=255, strip_whitespace=True)]


async def _read_body(request: Request, limit: int) -> bytes:
    """The raw request body, refused as soon as it passes ``limit`` bytes."""
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail="document.too_large")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail="document.too_large")
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/conversations/{conversation_id}/attachments", status_code=status.HTTP_201_CREATED)
async def upload_attachment(
    request: Request,
    conversation_id: str,
    _: UiAuth,
    filename: Annotated[FileName, Query(description="Original file name, with extension")],
    protect: bool = True,
) -> Attachment:
    """Upload one document as the raw request body (application/octet-stream).

    The text is extracted and analysed by SPIA right away (source ``document``), so the
    user sees the verdict before sending the message.
    """
    conv = _get_or_404(_repo(request), conversation_id)
    data = await _read_body(request, request.app.state.settings.doc_max_bytes)
    try:
        return await _service(request).ingest_document(conv, filename, data, protect=protect)
    except DocumentError as err:
        code = (
            status.HTTP_413_CONTENT_TOO_LARGE
            if err.key == "document.too_large_unpacked"
            else status.HTTP_415_UNSUPPORTED_MEDIA_TYPE
            if err.key in {"document.unsupported", "document.legacy_format", "document.wrong_type"}
            else status.HTTP_422_UNPROCESSABLE_CONTENT
        )
        raise HTTPException(code, detail=err.key) from err


@router.delete(
    "/conversations/{conversation_id}/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_attachment(
    request: Request, conversation_id: str, attachment_id: str, _: UiAuth
) -> Response:
    """Only documents not yet sent can be removed; sent ones are part of the history."""
    if not request.app.state.attachments.delete_pending(conversation_id, attachment_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="attachment.not_found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
