"""System routes: health check and application info."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from spia_app import __version__
from spia_app.security import UiAuth

router = APIRouter(tags=["system"])


class Health(BaseModel):
    status: str = "ok"


class AppInfo(BaseModel):
    name: str = "SPIA"
    version: str = __version__


@router.get("/health")
async def health() -> Health:
    """Unauthenticated liveness probe, used by the desktop shell at startup. Reveals nothing."""
    return Health()


@router.get("/info")
async def info(_: UiAuth) -> AppInfo:
    return AppInfo()
