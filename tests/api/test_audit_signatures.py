"""Signed checkpoints (stage 14.6): a recomputed or truncated log no longer looks intact."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from spia_app.storage.audit_repo import AuditLog, SignatureReport
from spia_app.storage.db import MIGRATIONS_DIR, make_engine, migrate
from spia_app.tokens import AuditSigner, MemoryVault
from spia_core.audit import GENESIS, link
from spia_core.masking import Masker


@pytest.fixture
def engine(tmp_path: Path) -> Engine:
    eng = make_engine(f"sqlite:///{(tmp_path / 'spia.sqlite').as_posix()}")
    migrate(eng)
    return eng


@pytest.fixture
def vault() -> MemoryVault:
    return MemoryVault()


def open_log(engine: Engine, vault: MemoryVault, every: int = 5) -> AuditLog:
    return AuditLog(engine, Masker(b"k" * 32), AuditSigner(vault), every)


def fill(log: AuditLog, n: int) -> None:
    for i in range(n):
        log.append(run_id=None, stage="test", type="event", payload={"i": i})


def raw(engine: Engine, *statements: str) -> None:
    """An attacker with write access to the file: the triggers do not stop them."""
    with engine.begin() as conn:
        for table in ("event", "audit_checkpoint"):
            for action in ("update", "delete"):
                conn.exec_driver_sql(f"DROP TRIGGER IF EXISTS {table}_no_{action}")
        for s in statements:
            conn.exec_driver_sql(s)


def recompute_chain(engine: Engine) -> None:
    prev = GENESIS
    with engine.begin() as conn:
        for r in conn.execute(text("SELECT * FROM event ORDER BY seq")).all():
            body = {
                k: getattr(r, k)
                for k in ("run_id", "run_seq", "stage", "type", "ts_utc", "duration_us")
            }
            digest = link(prev, {**body, "payload": json.loads(r.payload_json)})
            conn.execute(
                text("UPDATE event SET prev_hash=:p, hash=:h WHERE seq=:s"),
                {"p": prev, "h": digest, "s": r.seq},
            )
            prev = digest


def signatures(log: AuditLog) -> tuple[str, str | None]:
    r: SignatureReport = log.verify_signatures()
    return r.state, r.reason


def test_checkpoints_every_n_events_and_on_request(engine: Engine, vault: MemoryVault) -> None:
    log = open_log(engine, vault)
    assert signatures(log) == ("none", None)
    fill(log, 12)
    r = log.verify_signatures()
    assert (r.state, r.checkpoints, r.signed_through_seq, r.unsigned_events) == ("valid", 2, 10, 2)
    assert log.checkpoint() == 12 and log.checkpoint() is None
    assert log.verify_signatures().unsigned_events == 0
    fill(open_log(engine, vault), 6)  # the next start continues the count and the key
    assert signatures(open_log(engine, vault)) == ("valid", None)


def test_a_recomputed_chain_is_intact_but_its_signatures_are_not(
    engine: Engine, vault: MemoryVault
) -> None:
    log = open_log(engine, vault)
    fill(log, 12)
    raw(engine, "UPDATE event SET payload_json='{\"i\": 999}' WHERE seq=3")
    assert not log.verify().ok
    recompute_chain(engine)
    assert log.verify().ok  # exactly the gap: the chain alone cannot see it
    assert signatures(log) == ("invalid", "hash_mismatch")


def test_a_truncated_log_without_its_checkpoints_is_detected(
    engine: Engine, vault: MemoryVault
) -> None:
    log = open_log(engine, vault)
    fill(log, 12)
    raw(engine, "DELETE FROM event WHERE seq > 7", "DELETE FROM audit_checkpoint WHERE seq > 7")
    assert log.verify().ok and signatures(log) == ("invalid", "truncated")
    # What SPIA writes afterwards does not hide it, not even after a restart.
    after = open_log(engine, vault)
    fill(after, 20)
    after.checkpoint()
    assert after.verify().ok and signatures(after) == ("invalid", "truncated")


def test_a_forged_checkpoint_is_detected(engine: Engine, vault: MemoryVault) -> None:
    log = open_log(engine, vault)
    fill(log, 5)
    raw(engine, "UPDATE audit_checkpoint SET mac='forged'")
    assert signatures(log) == ("invalid", "bad_mac")


def test_retention_keeps_the_signatures_valid(engine: Engine, vault: MemoryVault) -> None:
    log = open_log(engine, vault)
    fill(log, 12)
    log.apply_retention("2999-01-01T00:00:00.000Z")
    assert log.verify().ok and signatures(log) == ("valid", None)


def test_another_key_is_reported_as_unknown_not_as_valid(
    engine: Engine, vault: MemoryVault
) -> None:
    fill(open_log(engine, vault), 5)
    assert signatures(open_log(engine, MemoryVault())) == ("unknown_key", None)


def test_no_credential_store_is_said_openly(engine: Engine) -> None:
    log = AuditLog(engine, Masker(b"k" * 32))
    fill(log, 3)
    assert log.verify().ok and signatures(log) == ("unavailable", None)


def test_an_unwritable_vault_never_loses_an_event(engine: Engine, vault: MemoryVault) -> None:
    log = open_log(engine, vault, every=1)

    def broken(name: str, value: str) -> None:
        raise OSError("credential store locked")

    vault.set = broken  # type: ignore[method-assign]
    fill(log, 3)
    assert log.verify().checked == 3


def test_an_old_log_still_verifies_after_the_migration(tmp_path: Path, vault: MemoryVault) -> None:
    eng = make_engine(f"sqlite:///{(tmp_path / 'old.sqlite').as_posix()}")
    cfg = Config()
    cfg.set_main_option("script_location", str(MIGRATIONS_DIR))
    with eng.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "0010_feedback")
    fill(AuditLog(eng, Masker(b"k" * 32)), 4)
    with eng.connect() as conn:
        before = conn.execute(text("SELECT seq, hash FROM event")).all()
    migrate(eng)
    log = open_log(eng, vault)
    with eng.connect() as conn:
        assert conn.execute(text("SELECT seq, hash FROM event")).all() == before
    assert log.verify().ok and signatures(log) == ("none", None)


def test_verify_route_and_closing_checkpoint(client: TestClient, auth: dict[str, str]) -> None:
    log: AuditLog = client.app.state.audit  # type: ignore[attr-defined]
    fill(log, 3)
    r = client.post("/api/v1/audit/verify", headers=auth).json()
    assert r["ok"] and r["signatures"]["state"] == "none"
    client.__exit__(None, None, None)  # closing the application
    assert signatures(log) == ("valid", None)
    client.__enter__()
