"""PDF reports and Windows notifications (stage 6 of the interface work)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spia_app.api import shell
from spia_app.config import Settings
from spia_app.services.notifier import Notifier

URL = "/api/v1/reports/lab/pdf"


def test_a_pdf_is_saved_under_a_name_of_the_service(
    client: TestClient, auth: dict[str, str], settings: Settings
) -> None:
    opened: list[Path] = []
    app: Any = client.app
    app.state.eval_service.opener = opened.append
    r = client.post(f"{URL}?open=true", content=b"%PDF-1.7 x", headers=auth)
    assert r.status_code == 200
    path = Path(r.json()["path"])
    assert path.parent == settings.data_dir / "reports"
    assert path.read_bytes() == b"%PDF-1.7 x"
    assert opened == [path]


def test_only_a_pdf_of_a_known_report_is_accepted(
    client: TestClient, auth: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.post(URL, content=b"%PDF-1.7").status_code == 401
    assert client.post(URL, content=b"MZ...", headers=auth).status_code == 422
    other = client.post("/api/v1/reports/..%2Fx/pdf", content=b"%PDF-", headers=auth)
    assert other.status_code in (404, 405, 422)
    monkeypatch.setattr(shell, "MAX_PDF_BYTES", 10)
    assert client.post(URL, content=b"%PDF-" + b"x" * 20, headers=auth).status_code == 413


def test_notifications_say_what_happened_but_not_the_content(client: TestClient) -> None:
    app: Any = client.app
    audit, store = app.state.audit, app.state.preferences

    def add(stage: str, type_: str, **payload: object) -> None:
        audit.append(run_id=None, stage=stage, type=type_, payload=payload)

    add("S4", "decision", verdict="BLOCK")  # before the start: not announced
    notifier = Notifier(app.state.insights, store)
    assert notifier.poll(focused=False) is None

    add("S4", "decision", verdict="BLOCK", fragment="secret text")
    add("S4", "decision", verdict="ALLOW")
    add("TG", "tool_call", verdict="REVIEW", state="pending")
    add("TG", "tool_call", verdict="REVIEW", state="pending")
    first = notifier.poll(focused=False)
    assert first is not None and first.hash == "#/approvals" and "2" in first.text
    second = notifier.poll(focused=False)
    assert second is not None and second.hash == "#/audit" and "secret" not in second.text
    assert notifier.poll(focused=False) is None

    add("model", "error", key="provider.unreachable")
    assert notifier.poll(focused=True) is None  # SPIA is in front and shows it itself
    assert notifier.poll(focused=False) is None

    store.save(ui=store.value.ui.model_copy(update={"notifications": "off", "language": "en"}))
    add("model", "error", key="provider.unreachable")
    assert notifier.poll(focused=False) is None
    store.save(ui=store.value.ui.model_copy(update={"notifications": "on"}))
    add("model", "error", key="provider.unreachable")
    third = notifier.poll(focused=False)
    assert third is not None and third.title == "AI provider error"


def test_the_guide_can_show_what_each_profile_does(
    client: TestClient, auth: dict[str, str]
) -> None:
    view = client.get("/api/v1/policies", headers=auth).json()
    profiles = {p["name"]: p for p in view["profiles"]}
    strict, permissive = profiles["strict"], profiles["permissive"]
    blocks = [p["thresholds"]["untrusted"]["block"] for p in (strict, permissive)]
    assert blocks[0] < blocks[1]
    assert strict["tool_decisions"]["external"]["untrusted"] == "BLOCK"
