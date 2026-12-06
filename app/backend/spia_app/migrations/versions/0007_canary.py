"""canary values of agents (S5 output filter, CM-05)

Revision ID: 0007_canary
Revises: 0006_agents
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0007_canary"
down_revision = "0006_agents"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "canary",
        sa.Column("value", sa.String(64), nullable=False),
        sa.Column("agent_id", sa.String(100), nullable=False),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.ForeignKeyConstraint(
            ["agent_id"], ["agent.id"], name="fk_canary_agent_id_agent", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("value", name="pk_canary"),
    )
    op.create_index("ix_canary_agent_id", "canary", ["agent_id"])


def downgrade() -> None:
    op.drop_index("ix_canary_agent_id", table_name="canary")
    op.drop_table("canary")
