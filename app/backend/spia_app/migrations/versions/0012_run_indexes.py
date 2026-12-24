"""indexes for the dashboard on a full data folder (stage 15)

``ix_run_dashboard`` starts with ``started_utc``, so it replaces ``ix_run_started_utc``; it
holds every column the totals need, so the wide rows of ``run`` are not read. Only indexes:
no row changes, and the audit log is not touched.

Revision ID: 0012_run_indexes
Revises: 0011_audit_checkpoint
Create Date: 2026-12-24
"""

from __future__ import annotations

from alembic import op

revision = "0012_run_indexes"
down_revision = "0011_audit_checkpoint"
branch_labels = None
depends_on = None

DASHBOARD = ["started_utc", "verdict", "source", "agent_id", "shadow", "latency_ms"]


def upgrade() -> None:
    op.create_index("ix_run_dashboard", "run", DASHBOARD)
    op.create_index("ix_run_agent_started", "run", ["agent_id", "started_utc"])
    op.create_index("ix_run_verdict_started", "run", ["verdict", "started_utc"])
    op.drop_index("ix_run_started_utc", "run")


def downgrade() -> None:
    op.create_index("ix_run_started_utc", "run", ["started_utc"])
    op.drop_index("ix_run_verdict_started", "run")
    op.drop_index("ix_run_agent_started", "run")
    op.drop_index("ix_run_dashboard", "run")
