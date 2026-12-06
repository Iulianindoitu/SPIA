"""Routes for protected agents (SDK, agent token): content, tool calls, tool results."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import BaseModel, Field, StringConstraints

from spia_app.security import AgentAuth
from spia_app.services.agents import AgentService, CallNotFound, IngestResult, OutputResult
from spia_app.storage.agents_repo import ToolCallView
from spia_core.contracts import Source

router = APIRouter(prefix="/agent", tags=["agent"])

AgentId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_.-]{1,100}$")]
# RF40 applies per analysis window; a document may be longer and is analysed in windows.
MAX_CONTENT = 5_000_000


class IngestRequest(BaseModel):
    agent_id: AgentId
    text: str = Field(min_length=1, max_length=MAX_CONTENT)
    source: Source = Source.WEB


class ToolCallRequest(BaseModel):
    agent_id: AgentId
    tool: str = Field(min_length=1, max_length=64)
    args: dict[str, Any] = Field(default_factory=dict)
    context_ids: list[str] = Field(default_factory=list, max_length=1000)


class ToolResultRequest(BaseModel):
    agent_id: AgentId
    call_id: str
    text: str = Field(min_length=1, max_length=MAX_CONTENT)


def _service(request: Request) -> AgentService:
    service: AgentService = request.app.state.agent_service
    return service


@router.post("/ingest")
async def ingest(request: Request, body: IngestRequest, _: AgentAuth) -> IngestResult:
    """Register external content the agent read; it is analysed as untrusted (RF02)."""
    if body.source is Source.USER:
        # The user's own words come through the chat, not from an agent's tools.
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="agent.user_source")
    if not body.text.strip():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="input.invalid")
    return await _service(request).ingest(body.agent_id, body.text, body.source)


@router.post("/tool-call")
async def tool_call(request: Request, body: ToolCallRequest, _: AgentAuth) -> ToolCallView:
    """RF16: every proposed tool call is checked before it runs."""
    return await _service(request).tool_call(body.agent_id, body.tool, body.args, body.context_ids)


@router.get("/tool-calls/{call_id}")
async def get_call(
    request: Request,
    call_id: str,
    agent_id: AgentId,
    _: AgentAuth,
    wait: Annotated[float, Query(ge=0, le=60)] = 0,
) -> ToolCallView:
    """The call's state; with ``wait`` it returns as soon as an administrator decides."""
    try:
        return await _service(request).wait(call_id, agent_id, wait)
    except CallNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="tool_call.not_found") from exc


@router.post("/tool-result")
async def tool_result(request: Request, body: ToolResultRequest, _: AgentAuth) -> IngestResult:
    """RF19: a tool's output is analysed as untrusted before it enters the agent's context."""
    service = _service(request)
    call = service.repo.call(body.call_id)
    if call is None or call.agent_id != body.agent_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="tool_call.not_found")
    if not call.allowed:
        # A result for a call that was never allowed means the agent ran it anyway.
        raise HTTPException(status.HTTP_409_CONFLICT, detail="tool_call.not_allowed")
    return await service.ingest(body.agent_id, body.text, Source.TOOL_RESULT, body.call_id)


class CanaryRequest(BaseModel):
    agent_id: AgentId


class CanaryResult(BaseModel):
    canary: str


class OutputRequest(BaseModel):
    agent_id: AgentId
    text: str = Field(min_length=1, max_length=MAX_CONTENT)
    # Used only for the comparison, never stored (the log keeps the answer's hash).
    system_prompt: str | None = Field(default=None, max_length=200_000)


@router.post("/canary")
def canary(request: Request, body: CanaryRequest, _: AgentAuth) -> CanaryResult:
    """CM-05: put the returned marker in the agent's system prompt."""
    return CanaryResult(canary=_service(request).new_canary(body.agent_id))


@router.post("/output")
def output(request: Request, body: OutputRequest, _: AgentAuth) -> OutputResult:
    """S5 (RF09): check the agent's answer before it is shown or sent."""
    return _service(request).check_output(body.agent_id, body.text, body.system_prompt)
