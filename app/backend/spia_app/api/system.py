"""System routes: health check and application info."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from spia_app import __version__
from spia_app.resources import ResourceReport, report
from spia_app.security import UiAuth

router = APIRouter(tags=["system"])


class Health(BaseModel):
    status: str = "ok"


class AppInfo(BaseModel):
    name: str = "SPIA"
    version: str = __version__
    default_chat_model: str


@router.get("/health")
async def health() -> Health:
    """Unauthenticated liveness probe, used by the desktop shell at startup. Reveals nothing."""
    return Health()


@router.get("/info")
async def info(request: Request, _: UiAuth) -> AppInfo:
    return AppInfo(default_chat_model=request.app.state.preferences.chat_model)


@router.get("/resources")
async def resources(request: Request, _: UiAuth) -> ResourceReport:
    """The CPU/RAM/GPU plan SPIA applies to the model, and the machine's load right now."""
    loaded = await request.app.state.ollama.running()
    return report(request.app.state.resources, loaded)
