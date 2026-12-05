from __future__ import annotations

from pathlib import Path

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Engine, inspect, text

from spia_app.storage.chat_repo import ChatRepository, make_title, now_utc
from spia_app.storage.db import make_engine, migrate
from spia_app.storage.schema import metadata


@pytest.fixture
def engine(tmp_path: Path) -> Engine:
    eng = make_engine(f"sqlite:///{(tmp_path / 'db' / 'spia.sqlite').as_posix()}")
    migrate(eng)
    return eng


def test_migration_creates_tables_and_is_idempotent(engine: Engine) -> None:
    migrate(engine)  # second run is a no-op
    assert {"conversation", "message", "alembic_version"} <= set(inspect(engine).get_table_names())


def test_migrations_match_the_declared_schema(engine: Engine) -> None:
    """Guards against editing schema.py without writing a migration."""
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), metadata)
    assert diff == []


def test_sqlite_pragmas(engine: Engine) -> None:
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA journal_mode")).scalar() == "wal"
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1


def test_conversation_lifecycle(engine: Engine) -> None:
    repo = ChatRepository(engine)
    a = repo.create_conversation("qwen3.6:35b")
    b = repo.create_conversation("qwen3:0.6b")
    repo.add_message(a.id, "user", "salut")
    repo.add_message(a.id, "assistant", "bună")

    listed = repo.list_conversations()
    assert [c.id for c in listed] == [a.id, b.id]  # most recently updated first
    assert listed[0].message_count == 2
    assert [m.seq for m in repo.messages(a.id)] == [1, 2]

    assert repo.delete_conversation(a.id)
    assert repo.messages(a.id) == []  # cascade
    assert not repo.delete_conversation(a.id)


def test_streaming_messages_become_interrupted_after_restart(engine: Engine) -> None:
    repo = ChatRepository(engine)
    conv = repo.create_conversation("m")
    repo.add_message(conv.id, "assistant", "jumătate de răsp", status="streaming")
    assert repo.mark_streaming_interrupted() == 1
    assert repo.messages(conv.id)[0].status == "interrupted"


def test_titles_and_timestamps() -> None:
    assert make_title("  Ce   este\n prompt injection? ") == "Ce este prompt injection?"
    long = make_title("x" * 100)
    assert len(long) == 60 and long.endswith("…")
    ts = now_utc()
    assert ts.endswith("Z") and len(ts) == len("2026-12-05T14:02:11.123Z")
