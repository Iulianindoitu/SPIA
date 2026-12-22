"""signed checkpoints of the audit log (RNF13)

Only a new table: existing events and their hashes are not touched, so a chain written by an
older version verifies exactly as before.

Revision ID: 0011_audit_checkpoint
Revises: 0010_feedback
Create Date: 2026-12-22
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0011_audit_checkpoint"
down_revision = "0010_feedback"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "audit_checkpoint",
        sa.Column("seq", sa.Integer, nullable=False, autoincrement=False),
        sa.Column("event_hash", sa.String(64), nullable=False),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.Column("key_id", sa.String(16), nullable=False),
        sa.Column("mac", sa.String(64), nullable=False),
        sa.PrimaryKeyConstraint("seq", name="pk_audit_checkpoint"),
    )
    for action in ("UPDATE", "DELETE"):
        op.execute(
            f"CREATE TRIGGER audit_checkpoint_no_{action.lower()} "
            f"BEFORE {action} ON audit_checkpoint "
            "BEGIN SELECT RAISE(ABORT, 'audit checkpoints are append-only'); END"
        )


def downgrade() -> None:
    op.drop_table("audit_checkpoint")
