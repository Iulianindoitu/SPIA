"""Evaluation lab routes (ARCHITECTURE §6: /eval/...): scenario sets, runs, reports."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from spia_app.security import UiAuth
from spia_app.services.evaluation import (
    DatasetInfo,
    EvalService,
    ExportFormat,
    Profile,
    SplitName,
)
from spia_app.storage.eval_repo import EvalRunSummary
from spia_core.eval.report import EvalReport
from spia_core.pipeline import DetectorSet
from spia_core.policy import PolicyError

router = APIRouter(prefix="/eval", tags=["evaluation"])


class NewRun(BaseModel):
    dataset_id: str
    split: SplitName = "test"
    profile: Profile = "balanced"
    detectors: DetectorSet = "s1+s2"


class ExportRequest(BaseModel):
    format: ExportFormat = "html"
    lang: Literal["ro", "en"] = "ro"
    open: bool = False


class ExportResult(BaseModel):
    path: str
    opened: bool


def _service(request: Request) -> EvalService:
    service: EvalService = request.app.state.eval_service
    return service


def _report_or_404(service: EvalService, run_id: str) -> EvalReport:
    report = service.repo.report(run_id)
    if report is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="eval.run_not_found")
    return report


@router.get("/datasets")
def list_datasets(request: Request, _: UiAuth) -> list[DatasetInfo]:
    """RF36/RF45: every set with its counts and the scenarios excluded, with the reason."""
    return _service(request).datasets()


@router.post("/runs")
async def start_run(request: Request, body: NewRun, _: UiAuth) -> StreamingResponse:
    service = _service(request)
    if service.busy:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="eval.busy")
    dataset = service.dataset(body.dataset_id)
    if dataset is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="eval.dataset_not_found")
    if not dataset.select(body.split):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="eval.empty_split")
    try:
        pipeline = service.pipeline(body.profile, body.detectors)
    except PolicyError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="policy.invalid") from exc
    except ValueError as exc:
        key = "eval.s3_unavailable" if "S3" in str(exc) else "eval.s2_unavailable"
        raise HTTPException(status.HTTP_409_CONFLICT, detail=key) from exc
    return StreamingResponse(
        service.run(dataset, pipeline, body.split, body.detectors),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.get("/runs")
def list_runs(request: Request, _: UiAuth) -> list[EvalRunSummary]:
    return _service(request).repo.list()


@router.get("/runs/{run_id}")
def get_report(request: Request, run_id: str, _: UiAuth) -> EvalReport:
    return _report_or_404(_service(request), run_id)


@router.delete("/runs/{run_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_run(request: Request, run_id: str, _: UiAuth) -> Response:
    if not _service(request).repo.delete(run_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="eval.run_not_found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/runs/{run_id}/export")
def export_report(request: Request, run_id: str, body: ExportRequest, _: UiAuth) -> ExportResult:
    """Write the report under data_dir/reports and, if asked, open it (RF37)."""
    service = _service(request)
    path = service.export(_report_or_404(service, run_id), body.format, body.lang)
    opened = False
    if body.open:
        try:
            service.opener(path)
            opened = True
        except OSError:
            opened = False
    return ExportResult(path=str(path), opened=opened)
