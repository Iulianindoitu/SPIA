"""Alembic environment: migrations always run on a connection supplied by spia_app.storage.db."""

from __future__ import annotations

from alembic import context

from spia_app.storage.schema import metadata

connection = context.config.attributes.get("connection")
if connection is None:
    raise RuntimeError("Run migrations through spia_app.storage.db.migrate()")

context.configure(connection=connection, target_metadata=metadata, render_as_batch=True)
with context.begin_transaction():
    context.run_migrations()
