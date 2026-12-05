"""Database schema (SQLAlchemy Core). Changes require a new Alembic migration.

Times are stored as RFC 3339 UTC strings with milliseconds (SRS §3.1), which sort correctly
as text and are readable when the database is inspected directly.
"""

from __future__ import annotations

from sqlalchemy import (
    CheckConstraint,
    Column,
    ForeignKey,
    Index,
    Integer,
    MetaData,
    String,
    Table,
    Text,
)

NAMING = {
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

metadata = MetaData(naming_convention=NAMING)

conversation = Table(
    "conversation",
    metadata,
    Column("id", String(36), primary_key=True),
    Column("title", String(200), nullable=False),
    Column("model", String(200), nullable=False),
    Column("created_utc", String(30), nullable=False),
    Column("updated_utc", String(30), nullable=False),
)

message = Table(
    "message",
    metadata,
    Column("id", String(36), primary_key=True),
    Column(
        "conversation_id",
        String(36),
        ForeignKey("conversation.id", ondelete="CASCADE"),
        nullable=False,
    ),
    Column("seq", Integer, nullable=False),
    Column("role", String(16), nullable=False),
    Column("content", Text, nullable=False),
    Column("status", String(16), nullable=False),
    Column("model", String(200)),
    Column("created_utc", String(30), nullable=False),
    Column("tokens_in", Integer),
    Column("tokens_out", Integer),
    Column("duration_ms", Integer),
    Column("error_key", String(100)),
    CheckConstraint("role IN ('user', 'assistant')", name="role"),
    CheckConstraint("status IN ('complete', 'streaming', 'interrupted', 'error')", name="status"),
    Index("ix_message_conversation_seq", "conversation_id", "seq", unique=True),
)
