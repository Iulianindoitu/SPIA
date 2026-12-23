"""Small services around the screens: PDF reports made by the page, and the version check."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel

from spia_app.security import UiAuth
from spia_app.services.updates import UpdateInfo, check

router = APIRouter(tags=["shell"])
MAX_PDF_BYTES = 30 * 1024 * 1024


class SavedReport(BaseModel):
    path: str
    opened: bool


@router.post("/reports/{kind}/pdf")
async def save_pdf(
    request: Request, kind: Literal["lab", "dashboard", "audit"], _: UiAuth, open: bool = False
) -> SavedReport:
    """Keep the PDF made by the page under data_dir/reports; the service chooses the name."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > MAX_PDF_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, detail="report.too_large")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="input.invalid")
    folder: Path = request.app.state.settings.data_dir / "reports"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"spia-{kind}-{datetime.now(UTC).strftime('%Y%m%d-%H%M%S-%f')}.pdf"
    path.write_bytes(data)
    opened = False
    if open:
        try:
            request.app.state.eval_service.opener(path)
            opened = True
        except OSError:  # no program for PDF files: the path is shown
            pass
    return SavedReport(path=str(path), opened=opened)


@router.post("/updates/check")
async def check_updates(_: UiAuth) -> UpdateInfo:
    return await check()
