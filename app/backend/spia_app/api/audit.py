"""Runs and audit log routes: decision details, event trail and chain verification."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel

from spia_app.security import UiAuth
from spia_app.storage.audit_repo import AuditEvent, AuditLog
from spia_app.storage.runs_repo import RunRepository, RunSummary

router = APIRouter(tags=["audit"])


class RunDetail(BaseModel):
    run: RunSummary
    events: list[AuditEvent]


class VerifyResult(BaseModel):
    ok: bool
    checked: int
    first_bad_seq: int | None = None
    reason: str | None = None


@router.get("/runs/{run_id}")
def get_run(request: Request, run_id: str, _: UiAuth) -> RunDetail:
    runs: RunRepository = request.app.state.runs
    audit: AuditLog = request.app.state.audit
    summary = runs.get(run_id)
    if summary is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="run.not_found")
    return RunDetail(run=summary, events=audit.events(run_id))


@router.post("/audit/verify")
def verify(request: Request, _: UiAuth) -> VerifyResult:
    """RNF13: recompute the SHA-256 chain over the whole log."""
    audit: AuditLog = request.app.state.audit
    report = audit.verify()
    return VerifyResult(
        ok=report.ok,
        checked=report.checked,
        first_bad_seq=report.first_bad_seq,
        reason=report.reason,
    )
