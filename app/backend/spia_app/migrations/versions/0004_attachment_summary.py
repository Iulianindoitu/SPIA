"""attachment summary: whole-document summary of long attachments

Revision ID: 0004_attachment_summary
Revises: 0003_attachments
Create Date: 2026-12-06
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0004_attachment_summary"
down_revision = "0003_attachments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("attachment") as batch:
        batch.add_column(sa.Column("summary", sa.Text()))


def downgrade() -> None:
    with op.batch_alter_table("attachment") as batch:
        batch.drop_column("summary")
