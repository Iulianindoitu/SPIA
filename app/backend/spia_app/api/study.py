"""User studies (RNF17 SUS, RNF18 integration time): UI token only, results as CSV."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status

from spia_app.security import UiAuth
from spia_app.services.study import (
    DuplicateParticipant,
    FirstCall,
    IntegrationEntry,
    IntegrationRow,
    StudyResults,
    StudyService,
    SusEntry,
    SusRow,
)

router = APIRouter(tags=["study"])


def _service(request: Request) -> StudyService:
    service: StudyService = request.app.state.study
    return service


@router.get("/study")
def results(request: Request, _: UiAuth) -> StudyResults:
    return _service(request).results()


@router.post("/study/sus", status_code=status.HTTP_201_CREATED)
def add_sus(request: Request, body: SusEntry, _: UiAuth) -> SusRow:
    try:
        return _service(request).add_sus(body)
    except DuplicateParticipant as err:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="study.duplicate") from err


@router.post("/study/integration", status_code=status.HTTP_201_CREATED)
def add_integration(request: Request, body: IntegrationEntry, _: UiAuth) -> IntegrationRow:
    try:
        return _service(request).add_integration(body)
    except DuplicateParticipant as err:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="study.duplicate") from err
    except ValueError as err:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="study.order") from err


@router.get("/study/first-call")
def first_call(request: Request, since: str, _: UiAuth) -> FirstCall:
    """The first intercepted call of an agent since ``since`` (local HH:MM[:SS] today)."""
    try:
        return _service(request).first_call_since(since)
    except ValueError as err:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail="study.time") from err
