"""administrator override for a blocked chat message (CM-10)

Revision ID: 0009_override
Revises: 0008_honeypot
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0009_override"
down_revision = "0008_honeypot"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "override",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("message_id", sa.String(36), nullable=False),
        sa.Column("run_id", sa.String(36)),
        sa.Column("content_sha256", sa.String(64), nullable=False),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.Column("expires_utc", sa.String(30), nullable=False),
        sa.Column("used_utc", sa.String(30)),
        sa.ForeignKeyConstraint(
            ["message_id"],
            ["message.id"],
            name="fk_override_message_id_message",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["run_id"], ["run.id"], name="fk_override_run_id_run", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_override"),
        sa.UniqueConstraint("message_id", name="uq_override_message_id"),
    )


def downgrade() -> None:
    op.drop_table("override")
