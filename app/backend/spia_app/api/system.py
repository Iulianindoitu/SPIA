"""System routes: health check and application info."""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

from spia_app import __version__
from spia_app.resources import ResourceReport, report
from spia_app.security import UiAuth
from spia_app.services.status import ProtectionMonitor, ProtectionStatus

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


class ChatProtection(BaseModel):
    on: bool


@router.get("/protection")
def protection(request: Request, _: UiAuth) -> ProtectionStatus:
    """The state shown everywhere (sidebar, chat, tray): one source, never guessed by the UI."""
    monitor: ProtectionMonitor = request.app.state.protection_monitor
    return monitor.status()


@router.put("/protection/chat")
def set_chat_protection(request: Request, body: ChatProtection, _: UiAuth) -> ProtectionStatus:
    """CM-03: chat protection ON/OFF, for this session only."""
    monitor: ProtectionMonitor = request.app.state.protection_monitor
    return monitor.set_chat(body.on)


@router.get("/resources")
async def resources(request: Request, _: UiAuth) -> ResourceReport:
    """The CPU/RAM/GPU plan SPIA applies to the model, and the machine's load right now."""
    loaded = await request.app.state.ollama.running()
    return report(request.app.state.resources, loaded)
