"""Audit log retention (RF43, ARCHITECTURE §8.2): old events go, the chain stays provable."""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from spia_app.config import Settings
from spia_app.main import create_app
from spia_app.storage.audit_repo import AuditLog
from tests.conftest import TOKEN, make_ollama, ollama_handler

UI = {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def api(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as client:
        yield client


def log(api: TestClient) -> AuditLog:
    audit: AuditLog = api.app.state.audit  # type: ignore[attr-defined]
    return audit


def age(api: TestClient, upto_seq: int, ts: str) -> None:
    """Make the first events old (the triggers forbid UPDATE, so lift them for the test)."""
    engine = log(api)._engine
    with engine.begin() as conn:
        conn.exec_driver_sql("DROP TRIGGER IF EXISTS event_no_update")
        conn.execute(
            text("UPDATE event SET ts_utc = :ts WHERE seq <= :s"), {"ts": ts, "s": upto_seq}
        )
        conn.exec_driver_sql(
            "CREATE TRIGGER event_no_update BEFORE UPDATE ON event "
            "BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END"
        )


def fill(api: TestClient, n: int) -> None:
    for i in range(n):
        log(api).append(run_id=None, stage="test", type="event", payload={"i": i})


def test_retention_keeps_the_chain_verifiable(api: TestClient) -> None:
    fill(api, 10)
    # ts_utc is part of each hash: ageing breaks the chain for the aged events only, so the
    # retention below (which deletes exactly those) is what makes it valid again.
    age(api, 6, "2000-01-01T00:00:00.000Z")
    before = api.get("/api/v1/audit/storage", headers=UI).json()
    assert before["events"] >= 10 and before["oldest_utc"].startswith("2000")
    res = api.post("/api/v1/audit/retention", json={}, headers=UI).json()
    assert res["deleted"] == 6 and res["anchor_seq"]
    verify = api.post("/api/v1/audit/verify", headers=UI).json()
    assert verify["ok"], verify
    after = api.get("/api/v1/audit/storage", headers=UI).json()
    assert not after["oldest_utc"].startswith("2000")  # newer events untouched (RF43)
    assert api.post("/api/v1/audit/retention", json={}, headers=UI).json()["deleted"] == 0


def test_deleting_without_an_anchor_is_detected(api: TestClient) -> None:
    fill(api, 5)
    with log(api)._engine.begin() as conn:
        conn.exec_driver_sql("DROP TRIGGER IF EXISTS event_no_delete")
        conn.exec_driver_sql("DELETE FROM event WHERE seq <= 2")
    verify = api.post("/api/v1/audit/verify", headers=UI).json()
    assert not verify["ok"] and verify["reason"] == "missing_anchor"


def test_the_append_only_trigger_is_back_after_retention(api: TestClient) -> None:
    fill(api, 3)
    age(api, 2, "2000-01-01T00:00:00.000Z")
    log(api).apply_retention("2001-01-01T00:00:00.000Z")
    with pytest.raises(Exception, match="append-only"), log(api)._engine.begin() as conn:
        conn.exec_driver_sql("DELETE FROM event")


def test_storage_warning(settings: Settings) -> None:
    cfg = settings.model_copy(update={"audit_warn_mb": 1})
    app = create_app(cfg, TOKEN, ollama=make_ollama(ollama_handler))
    with TestClient(app, base_url="http://127.0.0.1") as api:
        assert api.get("/api/v1/audit/storage", headers=UI).json()["warn"] is False
        log(api).append(run_id=None, stage="test", type="big", payload={"x": "a" * 1_100_000})
        assert api.get("/api/v1/audit/storage", headers=UI).json()["warn"] is True
