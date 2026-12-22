"""Runs and audit log routes: decision details, event trail and chain verification."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field

from spia_app.security import UiAuth
from spia_app.storage.audit_repo import (
    AuditEvent,
    AuditLog,
    RetentionResult,
    SignatureReport,
)
from spia_app.storage.runs_repo import RunRepository, RunSummary

router = APIRouter(tags=["audit"])


class RunDetail(BaseModel):
    run: RunSummary
    events: list[AuditEvent]


class VerifyResult(BaseModel):
    ok: bool  # the hash chain alone; the signatures are judged separately
    checked: int
    first_bad_seq: int | None = None
    reason: str | None = None
    signatures: SignatureReport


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
    """RNF13: recompute the SHA-256 chain over the whole log and check the signed checkpoints."""
    audit: AuditLog = request.app.state.audit
    report = audit.verify()
    return VerifyResult(
        ok=report.ok,
        checked=report.checked,
        first_bad_seq=report.first_bad_seq,
        reason=report.reason,
        signatures=audit.verify_signatures(),
    )


class StorageView(BaseModel):
    events: int
    oldest_utc: str | None
    approx_bytes: int
    retention_days: int
    warn_bytes: int
    warn: bool  # RF43: the log reached the configured size


class RetentionRequest(BaseModel):
    days: int | None = Field(default=None, ge=1, le=3650)


def cutoff(days: int) -> str:
    when = datetime.now(UTC) - timedelta(days=days)
    return when.isoformat(timespec="milliseconds").replace("+00:00", "Z")


@router.get("/audit/storage")
def storage(request: Request, _: UiAuth) -> StorageView:
    audit: AuditLog = request.app.state.audit
    settings = request.app.state.settings
    info = audit.storage()
    warn_bytes = settings.audit_warn_mb * 1024 * 1024
    return StorageView(
        **info.model_dump(),
        retention_days=settings.audit_retention_days,
        warn_bytes=warn_bytes,
        warn=info.approx_bytes >= warn_bytes,
    )


@router.post("/audit/retention")
def retention(request: Request, body: RetentionRequest, _: UiAuth) -> RetentionResult:
    """Apply the retention rule now (it also runs by itself every 6 hours)."""
    audit: AuditLog = request.app.state.audit
    days = body.days or request.app.state.settings.audit_retention_days
    return audit.apply_retention(cutoff(days))
