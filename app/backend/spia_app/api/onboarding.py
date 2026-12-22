"""First-run guide (WIREFRAMES §9): Ollama check, chat model (download), policy profile."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, StringConstraints

from spia_app.adapters.ollama import OllamaClient, ProviderError
from spia_app.security import UiAuth
from spia_app.services.preferences import PreferenceStore, UiPreferences
from spia_app.services.protection import PROFILES, Profile, Protection
from spia_core.policy import PolicyError

router = APIRouter(tags=["onboarding"])

# Ollama model names: "name", "name:tag", "namespace/name:tag" (no spaces, no "..").
OllamaModel = Annotated[
    str,
    StringConstraints(
        min_length=1, max_length=200, strip_whitespace=True, pattern=r"^[A-Za-z0-9][\w.:/-]*$"
    ),
]


class OnboardingState(BaseModel):
    done: bool
    chat_model: str  # the model new conversations use
    profile: Profile  # the active policy profile
    profiles: list[Profile]


class CompleteRequest(BaseModel):
    chat_model: OllamaModel
    profile: Profile


class PullRequest(BaseModel):
    model: OllamaModel


def _prefs(request: Request) -> PreferenceStore:
    prefs: PreferenceStore = request.app.state.preferences
    return prefs


def _state(request: Request) -> OnboardingState:
    prefs = _prefs(request)
    protection: Protection = request.app.state.protection
    # Somebody who already chatted is not new: the guide is not forced on an existing install.
    done = prefs.value.onboarded or bool(request.app.state.chat_repo.list_conversations())
    return OnboardingState(
        done=done, chat_model=prefs.chat_model, profile=protection.profile, profiles=list(PROFILES)
    )


@router.get("/onboarding")
def onboarding(request: Request, _: UiAuth) -> OnboardingState:
    return _state(request)


@router.post("/onboarding/complete")
def complete(request: Request, body: CompleteRequest, _: UiAuth) -> OnboardingState:
    protection: Protection = request.app.state.protection
    previous = protection.policy.version
    if body.profile != protection.profile:
        try:
            policy = protection.activate(body.profile)
        except PolicyError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
        request.app.state.audit.append(
            run_id=None,
            stage="admin",
            type="policy_changed",
            payload={"from": previous, "to": policy.version, "by": "onboarding"},
        )
    _prefs(request).save(onboarded=True, chat_model=body.chat_model)
    return _state(request)


@router.post("/onboarding/reset")
def reset(request: Request, _: UiAuth) -> OnboardingState:
    """Show the guide again (Settings → "Ghidul de pornire")."""
    _prefs(request).save(onboarded=False)
    state = _state(request)
    return state.model_copy(update={"done": False})


@router.get("/ui-preferences")
def ui_preferences(request: Request, _: UiAuth) -> UiPreferences:
    return _prefs(request).value.ui


@router.put("/ui-preferences")
def save_ui_preferences(request: Request, body: UiPreferences, _: UiAuth) -> UiPreferences:
    """Saves only the fields that were sent."""
    prefs = _prefs(request)
    ui = prefs.value.ui.model_copy(update=body.model_dump(exclude_none=True))
    return prefs.save(ui=ui).ui


def _sse(event: str, data: dict[str, object]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


_PERCENT_STEP = 1  # send at most one progress event per whole percent


@router.post("/models/pull")
async def pull(request: Request, body: PullRequest, _: UiAuth) -> StreamingResponse:
    """Download an Ollama model, streaming the progress (SSE: progress, done, error)."""
    if ".." in body.model:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="input.invalid")
    client: OllamaClient = request.app.state.ollama

    async def frames() -> AsyncIterator[str]:
        last: tuple[str, int] | None = None
        try:
            async for p in client.pull_stream(body.model):
                pct = int(100 * (p.completed or 0) / p.total) if p.total else -1
                if last == (p.status, pct // _PERCENT_STEP):
                    continue
                last = (p.status, pct // _PERCENT_STEP)
                yield _sse(
                    "progress", {"status": p.status, "completed": p.completed, "total": p.total}
                )
        except ProviderError as err:
            yield _sse("error", {"key": err.key, "detail": err.detail[:200]})
            return
        request.app.state.audit.append(
            run_id=None, stage="admin", type="model_pulled", payload={"model": body.model}
        )
        yield _sse("done", {"model": body.model})

    return StreamingResponse(
        frames(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
