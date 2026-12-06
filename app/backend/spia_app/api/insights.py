"""Dashboard (RF27), recent runs (RF26) and the filtered audit log with export (RF24)."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from spia_app.security import UiAuth
from spia_app.services.evaluation import open_file
from spia_app.services.insights import Dashboard, InsightsService, Period, RunItem
from spia_app.storage.audit_repo import AuditEvent

router = APIRouter(tags=["insights"])
VerdictName = Literal["ALLOW", "WARN", "BLOCK", "REVIEW", "ERROR"]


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


class EventFilter(BaseModel):
    since: str | None = None
    until: str | None = None
    verdict: VerdictName | None = None
    detector: str | None = None
    source: str | None = None
    stage: str | None = None
    limit: int = 500


@router.get("/audit/events")
def audit_events(
    request: Request, _: UiAuth, f: Annotated[EventFilter, Query()]
) -> list[AuditEvent]:
    return _svc(request).events(**f.model_dump())


class ExportResult(BaseModel):
    path: str
    count: int
    opened: bool


@router.post("/audit/export")
def audit_export(request: Request, f: EventFilter, _: UiAuth, open: bool = False) -> ExportResult:
    """Export the filtered events as JSON Lines under data_dir/exports."""
    service = _svc(request)
    events = service.events(**{**f.model_dump(), "limit": 2000})
    path = service.export_jsonl(events, request.app.state.settings.data_dir / "exports")
    opened = False
    if open:
        try:
            open_file(path.parent)
            opened = True
        except OSError:
            opened = False
    return ExportResult(path=str(path), count=len(events), opened=opened)
