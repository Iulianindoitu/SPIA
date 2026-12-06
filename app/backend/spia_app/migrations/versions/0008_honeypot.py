"""honeypot mode: quarantined agents and deceived tool calls (CM-11)

Revision ID: 0008_honeypot
Revises: 0007_canary
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0008_honeypot"
down_revision = "0007_canary"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("agent") as batch:
        batch.add_column(
            sa.Column("quarantined", sa.Boolean(), nullable=False, server_default=sa.false())
        )
    with op.batch_alter_table("tool_call") as batch:
        batch.add_column(
            sa.Column("deceived", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch.add_column(sa.Column("decoy", sa.String(64)))


def downgrade() -> None:
    with op.batch_alter_table("tool_call") as batch:
        batch.drop_column("decoy")
        batch.drop_column("deceived")
    with op.batch_alter_table("agent") as batch:
        batch.drop_column("quarantined")
