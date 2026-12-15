"""User studies from the application (RNF17 SUS, RNF18 integration time)."""

from __future__ import annotations

import csv
import importlib.util
import sys
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from spia_app.config import Settings
from spia_app.main import create_app
from tests.api.test_agents import AG, AGENT_TOKEN
from tests.conftest import TOKEN, make_ollama, ollama_handler

UI = {"Authorization": f"Bearer {TOKEN}"}
GOOD = [4, 2, 4, 2, 4, 2, 4, 2, 5, 1]  # SUS 80


@pytest.fixture
def api(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler), agent_token=AGENT_TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        yield client


def sus(api: TestClient, code: str, answers: list[int] = GOOD) -> object:
    body = {
        "participant": code,
        "role": "dezvoltator",
        "answers": answers,
        "tasks": [{"task": 1, "done": True}, {"task": 7, "done": False, "note": "nu a găsit"}],
    }
    return api.post("/api/v1/study/sus", json=body, headers=UI)


def test_sus_sessions_are_scored_and_written_for_the_script(
    api: TestClient, settings: Settings
) -> None:
    empty = api.get("/api/v1/study", headers=UI).json()
    assert empty["next_participant"] == "P1" and empty["sus_stats"]["n"] == 0
    assert empty["directory"] == str(settings.study_dir)

    first = sus(api, "P1")
    assert first.status_code == 201 and first.json()["score"] == 80.0  # type: ignore[attr-defined]
    for i in range(2, 6):
        sus(api, f"P{i}", [4, 2, 4, 2, 4, 2, 4, 2, 4, 2])  # 75
    view = api.get("/api/v1/study", headers=UI).json()
    assert view["next_participant"] == "P6"
    stats = view["sus_stats"]
    assert stats["n"] == 5 and stats["mean"] == 76.0 and stats["met"] is True  # RNF17
    assert stats["low"] < 76.0 < stats["high"]

    # the CSV is the one scripts/study_score.py reads
    rows = list(csv.DictReader((settings.study_dir / "sus-results.csv").open(encoding="utf-8")))
    assert rows[0] == {"participant": "P1", "role": "dezvoltator"} | {
        f"q{i + 1}": str(a) for i, a in enumerate(GOOD)
    }
    tasks = (settings.study_dir / "sus-tasks.csv").read_text(encoding="utf-8")
    assert "P1,7,0,nu a găsit" in tasks
    spec = importlib.util.spec_from_file_location(
        "study_score", Path(__file__).resolve().parents[2] / "scripts" / "study_score.py"
    )
    assert spec and spec.loader
    script = importlib.util.module_from_spec(spec)
    sys.modules["study_score"] = script
    spec.loader.exec_module(script)
    assert script.run_sus(settings.study_dir / "sus-results.csv") == 0  # met


def test_sus_refuses_bad_answers_codes_and_duplicates(api: TestClient) -> None:
    assert sus(api, "P1", [6] * 10).status_code == 422  # type: ignore[attr-defined]
    assert sus(api, "P1", [3] * 9).status_code == 422  # type: ignore[attr-defined]
    assert sus(api, "P 1; drop").status_code == 422  # type: ignore[attr-defined]
    assert sus(api, "P1").status_code == 201  # type: ignore[attr-defined]
    assert sus(api, "P1").status_code == 409  # type: ignore[attr-defined]
    assert api.post("/api/v1/study/sus", json={}, headers=AG).status_code == 401  # agent token


def test_integration_stop_is_the_agents_first_intercepted_call(api: TestClient) -> None:
    start = (datetime.now() - timedelta(minutes=1)).strftime("%H:%M:%S")
    waiting = api.get(f"/api/v1/study/first-call?since={start}", headers=UI).json()
    assert waiting["first_call"] is None
    api.post("/api/v1/chat/conversations", json={}, headers=UI)  # the chat does not count
    r = api.post(
        "/api/v1/agent/ingest",
        json={"agent_id": "participant-agent", "text": "Weather: sunny", "source": "web"},
        headers=AG,
    )
    assert r.status_code == 200
    found = api.get(f"/api/v1/study/first-call?since={start}", headers=UI).json()
    assert found["agent_id"] == "participant-agent" and found["first_call"]
    assert 0 < found["minutes"] < 2

    saved = api.post(
        "/api/v1/study/integration",
        json={"participant": "P1", "start": start, "first_call": found["first_call"]},
        headers=UI,
    )
    assert saved.status_code == 201
    view = api.get("/api/v1/study", headers=UI).json()
    assert view["integration"][0]["participant"] == "P1"
    assert view["integration_stats"]["n"] == 1 and view["integration_stats"]["met"] is False  # < 3
    later = (datetime.now() + timedelta(minutes=5)).strftime("%H:%M:%S")
    assert (
        api.get(f"/api/v1/study/first-call?since={later}", headers=UI).json()["first_call"] is None
    )


def test_integration_refuses_a_stop_before_the_start(api: TestClient) -> None:
    body = {"participant": "P2", "start": "10:30", "first_call": "10:00:00"}
    assert api.post("/api/v1/study/integration", json=body, headers=UI).status_code == 422
    assert api.get("/api/v1/study/first-call?since=25:00", headers=UI).status_code == 422
