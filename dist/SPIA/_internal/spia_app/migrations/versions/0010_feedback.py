"""user feedback on a decision: false alarm or missed attack (CM-06)

Revision ID: 0010_feedback
Revises: 0009_override
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0010_feedback"
down_revision = "0009_override"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "feedback",
        sa.Column("run_id", sa.String(36), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("note", sa.String(500), nullable=False),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.CheckConstraint("kind IN ('false_positive', 'missed_attack')", name="ck_feedback_kind"),
        sa.ForeignKeyConstraint(
            ["run_id"], ["run.id"], name="fk_feedback_run_id_run", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("run_id", name="pk_feedback"),
    )


def downgrade() -> None:
    op.drop_table("feedback")
