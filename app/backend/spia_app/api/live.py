"""The stream the interface follows instead of asking periodically (services/live.py)."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from spia_app.security import UiAuth
from spia_app.services.live import LiveFeed

router = APIRouter(tags=["live"])


@router.get("/events")
async def events(request: Request, _: UiAuth) -> StreamingResponse:
    """SSE without an end: protection, demo, approvals, providers, log."""
    feed: LiveFeed = request.app.state.live
    return StreamingResponse(
        feed.frames(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
