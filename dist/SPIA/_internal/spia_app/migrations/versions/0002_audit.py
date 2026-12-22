"""audit: analysis runs, findings, append-only hash-chained event log

Revision ID: 0002_audit
Revises: 0001_chat
Create Date: 2026-12-05
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0002_audit"
down_revision = "0001_chat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "run",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("conversation_id", sa.String(36)),
        sa.Column("agent_id", sa.String(100), nullable=False),
        sa.Column("source", sa.String(30), nullable=False),
        sa.Column("trust", sa.String(20), nullable=False),
        sa.Column("model", sa.String(200)),
        sa.Column("policy_version", sa.String(100), nullable=False),
        sa.Column("started_utc", sa.String(30), nullable=False),
        sa.Column("verdict", sa.String(10), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("decided_by", sa.String(100)),
        sa.Column("latency_ms", sa.Float(), nullable=False),
        sa.Column("protection_on", sa.Boolean(), nullable=False),
        sa.Column("shadow", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["conversation_id"],
            ["conversation.id"],
            name="fk_run_conversation_id_conversation",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_run"),
    )
    op.create_index("ix_run_started_utc", "run", ["started_utc"])

    op.create_table(
        "finding",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("run_id", sa.String(36), nullable=False),
        sa.Column("detector", sa.String(50), nullable=False),
        sa.Column("stage", sa.String(5), nullable=False),
        sa.Column("category", sa.String(50), nullable=False),
        sa.Column("rule_id", sa.String(100)),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("span_start", sa.Integer()),
        sa.Column("span_end", sa.Integer()),
        sa.Column("view", sa.String(20), nullable=False),
        sa.Column("fragment", sa.Text()),
        sa.Column("message_key", sa.String(100), nullable=False),
        sa.ForeignKeyConstraint(
            ["run_id"], ["run.id"], name="fk_finding_run_id_run", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_finding"),
    )
    op.create_index("ix_finding_run_id", "finding", ["run_id"])

    op.create_table(
        "event",
        sa.Column("seq", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("run_id", sa.String(36)),
        sa.Column("run_seq", sa.Integer(), nullable=False),
        sa.Column("stage", sa.String(10), nullable=False),
        sa.Column("type", sa.String(50), nullable=False),
        sa.Column("ts_utc", sa.String(30), nullable=False),
        sa.Column("duration_us", sa.Integer()),
        sa.Column("payload_json", sa.Text(), nullable=False),
        sa.Column("prev_hash", sa.String(64), nullable=False),
        sa.Column("hash", sa.String(64), nullable=False),
        sa.PrimaryKeyConstraint("seq", name="pk_event"),
        sa.UniqueConstraint("hash", name="uq_event_hash"),
        sqlite_autoincrement=True,
    )
    op.create_index("ix_event_run_id", "event", ["run_id"])
    # The audit log is append-only (SRS §3.4). Retention (stage 9) will add a controlled
    # deletion path that first writes a retention anchor (ARCHITECTURE §8.2).
    op.execute(
        "CREATE TRIGGER event_no_update BEFORE UPDATE ON event "
        "BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END"
    )
    op.execute(
        "CREATE TRIGGER event_no_delete BEFORE DELETE ON event "
        "BEGIN SELECT RAISE(ABORT, 'audit events are append-only'); END"
    )

    with op.batch_alter_table("message", recreate="always") as batch:
        batch.add_column(sa.Column("run_id", sa.String(36)))
        batch.create_foreign_key(
            "fk_message_run_id_run", "run", ["run_id"], ["id"], ondelete="SET NULL"
        )
        batch.drop_constraint("ck_message_status", type_="check")
        batch.create_check_constraint(
            "ck_message_status",
            "status IN ('complete', 'streaming', 'interrupted', 'error', 'blocked')",
        )


def downgrade() -> None:
    with op.batch_alter_table("message", recreate="always") as batch:
        batch.drop_constraint("fk_message_run_id_run", type_="foreignkey")
        batch.drop_column("run_id")
    op.execute("DROP TRIGGER IF EXISTS event_no_delete")
    op.execute("DROP TRIGGER IF EXISTS event_no_update")
    op.drop_index("ix_event_run_id", table_name="event")
    op.drop_table("event")
    op.drop_index("ix_finding_run_id", table_name="finding")
    op.drop_table("finding")
    op.drop_index("ix_run_started_utc", table_name="run")
    op.drop_table("run")
