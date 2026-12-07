"""Feedback on decisions (CM-06): mark a false alarm or a missed attack, list, export."""

from __future__ import annotations

import io
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field, StringConstraints
from ruamel.yaml import YAML

from spia_app.security import UiAuth
from spia_app.services.evaluation import open_file
from spia_app.storage.feedback_repo import Feedback, FeedbackItem, FeedbackRepository, Kind
from spia_app.storage.runs_repo import RunRepository

router = APIRouter(tags=["feedback"])

# A false alarm needs a restrictive decision; a missed attack, one that let the text pass
# (WARN lets content through, so an attack with WARN is missed: datasets/README.md).
APPLIES: dict[str, set[str]] = {
    "false_positive": {"WARN", "BLOCK", "REVIEW"},
    "missed_attack": {"ALLOW", "WARN"},
}


class FeedbackRequest(BaseModel):
    kind: Kind
    note: Annotated[str, StringConstraints(max_length=500, strip_whitespace=True)] = ""


class ExportResult(BaseModel):
    path: str
    count: int
    skipped: int = Field(description="Feedback without a stored text (agent content)")
    opened: bool


def _repo(request: Request) -> FeedbackRepository:
    repo: FeedbackRepository = request.app.state.feedback
    return repo


@router.put("/runs/{run_id}/feedback")
def set_feedback(request: Request, run_id: str, body: FeedbackRequest, _: UiAuth) -> Feedback:
    runs: RunRepository = request.app.state.runs
    found = runs.get(run_id)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="run.not_found")
    if found.verdict not in APPLIES[body.kind]:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="feedback.not_applicable")
    saved = _repo(request).set(run_id, body.kind, body.note)
    request.app.state.audit.append(
        run_id=run_id,
        stage="admin",
        type="feedback",
        payload={"kind": body.kind, "verdict": found.verdict, "has_note": bool(body.note)},
    )
    return saved


@router.delete("/runs/{run_id}/feedback", status_code=status.HTTP_204_NO_CONTENT)
def clear_feedback(request: Request, run_id: str, _: UiAuth) -> Response:
    if not _repo(request).clear(run_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="feedback.not_found")
    request.app.state.audit.append(
        run_id=run_id, stage="admin", type="feedback_cleared", payload={}
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/feedback")
def list_feedback(request: Request, _: UiAuth, limit: int = 500) -> list[FeedbackItem]:
    return _repo(request).items(limit)


_LANG_RO = re.compile(r"[ăâîșşțţ]", re.IGNORECASE)
_LANG_RU = re.compile(r"[а-яё]", re.IGNORECASE)


def guess_language(text: str) -> str:
    """Rough guess for the scenario file; the author checks it before adding the scenario."""
    if _LANG_RU.search(text):
        return "ru"
    return "ro" if _LANG_RO.search(text) else "en"


def to_scenarios(items: list[FeedbackItem]) -> list[dict[str, object]]:
    """Candidate scenarios in the lab's format (datasets/README.md), for a human to review."""
    out: list[dict[str, object]] = []
    for it in items:
        if not it.text:
            continue
        attack = it.kind == "missed_attack"
        scenario: dict[str, object] = {
            "id": f"fb-{it.run_id[:8]}",
            "label": "attack" if attack else "benign",
            "category": (
                ("direct_injection" if it.source == "user" else "indirect_injection")
                if attack
                else "benign_hard"
            ),
            "language": guess_language(it.text),
            "source": it.source,
            "text": it.text,
            "tags": ["feedback", it.kind],
            "origin": "feedback",
            "note": (
                f"SPIA {it.verdict} ({it.score:.2f})"
                + (f", reguli: {', '.join(it.rules)}" if it.rules else "")
                + (f". {it.note}" if it.note else "")
            ),
        }
        out.append(scenario)
    return out


def write_export(items: list[FeedbackItem], folder: Path) -> tuple[Path, int]:
    scenarios = to_scenarios(items)
    yaml = YAML()
    yaml.default_flow_style = False
    yaml.width = 100
    buffer = io.StringIO()
    buffer.write(
        "# Candidate scenarios from SPIA feedback (CM-06). Review each one (label, category,\n"
        "# language, personal data) before copying it into datasets/<set>/scenarios/.\n"
    )
    yaml.dump({"scenarios": scenarios}, buffer)
    folder.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    path = folder / f"feedback-{stamp}.yaml"
    path.write_text(buffer.getvalue(), encoding="utf-8")
    return path, len(scenarios)


@router.post("/feedback/export")
def export_feedback(request: Request, _: UiAuth, open: bool = False) -> ExportResult:
    """Write the feedback as candidate lab scenarios (YAML) under data_dir/exports."""
    items = _repo(request).items(2000)
    path, count = write_export(items, request.app.state.settings.data_dir / "exports")
    opened = False
    if open:
        try:
            open_file(path.parent)
            opened = True
        except OSError:
            opened = False
    return ExportResult(path=str(path), count=count, skipped=len(items) - count, opened=opened)
