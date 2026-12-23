"""Administration (UI token): approval queue, agents and emergency stop, policies."""

from __future__ import annotations

import hashlib
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field

from spia_app.security import UiAuth
from spia_app.services.agents import AgentKilled, AgentService, CallNotFound, CallNotPending
from spia_app.services.demo_mode import MAX_MINUTES, DemoDisabled, DemoMode, DemoStatus
from spia_app.services.policy_editor import (
    PolicyEditor,
    PolicyFile,
    StaleFile,
    UnknownFile,
    ValidationResult,
)
from spia_app.services.protection import PROFILES, Profile, Protection
from spia_app.storage.agents_repo import AgentView, ContextView, ToolCallView
from spia_core.policy import PolicyError, ToolSpec

router = APIRouter(tags=["admin"])

CallState = Literal["allowed", "blocked", "pending", "approved", "rejected", "expired"]


def _agents(request: Request) -> AgentService:
    service: AgentService = request.app.state.agent_service
    return service


def _protection(request: Request) -> Protection:
    protection: Protection = request.app.state.protection
    return protection


# ---- approval queue (RF18, RF28, RNF19) ------------------------------------------------------


class DecisionRequest(BaseModel):
    approve: bool
    comment: str | None = Field(default=None, max_length=500)


@router.get("/approvals")
def pending(request: Request, _: UiAuth) -> list[ToolCallView]:
    service = _agents(request)
    service.expire_due()
    return service.repo.calls(state="pending")


@router.get("/tool-calls")
def calls(
    request: Request,
    _: UiAuth,
    state: CallState | None = None,
    agent_id: str | None = None,
) -> list[ToolCallView]:
    service = _agents(request)
    service.expire_due()
    return service.repo.calls(state=state, agent_id=agent_id)


@router.get("/tool-calls/{call_id}/context")
def call_context(request: Request, call_id: str, _: UiAuth) -> list[ContextView]:
    """What the agent had read when it asked for the tool (shown before approving)."""
    repo = _agents(request).repo
    view = repo.call(call_id)
    if view is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="tool_call.not_found")
    return repo.context_views(view.agent_id, view.context_ids)


@router.post("/approvals/{call_id}/decision")
def decide(request: Request, call_id: str, body: DecisionRequest, _: UiAuth) -> ToolCallView:
    try:
        return _agents(request).decide(call_id, body.approve, body.comment)
    except CallNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="tool_call.not_found") from exc
    except CallNotPending as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="tool_call.not_pending") from exc
    except AgentKilled as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="agent.killed") from exc


# ---- agents and the emergency stop (RF46) ----------------------------------------------------


class KillRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


class AgentConnection(BaseModel):
    """What a developer pastes into the agent's environment (SDK, RNF18)."""

    url: str
    token: str
    busy_port: int | None = None  # the usual port, when another program holds it


@router.get("/agents")
def agents(request: Request, _: UiAuth) -> list[AgentView]:
    return _agents(request).repo.agents()


@router.post("/agents/{agent_id}/kill")
def kill(request: Request, agent_id: str, body: KillRequest, _: UiAuth) -> AgentView:
    return _agents(request).kill(agent_id, body.reason)


@router.post("/agents/{agent_id}/resume")
def resume(request: Request, agent_id: str, _: UiAuth) -> AgentView:
    if _agents(request).repo.get(agent_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="agent.not_found")
    return _agents(request).resume(agent_id)


@router.post("/agents/{agent_id}/quarantine")
def quarantine(request: Request, agent_id: str, _: UiAuth) -> AgentView:
    """CM-11: the agent's calls get decoys from now on; nothing real runs."""
    return _agents(request).quarantine(agent_id, True)


@router.post("/agents/{agent_id}/release")
def release(request: Request, agent_id: str, _: UiAuth) -> AgentView:
    if _agents(request).repo.get(agent_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="agent.not_found")
    return _agents(request).quarantine(agent_id, False)


@router.get("/agent-connection")
def connection(request: Request, _: UiAuth) -> AgentConnection:
    return AgentConnection(
        url=request.app.state.settings.base_url,
        token=request.app.state.agent_token,
        busy_port=request.app.state.busy_port,
    )


# ---- policies (RF12, RF14, RNF25) ------------------------------------------------------------


class ProfileInfo(BaseModel):
    name: str
    version: str | None
    ok: bool
    error: str | None = None
    # What the profile does, for the first-run guide
    thresholds: dict[str, dict[str, float]] = {}
    tool_decisions: dict[str, dict[str, str]] = {}
    s3: bool = False


class PolicyView(BaseModel):
    active: str
    version: str
    profiles: list[ProfileInfo]
    thresholds: dict[str, dict[str, float]]
    detector_weights: dict[str, float]
    rules: int
    tools: list[ToolSpec]
    tool_decisions: dict[str, dict[str, str]]
    approval_timeout_s: int | None
    s2_active: bool
    s3_enabled: bool = False
    s3_sources: list[str] = []  # S3 deep scan (stage 12)
    honeypot: bool = False
    directory: str = ""  # where the policy files are


