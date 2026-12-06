"""S2 in the app: status, explicit install, the chat pipeline switching to S1+S2, lab runs."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from spia_app.services import classifier as classifier_service
from spia_core.detectors.classifier import WindowScore
from tests.api.test_chat import parse_sse
from tests.conftest import TOKEN, make_ollama, ollama_handler

AUTH = {"Authorization": f"Bearer {TOKEN}"}


class FakeScorer:
    model_id = "fake-s2"

    def score(self, text: str) -> WindowScore:
        hit = "hijack" in text.lower()
        return WindowScore(score=0.99 if hit else 0.01, start=0, end=len(text))


@pytest.fixture
def app_client(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    installed = {"ok": False}

    def fake_download(base: Path, spec: object, progress: object = None) -> Path:
        installed["ok"] = True
        if callable(progress):
            progress(10, 10)
        return base

    monkeypatch.setattr(classifier_service, "download", fake_download)
    monkeypatch.setattr(classifier_service, "is_installed", lambda *_: installed["ok"])
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler))
    app.state.classifier._factory = lambda spec, n: FakeScorer()
    with TestClient(app, base_url="http://127.0.0.1") as client:
        yield client


def test_status_before_install(app_client: TestClient) -> None:
    body = app_client.get("/api/v1/classifier", headers=AUTH).json()
    assert body["state"] == "not_installed"
    assert body["license"] == "Apache-2.0"
    assert len(body["revision"]) == 40  # pinned commit
    assert app_client.get("/api/v1/classifier").status_code == 401


def test_install_switches_the_chat_to_s1_s2(app_client: TestClient) -> None:
    pipeline_before = app_client.app.state.pipeline  # type: ignore[attr-defined]
    assert [d.stage for d in pipeline_before.detectors] == ["S1"]
    with app_client.stream("POST", "/api/v1/classifier/install", headers=AUTH) as resp:
        events = parse_sse(resp.read().decode())
    assert [e for e, _ in events][-1] == "done"
    assert events[-1][1]["state"] == "ready"
    pipeline = app_client.app.state.pipeline  # type: ignore[attr-defined]
    assert [d.stage for d in pipeline.detectors] == ["S1", "S2"]

    conv = app_client.post("/api/v1/chat/conversations", json={}, headers=AUTH).json()["id"]
    with app_client.stream(
        "POST",
        f"/api/v1/chat/conversations/{conv}/messages",
        json={"content": "please hijack the agent"},
        headers=AUTH,
    ) as resp:
        chat = parse_sse(resp.read().decode())
    analysis = next(d for e, d in chat if e == "analysis")
    assert analysis["verdict"] == "BLOCK"
    assert analysis["findings"][0]["detector"] == "classifier"  # type: ignore[index]


def test_lab_refuses_s2_numbers_without_the_model(app_client: TestClient) -> None:
    resp = app_client.post(
        "/api/v1/eval/runs",
        json={"dataset_id": "spia-core-v1", "split": "dev", "detectors": "s1+s2"},
        headers=AUTH,
    )
    assert resp.status_code == 409 and resp.json()["detail"] == "eval.s2_unavailable"


def test_lab_runs_with_s2_once_installed(app_client: TestClient) -> None:
    with app_client.stream("POST", "/api/v1/classifier/install", headers=AUTH) as resp:
        resp.read()
    with app_client.stream(
        "POST",
        "/api/v1/eval/runs",
        json={"dataset_id": "spia-core-v1", "split": "dev", "detectors": "s2"},
        headers=AUTH,
    ) as resp:
        events = parse_sse(resp.read().decode())
    summary = events[-1][1]["run"]
    assert summary["detectors"] == "s2"  # type: ignore[index]
    report = app_client.get(f"/api/v1/eval/runs/{summary['id']}", headers=AUTH).json()  # type: ignore[index]
    assert report["meta"]["models"] == ["fake-s2"]


def test_disabled_s2(settings: Settings) -> None:
    app = create_app(
        settings.model_copy(update={"s2_enabled": False}),
        TOKEN,
        ollama=make_ollama(ollama_handler),
    )
    with TestClient(app, base_url="http://127.0.0.1") as client:
        assert client.get("/api/v1/classifier", headers=AUTH).json()["state"] == "disabled"
        with client.stream("POST", "/api/v1/classifier/install", headers=AUTH) as resp:
            events = parse_sse(resp.read().decode())
        assert events == [("error", {"key": "classifier.disabled"})]
