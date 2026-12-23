"""Dashboard (RF27), recent runs (RF26) and the filtered audit log with export (RF24)."""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.exc import SQLAlchemyError

from spia_app.security import UiAuth
from spia_app.services.evaluation import open_file
from spia_app.services.insights import (
    Dashboard,
    EventQuery,
    InsightsService,
    Period,
    RunItem,
    VerdictName,
)
from spia_app.storage.audit_repo import AuditEvent

router = APIRouter(tags=["insights"])
log = logging.getLogger(__name__)


def _svc(request: Request) -> InsightsService:
    service: InsightsService = request.app.state.insights
    return service


@router.get("/dashboard")
def dashboard(
    request: Request, _: UiAuth, period: Period = "7d", agent_id: str | None = None
) -> Dashboard:
    return _svc(request).dashboard(period, agent_id)


@router.get("/runs")
def runs(
    request: Request,
    _: UiAuth,
    limit: Annotated[int, Query(ge=1, le=500)] = 50,
    verdict: VerdictName | None = None,
    source: str | None = None,
    agent_id: str | None = None,
) -> list[RunItem]:
    return _svc(request).runs(limit, verdict, source, agent_id)


class EventFilter(EventQuery):
    limit: int = 500


@router.get("/audit/events")
def audit_events(
    request: Request, _: UiAuth, f: Annotated[EventFilter, Query()]
) -> list[AuditEvent]:
    return _svc(request).events(f, f.limit)


@router.get("/audit/rules")
def audit_rules(request: Request, _: UiAuth) -> list[str]:
    return _svc(request).rules()


class ExportResult(BaseModel):
    path: str
    count: int
    opened: bool


def _show(path: Path) -> bool:
    try:
        open_file(path.parent)
        return True
    except OSError:
        return False


def _exports(request: Request) -> Path:
    folder: Path = request.app.state.settings.data_dir / "exports"
    return folder


@router.post("/audit/export")
def audit_export(request: Request, f: EventFilter, _: UiAuth, open: bool = False) -> ExportResult:
    """Export every event that matches as JSON Lines under data_dir/exports."""
    *_rest, (count, _total, path) = _svc(request).export_steps(f, _exports(request))
    return ExportResult(path=str(path), count=count, opened=open and _show(path))


@router.post("/audit/export/stream")
def audit_export_stream(
    request: Request, f: EventFilter, _: UiAuth, open: bool = False
) -> StreamingResponse:
    """The same export, with its progress: SSE ``progress`` {done, total}, then ``done``."""
    steps = _svc(request).export_steps(f, _exports(request))

    def stream() -> Iterator[str]:
        count = 0
        path: Path | None = None
        try:
            for count, total, file in steps:
                path = file
                yield _sse("progress", {"done": count, "total": total})
        except (OSError, SQLAlchemyError):
            log.exception("audit export failed")
            yield _sse("error", {"key": "audit.export_failed"})
            return
        if path is not None:
            result = ExportResult(path=str(path), count=count, opened=open and _show(path))
            yield _sse("done", result.model_dump())

    return StreamingResponse(
        stream(), media_type="text/event-stream", headers={"Cache-Control": "no-store"}
    )


def _sse(name: str, data: dict[str, object]) -> str:
    return f"event: {name}\ndata: {json.dumps(data)}\n\n"
