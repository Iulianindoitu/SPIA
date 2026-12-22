"""agents: emergency stop, content provenance and tool calls (approval queue)

Revision ID: 0006_agents
Revises: 0005_eval
Create Date: 2026-12-07
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0006_agents"
down_revision = "0005_eval"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "agent",
        sa.Column("id", sa.String(100), nullable=False),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.Column("last_seen_utc", sa.String(30), nullable=False),
        sa.Column("killed", sa.Boolean(), nullable=False),
        sa.Column("killed_utc", sa.String(30)),
        sa.Column("kill_reason", sa.String(300)),
        sa.PrimaryKeyConstraint("id", name="pk_agent"),
    )
    op.create_table(
        "content_item",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("agent_id", sa.String(100), nullable=False),
        sa.Column("run_id", sa.String(36)),
        sa.Column("source", sa.String(30), nullable=False),
        sa.Column("trust", sa.String(20), nullable=False),
        sa.Column("verdict", sa.String(10), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("chars", sa.Integer(), nullable=False),
        sa.Column("tool_call_id", sa.String(36)),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.ForeignKeyConstraint(
            ["agent_id"], ["agent.id"], name="fk_content_item_agent_id_agent", ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["run_id"], ["run.id"], name="fk_content_item_run_id_run", ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_content_item"),
    )
    op.create_index("ix_content_item_agent_id", "content_item", ["agent_id"])
    op.create_table(
        "tool_call",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("agent_id", sa.String(100), nullable=False),
        sa.Column("tool", sa.String(64), nullable=False),
        sa.Column("risk", sa.String(10)),
        sa.Column("taint", sa.String(12), nullable=False),
        sa.Column("verdict", sa.String(10), nullable=False),
        sa.Column("state", sa.String(10), nullable=False),
        sa.Column("args_json", sa.Text(), nullable=False),
        sa.Column("context_json", sa.Text(), nullable=False),
        sa.Column("reasons_json", sa.Text(), nullable=False),
        sa.Column("schema_errors_json", sa.Text(), nullable=False),
        sa.Column("findings_json", sa.Text(), nullable=False),
        sa.Column("policy_version", sa.String(100), nullable=False),
        sa.Column("latency_ms", sa.Float(), nullable=False),
        sa.Column("created_utc", sa.String(30), nullable=False),
        sa.Column("expires_utc", sa.String(30)),
        sa.Column("decided_utc", sa.String(30)),
        sa.Column("decided_by", sa.String(20)),
        sa.Column("comment", sa.String(500)),
        sa.CheckConstraint(
            "state IN ('allowed', 'blocked', 'pending', 'approved', 'rejected', 'expired')",
            name="ck_tool_call_state",
        ),
        sa.ForeignKeyConstraint(
            ["agent_id"], ["agent.id"], name="fk_tool_call_agent_id_agent", ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_tool_call"),
    )
    op.create_index("ix_tool_call_state", "tool_call", ["state"])
    op.create_index("ix_tool_call_agent_id", "tool_call", ["agent_id"])


def downgrade() -> None:
    op.drop_index("ix_tool_call_agent_id", table_name="tool_call")
    op.drop_index("ix_tool_call_state", table_name="tool_call")
    op.drop_table("tool_call")
    op.drop_index("ix_content_item_agent_id", table_name="content_item")
    op.drop_table("content_item")
    op.drop_table("agent")
