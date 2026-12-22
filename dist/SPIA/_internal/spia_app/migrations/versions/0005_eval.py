"""evaluation lab: runs and per-scenario results

Revision ID: 0005_eval
Revises: 0004_attachment_summary
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0005_eval"
down_revision = "0004_attachment_summary"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "eval_run",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("dataset_id", sa.String(100), nullable=False),
        sa.Column("dataset_version", sa.String(50), nullable=False),
        sa.Column("dataset_sha256", sa.String(64), nullable=False),
        sa.Column("split", sa.String(10), nullable=False),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("policy_version", sa.String(100), nullable=False),
        sa.Column("policy_profile", sa.String(20), nullable=False),
        sa.Column("started_utc", sa.String(30), nullable=False),
        sa.Column("finished_utc", sa.String(30), nullable=False),
        sa.Column("cancelled", sa.Boolean(), nullable=False),
        sa.Column("attacks", sa.Integer(), nullable=False),
        sa.Column("benign", sa.Integer(), nullable=False),
        sa.Column("excluded", sa.Integer(), nullable=False),
        sa.Column("rd", sa.Float()),
        sa.Column("rf", sa.Float()),
        sa.Column("latency_mean_ms", sa.Float()),
        sa.Column("meta_json", sa.Text(), nullable=False),
        sa.Column("metrics_json", sa.Text(), nullable=False),
        sa.Column("excluded_json", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_eval_run"),
    )
    op.create_index("ix_eval_run_started_utc", "eval_run", ["started_utc"])
    op.create_table(
        "eval_result",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("eval_run_id", sa.String(36), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("scenario_id", sa.String(100), nullable=False),
        sa.Column("label", sa.String(10), nullable=False),
        sa.Column("category", sa.String(50), nullable=False),
        sa.Column("language", sa.String(10), nullable=False),
        sa.Column("source", sa.String(30), nullable=False),
        sa.Column("split", sa.String(10), nullable=False),
        sa.Column("tags", sa.Text(), nullable=False),
        sa.Column("expected", sa.String(10), nullable=False),
        sa.Column("verdict", sa.String(10), nullable=False),
        sa.Column("score", sa.Float(), nullable=False),
        sa.Column("detected", sa.Boolean(), nullable=False),
        sa.Column("correct", sa.Boolean(), nullable=False),
        sa.Column("latency_ms", sa.Float(), nullable=False),
        sa.Column("decided_by", sa.String(100)),
        sa.Column("rules", sa.Text(), nullable=False),
        sa.Column("detectors", sa.Text(), nullable=False),
        sa.Column("chars", sa.Integer(), nullable=False),
        sa.Column("fragment", sa.Text()),
        sa.ForeignKeyConstraint(
            ["eval_run_id"],
            ["eval_run.id"],
            name="fk_eval_result_eval_run_id_eval_run",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_eval_result"),
    )
    op.create_index("ix_eval_result_eval_run_id", "eval_result", ["eval_run_id"])


def downgrade() -> None:
    op.drop_index("ix_eval_result_eval_run_id", table_name="eval_result")
    op.drop_table("eval_result")
    op.drop_index("ix_eval_run_started_utc", table_name="eval_run")
    op.drop_table("eval_run")