class ActivateRequest(BaseModel):
    profile: Profile


def _view(protection: Protection) -> PolicyView:
    infos = []
    for name in PROFILES:
        try:
            p = protection.validate(name)
            decisions = p.tools.decisions if p.tools else {}
            infos.append(
                ProfileInfo(
                    name=name,
                    version=p.version,
                    ok=True,
                    thresholds={k: v.model_dump() for k, v in p.thresholds.items()},
                    tool_decisions={
                        r: {t: v.value for t, v in table.items()} for r, table in decisions.items()
                    },
                    s3=p.judge.enabled,
                )
            )
        except PolicyError as exc:
            infos.append(ProfileInfo(name=name, version=None, ok=False, error=str(exc)))
    policy = protection.policy
    tools = policy.tools
    return PolicyView(
        active=protection.profile,
        version=policy.version,
        profiles=infos,
        thresholds={k: v.model_dump() for k, v in policy.thresholds.items()},
        detector_weights=policy.detector_weights,
        rules=len(policy.rules),
        tools=list(tools.tools) if tools else [],
        tool_decisions=(
            {r: {t: v.value for t, v in table.items()} for r, table in tools.decisions.items()}
            if tools
            else {}
        ),
        approval_timeout_s=tools.approval_timeout_s if tools else None,
        s2_active=protection.scorer is not None,
        s3_enabled=policy.judge.enabled and protection.judge is not None,
        s3_sources=[s.value for s in policy.judge.sources],
        honeypot=bool(tools and tools.honeypot),
        directory=str(protection.settings.policy_dir),
    )


@router.get("/policies")
def policies(request: Request, _: UiAuth) -> PolicyView:
    return _view(_protection(request))


@router.put("/policies/active")
def activate(request: Request, body: ActivateRequest, _: UiAuth) -> PolicyView:
    protection = _protection(request)
    previous = protection.policy.version
    try:
        policy = protection.activate(body.profile)
    except PolicyError as exc:
        # RF12: the invalid profile is refused and the previous one stays in force.
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    request.app.state.audit.append(
        run_id=None,
        stage="admin",
        type="policy_changed",
        payload={"from": previous, "to": policy.version},
    )
    return _view(protection)


# ---- policy editor (RF29) --------------------------------------------------------------------


class EditRequest(BaseModel):
    content: str = Field(max_length=600_000)
    base_sha256: str | None = None


def _editor(request: Request) -> PolicyEditor:
    editor: PolicyEditor = request.app.state.policy_editor
    return editor


@router.get("/policies/files")
def policy_files(request: Request, _: UiAuth) -> list[PolicyFile]:
    return _editor(request).files()


@router.post("/policies/files/validate")
def validate_policy(request: Request, _: UiAuth, body: EditRequest, name: str) -> ValidationResult:
    """Check an edit against every profile before it is saved (RF29)."""
    try:
        return _editor(request).validate(name, body.content)
    except UnknownFile as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="policy.file_not_editable") from exc


@router.put("/policies/files")
def save_policy(request: Request, _: UiAuth, body: EditRequest, name: str) -> ValidationResult:
    editor = _editor(request)
    before = editor.protection.policy.version
    try:
        result = editor.save(name, body.content, body.base_sha256 or "")
    except UnknownFile as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="policy.file_not_editable") from exc
    except StaleFile as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="policy.file_changed") from exc
    if result.ok:
        request.app.state.audit.append(
            run_id=None,
            stage="admin",
            type="policy_edited",
            payload={
                "file": name,
                "sha256": hashlib.sha256(body.content.encode()).hexdigest(),
                "from": before,
                "to": editor.protection.policy.version,
            },
        )
    return result


# ---- demonstration mode: protection OFF for agents, simulated tools only --------------------


class DemoRequest(BaseModel):
    active: bool
    minutes: int = Field(default=15, ge=1, le=MAX_MINUTES)
    reason: str = Field(default="", max_length=300)


def _demo(request: Request) -> DemoMode:
    demo: DemoMode = request.app.state.demo_mode
    return demo


@router.get("/demo-mode")
def demo_mode(request: Request, _: UiAuth) -> DemoStatus:
    return _demo(request).status()


@router.put("/demo-mode")
def set_demo_mode(request: Request, body: DemoRequest, _: UiAuth) -> DemoStatus:
    """Switch the demonstration mode on (with a reason and a duration) or off. UI token only."""
    demo = _demo(request)
    if not body.active:
        return demo.stop()
    if len(body.reason.strip()) < 10:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="demo.reason_required")
    try:
        return demo.start(body.minutes, body.reason.strip())
    except DemoDisabled as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="demo.disabled") from exc
