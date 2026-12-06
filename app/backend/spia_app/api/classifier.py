"""S2 classifier status and installation (download is explicit: ~300 MB, pinned hashes)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from spia_app.security import UiAuth
from spia_app.services.classifier import ClassifierManager, ClassifierStatus

router = APIRouter(prefix="/classifier", tags=["classifier"])


def _manager(request: Request) -> ClassifierManager:
    manager: ClassifierManager = request.app.state.classifier
    return manager


@router.get("")
def get_status(request: Request, _: UiAuth) -> ClassifierStatus:
    return _manager(request).status()


@router.post("/install")
async def install(request: Request, _: UiAuth) -> StreamingResponse:
    manager = _manager(request)
    if manager.state in ("downloading", "loading"):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="classifier.busy")
    return StreamingResponse(
        manager.install(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
